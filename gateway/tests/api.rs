use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    routing::{delete, get, post},
};
use mydoc_gateway::{
    app, auth,
    config::{Clinic, Clinics},
    mydoc::MyDocClient,
    state::AppState,
    store::{NewUser, Role, Store},
};
use serde_json::{Value, json};

#[derive(Default)]
struct Fake {
    calls: Mutex<HashMap<String, usize>>,
    last_body: Mutex<Option<Value>>,
    last_query: Mutex<Option<HashMap<String, String>>>,
}

impl Fake {
    fn hit(&self, path: &str) {
        *self.calls.lock().unwrap().entry(path.to_owned()).or_default() += 1;
    }
    fn count(&self, path: &str) -> usize {
        self.calls.lock().unwrap().get(path).copied().unwrap_or(0)
    }
}

fn ok(data: Value) -> Json<Value> {
    Json(json!({ "IsSuccess": true, "Error": null, "Data": data, "Pagination": null }))
}

const DOCTOR: u64 = 201;
const MY_PATIENT: u64 = 501;
const OTHER_PATIENT: u64 = 502;

fn journal_rows() -> Vec<Value> {
    vec![
        json!({ "id": 701, "patient_id": MY_PATIENT, "master_id": DOCTOR, "day": 0, "timefrom": 0, "timeto": 0, "status": 1, "rec_status": 1, "branch_id": 1, "details": [] }),
        json!({ "id": 702, "patient_id": OTHER_PATIENT, "master_id": 999, "day": 0, "timefrom": 0, "timeto": 0, "status": 1, "rec_status": 1, "branch_id": 1, "details": [] }),
    ]
}

async fn fake_journal(State(fake): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("journal");
    let rows: Vec<Value> = journal_rows()
        .into_iter()
        .filter(|r| q.get("id").is_none_or(|v| r["id"].to_string() == *v))
        .filter(|r| q.get("patient_id").is_none_or(|v| r["patient_id"].to_string() == *v))
        .filter(|r| q.get("master_id").is_none_or(|v| r["master_id"].to_string() == *v))
        .collect();
    ok(json!(rows))
}

async fn fake_patients(State(fake): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("patients");
    let all = vec![
        json!({ "id": MY_PATIENT, "branch_id": 1, "fio": "Сейткали Айгерим", "phone": "+7 701 111 22 33", "iin": "920411400123", "online_access": 1 }),
        json!({ "id": OTHER_PATIENT, "branch_id": 1, "fio": "Петров Артём", "phone": "+7 702 444 55 66", "iin": "850930300456", "online_access": 1 }),
    ];
    let rows: Vec<Value> = all
        .into_iter()
        .filter(|p| q.get("id").is_none_or(|v| p["id"].to_string() == *v))
        .filter(|p| q.get("iin").is_none_or(|v| p["iin"] == json!(v)))
        .collect();
    ok(json!(rows))
}

async fn fake_post_appointment(State(fake): State<Arc<Fake>>, Json(body): Json<Value>) -> Json<Value> {
    fake.hit("post_appointments");
    *fake.last_body.lock().unwrap() = Some(body.clone());
    let patient_id = body["cl_id"].as_u64().unwrap_or(900);
    ok(json!({ "id": 800, "day": body["day"], "time_from": body["time_from"], "time_to": "10:30", "master_id": body["master_id"], "patient_id": patient_id, "is_new_patient": body.get("cl_id").is_none(), "total_cost": 9000, "duration": 1800 }))
}

async fn fake_delete_appointment(State(fake): State<Arc<Fake>>, Path(id): Path<u64>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("delete_appointments");
    *fake.last_query.lock().unwrap() = Some(q.clone());
    ok(json!({ "id": id, "status": 0, "calling_res": null, "comment": q.get("comment"), "cancelled_at": "2026-12-10 10:00:00" }))
}

async fn spawn(router: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    format!("http://{addr}")
}

struct Harness {
    base: String,
    fake: Arc<Fake>,
    http: reqwest::Client,
}

impl Harness {
    async fn new() -> Self {
        let fake = Arc::new(Fake::default());
        let mydoc = Router::new()
            .route("/journal", get(fake_journal))
            .route("/patients", get(fake_patients))
            .route("/worktime", get(|State(f): State<Arc<Fake>>| async move { f.hit("worktime"); ok(json!([{ "id": 1, "day": 0, "time_from": 32400, "time_to": 64800, "user_id": DOCTOR }])) }))
            .route("/patient-seeing", get(|State(f): State<Arc<Fake>>| async move { f.hit("seeing"); ok(json!([])) }))
            .route("/countries", get(|| async { ok(json!([{ "id": 1, "code": "KZ", "prefix": "7" }])) }))
            .route("/patientsources", get(|| async { ok(json!([{ "id": 5, "name": "Инстаграм" }, { "id": 21, "name": "Мобильное приложение" }])) }))
            .route("/appointments", post(fake_post_appointment))
            .route("/appointments/{id}", delete(fake_delete_appointment))
            .with_state(Arc::clone(&fake));
        let mydoc_url = spawn(mydoc).await;

        let clinic = Clinic { id: "clinic-1".into(), name: "Test".into() };
        let client = MyDocClient::with_interval(&mydoc_url, "test-token", Duration::ZERO).unwrap();
        let store = Store::in_memory().unwrap();
        let hash = auth::hash_password("doctor-pass");
        store.insert_user(NewUser { clinic: "clinic-1", role: Role::Doctor, login: "akhmetova", person_id: DOCTOR, name: "Ахметова Д. Б.", branch_id: None, password_hash: &hash }).unwrap();
        let hash = auth::hash_password("patient-pass");
        store.insert_user(NewUser { clinic: "clinic-1", role: Role::Patient, login: "77011112233", person_id: MY_PATIENT, name: "Сейткали Айгерим", branch_id: Some(1), password_hash: &hash }).unwrap();
        let state = AppState::new(Clinics::from_clients(vec![(clinic, client)]), store, None);
        let base = spawn(app(state, &[])).await;
        Self { base, fake, http: reqwest::Client::new() }
    }

    async fn login(&self, role: &str, login: &str, password: &str) -> (u16, Value) {
        let response = self.http.post(format!("{}/api/auth/login", self.base)).json(&json!({ "clinic": "clinic-1", "role": role, "login": login, "password": password })).send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    async fn token(&self, role: &str, login: &str, password: &str) -> String {
        let (status, body) = self.login(role, login, password).await;
        assert_eq!(status, 200, "{body}");
        body["token"].as_str().unwrap().to_owned()
    }

    async fn get(&self, token: &str, path: &str) -> (u16, Value) {
        let response = self.http.get(format!("{}{path}", self.base)).bearer_auth(token).send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap_or(Value::Null))
    }
}

#[tokio::test]
async fn doctor_login_schedule_and_role_isolation() {
    let h = Harness::new().await;
    assert_eq!(h.login("doctor", "akhmetova", "wrong").await, (401, json!({ "error": "invalid_credentials", "details": null })));
    assert_eq!(h.login("doctor", "nobody", "x").await.0, 401);
    let token = h.token("doctor", "AKHMETOVA", "doctor-pass").await;

    let (status, body) = h.get(&token, "/api/doctor/schedule?day=2026-12-10").await;
    assert_eq!(status, 200);
    assert_eq!(body["records"][0]["patient_id"], json!(MY_PATIENT));
    assert_eq!(body["worktime"][0]["user_id"], json!(DOCTOR));

    h.get(&token, "/api/doctor/schedule?day=2026-12-10").await;
    assert_eq!(h.fake.count("journal"), 1, "second schedule request must come from cache");
    assert_eq!(h.fake.count("worktime"), 1);

    assert_eq!(h.get(&token, "/api/me/visits").await.0, 403);
    assert_eq!(h.get("0".repeat(64).as_str(), "/api/auth/me").await.0, 401);
}

#[tokio::test]
async fn doctor_sees_only_own_patients() {
    let h = Harness::new().await;
    let token = h.token("doctor", "akhmetova", "doctor-pass").await;
    let (status, patient) = h.get(&token, &format!("/api/doctor/patients/{MY_PATIENT}")).await;
    assert_eq!(status, 200);
    assert_eq!(patient["fio"], json!("Сейткали Айгерим"));
    assert_eq!(h.get(&token, &format!("/api/doctor/patients/{OTHER_PATIENT}")).await.0, 403);
    assert_eq!(h.get(&token, &format!("/api/doctor/patients/{OTHER_PATIENT}/visits")).await.0, 403);
}

#[tokio::test]
async fn patient_books_and_cancels_only_own_records() {
    let h = Harness::new().await;
    let token = h.token("patient", "+7 701 111-22-33", "patient-pass").await;

    let (status, visits) = h.get(&token, "/api/me/visits").await;
    assert_eq!(status, 200);
    assert!(visits.as_array().unwrap().iter().all(|v| v["patient_id"] == json!(MY_PATIENT)));

    let booked = h.http.post(format!("{}/api/me/appointments", h.base)).bearer_auth(&token)
        .json(&json!({ "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": "2026-12-12", "time_from": "10:00" })).send().await.unwrap();
    assert_eq!(booked.status().as_u16(), 200);
    let body = h.fake.last_body.lock().unwrap().clone().unwrap();
    assert_eq!(body["cl_id"], json!(MY_PATIENT));
    assert_eq!(body["source"], json!(21));
    assert_eq!(body["country_id"], json!(1));

    let other = h.http.delete(format!("{}/api/me/appointments/702", h.base)).bearer_auth(&token).send().await.unwrap();
    assert_eq!(other.status().as_u16(), 404);
    assert_eq!(h.fake.count("delete_appointments"), 0);

    let own = h.http.delete(format!("{}/api/me/appointments/701", h.base)).bearer_auth(&token).send().await.unwrap();
    assert_eq!(own.status().as_u16(), 200);
    assert!(h.fake.last_query.lock().unwrap().clone().unwrap().contains_key("comment"));
}

#[tokio::test]
async fn first_booking_creates_account_and_blocks_takeover() {
    let h = Harness::new().await;
    let register = |phone: &str, iin: &str| {
        h.http.post(format!("{}/api/auth/register", h.base)).json(&json!({
            "clinic": "clinic-1", "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": "2026-12-12", "time_from": "11:00",
            "fio": "  Новый   Пациент ", "dob": "1990-05-15", "sex": 1, "phone": phone, "iin": iin,
        })).send()
    };

    let response = register("+7 705 000 11 22", "900515300999").await.unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let body: Value = response.json().await.unwrap();
    let password = body["password"].as_str().unwrap().to_owned();
    assert_eq!(body["user"]["name"], json!("Новый Пациент"));
    let sent = h.fake.last_body.lock().unwrap().clone().unwrap();
    assert_eq!(sent["cl_need_update"], json!(0));
    assert_eq!(sent["cl_dob"], json!("15.05.1990"));
    assert!(sent.get("cl_id").is_none());
    assert_eq!(h.login("patient", "77050001122", &password).await.0, 200);

    assert_eq!(register("+7 705 000 11 22", "900515300999").await.unwrap().status().as_u16(), 409);

    let takeover = register("+7 707 999 88 77", "920411400123").await.unwrap();
    assert_eq!(takeover.status().as_u16(), 409);
    assert_eq!(takeover.json::<Value>().await.unwrap()["error"], json!("patient_phone_mismatch"));
}

#[tokio::test]
async fn brute_force_is_throttled() {
    let h = Harness::new().await;
    for _ in 0..5 {
        assert_eq!(h.login("doctor", "akhmetova", "wrong").await.0, 401);
    }
    assert_eq!(h.login("doctor", "akhmetova", "doctor-pass").await.0, 429);
}
