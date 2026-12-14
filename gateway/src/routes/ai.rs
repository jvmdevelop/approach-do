use std::{
    collections::{BTreeSet, HashMap},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

use axum::{
    Json, Router,
    extract::{Path, Query as QueryParams, State},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    MIN, add_protocols,
    doctor::{authorize_patient, patient_journal},
    input::is_date,
    manager::{PulseQuery, pulse_data},
    only_published,
    patient::visits_of,
};
use crate::{
    ai::{Ai, AiError, clip, protocol_text, rank},
    auth::unix_now,
    error::{AppError, AppResult},
    requests::{self, hm, iso_day, today},
    state::{AppState, CurrentUser, query},
    store::{CLINIC_DESK, NewMessage, Role, Side, User, is_local},
};

pub const AI_AUTHOR: u64 = 0;
const PER_USER: u32 = 20;
const USER_WINDOW: Duration = Duration::from_secs(600);
const BRIEF_TTL: Duration = Duration::from_secs(3600);
const PULSE_TTL: Duration = Duration::from_secs(600);
const DESK_PAUSE: Duration = Duration::from_secs(4);
const HUMAN_QUIET: i64 = 15 * 60;
const MAX_DICTATION: usize = 8000;
const MAX_FIELDS: usize = 12;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/ai/status", get(status))
        .route("/api/ai/protocol", post(protocol))
        .route("/api/ai/patients/{id}/brief", get(brief))
        .route("/api/ai/pulse", get(pulse_summary))
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn assistant(state: &AppState, user: &User) -> AppResult<Arc<Ai>> {
    let ai = state.ai.clone().ok_or(AppError::Unavailable("ai_off"))?;
    let key = format!("ai:{}:{}:{}", user.clinic, user.role.as_str(), user.person_id);
    if !state.messages.allow(key, PER_USER, USER_WINDOW) {
        return Err(AppError::Locked);
    }
    Ok(ai)
}

fn failed(error: AiError) -> AppError {
    tracing::warn!(%error, "ai call failed");
    match error {
        AiError::Busy => AppError::Unavailable("ai_busy"),
        _ => AppError::Unavailable("ai_failed"),
    }
}

type Memo = Mutex<HashMap<String, (Instant, Value)>>;

fn memo() -> &'static Memo {
    static MEMO: OnceLock<Memo> = OnceLock::new();
    MEMO.get_or_init(Default::default)
}

fn remembered(key: &str, ttl: Duration) -> Option<Value> {
    let mut memo = memo().lock().expect("memo lock");
    memo.retain(|_, (at, _)| at.elapsed() < BRIEF_TTL.max(PULSE_TTL));
    memo.get(key)
        .filter(|(at, _)| at.elapsed() < ttl)
        .map(|(_, value)| value.clone())
}

fn remember(key: String, value: &Value) {
    memo()
        .lock()
        .expect("memo lock")
        .insert(key, (Instant::now(), value.clone()));
}

fn fingerprint(text: &str) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(&Sha256::digest(text.as_bytes())[..8])
}

async fn status(State(state): State<AppState>, current: CurrentUser) -> Json<Value> {
    let mut status = json!({ "enabled": state.ai.is_some() });
    if let Some(ai) = &state.ai
        && current.user.role == Role::Manager
    {
        status["usage"] = ai.usage();
    }
    Json(status)
}

#[derive(Deserialize)]
struct DictationBody {
    text: String,
    fields: Vec<String>,
}

const PROTOCOL_PROMPT: &str = "Ты медицинский секретарь. Врач надиктовал текст приёма голосом, распознавание могло ошибиться. \
Разложи текст по разделам протокола из списка. Правила: \
1) Бери только то, что сказал врач, ничего не добавляй от себя. \
2) Исправь ошибки распознавания, медицинские термины и сокращения, расставь знаки препинания, пиши в клиническом стиле. \
3) Раздел, о котором врач ничего не сказал, не включай. \
4) Если есть раздел повторного приёма, верни дату строго ДД.ММ.ГГГГ, считая от сегодняшней даты. \
5) Предложи до 3 кодов МКБ-10, которые подходят к диагнозу врача, только если врач назвал диагноз. \
Ответ только JSON без пояснений: {\"fields\": {\"<точное название раздела>\": \"текст\"}, \"icd\": [{\"code\": \"J06.9\", \"name\": \"...\"}]}";

async fn protocol(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(body): Json<DictationBody>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Doctor)?;
    let text = body.text.trim();
    let fields: Vec<&str> = body.fields.iter().map(|f| f.trim()).filter(|f| !f.is_empty()).collect();
    if text.is_empty() || text.chars().count() > MAX_DICTATION || fields.is_empty() || fields.len() > MAX_FIELDS {
        return Err(AppError::BadRequest("invalid_dictation"));
    }
    let ai = assistant(&state, user)?;
    let prompt = format!(
        "Сегодня {}.\nРазделы протокола: {}\n\nДиктовка врача:\n{}",
        dotted(&iso_day(unix_now())),
        fields.join("; "),
        text
    );
    let answer = ai.complete_json(PROTOCOL_PROMPT, &prompt, 1500).await.map_err(failed)?;
    let mut out = serde_json::Map::new();
    if let Some(given) = answer["fields"].as_object() {
        for name in &fields {
            let found = given
                .iter()
                .find(|(key, _)| key.trim().to_lowercase() == name.to_lowercase())
                .and_then(|(_, value)| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty());
            if let Some(value) = found {
                out.insert((*name).to_owned(), json!(value));
            }
        }
    }
    let icd: Vec<Value> = rows(&answer["icd"])
        .filter_map(|item| {
            let code = item["code"].as_str()?.trim();
            let valid = code.len() <= 8
                && code.chars().next().is_some_and(|c| c.is_ascii_uppercase())
                && code.chars().skip(1).all(|c| c.is_ascii_digit() || c == '.');
            valid.then(|| json!({ "code": code, "name": item["name"].as_str().unwrap_or_default().trim() }))
        })
        .take(3)
        .collect();
    Ok(Json(json!({ "fields": out, "icd": icd })))
}

fn dotted(iso: &str) -> String {
    let parts: Vec<&str> = iso.split('-').collect();
    match parts.as_slice() {
        [y, m, d] => format!("{d}.{m}.{y}"),
        _ => iso.to_owned(),
    }
}

async fn service_names(state: &AppState, clinic: &str) -> HashMap<u64, String> {
    let Ok(branches) = state
        .directory(clinic, "branches", query([("limit", "100".into())]))
        .await
    else {
        return HashMap::new();
    };
    let mut names = HashMap::new();
    for id in rows(&branches).filter_map(|b| b["id"].as_u64()) {
        let list = state
            .directory(
                clinic,
                "services",
                query([("branch_id", id.to_string()), ("limit", "100".into())]),
            )
            .await
            .unwrap_or_default();
        for service in rows(&list) {
            if let (Some(id), Some(name)) = (service["id"].as_u64(), service["name"].as_str()) {
                names.insert(id, name.to_owned());
            }
        }
    }
    names
}

async fn staff_list(state: &AppState, clinic: &str) -> Vec<(u64, String, Option<String>)> {
    let users = state
        .directory(clinic, "users", query([("limit", "100".into())]))
        .await
        .unwrap_or_default();
    let cards = requests::staff_cards(state, clinic).await;
    rows(&users)
        .filter_map(|u| {
            let id = u["id"].as_u64()?;
            let name = u["fullname"].as_str()?.trim().to_owned();
            Some((id, name, cards.get(&id).and_then(|c| c.position.clone())))
        })
        .collect()
}

fn visit_line(record: &Value, doctors: &HashMap<u64, &str>, services: &HashMap<u64, String>) -> Option<String> {
    let day = dotted(&iso_day(record["day"].as_i64()?));
    let time = record["timefrom"].as_i64().map(hm).unwrap_or_default();
    let doctor = record["master_id"]
        .as_u64()
        .and_then(|id| doctors.get(&id))
        .copied()
        .unwrap_or("врач");
    let what: Vec<&str> = rows(&record["details"])
        .filter_map(|d| d["service_id"].as_u64().and_then(|id| services.get(&id)))
        .map(String::as_str)
        .collect();
    let state = match (record["rec_status"].as_i64(), record["status"].as_i64()) {
        (Some(0), _) => " (отменён)",
        (_, Some(2)) => " (пришёл)",
        (_, Some(3)) => " (не пришёл)",
        _ => "",
    };
    Some(format!("{day} {time}, {doctor}: {}{state}", what.join(", ")))
}

const BRIEF_PROMPT: &str = "Ты помощник врача. По истории пациента собери сводку перед приёмом, которую врач прочтёт за 20 секунд. \
Только факты, прямо записанные в истории, с датами. Не делай выводов о диагнозах, не давай советов, не оценивай назначения. \
Незаполненные места шаблона вида «состоит/не состоит» пропускай. \
Ответ строго в формате, ровно три раздела, в каждом 1-3 пункта не длиннее 15 слов: \
Главное\n- ...\nНазначено\n- ...\nОбратить внимание\n- ...\n\
«Главное»: последние заключения врачей с датами. «Назначено»: обследования и лечение одной строкой, без доз. \
«Обратить внимание»: отменённые или пропущенные визиты, непройденный повторный приём. Если данных нет, напиши «- нет данных».";

async fn brief(State(state): State<AppState>, current: CurrentUser, Path(id): Path<u64>) -> AppResult<Json<Value>> {
    let clinic = authorize_patient(&state, &current, id).await?;
    let user = &current.user;
    let mut seeings = if is_local(id) {
        json!([])
    } else {
        state
            .cached_all(
                &clinic,
                "patientseeing",
                query([("patient_id", id.to_string()), ("limit", "50".into())]),
                MIN,
            )
            .await?
    };
    only_published(&mut seeings);
    add_protocols(&mut seeings, state.store.protocols(&clinic, id)?);
    let visits = if is_local(id) {
        json!([])
    } else {
        patient_journal(&state, &clinic, id).await?
    };
    let staff = staff_list(&state, &clinic).await;
    let doctors: HashMap<u64, &str> = staff.iter().map(|(id, name, _)| (*id, name.as_str())).collect();
    let services = service_names(&state, &clinic).await;

    let mut history: Vec<(i64, String)> = rows(&seeings)
        .map(|s| {
            let at = s["create_date"].as_i64().unwrap_or(0);
            let doctor = s["user_id"]
                .as_u64()
                .and_then(|id| doctors.get(&id))
                .copied()
                .unwrap_or("врач");
            let body: Vec<String> = rows(&s["details"])
                .filter_map(|d| {
                    let text = protocol_text(d["data"].as_str().unwrap_or_default());
                    (!text.is_empty())
                        .then(|| format!("{}: {}", d["group_name"].as_str().unwrap_or_default(), clip(&text, 400)))
                })
                .collect();
            (at, format!("Протокол {} ({doctor}): {}", iso_day(at), body.join(" | ")))
        })
        .collect();
    history.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    let mut visit_rows: Vec<&Value> = rows(&visits).collect();
    visit_rows.sort_by_key(|r| std::cmp::Reverse(r["day"].as_i64()));
    let visit_lines: Vec<String> = visit_rows
        .iter()
        .take(25)
        .filter_map(|r| visit_line(r, &doctors, &services))
        .collect();
    if history.is_empty() && visit_lines.is_empty() {
        return Ok(Json(json!({ "text": null, "empty": true })));
    }
    let mut input = format!("Сегодня {}.\n\nПротоколы, новые сверху:\n", iso_day(unix_now()));
    let mut budget = 7_000usize;
    for (_, line) in &history {
        if line.len() > budget {
            break;
        }
        budget -= line.len();
        input.push_str(line);
        input.push('\n');
    }
    input.push_str("\nВизиты, новые сверху:\n");
    input.push_str(&visit_lines.join("\n"));

    let key = format!("brief:{clinic}:{id}:{}", fingerprint(&input));
    if let Some(cached) = remembered(&key, BRIEF_TTL) {
        return Ok(Json(cached));
    }
    let ai = assistant(&state, user)?;
    let text = ai.complete(BRIEF_PROMPT, &input, 600).await.map_err(failed)?;
    let result =
        json!({ "text": plain(&text), "sources": history.len(), "visits": visit_lines.len(), "at": unix_now() });
    remember(key, &result);
    state.store.audit(&clinic, id, user, "ai_brief")?;
    Ok(Json(result))
}

fn plain(text: &str) -> String {
    text.lines()
        .map(|line| {
            let line = line.trim().replace("**", "").replace("__", "").replace(['—', '–'], "-");
            let line = line.trim_start_matches('#').trim();
            match line.strip_prefix("* ").or_else(|| line.strip_prefix("• ")) {
                Some(rest) => format!("- {rest}"),
                None => line.to_owned(),
            }
        })
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

const PULSE_PROMPT: &str = "Ты аналитик частной клиники. По данным дня дай главврачу итог: 3-5 пунктов, каждый с новой строки через \"- \". \
Опирайся на цифры: записи, пришли, неявки, отмены, выручка, свободные окна, загрузка врачей, неделя для сравнения. \
Назови проблему и конкретное действие (например, кому из врачей заполнить свободные окна, кого обзвонить). \
Пиши по-русски, коротко, без вступления и без выдуманных данных, не используй английские названия полей. Деньги в тенге.";

#[derive(Deserialize)]
struct PulseSummaryQuery {
    day: String,
    branch_id: Option<u64>,
}

fn tally_ru(tally: &Value) -> Value {
    json!({
        "записей": tally["records"], "пришли": tally["arrived"], "не_пришли": tally["missed"],
        "ожидаются": tally["waiting"], "отменены": tally["cancelled"], "выручка_тг": tally["revenue"],
        "план_тг": tally["planned"], "занято_минут": tally["booked"].as_i64().map(|s| s / 60),
    })
}

async fn pulse_summary(
    State(state): State<AppState>,
    current: CurrentUser,
    QueryParams(q): QueryParams<PulseSummaryQuery>,
) -> AppResult<Json<Value>> {
    let user = current.require(Role::Manager)?;
    if !is_date(&q.day) {
        return Err(AppError::BadRequest("invalid_day"));
    }
    let key = format!("pulse:{}:{}:{:?}", user.clinic, q.day, q.branch_id);
    if let Some(cached) = remembered(&key, PULSE_TTL) {
        return Ok(Json(cached));
    }
    let pulse = pulse_data(
        &state,
        user,
        &PulseQuery {
            day: q.day.clone(),
            branch_id: q.branch_id,
        },
    )
    .await?;
    let doctors: Vec<Value> = rows(&pulse["doctors"])
        .filter(|d| {
            !d["position"]
                .as_str()
                .is_some_and(|p| p.to_lowercase().contains("администратор"))
        })
        .map(|d| {
            json!({
                "врач": d["name"], "должность": d["position"], "итог": tally_ru(&d["tally"]),
                "смена_часов": d["shift"].as_i64().map(|s| s / 3600), "свободных_окон": d["free_slots"], "ближайшее_окно": d["next_free"],
            })
        })
        .collect();
    let mut events: HashMap<&str, u32> = HashMap::new();
    for kind in rows(&pulse["events"]).filter_map(|e| e["kind"].as_str()) {
        *events.entry(kind).or_default() += 1;
    }
    let input = json!({
        "день": q.day, "итог_дня": tally_ru(&pulse["totals"]), "свободных_окон": pulse["free_slots"],
        "врачи": doctors, "изменения_за_день": events,
        "неделя": rows(&pulse["week"]).map(|w| json!({ "день": w["day"], "итог": tally_ru(&w["tally"]) })).collect::<Vec<_>>(),
        "пояснение": "статусы «пришли» и «не пришли» отмечает регистратура в МИС, «ожидаются» значит ещё не отмечены",
    });
    let ai = assistant(&state, user)?;
    let text = ai
        .complete(PULSE_PROMPT, &input.to_string(), 600)
        .await
        .map_err(failed)?;
    let result = json!({ "text": plain(&text), "at": unix_now() });
    remember(key, &result);
    Ok(Json(result))
}

const APP_GUIDE: &str = "Как пользоваться приложением: записаться можно во вкладке «Записаться» (филиал, услуга, врач, время). \
Перенести или отменить визит: вкладка «Визиты», карточка визита, кнопки «Перенести» и «Отменить». \
Кнопка «Хочу раньше» на визите: если кто-то отменит запись, освободившееся время предложат пациенту. \
Протоколы осмотров, назначения, анализы и платежи: вкладка «Медкарта». Написать лечащему врачу можно во вкладке «Чаты».";

const DESK_PROMPT: &str = "Ты ассистент регистратуры клиники в мобильном приложении. Отвечаешь пациенту в чате с клиникой. Правила: \
1) Отвечай на языке последнего сообщения пациента (русский, казахский или английский), коротко: 1-4 предложения, без markdown и списков. \
2) Используй только факты из раздела ДАННЫЕ: услуги, цены, врачи, филиалы, визиты пациента, инструкция к приложению. Ничего не выдумывай, особенно цены, время и адреса. \
3) Не ставь диагноз и не назначай лечение или лекарства. По жалобам можешь подсказать, к какому специалисту из списка врачей записаться. \
4) Если описаны признаки неотложного состояния (боль в груди, одышка, потеря сознания, сильное кровотечение, признаки инсульта, высокая температура у ребёнка), первым делом скажи звонить 103. \
5) Записать, перенести или отменить визит сам ты не можешь: скажи, где это сделать в приложении. \
6) Если вопрос требует человека (спор об оплате, жалоба, результаты анализов, справки, нет ответа в данных), ответь, что передал вопрос администратору и он ответит здесь же. \
7) Не обращайся по имени и не проси персональные данные.";

pub(super) async fn desk_reply(state: AppState, user: User, message_id: i64) {
    tokio::time::sleep(DESK_PAUSE).await;
    if let Err(error) = crate::mydoc::in_background(try_desk_reply(&state, &user, message_id)).await {
        tracing::warn!(?error, "desk assistant did not answer");
    }
}

async fn try_desk_reply(state: &AppState, user: &User, message_id: i64) -> AppResult<()> {
    let Some(ai) = state.ai.clone() else { return Ok(()) };
    let clinic = user.clinic.as_str();
    let recent = state.store.recent(clinic, user.person_id, CLINIC_DESK, 12)?;
    let last = recent.last();
    if last.and_then(|m| m["id"].as_i64()) != Some(message_id) {
        return Ok(());
    }
    let now = unix_now();
    let human_active = recent.iter().any(|m| {
        m["author"] == "staff"
            && m["author_id"].as_u64() != Some(AI_AUTHOR)
            && m["at"].as_i64().unwrap_or(0) > now - HUMAN_QUIET
    });
    if human_active {
        return Ok(());
    }
    let question: String = recent
        .iter()
        .rev()
        .filter(|m| m["author"] == "patient")
        .take(3)
        .filter_map(|m| m["text"].as_str())
        .collect::<Vec<_>>()
        .join(" ");
    let knowledge = desk_knowledge(state, user, &question).await;
    let dialog: Vec<String> = recent
        .iter()
        .map(|m| {
            let who = if m["author"] == "patient" {
                "Пациент"
            } else {
                "Клиника"
            };
            format!("{who}: {}", clip(m["text"].as_str().unwrap_or_default(), 600))
        })
        .collect();
    let kazakh = recent
        .iter()
        .rev()
        .find(|m| m["author"] == "patient")
        .and_then(|m| m["text"].as_str())
        .is_some_and(|text| text.chars().any(|c| "әғқңөұүһіӘҒҚҢӨҰҮҺІ".contains(c)));
    let language = if kazakh {
        " Пациент пишет по-казахски: ответь на казахском языке."
    } else {
        ""
    };
    let prompt = format!(
        "ДАННЫЕ\n{knowledge}\n\nПЕРЕПИСКА\n{}\n\nНапиши следующий ответ клиники.{language}",
        dialog.join("\n")
    );
    let answer = match ai.complete(DESK_PROMPT, &prompt, 400).await {
        Ok(text) => plain(&text).replace('\n', " "),
        Err(error) => {
            tracing::warn!(%error, "desk assistant call failed");
            return Ok(());
        }
    };
    let answer = clip(answer.trim(), 1500);
    if answer.is_empty() {
        return Ok(());
    }
    state.store.add_message(NewMessage {
        clinic,
        patient_id: user.person_id,
        doctor_id: CLINIC_DESK,
        author: Side::Staff,
        author_id: AI_AUTHOR,
        author_name: "Ассистент клиники",
        text: &answer,
    })?;
    Ok(())
}

async fn desk_knowledge(state: &AppState, user: &User, question: &str) -> String {
    let clinic = user.clinic.as_str();
    let clinic_name = state.clinics.get(clinic).map(|c| c.name.clone()).unwrap_or_default();
    let branches = state
        .directory(clinic, "branches", query([("limit", "100".into())]))
        .await
        .unwrap_or_default();
    let branch_names: HashMap<u64, String> = rows(&branches)
        .filter_map(|b| Some((b["id"].as_u64()?, b["name"].as_str()?.trim().to_owned())))
        .collect();

    let staff = staff_list(state, clinic).await;
    let doctors: Vec<String> = staff
        .iter()
        .filter_map(|(_, name, position)| position.as_ref().map(|p| (name, p)))
        .filter(|(_, p)| !p.to_lowercase().contains("администратор"))
        .map(|(name, p)| format!("{name} - {p}"))
        .take(60)
        .collect();

    let mut services: Vec<(String, f64, i64, String)> = Vec::new();
    for (id, branch) in &branch_names {
        let list = state
            .directory(
                clinic,
                "services",
                query([("branch_id", id.to_string()), ("limit", "100".into())]),
            )
            .await
            .unwrap_or_default();
        for s in rows(&list).filter(|s| s["status"].as_i64() != Some(0)) {
            let Some(name) = s["name"].as_str() else { continue };
            let cost = s["cost"]
                .as_f64()
                .or_else(|| s["cost"].as_str().and_then(|c| c.parse().ok()))
                .unwrap_or(0.0);
            let minutes = s["duration"].as_i64().unwrap_or(0) / 60;
            services.push((name.trim().to_owned(), cost, minutes, branch.clone()));
        }
    }
    let mut found = rank(question, &services, |s| s.0.clone(), 15);
    if found.is_empty() {
        found = rank("прием консультация", &services, |s| s.0.clone(), 15);
    }
    let service_lines: Vec<String> = found
        .iter()
        .map(|(name, cost, minutes, branch)| {
            let price = if *cost > 0.0 {
                format!("{cost:.0} тг")
            } else {
                "цена у администратора".to_owned()
            };
            let length = if *minutes > 0 {
                format!(", {minutes} мин")
            } else {
                String::new()
            };
            format!("{name}: {price}{length}, филиал {branch}")
        })
        .collect();

    let visits = visits_of(state, user).await.unwrap_or_default();
    let names: HashMap<u64, &str> = staff.iter().map(|(id, name, _)| (*id, name.as_str())).collect();
    let service_ids = service_names(state, clinic).await;
    let start = today();
    let upcoming: Vec<String> = rows(&visits)
        .filter(|r| r["day"].as_i64().is_some_and(|d| d >= start) && r["rec_status"].as_i64() != Some(0))
        .filter_map(|r| {
            let line = visit_line(r, &names, &service_ids)?;
            let branch = r["branch_id"]
                .as_u64()
                .and_then(|b| branch_names.get(&b))
                .cloned()
                .unwrap_or_default();
            Some(format!("{line}, филиал {branch}"))
        })
        .take(5)
        .collect();

    let branch_list: BTreeSet<&str> = branch_names.values().map(String::as_str).collect();
    let mut out = format!(
        "Клиника: {clinic_name}. Филиалы: {}.\nСегодня {}.\n",
        branch_list.into_iter().collect::<Vec<_>>().join(", "),
        iso_day(unix_now())
    );
    out.push_str("\nВрачи и специальности:\n");
    out.push_str(&if doctors.is_empty() {
        "нет данных".to_owned()
    } else {
        doctors.join("\n")
    });
    out.push_str("\n\nУслуги по запросу пациента:\n");
    out.push_str(&if service_lines.is_empty() {
        "подходящих услуг не нашлось".to_owned()
    } else {
        service_lines.join("\n")
    });
    out.push_str("\n\nБлижайшие визиты пациента:\n");
    out.push_str(&if upcoming.is_empty() {
        "нет".to_owned()
    } else {
        upcoming.join("\n")
    });
    out.push_str("\n\n");
    out.push_str(APP_GUIDE);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_markdown_lists() {
        assert_eq!(
            plain("## Главное\n* **ОРВИ** 12.11\n\n• кашель"),
            "Главное\n- ОРВИ 12.11\n- кашель"
        );
        assert_eq!(plain("MD — 8000 тг"), "MD - 8000 тг");
    }

    #[test]
    fn dots_iso_dates() {
        assert_eq!(dotted("2026-12-15"), "15.12.2026");
    }
}
