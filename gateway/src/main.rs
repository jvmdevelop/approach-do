use std::process::ExitCode;

use mydoc_gateway::{
    app, auth,
    config::{AccountSeed, Clinics, Config},
    demo,
    state::{AppState, query},
    store::{NewUser, Role, Store},
};

const USAGE: &str = "\
mydoc-gateway                       run the gateway (GATEWAY_BIND, default 0.0.0.0:8787)
mydoc-gateway clinics               list configured clinics
mydoc-gateway user list
mydoc-gateway user add --clinic ID --role doctor|patient|manager --login LOGIN [--password P] [--person-id N --name NAME]
mydoc-gateway user passwd --clinic ID --role doctor|patient --login LOGIN [--password P]";

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|arg| arg == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,tower_http=info".into()),
        )
        .init();
    let config = Config::from_env();
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(config, &args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}\n\n{USAGE}");
            ExitCode::FAILURE
        }
    }
}

async fn run(config: Config, args: &[String]) -> Result<(), String> {
    let mut clinics = Clinics::from_entries(&config.base_url, config.entries.clone()).map_err(|e| e.to_string())?;
    let store = Store::open(&config.database).map_err(|e| format!("database {}: {e}", config.database.display()))?;
    if let Some(name) = &config.demo_clinic {
        let second = config.database.with_file_name("demo-clinic-2.json");
        for (profile, name, path) in [
            (
                &demo::DARIA,
                name.as_str(),
                config.database.with_file_name("demo-clinic.json"),
            ),
            (&demo::SUNKAR, demo::SUNKAR_NAME, second),
        ] {
            let (clinic, client) = demo::start(profile, name, path).await?;
            clinics.add(clinic, client);
            demo::seed_users(&store, profile).map_err(|e| e.to_string())?;
        }
    }
    let mut state = AppState::new(clinics, store, config.source_id);
    state.showcase = std::sync::Arc::new(
        config
            .showcase
            .iter()
            .filter_map(|item| {
                let role = Role::parse(&item.role)?;
                let login = match role {
                    Role::Patient => auth::normalize_phone(&item.login)?,
                    Role::Doctor | Role::Manager => item.login.clone(),
                };
                Some((item.clinic.clone(), role, login))
            })
            .collect(),
    );
    if let Some((url, instance, token)) = &config.whatsapp {
        state.whatsapp = Some(std::sync::Arc::new(mydoc_gateway::codes::WhatsApp::new(
            url, instance, token,
        )));
        tracing::info!("whatsapp codes go through green api");
    }
    if let Some(ai) = mydoc_gateway::ai::Ai::from_env() {
        tracing::info!(model = ai.model, "ai assistant is on");
        state.ai = Some(std::sync::Arc::new(ai));
    }
    match args.first().map(String::as_str) {
        None | Some("serve") => {
            seed_accounts(&state, &config).await;
            serve(state, &config).await
        }
        Some("clinics") => {
            for clinic in state.clinics.list() {
                println!("{}\t{}", clinic.id, clinic.name);
            }
            Ok(())
        }
        Some("user") => user(state, &args[1..]).await,
        Some(other) => Err(format!("unknown command: {other}")),
    }
}

async fn seed_accounts(state: &AppState, config: &Config) {
    for group in &config.doctor_links {
        let person = group
            .iter()
            .map(|(clinic, id)| format!("{clinic}:{id}"))
            .collect::<Vec<_>>()
            .join("=");
        for (clinic, id) in group {
            if state.clinics.get(clinic).is_none() {
                tracing::warn!(clinic, "doctor link names an unknown clinic");
            } else if let Err(error) = state.store.link_doctor(&person, clinic, *id) {
                tracing::warn!(clinic, %error, "doctor link was not saved");
            }
        }
    }
    let doctors = config.doctors.iter().map(|seed| (Role::Doctor, seed));
    let patients = config.patients.iter().map(|seed| (Role::Patient, seed));
    let managers = config.managers.iter().map(|seed| (Role::Manager, seed));
    for (role, seed) in doctors.chain(patients).chain(managers) {
        if let Err(error) = seed_account(state, role, seed).await {
            tracing::warn!(role = role.as_str(), clinic = seed.clinic, %error, "account was not created");
        }
    }
}

async fn seed_account(state: &AppState, role: Role, seed: &AccountSeed) -> Result<(), String> {
    state
        .clinic(&seed.clinic)
        .map_err(|_| format!("unknown clinic {}", seed.clinic))?;
    let login = match role {
        Role::Patient => auth::normalize_phone(&seed.login).ok_or("patient login must be a KZ phone")?,
        Role::Doctor | Role::Manager => seed.login.clone(),
    };
    let hash = auth::hash_password(&seed.password);
    if let Some(user) = state
        .store
        .find_user(&seed.clinic, role, &login)
        .map_err(|e| e.to_string())?
    {
        if !auth::verify_password(&seed.password, &user.password_hash) {
            state.store.set_password(user.id, &hash).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let (person_id, name, branch_id) = resolve_person(state, &seed.clinic, role, &login, &[]).await?;
    state
        .store
        .insert_user(NewUser {
            clinic: &seed.clinic,
            role,
            login: &login,
            person_id,
            name: &name,
            branch_id,
            password_hash: &hash,
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

async fn serve(state: AppState, config: &Config) -> Result<(), String> {
    if state.clinics.list().is_empty() {
        tracing::warn!("no clinics configured: set MY_DOC_CLINICS=\"Name=token;Name2=token2\"");
    }
    let listener = tokio::net::TcpListener::bind(&config.bind)
        .await
        .map_err(|e| format!("bind {}: {e}", config.bind))?;
    tracing::info!("gateway listening on {}", config.bind);
    tokio::spawn(state.clone().maintain());
    axum::serve(listener, app(state, &config.cors_origins))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .map_err(|e| e.to_string())
}

async fn user(state: AppState, args: &[String]) -> Result<(), String> {
    match args.first().map(String::as_str) {
        Some("list") => {
            for user in state.store.list_users().map_err(|e| e.to_string())? {
                println!(
                    "{}\t{}\t{}\t{}\t{}",
                    user.clinic,
                    user.role.as_str(),
                    user.login,
                    user.person_id,
                    user.name
                );
            }
            Ok(())
        }
        Some(action @ ("add" | "passwd")) => {
            let clinic = flag(args, "--clinic").ok_or("--clinic is required")?;
            state.clinic(&clinic).map_err(|_| format!("unknown clinic {clinic}"))?;
            let role = flag(args, "--role")
                .and_then(|r| Role::parse(&r))
                .ok_or("--role doctor|patient|manager is required")?;
            let raw_login = flag(args, "--login").ok_or("--login is required")?;
            let login = match role {
                Role::Patient => auth::normalize_phone(&raw_login).ok_or("patient login must be a KZ phone")?,
                Role::Doctor | Role::Manager => raw_login.trim().to_lowercase(),
            };
            let generated = flag(args, "--password").is_none();
            let password = flag(args, "--password").unwrap_or_else(auth::generate_password);
            let hash = auth::hash_password(&password);
            if action == "passwd" {
                let user = state
                    .store
                    .find_user(&clinic, role, &login)
                    .map_err(|e| e.to_string())?
                    .ok_or("user not found")?;
                state.store.set_password(user.id, &hash).map_err(|e| e.to_string())?;
            } else {
                let (person_id, name, branch_id) = resolve_person(&state, &clinic, role, &login, args).await?;
                state
                    .store
                    .insert_user(NewUser {
                        clinic: &clinic,
                        role,
                        login: &login,
                        person_id,
                        name: &name,
                        branch_id,
                        password_hash: &hash,
                    })
                    .map_err(|e| e.to_string())?;
                println!("created {} {login} -> {name} (#{person_id})", role.as_str());
            }
            if generated {
                println!("password: {password}");
            }
            Ok(())
        }
        _ => Err("user list | add | passwd".into()),
    }
}

async fn resolve_person(
    state: &AppState,
    clinic: &str,
    role: Role,
    login: &str,
    args: &[String],
) -> Result<(u64, String, Option<u64>), String> {
    if let (Some(id), Some(name)) = (flag(args, "--person-id"), flag(args, "--name")) {
        return Ok((id.parse().map_err(|_| "--person-id must be a number")?, name, None));
    }
    if role == Role::Manager {
        return Ok((0, flag(args, "--name").unwrap_or_else(|| login.to_owned()), None));
    }
    let found = match role {
        Role::Doctor => {
            state
                .fresh(
                    clinic,
                    "users",
                    query([("username", login.to_owned()), ("limit", "20".into())]),
                )
                .await
        }
        Role::Patient | Role::Manager => {
            state
                .fresh(
                    clinic,
                    "patients",
                    query([("phone", login.to_owned()), ("limit", "20".into())]),
                )
                .await
        }
    }
    .map_err(|e| format!("MyDoc lookup failed: {e:?}"))?;
    let items = found.as_array().cloned().unwrap_or_default();
    let item = match role {
        Role::Doctor => items.iter().find(|u| {
            u["username"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(login))
        }),
        Role::Patient | Role::Manager => items
            .iter()
            .find(|p| auth::normalize_phone(p["phone"].as_str().unwrap_or_default()).as_deref() == Some(login)),
    }
    .ok_or("person not found in MyDoc; pass --person-id and --name")?;
    let id = item["id"].as_u64().ok_or("person without id")?;
    let name = item[if role == Role::Doctor { "fullname" } else { "fio" }]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    Ok((id, name, item["branch_id"].as_u64()))
}
