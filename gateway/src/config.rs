use std::{collections::BTreeMap, path::PathBuf, sync::Arc};

use serde::Serialize;

use crate::mydoc::{ApiError, DEFAULT_BASE_URL, MyDocClient};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Clinic {
    pub id: String,
    pub name: String,
}

pub struct Clinics {
    list: Vec<Clinic>,
    clients: BTreeMap<String, Arc<MyDocClient>>,
}

impl Clinics {
    pub fn from_entries(base_url: &str, entries: Vec<(String, String)>) -> Result<Self, ApiError> {
        let mut list = Vec::new();
        let mut clients = BTreeMap::new();
        for (index, (name, token)) in entries.into_iter().enumerate() {
            let id = format!("clinic-{}", index + 1);
            clients.insert(id.clone(), Arc::new(MyDocClient::new(base_url, &token)?));
            list.push(Clinic { id, name });
        }
        Ok(Self { list, clients })
    }

    pub fn from_clients(entries: Vec<(Clinic, MyDocClient)>) -> Self {
        let list = entries.iter().map(|(clinic, _)| clinic.clone()).collect();
        let clients = entries
            .into_iter()
            .map(|(clinic, client)| (clinic.id, Arc::new(client)))
            .collect();
        Self { list, clients }
    }

    pub fn add(&mut self, clinic: Clinic, client: MyDocClient) {
        self.clients.insert(clinic.id.clone(), Arc::new(client));
        self.list.push(clinic);
    }

    pub fn list(&self) -> &[Clinic] {
        &self.list
    }

    pub fn client(&self, id: &str) -> Option<Arc<MyDocClient>> {
        self.clients.get(id).cloned()
    }

    pub fn get(&self, id: &str) -> Option<&Clinic> {
        self.list.iter().find(|clinic| clinic.id == id)
    }
}

pub struct Config {
    pub bind: String,
    pub database: PathBuf,
    pub base_url: String,
    pub entries: Vec<(String, String)>,
    pub cors_origins: Vec<String>,
    pub source_id: Option<u64>,
    pub demo_clinic: Option<String>,
    pub doctors: Vec<AccountSeed>,
    pub patients: Vec<AccountSeed>,
    pub doctor_links: Vec<Vec<(String, u64)>>,
    pub managers: Vec<AccountSeed>,
    pub whatsapp: Option<(String, String, String)>,
}

impl Config {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();
        let var = |key: &str| std::env::var(key).ok().filter(|value| !value.trim().is_empty());
        let mut entries = var("MY_DOC_CLINICS")
            .map(|value| parse_clinics(&value))
            .unwrap_or_default();
        if entries.is_empty()
            && let Some(token) = var("MY_DOC_API_TOKEN")
        {
            entries.push(("MyDoc".to_owned(), token.trim().to_owned()));
        }
        Self {
            bind: var("GATEWAY_BIND").unwrap_or_else(|| "0.0.0.0:8787".to_owned()),
            database: var("GATEWAY_DB")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("gateway.db")),
            base_url: var("MY_DOC_BASE_URL").unwrap_or_else(|| DEFAULT_BASE_URL.to_owned()),
            entries,
            cors_origins: var("GATEWAY_CORS_ORIGINS")
                .map(|value| value.split(',').map(|item| item.trim().to_owned()).collect())
                .unwrap_or_default(),
            source_id: var("MY_DOC_SOURCE_ID").and_then(|value| value.parse().ok()),
            demo_clinic: var("GATEWAY_DEMO_CLINIC"),
            patients: var("GATEWAY_PATIENTS")
                .map(|value| parse_accounts(&value))
                .unwrap_or_default(),
            doctors: var("GATEWAY_DOCTORS")
                .map(|value| parse_accounts(&value))
                .unwrap_or_default(),
            managers: var("GATEWAY_MANAGERS")
                .map(|value| parse_accounts(&value))
                .unwrap_or_default(),
            whatsapp: var("GREEN_API_INSTANCE")
                .zip(var("GREEN_API_TOKEN"))
                .map(|(instance, token)| {
                    let url = var("GREEN_API_URL").unwrap_or_else(|| "https://api.green-api.com".to_owned());
                    (url, instance, token)
                }),
            doctor_links: var("GATEWAY_DOCTOR_LINKS")
                .map(|value| parse_links(&value))
                .unwrap_or_default(),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct AccountSeed {
    pub clinic: String,
    pub login: String,
    pub password: String,
}

pub fn parse_accounts(value: &str) -> Vec<AccountSeed> {
    value
        .split(';')
        .filter_map(|entry| {
            let mut parts = entry.trim().splitn(3, ':');
            let (clinic, login, password) = (
                parts.next()?.trim(),
                parts.next()?.trim().to_lowercase(),
                parts.next()?.trim(),
            );
            (!clinic.is_empty() && !login.is_empty() && password.len() >= 8).then(|| AccountSeed {
                clinic: clinic.to_owned(),
                login,
                password: password.to_owned(),
            })
        })
        .collect()
}

pub fn parse_links(value: &str) -> Vec<Vec<(String, u64)>> {
    value
        .split(';')
        .map(|group| {
            group
                .split('=')
                .filter_map(|member| {
                    let (clinic, id) = member.trim().split_once(':')?;
                    Some((clinic.trim().to_owned(), id.trim().parse().ok()?))
                })
                .collect::<Vec<_>>()
        })
        .filter(|group| group.len() > 1)
        .collect()
}

pub fn parse_clinics(value: &str) -> Vec<(String, String)> {
    value
        .split(';')
        .filter_map(|entry| {
            let (name, token) = entry.split_once('=')?;
            let (name, token) = (name.trim(), token.trim());
            (!name.is_empty() && !token.is_empty()).then(|| (name.to_owned(), token.to_owned()))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_doctors_and_skips_weak_passwords() {
        assert_eq!(
            parse_accounts("clinic-1:Ivanov:long:pass ; clinic-1:petrov:short; broken"),
            vec![AccountSeed {
                clinic: "clinic-1".into(),
                login: "ivanov".into(),
                password: "long:pass".into()
            }]
        );
    }

    #[test]
    fn parses_doctor_links_and_skips_single_clinic_groups() {
        assert_eq!(
            parse_links("clinic-1:15 = clinic-2:8; clinic-1:3; clinic-2:x=clinic-3:4"),
            vec![vec![("clinic-1".to_owned(), 15), ("clinic-2".to_owned(), 8)]]
        );
    }

    #[test]
    fn parses_named_tokens_and_keeps_equals_inside_token() {
        assert_eq!(
            parse_clinics(" Клиника А = abc== ; ;Клиника Б=xyz; broken"),
            vec![
                ("Клиника А".to_owned(), "abc==".to_owned()),
                ("Клиника Б".to_owned(), "xyz".to_owned())
            ]
        );
    }
}
