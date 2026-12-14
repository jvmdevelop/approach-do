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
    ai::Ai,
    app, auth,
    config::{Clinic, Clinics},
    mydoc::MyDocClient,
    state::AppState,
    store::{NewUser, Role, Store},
};
use serde_json::{Value, json};

#[derive(Default)]
struct Fake {
    offline: std::sync::atomic::AtomicBool,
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
        json!({ "id": 701, "patient_id": MY_PATIENT, "master_id": DOCTOR, "day": 0, "timefrom": 0, "timeto": 0, "status": 1, "rec_status": 1, "branch_id": 1, "details": [{ "service_id": 101 }] }),
        json!({ "id": 702, "patient_id": OTHER_PATIENT, "master_id": 999, "day": 0, "timefrom": 0, "timeto": 0, "status": 1, "rec_status": 1, "branch_id": 1, "details": [] }),
    ]
}

async fn fake_journal(State(fake): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("journal");
    let rows: Vec<Value> = journal_rows()
        .into_iter()
        .filter(|r| q.get("id").is_none_or(|v| r["id"] == v.parse::<u64>().unwrap()))
        .filter(|r| {
            q.get("patient_id")
                .is_none_or(|v| r["patient_id"] == v.parse::<u64>().unwrap())
        })
        .filter(|r| {
            q.get("master_id")
                .is_none_or(|v| r["master_id"] == v.parse::<u64>().unwrap())
        })
        .collect();
    ok(json!(rows))
}

async fn fake_patients(State(fake): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("patients");
    let all = vec![
        json!({ "id": MY_PATIENT, "branch_id": 1, "fio": "Сейткали Айгерим", "phone": "+7 701 111 22 33", "passport": "N12345678", "iin": "920411400121", "online_access": 1 }),
        json!({ "id": OTHER_PATIENT, "branch_id": 1, "fio": "Петров Артём", "phone": "+7 702 444 55 66", "iin": "850930300459", "online_access": 1 }),
    ];
    let rows: Vec<Value> = all
        .into_iter()
        .filter(|p| q.get("id").is_none_or(|v| p["id"] == v.parse::<u64>().unwrap()))
        .filter(|p| q.get("iin").is_none_or(|v| p["iin"] == json!(v)))
        .collect();
    ok(json!(rows))
}

async fn fake_seeing(State(fake): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    fake.hit("seeing");
    let last = q.get("cursor").map(String::as_str) == Some("bmV4dA==");
    let next = if last { Value::Null } else { json!("bmV4dA==") };
    Json(
        json!({ "IsSuccess": true, "Error": null, "Data": [{ "id": if last { 2 } else { 1 }, "status": 1 }, { "id": 9, "status": 0 }], "Pagination": { "NextCursor": next, "HasMore": !last } }),
    )
}

async fn fake_post_appointment(State(fake): State<Arc<Fake>>, Json(body): Json<Value>) -> Json<Value> {
    fake.hit("post_appointments");
    *fake.last_body.lock().unwrap() = Some(body.clone());
    let patient_id = body["cl_id"].as_u64().unwrap_or(900);
    ok(
        json!({ "id": 800, "day": body["day"], "time_from": body["time_from"], "time_to": "10:30", "master_id": body["master_id"], "patient_id": patient_id, "is_new_patient": body.get("cl_id").is_none() && body["cl_phone"] != json!("77059990000"), "total_cost": 9000, "duration": 1800 }),
    )
}

async fn fake_delete_appointment(
    State(fake): State<Arc<Fake>>,
    Path(id): Path<u64>,
    Query(q): Query<HashMap<String, String>>,
) -> Json<Value> {
    fake.hit("delete_appointments");
    *fake.last_query.lock().unwrap() = Some(q.clone());
    ok(
        json!({ "id": id, "status": 0, "calling_res": null, "comment": q.get("comment"), "cancelled_at": "2026-12-10 10:00:00" }),
    )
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
        Self::with_showcase(Vec::new()).await
    }

    async fn with_showcase(showcase: Vec<(String, Role, String)>) -> Self {
        Self::with(showcase, None).await
    }

    async fn with(showcase: Vec<(String, Role, String)>, ai: Option<Ai>) -> Self {
        let fake = Arc::new(Fake::default());
        let mydoc = Router::new()
            .route("/journal", get(fake_journal))
            .route("/patients", get(fake_patients))
            .route("/worktime", get(|State(f): State<Arc<Fake>>, Query(q): Query<HashMap<String, String>>| async move { f.hit("worktime"); if q.get("doc_id") != Some(&DOCTOR.to_string()) { return ok(json!([])); } ok(json!([{ "id": 1, "branch_id": 1, "day": 0, "time_from": 32400, "time_to": 64800, "doc_id": DOCTOR, "user_id": 0 }])) }))
            .route("/patientseeing", get(fake_seeing))
            .route("/countries", get(|| async { ok(json!([{ "id": 1, "code": "KZ", "prefix": "7" }])) }))
            .route("/patientsources", get(|| async { ok(json!([{ "id": 5, "name": "Инстаграм" }, { "id": 21, "name": "Мобильное приложение" }])) }))
            .route("/bookingservices", get(|State(f): State<Arc<Fake>>| async move {
                let services = if f.offline.load(std::sync::atomic::Ordering::SeqCst) { json!([]) } else { json!([{ "id": 101 }]) };
                ok(json!({ "categories": [], "services": services }))
            }))
            .route("/services", get(|| async { ok(json!([
                { "id": 101, "branch_id": 1, "cat_id": 11, "name": "Консультация", "cost": "9000", "duration": 1800, "isonline": 1, "status": 1 },
                { "id": 102, "branch_id": 1, "cat_id": 11, "name": "Без врача", "cost": "5000", "duration": 1800, "isonline": 1, "status": 1 },
            ])) }))
            .route("/servicecategories", get(|| async { ok(json!([{ "id": 11, "branch_id": 1, "name": "Терапевт" }])) }))
            .route("/users", get(|| async { ok(json!([{ "id": DOCTOR, "fullname": "Ахметова Д. Б.", "username": "akhmetova" }])) }))
            .route("/userpositions", get(|| async { ok(json!([{ "user_id": DOCTOR, "pos_id": "7" }])) }))
            .route("/positions", get(|| async { ok(json!([{ "id": 7, "name": "Терапевт" }])) }))
            .route("/branches", get(|| async { ok(json!([{ "id": 1, "name": "Центр" }])) }))
            .route("/compilereviews", get(|Query(q): Query<HashMap<String, String>>| async move {
                if q.get("branch_id").map(String::as_str) != Some("1") { return ok(json!([])); }
                ok(json!([{ "id": DOCTOR, "fullname": "Ахметова Д. Б.", "photo": "assets/img/masters/a.jpg", "reviews_count": 3, "position": "Врач-терапевт" }]))
            }))
            .route("/appointments", post(fake_post_appointment))
            .route("/appointments/{id}", delete(fake_delete_appointment))
            .with_state(Arc::clone(&fake));
        let mydoc_url = spawn(mydoc).await;

        let clinic = Clinic {
            id: "clinic-1".into(),
            name: "Test".into(),
        };
        let client = MyDocClient::with_interval(&mydoc_url, "test-token", Duration::ZERO).unwrap();
        let store = Store::in_memory().unwrap();
        let hash = auth::hash_password("doctor-pass");
        store
            .insert_user(NewUser {
                clinic: "clinic-1",
                role: Role::Doctor,
                login: "akhmetova",
                person_id: DOCTOR,
                name: "Ахметова Д. Б.",
                branch_id: None,
                password_hash: &hash,
            })
            .unwrap();
        let hash = auth::hash_password("patient-pass");
        store
            .insert_user(NewUser {
                clinic: "clinic-1",
                role: Role::Patient,
                login: "77011112233",
                person_id: MY_PATIENT,
                name: "Сейткали Айгерим",
                branch_id: Some(1),
                password_hash: &hash,
            })
            .unwrap();
        let mut state = AppState::new(Clinics::from_clients(vec![(clinic, client)]), store, None);
        state.showcase = Arc::new(showcase);
        state.ai = ai.map(Arc::new);
        let base = spawn(app(state, &[])).await;
        Self {
            base,
            fake,
            http: reqwest::Client::new(),
        }
    }

    async fn login(&self, role: &str, login: &str, password: &str) -> (u16, Value) {
        let response = self
            .http
            .post(format!("{}/api/auth/login", self.base))
            .json(&json!({ "clinic": "clinic-1", "role": role, "login": login, "password": password }))
            .send()
            .await
            .unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    async fn token(&self, role: &str, login: &str, password: &str) -> String {
        let (status, body) = self.login(role, login, password).await;
        assert_eq!(status, 200, "{body}");
        body["token"].as_str().unwrap().to_owned()
    }

    async fn get(&self, token: &str, path: &str) -> (u16, Value) {
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        (response.status().as_u16(), response.json().await.unwrap_or(Value::Null))
    }
}

#[tokio::test]
async fn doctor_login_schedule_and_role_isolation() {
    let h = Harness::new().await;
    assert_eq!(
        h.login("doctor", "akhmetova", "wrong").await,
        (401, json!({ "error": "invalid_credentials", "details": null }))
    );
    assert_eq!(h.login("doctor", "nobody", "x").await.0, 401);
    let token = h.token("doctor", "AKHMETOVA", "doctor-pass").await;

    let (status, body) = h.get(&token, "/api/doctor/schedule?day=2026-12-10").await;
    assert_eq!(status, 200);
    assert_eq!(body["records"][0]["patient_id"], json!(MY_PATIENT));
    assert_eq!(body["worktime"][0]["doc_id"], json!(DOCTOR));

    h.get(&token, "/api/doctor/schedule?day=2026-12-10").await;
    assert_eq!(
        h.fake.count("journal"),
        1,
        "second schedule request must come from cache"
    );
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
    assert_eq!(patient["iin"], json!("92••••••••21"));
    assert_eq!(patient.get("passport"), None);
    assert_eq!(
        h.get(&token, &format!("/api/doctor/patients/{OTHER_PATIENT}")).await.0,
        403
    );
    assert_eq!(
        h.get(&token, &format!("/api/doctor/patients/{OTHER_PATIENT}/visits"))
            .await
            .0,
        403
    );
}

#[tokio::test]
async fn patient_books_and_cancels_only_own_records() {
    let h = Harness::new().await;
    let token = h.token("patient", "+7 701 111-22-33", "patient-pass").await;

    let (status, visits) = h.get(&token, "/api/me/visits").await;
    assert_eq!(status, 200);
    assert!(
        visits
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["patient_id"] == json!(MY_PATIENT))
    );

    let booked = h.http.post(format!("{}/api/me/appointments", h.base)).bearer_auth(&token)
        .json(&json!({ "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": "2026-12-12", "time_from": "10:00" })).send().await.unwrap();
    assert_eq!(booked.status().as_u16(), 200);
    let body = h.fake.last_body.lock().unwrap().clone().unwrap();
    assert_eq!(body["cl_id"], json!(MY_PATIENT));
    assert_eq!(body["source"], json!(21));
    assert_eq!(body["country_id"], json!(1));

    let other = h
        .http
        .delete(format!("{}/api/me/appointments/702", h.base))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap();
    assert_eq!(other.status().as_u16(), 404);
    assert_eq!(h.fake.count("delete_appointments"), 0);

    let own = h
        .http
        .delete(format!("{}/api/me/appointments/701", h.base))
        .bearer_auth(&token)
        .send()
        .await
        .unwrap();
    assert_eq!(own.status().as_u16(), 200);
    assert!(
        h.fake
            .last_query
            .lock()
            .unwrap()
            .clone()
            .unwrap()
            .contains_key("comment")
    );
}

#[tokio::test]
async fn first_booking_creates_account_and_blocks_takeover() {
    let h = Harness::new().await;
    let register = |phone: &str, iin: &str, dob: &str| {
        h.http.post(format!("{}/api/auth/register", h.base)).json(&json!({
            "clinic": "clinic-1", "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": "2026-12-12", "time_from": "11:00",
            "fio": "  Новый   Пациент ", "dob": dob, "sex": 1, "phone": phone, "iin": iin,
        })).send()
    };

    let response = register("+7 705 000 11 22", "900515300994", "1990-05-15")
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let body: Value = response.json().await.unwrap();
    let password = body["password"].as_str().unwrap().to_owned();
    assert_eq!(body["user"]["name"], json!("Новый Пациент"));
    let sent = h.fake.last_body.lock().unwrap().clone().unwrap();
    assert_eq!(sent["cl_need_update"], json!(0));
    assert_eq!(sent["cl_dob"], json!("15.05.1990"));
    assert!(sent.get("cl_id").is_none());
    assert_eq!(h.login("patient", "77050001122", &password).await.0, 200);

    assert_eq!(
        register("+7 705 000 11 22", "900515300994", "1990-05-15")
            .await
            .unwrap()
            .status()
            .as_u16(),
        409
    );

    for (iin, error) in [("900515300995", "invalid_iin"), ("850930300459", "invalid_dob")] {
        let rejected = register("+7 705 000 11 33", iin, "1990-05-15").await.unwrap();
        assert_eq!(rejected.status().as_u16(), 400);
        assert_eq!(rejected.json::<Value>().await.unwrap()["error"], json!(error));
    }

    for phone in ["+7 707 999 88 77", "+7 702 444 55 66"] {
        let sent = h.fake.count("post_appointments");
        let takeover = register(phone, "850930300459", "1985-09-30").await.unwrap();
        assert_eq!(takeover.status().as_u16(), 409);
        assert_eq!(takeover.json::<Value>().await.unwrap()["error"], json!("patient_known"));
        assert_eq!(h.fake.count("post_appointments"), sent);
    }

    let matched = register("+7 705 999 00 00", "900515300880", "1990-05-15")
        .await
        .unwrap();
    assert_eq!(matched.json::<Value>().await.unwrap()["error"], json!("patient_known"));
    assert_eq!(h.fake.count("delete_appointments"), 1);
}

#[tokio::test]
async fn empty_online_booking_falls_back_to_requests() {
    let h = Harness::new().await;
    h.fake.offline.store(true, std::sync::atomic::Ordering::SeqCst);
    let public = "/api/public/clinic-1/booking";
    let (_, catalog) = h.get("", &format!("{public}/services?branch_id=1")).await;
    assert_eq!(catalog["mode"], json!("request"));
    assert_eq!(catalog["services"].as_array().unwrap().len(), 1);
    let (_, staff) = h.get("", &format!("{public}/staff?branch_id=1&service_ids=101")).await;
    assert_eq!(
        (&staff[0]["id"], &staff[0]["position"]),
        (&json!(DOCTOR), &json!("Врач-терапевт"))
    );

    let slots_url = format!("{public}/slots?branch_id=1&service_ids=101&staff_id={DOCTOR}");
    let (_, slots) = h.get("", &slots_url).await;
    let (day, time) = (
        slots["date"].as_str().unwrap().to_owned(),
        slots["slots"][0]["from_time"].as_str().unwrap().to_owned(),
    );
    let send = |path: &str, token: &str, extra: Value| {
        let mut body =
            json!({ "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": day, "time_from": time });
        body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        h.http
            .post(format!("{}{path}", h.base))
            .bearer_auth(token)
            .json(&body)
            .send()
    };

    let guest = json!({ "clinic": "clinic-1", "fio": "Новый Пациент", "dob": "1990-05-15", "sex": 1, "phone": "+7 705 000 11 22", "iin": "900515300994" });
    let account: Value = send("/api/auth/register", "", guest)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(account["appointment"]["request"], json!(true));
    let patient = account["token"].as_str().unwrap().to_owned();
    let patient_id = account["user"]["personId"].as_u64().unwrap();
    let request_id = account["appointment"]["id"].as_u64().unwrap();

    let before = h.fake.count("journal");
    let (_, visits) = h.get(&patient, "/api/me/visits").await;
    assert_eq!(visits.as_array().unwrap().len(), 1);
    assert_eq!(h.get(&patient, "/api/me/seeings").await, (200, json!([])));
    assert_eq!(
        (h.fake.count("journal"), h.fake.count("seeing")),
        (before, 0),
        "local patient id must never reach MyDoc"
    );

    let other = h.token("patient", "77011112233", "patient-pass").await;
    assert_eq!(
        send("/api/me/appointments", &other, json!({}))
            .await
            .unwrap()
            .status()
            .as_u16(),
        409
    );

    let doctor = h.token("doctor", "akhmetova", "doctor-pass").await;
    let (_, schedule) = h.get(&doctor, &format!("/api/doctor/schedule?day={day}")).await;
    assert!(
        schedule["records"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == json!(request_id))
    );
    let (_, card) = h.get(&doctor, &format!("/api/doctor/patients/{patient_id}")).await;
    assert_eq!(card["fio"], json!("Новый Пациент"));
    assert_eq!(
        h.get(&doctor, &format!("/api/doctor/patients/{}", patient_id + 1))
            .await
            .0,
        403
    );

    let cancel = |token: &str| {
        h.http
            .delete(format!("{}/api/me/appointments/{request_id}", h.base))
            .bearer_auth(token)
            .send()
    };
    assert_eq!(cancel(&other).await.unwrap().status().as_u16(), 404);
    assert_eq!(cancel(&patient).await.unwrap().status().as_u16(), 200);
    assert_eq!(h.get("", &slots_url).await.1["slots"][0]["from_time"], json!(time));
    assert_eq!(
        (h.fake.count("post_appointments"), h.fake.count("delete_appointments")),
        (0, 0)
    );
}

#[tokio::test]
async fn seeings_follow_cursor_to_the_last_page() {
    let h = Harness::new().await;
    let token = h.token("patient", "77011112233", "patient-pass").await;
    assert_eq!(
        h.get(&token, "/api/me/seeings").await,
        (200, json!([{ "id": 1, "status": 1 }, { "id": 2, "status": 1 }]))
    );
    assert_eq!(h.fake.count("seeing"), 2);
}

#[tokio::test]
async fn showcase_accounts_sign_in_without_password_and_see_code_on_screen() {
    let plain = Harness::new().await;
    let (status, list) = plain.get("", "/api/auth/showcase").await;
    assert_eq!((status, list), (200, json!([])));
    let response = plain
        .http
        .post(format!("{}/api/auth/showcase", plain.base))
        .json(&json!({ "role": "patient" }))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 401);

    let h = Harness::with_showcase(vec![("clinic-1".into(), Role::Patient, "77011112233".into())]).await;
    let (_, list) = h.get("", "/api/auth/showcase").await;
    assert_eq!(
        list,
        json!([{ "role": "patient", "clinic": "clinic-1", "name": "Сейткали Айгерим" }])
    );
    let session: Value = h
        .http
        .post(format!("{}/api/auth/showcase", h.base))
        .json(&json!({ "role": "patient" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(session["user"]["personId"], json!(MY_PATIENT));
    let response = h
        .http
        .post(format!("{}/api/auth/showcase", h.base))
        .json(&json!({ "role": "doctor" }))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 401);

    let code = |role: &str, login: &str| {
        h.http
            .post(format!("{}/api/auth/code", h.base))
            .json(&json!({ "clinic": "clinic-1", "role": role, "login": login }))
            .send()
    };
    let answer: Value = code("patient", "+7 701 111 22 33").await.unwrap().json().await.unwrap();
    assert!(answer["demo_code"].as_str().is_some_and(|c| c.len() == 6), "{answer}");
    let other = code("doctor", "akhmetova").await.unwrap();
    assert_eq!(other.status().as_u16(), 409);
}

#[tokio::test]
async fn brute_force_is_throttled() {
    let h = Harness::new().await;
    for _ in 0..5 {
        assert_eq!(h.login("doctor", "akhmetova", "wrong").await.0, 401);
    }
    assert_eq!(h.login("doctor", "akhmetova", "doctor-pass").await.0, 429);
}

#[tokio::test]
async fn doctor_saves_protocol_and_only_author_edits_it() {
    let h = Harness::new().await;
    let doctor = h.token("doctor", "akhmetova", "doctor-pass").await;
    let patient = h.token("patient", "77011112233", "patient-pass").await;
    let post = |token: &str, path: String, text: &str| {
        h.http
            .post(format!("{}{path}", h.base))
            .bearer_auth(token)
            .json(&json!({ "sections": [{ "name": "Жалобы", "text": text }, { "name": "Пусто", "text": " " }] }))
            .send()
    };
    let create = format!("/api/doctor/patients/{MY_PATIENT}/protocols");
    assert_eq!(
        post(&patient, create.clone(), "x").await.unwrap().status().as_u16(),
        403
    );
    assert_eq!(
        post(&doctor, format!("/api/doctor/patients/{OTHER_PATIENT}/protocols"), "x")
            .await
            .unwrap()
            .status()
            .as_u16(),
        403
    );
    assert_eq!(
        post(&doctor, create.clone(), "  ").await.unwrap().status().as_u16(),
        400
    );
    let saved: Value = post(&doctor, create, "Кашель").await.unwrap().json().await.unwrap();
    assert_eq!(saved["details"].as_array().unwrap().len(), 1);
    let edit = format!("/api/doctor/protocols/{}", saved["id"]);
    assert_eq!(post(&patient, edit.clone(), "x").await.unwrap().status().as_u16(), 403);
    assert_eq!(
        post(&doctor, edit, "Кашель и насморк").await.unwrap().status().as_u16(),
        200
    );
    let (_, seeings) = h.get(&patient, "/api/me/seeings").await;
    let mine: Vec<&Value> = seeings
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["local"] == json!(true))
        .collect();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0]["details"][0]["data"], json!("Кашель и насморк"));
    h.get(&doctor, &format!("/api/doctor/patients/{MY_PATIENT}")).await;
    h.get(&doctor, &format!("/api/doctor/patients/{MY_PATIENT}")).await;
    let (status, access) = h.get(&patient, "/api/me/access").await;
    assert_eq!(status, 200);
    let actions: Vec<&str> = access
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["action"].as_str().unwrap())
        .collect();
    assert_eq!(actions, ["card", "protocol"]);
    assert_eq!(h.get(&doctor, "/api/me/access").await.0, 403);
}

#[tokio::test]
async fn demo_clinic_books_persists_and_stays_separate() {
    use mydoc_gateway::demo;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("demo.json");
    let start = || async {
        let store = Store::in_memory().unwrap();
        demo::seed_users(&store, &demo::DARIA).unwrap();
        let (clinic, client) = demo::start(&demo::DARIA, "Тест", file.clone()).await.unwrap();
        spawn(app(
            AppState::new(Clinics::from_clients(vec![(clinic, client)]), store, None),
            &[],
        ))
        .await
    };
    let http = reqwest::Client::new();
    let base = start().await;
    let get = async |base: &str, token: &str, path: &str| {
        http.get(format!("{base}{path}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    let login = async |base: &str, role: &str, login: &str| {
        let body: Value = http
            .post(format!("{base}/api/auth/login"))
            .json(&json!({ "clinic": "demo", "role": role, "login": login, "password": demo::PASSWORD }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        body["token"].as_str().unwrap().to_owned()
    };
    let slots = get(
        &base,
        "",
        "/api/public/demo/booking/slots?branch_id=1&service_ids=1001&staff_id=2001",
    )
    .await;
    let (day, time) = (slots["date"].clone(), slots["slots"][0]["from_time"].clone());
    let register = |phone: &str, iin: &str| {
        http.post(format!("{base}/api/auth/register")).json(&json!({
        "clinic": "demo", "branch_id": 1, "master_id": 2001, "service_ids": "1001", "day": day, "time_from": time,
        "fio": "Новый Пациент", "dob": "1990-05-15", "sex": 1, "phone": phone, "iin": iin,
    })).send()
    };
    let created = register("77050001122", "900515300994").await.unwrap();
    assert_eq!(created.status().as_u16(), 200);
    let created: Value = created.json().await.unwrap();
    assert_eq!(created["appointment"].get("request"), None);
    assert_eq!(
        register("77050001133", "900515300880").await.unwrap().status().as_u16(),
        422
    );

    let doctor = login(&base, "doctor", "isaeva").await;
    let path = format!("/api/doctor/schedule?day={}", day.as_str().unwrap());
    let seen = |schedule: &Value| {
        schedule["records"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == created["appointment"]["id"])
    };
    assert!(seen(&get(&base, &doctor, &path).await));
    let card = get(
        &base,
        &doctor,
        &format!("/api/doctor/patients/{}", created["user"]["personId"]),
    )
    .await;
    assert_eq!(card["fio"], json!("Новый Пациент"));

    let restarted = start().await;
    let doctor = login(&restarted, "doctor", "isaeva").await;
    assert!(seen(&get(&restarted, &doctor, &path).await));
    let other = login(&restarted, "doctor", "li").await;
    assert!(!seen(&get(&restarted, &other, &path).await));
}

#[tokio::test]
async fn patient_confirms_visit_and_doctor_sees_it() {
    use mydoc_gateway::demo;
    let dir = tempfile::tempdir().unwrap();
    let store = Store::in_memory().unwrap();
    demo::seed_users(&store, &demo::DARIA).unwrap();
    let (clinic, client) = demo::start(&demo::DARIA, "Тест", dir.path().join("demo.json"))
        .await
        .unwrap();
    let base = spawn(app(
        AppState::new(Clinics::from_clients(vec![(clinic, client)]), store, None),
        &[],
    ))
    .await;
    let http = reqwest::Client::new();
    let login = async |role: &str, login: &str| {
        let body: Value = http
            .post(format!("{base}/api/auth/login"))
            .json(&json!({ "clinic": "demo", "role": role, "login": login, "password": demo::PASSWORD }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        body["token"].as_str().unwrap().to_owned()
    };
    let get = async |token: &str, path: &str| {
        http.get(format!("{base}{path}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    let confirm = async |token: &str, id: u64| {
        http.post(format!("{base}/api/me/appointments/{id}/confirm"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    };
    let patient = login("patient", "77010000001").await;
    let doctor = login("doctor", "isaeva").await;

    let visits = get(&patient, "/api/me/visits").await;
    let visit = visits
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == json!(4001))
        .unwrap()
        .clone();
    let path = format!(
        "/api/doctor/schedule?day={}",
        mydoc_gateway::requests::iso_day(visit["day"].as_i64().unwrap())
    );
    let seen = |schedule: &Value| {
        schedule["records"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == json!(4001))
            .unwrap()["confirmed"]
            .clone()
    };
    assert_eq!(seen(&get(&doctor, &path).await), Value::Null);

    assert_eq!(confirm(&patient, 4001).await, 200);
    assert_eq!(seen(&get(&doctor, &path).await), json!(true));
    assert_eq!(confirm(&patient, 4002).await, 409);
    assert_eq!(confirm(&patient, 4005).await, 404);
    assert_eq!(confirm(&doctor, 4001).await, 403);
}

#[tokio::test]
async fn doctor_issues_password_only_to_own_patient() {
    let h = Harness::new().await;
    let patient = h.token("patient", "77011112233", "patient-pass").await;
    let doctor = h.token("doctor", "akhmetova", "doctor-pass").await;
    let issue = async |token: &str, id: u64| {
        let response = h
            .http
            .post(format!("{}/api/doctor/patients/{id}/password", h.base))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        (response.status().as_u16(), response.json::<Value>().await.unwrap())
    };
    assert_eq!(issue(&doctor, OTHER_PATIENT).await.0, 403);
    assert_eq!(issue(&patient, MY_PATIENT).await.0, 403);

    let (status, issued) = issue(&doctor, MY_PATIENT).await;
    assert_eq!((status, &issued["login"]), (200, &json!("77011112233")));
    assert_eq!(h.get(&patient, "/api/auth/me").await.0, 401);
    assert_eq!(h.login("patient", "77011112233", "patient-pass").await.0, 401);
    assert_eq!(
        h.login("patient", "77011112233", issued["password"].as_str().unwrap())
            .await
            .0,
        200
    );
}

#[tokio::test]
async fn registration_attempts_are_limited() {
    let h = Harness::new().await;
    let attempt = async || {
        let response = h
            .http
            .post(format!("{}/api/auth/register", h.base))
            .json(&json!({
                "clinic": "clinic-1", "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": "2026-12-12",
                "time_from": "11:00", "fio": "Новый Пациент", "dob": "1985-09-30", "sex": 1, "phone": "+7 707 999 88 77",
                "iin": "850930300459",
            }))
            .send()
            .await
            .unwrap();
        response.status().as_u16()
    };
    for _ in 0..10 {
        assert_eq!(attempt().await, 409);
    }
    assert_eq!(attempt().await, 429);
}

#[tokio::test]
async fn patient_card_reads_the_journal_once() {
    let h = Harness::new().await;
    let doctor = h.token("doctor", "akhmetova", "doctor-pass").await;
    for path in ["", "/visits", "/seeings"] {
        let (status, _) = h
            .get(&doctor, &format!("/api/doctor/patients/{MY_PATIENT}{path}"))
            .await;
        assert_eq!(status, 200);
    }
    assert_eq!(h.fake.count("journal"), 1);
}

#[tokio::test]
async fn freed_time_is_offered_to_the_waiting_patient() {
    let h = Harness::new().await;
    h.fake.offline.store(true, std::sync::atomic::Ordering::SeqCst);
    let slots_url = format!("/api/public/clinic-1/booking/slots?branch_id=1&service_ids=101&staff_id={DOCTOR}");
    let (_, slots) = h.get("", &slots_url).await;
    let day = slots["date"].as_str().unwrap().to_owned();
    let time = |i: usize| slots["slots"][i]["from_time"].as_str().unwrap().to_owned();
    let send = async |method: reqwest::Method, path: &str, token: &str, body: Value| {
        let request = h.http.request(method, format!("{}{path}", h.base)).bearer_auth(token);
        let response = request.json(&body).send().await.unwrap();
        (response.status().as_u16(), response.json::<Value>().await.unwrap())
    };
    use reqwest::Method;
    let visit = |from: String| json!({ "branch_id": 1, "master_id": DOCTOR, "service_ids": "101", "day": day, "time_from": from });

    let first = h.token("patient", "77011112233", "patient-pass").await;
    let (status, early) = send(Method::POST, "/api/me/appointments", &first, visit(time(0))).await;
    assert_eq!(status, 200);

    let mut guest = visit(time(2));
    let person = json!({ "clinic": "clinic-1", "fio": "Новый Пациент", "dob": "1990-05-15", "sex": 1, "phone": "+7 705 000 11 22", "iin": "900515300994" });
    guest
        .as_object_mut()
        .unwrap()
        .extend(person.as_object().unwrap().clone());
    let (_, account) = send(Method::POST, "/api/auth/register", "", guest).await;
    let second = account["token"].as_str().unwrap().to_owned();
    let late = account["appointment"]["id"].as_u64().unwrap();

    let wait = format!("/api/me/appointments/{late}/wait");
    assert_eq!(send(Method::POST, &wait, &first, json!({})).await.0, 404);
    assert_eq!(send(Method::POST, &wait, &second, json!({})).await.0, 200);
    assert_eq!(h.get(&second, "/api/me/offers").await, (200, json!([])));

    let cancel = format!("/api/me/appointments/{}", early["id"]);
    assert_eq!(send(Method::DELETE, &cancel, &first, json!({})).await.0, 200);
    assert_eq!(h.get(&first, "/api/me/offers").await, (200, json!([])));
    let (_, offers) = h.get(&second, "/api/me/offers").await;
    assert_eq!(offers[0]["record_id"], json!(late));

    let accept = format!("/api/me/offers/{}/accept", offers[0]["id"]);
    let body = json!({ "record_id": late });
    assert_eq!(send(Method::POST, &accept, &first, body.clone()).await.0, 404);
    let (status, moved) = send(Method::POST, &accept, &second, body.clone()).await;
    assert_eq!((status, &moved["time_from"]), (200, &json!(time(0))));
    assert_eq!(send(Method::POST, &accept, &second, body).await.0, 409);

    let (_, visits) = h.get(&second, "/api/me/visits").await;
    let active: Vec<&Value> = visits
        .as_array()
        .unwrap()
        .iter()
        .filter(|v| v["rec_status"] == json!(1))
        .collect();
    assert_eq!((active.len(), &active[0]["id"]), (1, &moved["id"]));
    let path = format!("/api/me/appointments/{}/move", moved["id"]);
    let target = json!({ "day": day, "time_from": time(4) });
    assert_eq!(send(Method::POST, &path, &first, target.clone()).await.0, 404);
    assert_eq!(send(Method::POST, &path, &second, target).await.0, 200);
    let (_, free) = h.get("", &slots_url).await;
    let is_free = |from: String| {
        free["slots"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["from_time"] == json!(from))
    };
    assert!(is_free(time(0)) && !is_free(time(4)));
    assert!(
        free["slots"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["from_time"] == json!(time(2)))
    );
}

#[tokio::test]
async fn patient_moves_own_visit_in_the_clinic_system() {
    use mydoc_gateway::{demo, requests};
    let dir = tempfile::tempdir().unwrap();
    let store = Store::in_memory().unwrap();
    demo::seed_users(&store, &demo::DARIA).unwrap();
    let (clinic, client) = demo::start(&demo::DARIA, "Тест", dir.path().join("demo.json"))
        .await
        .unwrap();
    let clinics = Clinics::from_clients(vec![(clinic, client)]);
    let base = spawn(app(AppState::new(clinics, store, None), &[])).await;
    let http = reqwest::Client::new();
    let send = async |method: reqwest::Method, path: &str, token: &str, body: Value| {
        let request = http.request(method, format!("{base}{path}")).bearer_auth(token);
        let response = request.json(&body).send().await.unwrap();
        (response.status().as_u16(), response.json::<Value>().await.unwrap())
    };
    use reqwest::Method;
    let login = json!({ "clinic": "demo", "role": "patient", "login": "77010000001", "password": demo::PASSWORD });
    let (_, account) = send(Method::POST, "/api/auth/login", "", login).await;
    let token = account["token"].as_str().unwrap();
    let find = async |id: &Value| {
        let (_, visits) = send(Method::GET, "/api/me/visits", token, json!(null)).await;
        let visits = visits.as_array().unwrap().clone();
        visits.into_iter().find(|v| &v["id"] == id).unwrap()
    };
    let slots = async |date: &str| {
        let path = format!("/api/public/demo/booking/slots?branch_id=1&service_ids=1001&staff_id=2001&date={date}");
        send(Method::GET, &path, "", json!(null)).await.1
    };
    let first = slots("").await;
    let days = first["available_dates"].as_array().unwrap();
    let (day, other) = (
        days[days.len() - 2].as_str().unwrap(),
        days[days.len() - 1].as_str().unwrap(),
    );
    let visit = json!({ "branch_id": 1, "master_id": 2001, "service_ids": "1001", "day": day, "time_from": "10:00" });
    let (status, booked) = send(Method::POST, "/api/me/appointments", token, visit).await;
    assert_eq!(status, 200, "{booked}");
    let path = format!("/api/me/appointments/{}/move", booked["id"]);
    let to = |day: &str, time: &str| json!({ "day": day, "time_from": time });

    assert_eq!(send(Method::POST, &path, "", to(other, "11:00")).await.0, 401);
    assert_eq!(send(Method::POST, &path, token, to(day, "10:00")).await.0, 400);
    assert_eq!(send(Method::POST, &path, token, to("2020-01-01", "10:00")).await.0, 400);
    assert_eq!(send(Method::POST, &path, token, to(day, "03:00")).await.0, 422);
    let stranger = "/api/me/appointments/4004/move";
    assert_eq!(send(Method::POST, stranger, token, to(other, "11:00")).await.0, 404);

    let (status, moved) = send(Method::POST, &path, token, to(other, "11:00")).await;
    assert_eq!((status, &moved["id"]), (200, &booked["id"]), "{moved}");
    let record = find(&booked["id"]).await;
    assert_eq!(record["day"], json!(requests::almaty_midnight(other)));
    assert_eq!(record["timefrom"], json!(11 * 3600));
    let has = |slots: &Value, time: &str| {
        slots["slots"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["from_time"] == json!(time))
    };
    assert!(has(&slots(day).await, "10:00") && !has(&slots(other).await, "11:00"));
    let again = json!({ "branch_id": 1, "master_id": 2001, "service_ids": "1001", "day": day, "time_from": "10:00" });
    assert_eq!(send(Method::POST, "/api/me/appointments", token, again).await.0, 200);

    let cancel = format!("/api/me/appointments/{}", booked["id"]);
    assert_eq!(send(Method::DELETE, &cancel, token, json!(null)).await.0, 200);
    assert_eq!(send(Method::POST, &path, token, to(day, "12:00")).await.0, 409);

    let login = json!({ "clinic": "demo", "role": "doctor", "login": "isaeva", "password": demo::PASSWORD });
    let (_, account) = send(Method::POST, "/api/auth/login", "", login).await;
    let doctor = account["token"].as_str().unwrap();
    for (who, named) in [(doctor, true), (token, false)] {
        let (status, feed) = send(Method::GET, "/api/notifications", who, json!(null)).await;
        assert_eq!(status, 200, "{feed}");
        let own: Vec<&Value> = feed
            .as_array()
            .unwrap()
            .iter()
            .filter(|n| n["patient_id"] == json!(3001))
            .collect();
        let kinds: Vec<&str> = own.iter().filter_map(|n| n["kind"].as_str()).collect();
        assert_eq!(kinds, ["cancelled", "created", "moved", "created"]);
        assert_eq!(own[0]["timefrom"], json!(11 * 3600));
        assert_eq!(own[0]["fio"].is_string(), named);
    }
    assert_eq!(send(Method::GET, "/api/notifications", "", json!(null)).await.0, 401);
    let (_, patients) = send(Method::GET, "/api/doctor/patients", doctor, json!(null)).await;
    let ids: Vec<u64> = patients
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| p["id"].as_u64())
        .collect();
    assert!(ids.contains(&3001) && patients[0]["fio"].is_string());
    assert_eq!(
        send(Method::GET, "/api/doctor/patients", token, json!(null)).await.0,
        403
    );
    for id in ids {
        let path = format!("/api/doctor/patients/{id}");
        assert_eq!(send(Method::GET, &path, doctor, json!(null)).await.0, 200);
    }
}

#[tokio::test]
async fn linked_doctor_is_not_booked_in_two_clinics_at_once() {
    use mydoc_gateway::{
        demo,
        requests::{DAY, is_sunday, iso_day, today},
    };
    let dir = tempfile::tempdir().unwrap();
    let store = Store::in_memory().unwrap();
    let mut clinics = Vec::new();
    for (profile, file) in [(&demo::DARIA, "a.json"), (&demo::SUNKAR, "b.json")] {
        demo::seed_users(&store, profile).unwrap();
        clinics.push(demo::start(profile, profile.id, dir.path().join(file)).await.unwrap());
    }
    let base = spawn(app(AppState::new(Clinics::from_clients(clinics), store, None), &[])).await;
    let http = reqwest::Client::new();
    let login = async |clinic: &str, role: &str, login: &str| {
        let body: Value = http
            .post(format!("{base}/api/auth/login"))
            .json(&json!({ "clinic": clinic, "role": role, "login": login, "password": demo::PASSWORD }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        body["token"].as_str().unwrap().to_owned()
    };
    let slots = async |clinic: &str, day: &str| -> Vec<String> {
        let body: Value = http
            .get(format!(
                "{base}/api/public/{clinic}/booking/slots?branch_id=2&service_ids=1005&staff_id=2002&date={day}"
            ))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        body["slots"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["from_time"].as_str().unwrap().to_owned())
            .collect()
    };
    let book = async |token: &str, day: &str, time: &str| {
        http.post(format!("{base}/api/me/appointments"))
            .bearer_auth(token)
            .json(&json!({ "branch_id": 2, "master_id": 2002, "service_ids": "1005", "day": day, "time_from": time }))
            .send()
            .await
            .unwrap()
    };
    let working = |day: i64| if is_sunday(day) { day + DAY } else { day };
    let later = iso_day(working(today() + 4 * DAY));
    let patient = login("demo", "patient", "77010000001").await;

    assert!(slots("demo-2", &later).await.contains(&"10:30".to_owned()));
    assert_eq!(book(&patient, &later, "10:00").await.status(), 200);
    let sunkar = slots("demo-2", &later).await;
    assert!(!sunkar.contains(&"10:00".to_owned()) && !sunkar.contains(&"10:30".to_owned()));
    assert!(sunkar.contains(&"11:00".to_owned()));

    let tomorrow = iso_day(working(today() + DAY));
    assert!(!slots("demo", &tomorrow).await.contains(&"16:00".to_owned()));
    let clash = book(&patient, &tomorrow, "16:00").await;
    assert_eq!(clash.status(), 409);
    assert_eq!(clash.json::<Value>().await.unwrap()["error"], "doctor_elsewhere");

    let doctor = login("demo", "doctor", "li").await;
    let schedule: Value = http
        .get(format!("{base}/api/doctor/schedule?day={tomorrow}"))
        .bearer_auth(&doctor)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(schedule["linked"], json!(["demo-2"]));
    assert_eq!(schedule["elsewhere"][0]["clinic"], "demo-2");
    assert_eq!(schedule["elsewhere"][0]["timefrom"], 16 * 3600);
}

#[tokio::test]
async fn manager_sees_clinic_pulse_without_patient_names() {
    use mydoc_gateway::{
        demo,
        requests::{iso_day, today},
    };
    let dir = tempfile::tempdir().unwrap();
    let store = Store::in_memory().unwrap();
    let mut clinics = Vec::new();
    for (profile, file) in [(&demo::DARIA, "a.json"), (&demo::SUNKAR, "b.json")] {
        demo::seed_users(&store, profile).unwrap();
        clinics.push(demo::start(profile, profile.id, dir.path().join(file)).await.unwrap());
    }
    let base = spawn(app(AppState::new(Clinics::from_clients(clinics), store, None), &[])).await;
    let http = reqwest::Client::new();
    let login = async |role: &str, login: &str| {
        let body: Value = http
            .post(format!("{base}/api/auth/login"))
            .json(&json!({ "clinic": "demo", "role": role, "login": login, "password": demo::PASSWORD }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        body["token"].as_str().unwrap().to_owned()
    };
    let get = async |token: &str, path: &str| {
        let response = http
            .get(format!("{base}{path}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        (
            response.status().as_u16(),
            response.json::<Value>().await.unwrap_or(Value::Null),
        )
    };
    let manager = login("manager", demo::MANAGER).await;
    let doctor = login("doctor", "isaeva").await;
    let patient = login("patient", demo::PATIENT_PHONE).await;
    let day = iso_day(today());

    let (status, pulse) = get(&manager, &format!("/api/manager/pulse?day={day}")).await;
    assert_eq!(status, 200);
    assert_eq!(pulse["week"].as_array().unwrap().len(), 14);
    let doctors = pulse["doctors"].as_array().unwrap();
    let sum = |key: &str| doctors.iter().map(|d| d["tally"][key].as_u64().unwrap()).sum::<u64>();
    assert_eq!(pulse["totals"]["records"], sum("records"));
    assert_eq!(pulse["totals"]["cancelled"], sum("cancelled"));
    assert!(sum("records") >= 3);
    let isaeva = doctors.iter().find(|d| d["id"] == 2001).unwrap();
    assert!(isaeva["tally"]["records"].as_u64().unwrap() >= 2);
    assert_eq!(isaeva["name"], "Исаева Мадина Руслановна");
    let li = doctors.iter().find(|d| d["id"] == 2002).unwrap();
    assert_eq!(li["linked"], json!(["demo-2"]));
    assert!(!pulse.to_string().contains("Нурланова"));

    let (_, branch) = get(&manager, &format!("/api/manager/pulse?day={day}&branch_id=2")).await;
    let li_records = li["tally"]["records"].clone();
    assert_eq!(branch["totals"]["records"], li_records);
    assert_eq!(branch["doctors"].as_array().unwrap().len(), 1);

    assert_eq!(get(&patient, &format!("/api/manager/pulse?day={day}")).await.0, 403);
    assert_eq!(get(&doctor, "/api/manager/audit").await.0, 403);
    assert_eq!(get(&manager, &format!("/api/doctor/schedule?day={day}")).await.0, 403);

    assert_eq!(get(&doctor, "/api/doctor/patients/3001").await.0, 200);
    let (_, audit) = get(&manager, "/api/manager/audit").await;
    assert_eq!(audit[0]["actor_name"], "Исаева Мадина Руслановна");
    assert_eq!(audit[0]["patient_id"], 3001);

    http.post(format!("{base}/api/me/appointments/4001/confirm"))
        .bearer_auth(&patient)
        .send()
        .await
        .unwrap();
    let (_, stats) = get(&manager, "/api/manager/app").await;
    assert_eq!(stats["confirmed"], 1);
    assert_eq!(stats["days"], 30);
}

#[tokio::test]
async fn people_go_ahead_of_background_requests_to_mydoc() {
    let order = Arc::new(Mutex::new(Vec::<String>::new()));
    let seen = Arc::clone(&order);
    let router = Router::new().route(
        "/{name}",
        get(move |axum::extract::Path(name): axum::extract::Path<String>| {
            let seen = Arc::clone(&seen);
            async move {
                seen.lock().unwrap().push(name);
                ok(json!([]))
            }
        }),
    );
    let url = spawn(router).await;
    let client = Arc::new(MyDocClient::with_interval(&url, "t", Duration::from_millis(150)).unwrap());
    client.get("first", &Default::default()).await.unwrap();
    let mut tasks = Vec::new();
    for name in ["warm-a", "warm-b"] {
        let client = Arc::clone(&client);
        tasks.push(tokio::spawn(mydoc_gateway::mydoc::in_background(async move {
            client.get(name, &Default::default()).await.unwrap();
        })));
    }
    tokio::time::sleep(Duration::from_millis(20)).await;
    for name in ["person-a", "person-b"] {
        let client = Arc::clone(&client);
        tasks.push(tokio::spawn(async move {
            client.get(name, &Default::default()).await.unwrap();
        }));
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    for task in tasks {
        task.await.unwrap();
    }
    assert_eq!(
        *order.lock().unwrap(),
        ["first", "warm-a", "person-a", "person-b", "warm-b"]
    );
}

#[tokio::test]
async fn staff_directory_shows_position_but_not_review_counts() {
    let h = Harness::new().await;
    let token = h.token("patient", "+7 701 111-22-33", "patient-pass").await;
    let (status, staff) = h.get(&token, "/api/dir/staff").await;
    assert_eq!(status, 200);
    assert_eq!(
        staff,
        json!([{ "id": DOCTOR, "fullname": "Ахметова Д. Б.", "position": "Врач-терапевт", "photo": null }])
    );
}

async fn fake_ai() -> (String, Arc<Mutex<Vec<Value>>>) {
    let seen: Arc<Mutex<Vec<Value>>> = Arc::default();
    let router = Router::new()
        .route(
            "/chat/completions",
            post(
                |State(seen): State<Arc<Mutex<Vec<Value>>>>, Json(body): Json<Value>| async move {
                    let system = body["messages"][0]["content"].as_str().unwrap_or_default().to_owned();
                    seen.lock().unwrap().push(body);
                    let content = if system.contains("медицинский секретарь") {
                        json!({
                            "fields": { "жалобы": "Кашель 3 дня.", "Диагноз": "ОРВИ.", "Чужое": "x" },
                            "icd": [{ "code": "J06.9", "name": "ОРВИ" }, { "code": "DROP TABLE", "name": "x" }]
                        })
                        .to_string()
                    } else {
                        "Консультация терапевта стоит 9000 тг, записаться можно во вкладке «Записаться».".to_owned()
                    };
                    Json(json!({
                        "choices": [{ "message": { "role": "assistant", "content": content } }],
                        "usage": { "prompt_tokens": 100, "completion_tokens": 20 }
                    }))
                },
            ),
        )
        .with_state(Arc::clone(&seen));
    (spawn(router).await, seen)
}

#[tokio::test]
async fn ai_fills_protocol_only_for_doctors_and_only_known_fields() {
    let off = Harness::new().await;
    let doctor = off.token("doctor", "akhmetova", "doctor-pass").await;
    let ask = |h: &Harness, token: &str| {
        h.http
            .post(format!("{}/api/ai/protocol", h.base))
            .bearer_auth(token)
            .json(&json!({ "text": "жалобы кашель три дня диагноз орви", "fields": ["Жалобы", "Диагноз"] }))
            .send()
    };
    let response = ask(&off, &doctor).await.unwrap();
    assert_eq!(response.status().as_u16(), 503);

    let (url, seen) = fake_ai().await;
    let h = Harness::with(Vec::new(), Some(Ai::new(&url, "key", "test-model"))).await;
    let doctor = h.token("doctor", "akhmetova", "doctor-pass").await;
    let patient = h.token("patient", "77011112233", "patient-pass").await;
    assert_eq!(ask(&h, &patient).await.unwrap().status().as_u16(), 403);
    let body: Value = ask(&h, &doctor).await.unwrap().json().await.unwrap();
    assert_eq!(body["fields"], json!({ "Жалобы": "Кашель 3 дня.", "Диагноз": "ОРВИ." }));
    assert_eq!(body["icd"], json!([{ "code": "J06.9", "name": "ОРВИ" }]));
    assert_eq!(seen.lock().unwrap()[0]["model"], json!("test-model"));
}

#[tokio::test]
async fn desk_assistant_answers_from_clinic_data_without_personal_data() {
    let (url, seen) = fake_ai().await;
    let h = Harness::with(Vec::new(), Some(Ai::new(&url, "key", "test-model"))).await;
    let patient = h.token("patient", "77011112233", "patient-pass").await;
    let sent = h
        .http
        .post(format!("{}/api/me/chats/0", h.base))
        .bearer_auth(&patient)
        .json(&json!({ "text": "Сколько стоит консультация? Мой номер +7 701 111 22 33" }))
        .send()
        .await
        .unwrap();
    assert_eq!(sent.status().as_u16(), 200);
    let mut answer = Value::Null;
    for _ in 0..40 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        let (_, thread) = h.get(&patient, "/api/me/chats/0").await;
        if let Some(reply) = thread.as_array().unwrap().iter().find(|m| m["author"] == "staff") {
            answer = reply.clone();
            break;
        }
    }
    assert_eq!(answer["author_name"], json!("Ассистент клиники"));
    let prompt = seen.lock().unwrap()[0]["messages"][1]["content"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(prompt.contains("Консультация: 9000 тг"), "{prompt}");
    assert!(prompt.contains("Ахметова Д. Б. - Врач-терапевт"), "{prompt}");
    assert!(
        !prompt.contains("7011112233") && !prompt.contains("701 111"),
        "{prompt}"
    );
}
