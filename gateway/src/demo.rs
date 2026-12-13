use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json, Router,
    body::Bytes,
    extract::{Query, State},
    http::{Method, Uri},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    auth::{hash_password, normalize_phone, unix_now},
    config::Clinic,
    mydoc::MyDocClient,
    requests::{DAY, DAYS_AHEAD, almaty_midnight, free_slots, hm, is_sunday, iso_day, today},
    store::{NewMessage, NewUser, Role, Side, Store},
};

pub const CLINIC_ID: &str = "demo";
pub const PASSWORD: &str = "demo1234";
pub const DOCTORS: [&str; 3] = ["isaeva", "li", "tulegenov"];
pub const PATIENT_PHONE: &str = "77010000001";
pub const MANAGER: &str = "director";

const FIRST_PATIENT: u64 = 3001;
const NEW_PATIENTS: u64 = 3100;
const NEW_RECORDS: u64 = 4100;
const BACKGROUND: u64 = 50_000;
const BACKGROUND_TIMES: [(usize, &[i64]); 3] = [
    (0, &[9 * HOUR, 9 * HOUR + 1800, 16 * HOUR, 16 * HOUR + 1800, 17 * HOUR]),
    (4, &[9 * HOUR + 1800, 14 * HOUR, 15 * HOUR, 17 * HOUR + 1800]),
    (2, &[10 * HOUR, 11 * HOUR + 1800, 14 * HOUR + 1800, 16 * HOUR]),
];
const BACKGROUND_PATIENTS: [(&str, &str, u8, &str, &str); 6] = [
    (
        "Ахметов Данияр Серикович",
        "05.11.1979",
        1,
        "77010000003",
        "791105300017",
    ),
    ("Ким Елена Викторовна", "17.02.1994", 0, "77010000004", "940217400028"),
    (
        "Жумабаева Айгерим Маратовна",
        "30.09.1988",
        0,
        "77010000005",
        "880930400039",
    ),
    (
        "Сергеев Павел Андреевич",
        "08.06.1971",
        1,
        "77010000006",
        "710608300041",
    ),
    (
        "Тлеубаева Сауле Кайратовна",
        "22.12.1965",
        0,
        "77010000007",
        "651222400052",
    ),
    ("Омаров Руслан Бекович", "14.04.2001", 1, "77010000008", "010414500063"),
];
const HOUR: i64 = 3600;
const IDLE: i64 = 15 * 60;

pub struct Profile {
    pub id: &'static str,
    branches: &'static [(u64, &'static str, &'static str)],
    staff: &'static [u64],
    shifts: &'static [(i64, i64)],
    main: bool,
}

pub const DARIA: Profile = Profile {
    id: CLINIC_ID,
    branches: &[
        (1, "Дария, Кабанбай батыра 15", "Кабанбай батыра 15"),
        (2, "Дария, Мангилик Ел 20", "Мангилик Ел 20"),
    ],
    staff: &[2001, 2002, 2003],
    shifts: &[(9 * HOUR, 13 * HOUR), (14 * HOUR, 18 * HOUR)],
    main: true,
};

pub const SUNKAR: Profile = Profile {
    id: "demo-2",
    branches: &[(2, "Сункар, Достык 5", "Достык 5")],
    staff: &[2002],
    shifts: &[(10 * HOUR, 14 * HOUR), (16 * HOUR, 20 * HOUR)],
    main: false,
};

pub const LINKED_DOCTOR: u64 = 2002;
pub const SUNKAR_NAME: &str = "Клиника Сункар (тестовая)";

pub fn is_demo(clinic: &str) -> bool {
    clinic == DARIA.id || clinic == SUNKAR.id
}

struct Service {
    id: u64,
    branch: u64,
    category: u64,
    name: &'static str,
    cost: i64,
    duration: i64,
    doctor: u64,
}

const SERVICES: [Service; 6] = [
    Service {
        id: 1001,
        branch: 1,
        category: 11,
        name: "Консультация терапевта",
        cost: 9500,
        duration: 1800,
        doctor: 2001,
    },
    Service {
        id: 1002,
        branch: 1,
        category: 11,
        name: "Повторный приём терапевта",
        cost: 6000,
        duration: 1800,
        doctor: 2001,
    },
    Service {
        id: 1003,
        branch: 1,
        category: 12,
        name: "УЗИ органов брюшной полости",
        cost: 11000,
        duration: 1800,
        doctor: 2003,
    },
    Service {
        id: 1004,
        branch: 1,
        category: 12,
        name: "УЗИ щитовидной железы",
        cost: 7500,
        duration: 1800,
        doctor: 2003,
    },
    Service {
        id: 1005,
        branch: 2,
        category: 13,
        name: "Консультация кардиолога",
        cost: 13000,
        duration: 1800,
        doctor: 2002,
    },
    Service {
        id: 1006,
        branch: 2,
        category: 13,
        name: "ЭКГ с расшифровкой",
        cost: 5500,
        duration: 1800,
        doctor: 2002,
    },
];

const STAFF: [(u64, &str, &str, &str); 3] = [
    (2001, DOCTORS[0], "Исаева Мадина Руслановна", "Терапевт"),
    (2002, DOCTORS[1], "Ли Андрей Петрович", "Кардиолог"),
    (2003, DOCTORS[2], "Тулегенов Арман Серикович", "Врач УЗИ"),
];

#[derive(Serialize, Deserialize, Default, Clone)]
struct Saved {
    patients: Vec<Value>,
    records: Vec<Value>,
    cancelled: Vec<u64>,
    #[serde(default)]
    moved: HashMap<u64, (i64, i64, i64)>,
    #[serde(default)]
    log: Vec<Value>,
}

impl Saved {
    fn note(&mut self, record: u64, kind: u8, data: Value) {
        let id = self.log.len() + 1;
        self.log.push(json!({ "id": id, "jr_id": record, "operation_type": kind, "operation_date": unix_now(), "data": data.to_string() }));
    }
}

struct Demo {
    profile: &'static Profile,
    path: PathBuf,
    saved: Mutex<Saved>,
}

type Reply = Result<Value, &'static str>;

pub async fn start(profile: &'static Profile, name: &str, path: PathBuf) -> Result<(Clinic, MyDocClient), String> {
    let saved = match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Saved::default(),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    let router = Router::new().fallback(handle).with_state(Arc::new(Demo {
        profile,
        path,
        saved: Mutex::new(saved),
    }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let address = listener.local_addr().map_err(|e| e.to_string())?;
    tokio::spawn(async move { axum::serve(listener, router).await });
    let client =
        MyDocClient::with_interval(&format!("http://{address}"), "demo", Duration::ZERO).map_err(|e| e.to_string())?;
    Ok((
        Clinic {
            id: profile.id.to_owned(),
            name: name.to_owned(),
        },
        client,
    ))
}

pub fn seed_users(store: &Store, profile: &Profile) -> rusqlite::Result<()> {
    let seed = |role, login: &str, person_id, name: &str, branch_id| {
        if store.find_user(profile.id, role, login)?.is_none() {
            store.insert_user(NewUser {
                clinic: profile.id,
                role,
                login,
                person_id,
                name,
                branch_id,
                password_hash: &hash_password(PASSWORD),
            })?;
        }
        Ok::<_, rusqlite::Error>(())
    };
    for (id, login, name, _) in STAFF.iter().filter(|(id, ..)| profile.staff.contains(id)) {
        seed(Role::Doctor, login, *id, name, None)?;
    }
    seed(Role::Manager, MANAGER, 0, "Руководитель клиники", None)?;
    if profile.staff.contains(&LINKED_DOCTOR) {
        store.link_doctor("demo:li", profile.id, LINKED_DOCTOR)?;
    }
    if !profile.main {
        return Ok(());
    }
    seed(
        Role::Patient,
        PATIENT_PHONE,
        FIRST_PATIENT,
        "Нурланова Алия Ержановна",
        Some(1),
    )?;
    if !store.has_thread(profile.id, FIRST_PATIENT, STAFF[0].0)? {
        let say = |author, author_id, author_name, text| {
            store.add_message(NewMessage {
                clinic: profile.id,
                patient_id: FIRST_PATIENT,
                doctor_id: STAFF[0].0,
                author,
                author_id,
                author_name,
                text,
            })
        };
        say(
            Side::Patient,
            FIRST_PATIENT,
            "Нурланова Алия Ержановна",
            "Здравствуйте! Горло почти прошло. Полоскание ещё нужно?",
        )?;
        say(
            Side::Staff,
            STAFF[0].0,
            STAFF[0].2,
            "Здравствуйте, Алия. Да, ещё 2-3 дня. На повторном приёме посмотрю горло.",
        )?;
    }
    Ok(())
}

async fn handle(
    State(demo): State<Arc<Demo>>,
    method: Method,
    uri: Uri,
    Query(q): Query<HashMap<String, String>>,
    body: Bytes,
) -> Json<Value> {
    let path = uri.path().trim_matches('/');
    if let Err(error) = demo.heal() {
        tracing::warn!(error, "demo patient was not restored");
    }
    let reply = match (method.as_str(), path.split_once('/')) {
        ("GET", None) => Ok(demo.read(path, &q)),
        ("POST", None) if path == "appointments" => serde_json::from_slice(&body)
            .map_err(|_| "Неверный запрос")
            .and_then(|body| demo.book(&body)),
        ("PATCH", Some(("appointments", id))) => serde_json::from_slice(&body)
            .map_err(|_| "Неверный запрос")
            .and_then(|body| demo.reschedule(id.parse().unwrap_or(0), &body)),
        ("DELETE", Some(("appointments", id))) => demo.cancel(id.parse().unwrap_or(0), &q),
        _ => Err("Ресурс не найден"),
    };
    Json(match reply {
        Ok(data) => json!({ "IsSuccess": true, "Error": null, "Data": data, "Pagination": null }),
        Err(error) => json!({ "IsSuccess": false, "Error": error, "Data": null, "Pagination": null }),
    })
}

fn text(value: &Value) -> String {
    value.as_str().map(str::to_owned).unwrap_or_else(|| value.to_string())
}

fn select(items: Vec<Value>, q: &HashMap<String, String>, keys: &[&str]) -> Value {
    items
        .into_iter()
        .filter(|item| {
            keys.iter()
                .all(|key| q.get(*key).is_none_or(|wanted| text(&item[*key]) == *wanted))
        })
        .collect()
}

fn detail(service: &Service, index: usize) -> Value {
    json!({ "detail_id": index + 1, "service_id": service.id, "cost": service.cost, "serv_cost": service.cost, "duration": service.duration, "detail_status": 1 })
}

fn set_time(record: &mut Value, (day, from, to): (i64, i64, i64)) {
    record["day"] = json!(day);
    record["timefrom"] = json!(from);
    record["timeto"] = json!(to);
}

fn working_day(day: i64) -> i64 {
    if is_sunday(day) { day + DAY } else { day }
}

fn follow_up() -> String {
    let iso = iso_day(working_day(today() + 14 * DAY));
    format!("{}.{}.{}", &iso[8..10], &iso[5..7], &iso[0..4])
}

pub fn lab_results(clinic: &str, patient: u64) -> Vec<Value> {
    if clinic != DARIA.id || patient != FIRST_PATIENT {
        return Vec::new();
    }
    let taken = working_day(today() - 13 * DAY) + 8 * HOUR + 1800;
    let value = |name: &str, value: &str, unit: &str, range: &str, flag: Value| json!({ "name": name, "value": value, "unit": unit, "range": range, "flag": flag });
    vec![
        json!({
            "id": "demo-cbc", "at": taken, "name": "Общий анализ крови", "state": "ready",
            "values": [
                value("Гемоглобин", "128", "г/л", "120-140", Value::Null),
                value("Лейкоциты", "10.8", "×10⁹/л", "4.0-9.0", json!("high")),
                value("СОЭ", "18", "мм/ч", "2-15", json!("high")),
                value("Тромбоциты", "245", "×10⁹/л", "180-320", Value::Null),
            ],
        }),
        json!({
            "id": "demo-glucose", "at": taken, "name": "Глюкоза крови натощак", "state": "ready",
            "values": [value("Глюкоза", "5.1", "ммоль/л", "3.9-6.1", Value::Null)],
        }),
    ]
}

fn patient_of(entry: &Value) -> Option<u64> {
    serde_json::from_str::<Value>(entry["data"].as_str()?).ok()?["v1"].as_u64()
}

fn overlaps(records: &[Value], doctor: &Value, day: i64, from: i64, to: i64) -> bool {
    records.iter().any(|r| {
        &r["master_id"] == doctor
            && r["day"] == json!(day)
            && r["rec_status"] == json!(1)
            && r["timefrom"].as_i64() < Some(to)
            && r["timeto"].as_i64() > Some(from)
    })
}

fn background(day: i64) -> Vec<Value> {
    let now = unix_now();
    let mut records = Vec::new();
    for offset in -6..=6_i64 {
        let date = day + offset * DAY;
        if is_sunday(date) {
            continue;
        }
        for (index, times) in BACKGROUND_TIMES {
            let service = &SERVICES[index];
            for (i, from) in times.iter().enumerate() {
                let seed = (offset + 6) as u64 * 7 + i as u64 * 3 + service.doctor;
                if seed.is_multiple_of(5) {
                    continue;
                }
                let patient = FIRST_PATIENT + 2 + seed % BACKGROUND_PATIENTS.len() as u64;
                let finished = date + from + service.duration < now;
                let status = match (finished, seed % 6) {
                    (true, 0) => 3,
                    (true, _) => 2,
                    (false, 1 | 3) => 4,
                    _ => 1,
                };
                let cancelled = offset == 0 && index == 2 && i == 2;
                records.push(json!({
                    "id": BACKGROUND + records.len() as u64, "patient_id": patient, "branch_id": service.branch, "master_id": service.doctor,
                    "day": date, "timefrom": from, "timeto": from + service.duration, "comment": null, "status": status,
                    "rec_status": if cancelled { 0 } else { 1 }, "details": [detail(service, 0)],
                }));
            }
        }
    }
    records
}

fn background_log(records: &[Value]) -> Vec<Value> {
    let day = today();
    let now = unix_now();
    let created = records
        .iter()
        .filter(|r| r["day"].as_i64() > Some(day + DAY))
        .step_by(7)
        .take(5);
    let cancelled = records.iter().filter(|r| r["rec_status"] == json!(0)).take(1);
    created
        .map(|r| (r, 14))
        .chain(cancelled.map(|r| (r, 16)))
        .enumerate()
        .filter_map(|(i, (record, kind))| {
            let at = now - (i as i64 + 1) * 41 * 60;
            (at >= day + 8 * HOUR).then(|| {
                json!({
                    "id": 900_000 + i, "jr_id": record["id"], "operation_type": kind, "operation_date": at,
                    "data": json!({ "v1": record["patient_id"], "v2": record["day"], "v3": record["timefrom"], "v4": record["timeto"], "v8": record["master_id"], "v9": 1 }).to_string(),
                })
            })
        })
        .collect()
}

fn seed_records(profile: &Profile) -> Vec<Value> {
    let day = today();
    let record = |id: u64, patient: u64, service: &Service, day: i64, from: i64, status: u8| {
        json!({
            "id": id, "patient_id": patient, "branch_id": service.branch, "master_id": service.doctor, "day": day, "timefrom": from,
            "timeto": from + service.duration, "comment": null, "status": status, "rec_status": 1, "details": [detail(service, 0)],
        })
    };
    let soon = working_day(day + 2 * DAY);
    if !profile.main {
        return vec![record(
            4501,
            FIRST_PATIENT + 1,
            &SERVICES[4],
            working_day(day + DAY),
            16 * HOUR,
            1,
        )];
    }
    vec![
        record(4001, FIRST_PATIENT, &SERVICES[1], soon, 10 * HOUR, 4),
        record(4002, FIRST_PATIENT, &SERVICES[0], day - 14 * DAY, 11 * HOUR, 2),
        record(4003, FIRST_PATIENT, &SERVICES[0], day, 15 * HOUR, 4),
        record(4004, FIRST_PATIENT + 1, &SERVICES[0], day, 12 * HOUR, 1),
        record(4005, FIRST_PATIENT + 1, &SERVICES[4], day, 11 * HOUR, 1),
    ]
    .into_iter()
    .chain(background(day))
    .collect()
}

impl Demo {
    fn services(&self) -> impl Iterator<Item = &'static Service> + '_ {
        SERVICES.iter().filter(|s| self.profile.staff.contains(&s.doctor))
    }

    fn staff(&self) -> impl Iterator<Item = &'static (u64, &'static str, &'static str, &'static str)> + '_ {
        STAFF.iter().filter(|(id, ..)| self.profile.staff.contains(id))
    }

    fn chosen(&self, ids: &str) -> Vec<&'static Service> {
        ids.split(',')
            .filter_map(|id| self.services().find(|s| s.id.to_string() == id))
            .collect()
    }

    fn records(&self) -> Vec<Value> {
        let saved = self.saved.lock().expect("demo lock");
        let mut records = seed_records(self.profile);
        records.extend(saved.records.iter().cloned());
        for record in &mut records {
            let id = record["id"].as_u64().unwrap_or(0);
            if let Some(time) = saved.moved.get(&id) {
                set_time(record, *time);
            }
            if saved.cancelled.contains(&id) {
                record["rec_status"] = json!(0);
            }
        }
        records
    }

    fn heal(&self) -> Result<(), &'static str> {
        let own = |r: &Value| r["patient_id"] == json!(FIRST_PATIENT);
        let seeds: Vec<Value> = seed_records(self.profile).into_iter().filter(|r| own(r)).collect();
        let seed_ids: Vec<u64> = seeds.iter().filter_map(|r| r["id"].as_u64()).collect();
        let booked = |saved: &Saved| -> Vec<u64> {
            saved
                .records
                .iter()
                .filter(|r| own(r) && r["day"].as_i64() >= Some(today()))
                .filter_map(|r| r["id"].as_u64())
                .filter(|id| !saved.cancelled.contains(id))
                .collect()
        };
        {
            let saved = self.saved.lock().expect("demo lock");
            let touched = seed_ids
                .iter()
                .any(|id| saved.cancelled.contains(id) || saved.moved.contains_key(id))
                || !booked(&saved).is_empty();
            let last = saved
                .log
                .iter()
                .filter(|entry| patient_of(entry) == Some(FIRST_PATIENT))
                .filter_map(|entry| entry["operation_date"].as_i64())
                .max()
                .unwrap_or(0);
            if !touched || unix_now() - last < IDLE {
                return Ok(());
            }
        }
        let mut busy: Vec<Value> = self.records().into_iter().filter(|r| !own(r)).collect();
        let mut placed = Vec::new();
        for seed in seeds {
            let (Some(id), Some(day), Some(from), Some(to)) = (
                seed["id"].as_u64(),
                seed["day"].as_i64(),
                seed["timefrom"].as_i64(),
                seed["timeto"].as_i64(),
            ) else {
                continue;
            };
            let doctor = seed["master_id"].clone();
            let slot = if day + to < unix_now() || !overlaps(&busy, &doctor, day, from, to) {
                None
            } else {
                (0..DAYS_AHEAD).map(|i| day + i * DAY).find_map(|d| {
                    self.free(&busy, doctor.as_u64().unwrap_or(0), d, to - from)
                        .first()
                        .map(|(f, t)| (d, *f, *t))
                })
            };
            let mut restored = seed.clone();
            if let Some(time) = slot {
                set_time(&mut restored, time);
            }
            busy.push(restored);
            placed.push((id, slot));
        }
        self.update(|saved| {
            saved.cancelled.retain(|id| !seed_ids.contains(id));
            for (id, slot) in &placed {
                match slot {
                    Some(time) => saved.moved.insert(*id, *time),
                    None => saved.moved.remove(id),
                };
            }
            for id in booked(saved) {
                saved.cancelled.push(id);
                saved.note(id, 16, json!({ "v1": FIRST_PATIENT }));
            }
            Ok(())
        })
    }

    fn patients(&self) -> Vec<Value> {
        let patient = |id: u64, fio: &str, dob: &str, sex: u8, phone: &str, iin: &str| json!({ "id": id, "branch_id": 1, "fio": fio, "dob": dob, "sex": sex, "phone": phone, "iin": iin, "online_access": 1 });
        let mut patients = vec![
            patient(
                FIRST_PATIENT,
                "Нурланова Алия Ержановна",
                "12.03.1990",
                0,
                PATIENT_PHONE,
                "900312400010",
            ),
            patient(
                FIRST_PATIENT + 1,
                "Оспанов Тимур Канатович",
                "21.07.1985",
                1,
                "77010000002",
                "850721300026",
            ),
        ];
        if self.profile.main {
            for (i, (fio, dob, sex, phone, iin)) in BACKGROUND_PATIENTS.iter().enumerate() {
                patients.push(patient(FIRST_PATIENT + 2 + i as u64, fio, dob, *sex, phone, iin));
            }
        }
        patients.extend(self.saved.lock().expect("demo lock").patients.iter().cloned());
        patients
    }

    fn read(&self, path: &str, q: &HashMap<String, String>) -> Value {
        let get = |key: &str| q.get(key).map(String::as_str).unwrap_or_default();
        let branch = || get("branch_id").parse::<u64>().unwrap_or(0);
        match path {
            "branches" => self.profile.branches.iter().map(|(id, name, short)| json!({ "id": id, "name": name, "short_name": short, "director": null, "bin": null })).collect(),
            "countries" => json!([{ "id": 1, "code": "KZ", "name": "Казахстан", "prefix": "7" }]),
            "patientsources" => json!([{ "id": 1, "name": "Мобильное приложение" }]),
            "servicecategories" => json!([
                { "id": 11, "branch_id": 1, "name": "Терапия" }, { "id": 12, "branch_id": 1, "name": "УЗИ" }, { "id": 13, "branch_id": 2, "name": "Кардиология" },
            ]).as_array().into_iter().flatten().filter(|c| self.profile.branches.iter().any(|(id, ..)| c["branch_id"] == json!(id))).cloned().collect(),
            "services" => select(self.services().map(|s| json!({ "id": s.id, "branch_id": s.branch, "cat_id": s.category, "name": s.name, "cost": s.cost, "duration": s.duration, "status": 1, "isonline": 1 })).collect(), q, &["branch_id"]),
            "users" => select(self.staff().map(|(id, login, name, _)| json!({ "id": id, "username": login, "fullname": name })).collect(), q, &["id", "username"]),
            "positions" => self.staff().map(|(id, _, _, position)| json!({ "id": id, "name": position })).collect(),
            "userpositions" => self.staff().map(|(id, ..)| json!({ "user_id": id, "pos_id": id })).collect(),
            "patients" => select(self.patients(), q, &["id", "iin", "phone", "fio"]),
            "journal" => {
                let mut q = q.clone();
                if let Some(day) = q.get_mut("day").filter(|day| day.len() == 10 && day.contains('-')) {
                    *day = almaty_midnight(day).to_string();
                }
                select(self.records(), &q, &["id", "patient_id", "master_id", "branch_id", "day", "rec_status"])
            }
            "worktime" => {
                let day = get("day").parse().unwrap_or(0);
                let wanted = get("doc_id").parse::<u64>().ok();
                if is_sunday(day) {
                    return json!([]);
                }
                let mut shifts = Vec::new();
                for doctor in self.profile.staff.iter().filter(|id| wanted.is_none_or(|w| w == **id)) {
                    if let Some(service) = self.services().find(|s| s.doctor == *doctor) {
                        for (from, to) in self.profile.shifts {
                            shifts.push(json!({ "id": shifts.len() + 1, "branch_id": service.branch, "day": day, "time_from": from, "time_to": to, "doc_id": doctor, "user_id": 0 }));
                        }
                    }
                }
                json!(shifts)
            }
            "patientseeing" | "journalpayments" if !self.profile.main => json!([]),
            "patientseeing" => select(vec![json!({
                "id": 5001, "patient_id": FIRST_PATIENT, "user_id": 2001, "create_date": today() - 14 * DAY + 11 * HOUR + 1500, "status": 1, "branch_id": 1,
                "details": [
                    { "detail_id": 1, "group_num": 1, "group_name": "Жалобы", "data": "Першение в горле, слабость в течение трёх дней." },
                    { "detail_id": 2, "group_num": 2, "group_name": "Заключение", "data": "Острый фарингит." },
                    { "detail_id": 3, "group_num": 3, "group_name": "Рекомендации", "data": format!("Тёплое питьё, полоскание горла. Повторный приём {}.", follow_up()) },
                ],
            })], q, &["id", "patient_id"]),
            "journalpayments" => select(vec![json!({
                "id": 6001, "operation_type": "income", "record_id": 4002, "client_id": FIRST_PATIENT, "money": "9500.00", "status": 1,
                "date": today() - 14 * DAY + 11 * HOUR, "check_id": null, "branch_id": 1,
            })], q, &["client_id"]),
            "journaldatalog" => {
                let since: i64 = get("operation_date_from").parse().unwrap_or(0);
                let generated = if self.profile.main { background_log(&background(today())) } else { Vec::new() };
                let saved = self.saved.lock().expect("demo lock");
                saved
                    .log
                    .iter()
                    .cloned()
                    .chain(generated)
                    .filter(|entry| entry["operation_date"].as_i64() >= Some(since))
                    .collect()
            }
            "bookingservices" => {
                let services: Vec<Value> = self.services().filter(|s| s.branch == branch()).map(|s| json!({
                    "id": s.id, "cat_id": s.category, "branch_id": s.branch, "name": s.name, "cost": s.cost, "minCost": s.cost, "maxCost": s.cost,
                    "duration": s.duration, "slots_count": 1, "first_date": null,
                })).collect();
                json!({ "categories": select(self.read("servicecategories", q).as_array().cloned().unwrap_or_default(), q, &["branch_id"]), "services": services })
            }
            "bookingstaff" => {
                let services = self.chosen(get("service_ids"));
                self.staff()
                    .filter(|(id, ..)| !services.is_empty() && services.iter().all(|s| s.doctor == *id && s.branch == branch()))
                    .map(|(id, _, name, position)| json!({
                        "id": id, "fullname": name, "position": position, "photo": null, "reviews_count": 0, "rating": null,
                        "duration": services.iter().map(|s| s.duration).sum::<i64>(), "cost": services.iter().map(|s| s.cost).sum::<i64>(),
                    }))
                    .collect()
            }
            "bookingavailability" => self.availability(&self.chosen(get("service_ids")), get("staff_id").parse().unwrap_or(0), get("datetime")),
            _ => json!([]),
        }
    }

    fn free(&self, records: &[Value], doctor: u64, day: i64, duration: i64) -> Vec<(i64, i64)> {
        let busy: Vec<(i64, i64)> = records
            .iter()
            .filter(|r| r["master_id"] == json!(doctor) && r["day"] == json!(day) && r["rec_status"] == json!(1))
            .filter_map(|r| Some((r["timefrom"].as_i64()?, r["timeto"].as_i64()?)))
            .collect();
        let earliest = if day == today() { unix_now() - day } else { 0 };
        let in_range = (today()..today() + DAYS_AHEAD * DAY).contains(&day);
        if !in_range || is_sunday(day) || duration <= 0 {
            Vec::new()
        } else {
            free_slots(self.profile.shifts, &busy, duration, earliest)
        }
    }

    fn availability(&self, services: &[&Service], doctor: u64, date: &str) -> Value {
        let duration = if services.iter().all(|s| s.doctor == doctor) {
            services.iter().map(|s| s.duration).sum()
        } else {
            0
        };
        let records = self.records();
        let days: Vec<(i64, Vec<(i64, i64)>)> = (0..DAYS_AHEAD)
            .map(|i| today() + i * DAY)
            .map(|day| (day, self.free(&records, doctor, day, duration)))
            .filter(|(_, free)| !free.is_empty())
            .collect();
        let wanted = if date.len() >= 10 {
            Some(almaty_midnight(date))
        } else {
            days.first().map(|(day, _)| *day)
        };
        let free = days
            .iter()
            .find(|(day, _)| Some(*day) == wanted)
            .map(|(_, free)| free.clone())
            .unwrap_or_default();
        json!({
            "date": wanted.map(iso_day), "date_ts": wanted, "master_id": doctor, "service_ids": services.iter().map(|s| s.id).collect::<Vec<_>>(), "min_duration": duration,
            "slots": free.iter().map(|(from, to)| json!({ "from": from, "to": to, "from_time": hm(*from), "to_time": hm(*to) })).collect::<Vec<_>>(),
            "available_dates": days.iter().map(|(day, _)| iso_day(*day)).collect::<Vec<_>>(),
        })
    }

    fn update<T>(&self, change: impl FnOnce(&mut Saved) -> Result<T, &'static str>) -> Result<T, &'static str> {
        let mut saved = self.saved.lock().expect("demo lock");
        let mut next = saved.clone();
        let result = change(&mut next)?;
        let temporary = self.path.with_extension("tmp");
        std::fs::write(&temporary, json!(next).to_string())
            .and_then(|()| std::fs::rename(&temporary, &self.path))
            .map_err(|error| {
                tracing::warn!(%error, "demo clinic was not saved");
                "Не удалось сохранить"
            })?;
        *saved = next;
        Ok(result)
    }

    fn book(&self, body: &Value) -> Reply {
        const TAKEN: &str = "Выбранное время уже занято";
        let (Some(doctor), Some(branch), Some(ids), Some(date), Some(time)) = (
            body["master_id"].as_u64(),
            body["branch_id"].as_u64(),
            body["service_ids"].as_str(),
            body["day"].as_str(),
            body["time_from"].as_str(),
        ) else {
            return Err("Неверный запрос");
        };
        let services = self.chosen(ids);
        if services.is_empty() || services.iter().any(|s| s.doctor != doctor || s.branch != branch) {
            return Err("Врач не оказывает эту услугу");
        }
        let day = almaty_midnight(date);
        let duration: i64 = services.iter().map(|s| s.duration).sum();
        let (from, to) = self
            .free(&self.records(), doctor, day, duration)
            .into_iter()
            .find(|(from, _)| hm(*from) == time)
            .ok_or(TAKEN)?;
        let known = match body["cl_id"].as_u64() {
            Some(id) => Some(id),
            None => self
                .patients()
                .iter()
                .find(|p| p["iin"] == body["cl_iin"])
                .and_then(|p| p["id"].as_u64()),
        };
        self.update(|saved| {
            let overlaps = saved.records.iter().any(|r| {
                r["master_id"] == json!(doctor) && r["day"] == json!(day) && !saved.cancelled.contains(&r["id"].as_u64().unwrap_or(0))
                    && r["timefrom"].as_i64() < Some(to) && r["timeto"].as_i64() > Some(from)
            });
            if overlaps {
                return Err(TAKEN);
            }
            let patient = known.unwrap_or_else(|| {
                let id = NEW_PATIENTS + saved.patients.len() as u64;
                let phone = body["cl_phone"].as_str().and_then(normalize_phone);
                saved.patients.push(json!({
                    "id": id, "branch_id": branch, "fio": body["cl_name"], "dob": body["cl_dob"], "sex": text(&body["cl_sex"]).parse::<u8>().unwrap_or(0),
                    "phone": phone, "iin": body["cl_iin"], "online_access": 1,
                }));
                id
            });
            let id = NEW_RECORDS + saved.records.len() as u64;
            saved.records.push(json!({
                "id": id, "patient_id": patient, "branch_id": branch, "master_id": doctor, "day": day, "timefrom": from, "timeto": to, "comment": null,
                "status": 1, "rec_status": 1, "details": services.iter().enumerate().map(|(i, s)| detail(s, i)).collect::<Vec<_>>(),
            }));
            saved.note(id, 14, json!({ "v1": patient, "v2": day, "v3": from, "v4": to, "v8": doctor, "v9": 1 }));
            Ok(json!({
                "id": id, "day": date, "time_from": hm(from), "time_to": hm(to), "master_id": doctor, "patient_id": patient, "is_new_patient": known.is_none(),
                "total_cost": services.iter().map(|s| s.cost).sum::<i64>(), "duration": duration,
            }))
        })
    }

    fn reschedule(&self, id: u64, body: &Value) -> Reply {
        let (Some(doctor), Some(ids), Some(date), Some(time)) = (
            body["master_id"].as_u64(),
            body["service_ids"].as_str(),
            body["day"].as_str(),
            body["time_from"].as_str(),
        ) else {
            return Err("Неверный запрос");
        };
        let mut records = self.records();
        let patient = records
            .iter()
            .find(|r| r["id"] == json!(id) && r["rec_status"] == json!(1))
            .map(|r| r["patient_id"].clone())
            .ok_or("Запись не найдена")?;
        records.retain(|r| r["id"] != json!(id));
        let day = almaty_midnight(date);
        let duration: i64 = self.chosen(ids).iter().map(|s| s.duration).sum();
        let (from, to) = self
            .free(&records, doctor, day, duration)
            .into_iter()
            .find(|(from, _)| hm(*from) == time)
            .ok_or("Выбранное время уже занято")?;
        self.update(|saved| {
            match saved.records.iter_mut().find(|r| r["id"] == json!(id)) {
                Some(record) => set_time(record, (day, from, to)),
                None => {
                    saved.moved.insert(id, (day, from, to));
                }
            }
            saved.note(id, 15, json!({ "v1": patient, "v2": 0, "v3": doctor, "v4": day, "v5": from }));
            Ok(json!({ "id": id, "day": date, "time_from": hm(from), "time_to": hm(to), "master_id": doctor, "duration": duration }))
        })
    }

    fn cancel(&self, id: u64, q: &HashMap<String, String>) -> Reply {
        let patient = self
            .records()
            .iter()
            .find(|r| r["id"] == json!(id))
            .map(|r| r["patient_id"].clone())
            .ok_or("Запись не найдена")?;
        self.update(|saved| {
            if !saved.cancelled.contains(&id) {
                saved.cancelled.push(id);
                saved.note(id, 16, json!({ "v1": patient }));
            }
            Ok(())
        })?;
        Ok(
            json!({ "id": id, "status": 0, "calling_res": null, "comment": q.get("comment"), "cancelled_at": unix_now().to_string() }),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn demo(name: &str) -> Demo {
        Demo {
            profile: &DARIA,
            path: std::env::temp_dir().join(format!("mydoc-demo-{name}-{}.json", std::process::id())),
            saved: Mutex::new(Saved::default()),
        }
    }

    fn age(demo: &Demo) {
        for entry in &mut demo.saved.lock().unwrap().log {
            entry["operation_date"] = json!(unix_now() - IDLE - 1);
        }
    }

    fn active(demo: &Demo, id: u64) -> bool {
        demo.records()
            .iter()
            .any(|r| r["id"] == json!(id) && r["rec_status"] == json!(1))
    }

    #[test]
    fn idle_demo_patient_gets_next_visit_back() {
        let demo = demo("heal");
        demo.cancel(4001, &HashMap::new()).unwrap();
        demo.heal().unwrap();
        assert!(!active(&demo, 4001));

        age(&demo);
        demo.heal().unwrap();
        assert!(active(&demo, 4001));
        let _ = std::fs::remove_file(&demo.path);
    }

    #[test]
    fn idle_demo_patient_bookings_are_released() {
        let demo = demo("release");
        let day = working_day(today() + 5 * DAY);
        let booked = demo
            .book(&json!({ "master_id": 2002, "branch_id": 2, "service_ids": "1005", "day": iso_day(day), "time_from": "09:00", "cl_id": FIRST_PATIENT }))
            .unwrap();
        let id = booked["id"].as_u64().unwrap();
        assert!(active(&demo, id));

        age(&demo);
        demo.heal().unwrap();
        assert!(!active(&demo, id));
        let _ = std::fs::remove_file(&demo.path);
    }

    #[test]
    fn follow_up_date_is_in_protocol() {
        let demo = demo("seeing");
        let seeing = demo.read("patientseeing", &HashMap::new());
        assert!(seeing[0]["details"][2]["data"].as_str().unwrap().contains(&follow_up()));
    }
}
