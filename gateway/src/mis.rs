use std::{future::Future, pin::Pin, sync::Arc};

use crate::{
    demo,
    mydoc::{ApiError, MyDocClient},
    state::AppState,
    store::Protocol,
};

pub type Saving<'a> = Pin<Box<dyn Future<Output = Result<u64, ApiError>> + Send + 'a>>;

pub trait ProtocolSink: Send + Sync {
    fn save<'a>(&'a self, client: &'a MyDocClient, protocol: &'a Protocol) -> Saving<'a>;
}

pub fn protocol_sink() -> Option<Arc<dyn ProtocolSink>> {
    None
}

pub async fn send_protocols(state: &AppState, sink: &dyn ProtocolSink) -> rusqlite::Result<()> {
    for clinic in state.clinics.list().iter().filter(|c| c.id != demo::CLINIC_ID) {
        let Some(client) = state.clinics.client(&clinic.id) else {
            continue;
        };
        for protocol in state.store.unsent_protocols(&clinic.id)? {
            match sink.save(&client, &protocol).await {
                Ok(mis_id) => {
                    state.store.mark_protocol_sent(&protocol, mis_id)?;
                    state.invalidate(&clinic.id, &["patientseeing"]);
                }
                Err(error) => tracing::warn!(protocol = protocol.id, %error, "protocol was not sent"),
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::{sync::Mutex, time::Duration};

    use serde_json::{Value, json};

    use super::*;
    use crate::{
        config::{Clinic, Clinics},
        store::{LOCAL_ID_BASE, Section, Store},
    };

    #[derive(Default)]
    struct FakeMis {
        down: bool,
        calls: Mutex<Vec<(Option<u64>, String)>>,
    }

    impl ProtocolSink for FakeMis {
        fn save<'a>(&'a self, _: &'a MyDocClient, protocol: &'a Protocol) -> Saving<'a> {
            Box::pin(async move {
                let call = (protocol.mis_id, protocol.sections[0].text.clone());
                self.calls.lock().unwrap().push(call);
                if self.down {
                    return Err(ApiError::Rejected { message: "down".into() });
                }
                Ok(protocol.mis_id.unwrap_or(777))
            })
        }
    }

    fn text(value: &str) -> Vec<Section> {
        vec![Section {
            name: "Жалобы".into(),
            text: value.into(),
        }]
    }

    fn state() -> AppState {
        let clinic = |id: &str| {
            let client = MyDocClient::with_interval("http://127.0.0.1:9", "t", Duration::ZERO).unwrap();
            (
                Clinic {
                    id: id.into(),
                    name: id.into(),
                },
                client,
            )
        };
        let clinics = Clinics::from_clients(vec![clinic("clinic-1"), clinic(demo::CLINIC_ID)]);
        AppState::new(clinics, Store::in_memory().unwrap(), None)
    }

    #[tokio::test]
    async fn protocol_waits_for_mis_and_is_sent_once() {
        let state = state();
        let saved = state.store.insert_protocol("clinic-1", 5, 9, &text("Кашель")).unwrap();
        assert_eq!((&saved["sent"], &saved["mis_id"]), (&json!(false), &Value::Null));
        let down = FakeMis {
            down: true,
            ..Default::default()
        };
        send_protocols(&state, &down).await.unwrap();
        assert_eq!(down.calls.lock().unwrap().len(), 1);

        let mis = FakeMis::default();
        send_protocols(&state, &mis).await.unwrap();
        send_protocols(&state, &mis).await.unwrap();
        assert_eq!(*mis.calls.lock().unwrap(), [(None, "Кашель".to_owned())]);
        let sent = &state.store.protocols("clinic-1", 5).unwrap()[0];
        assert_eq!((&sent["sent"], &sent["mis_id"]), (&json!(true), &json!(777)));

        let id = saved["id"].as_u64().unwrap();
        let edited = state
            .store
            .update_protocol("clinic-1", id, 9, &text("Насморк"))
            .unwrap()
            .unwrap();
        assert_eq!(edited["sent"], json!(false));
        send_protocols(&state, &mis).await.unwrap();
        assert_eq!(mis.calls.lock().unwrap()[1], (Some(777), "Насморк".to_owned()));
    }

    #[tokio::test]
    async fn demo_and_local_patients_are_never_sent() {
        let state = state();
        state
            .store
            .insert_protocol(demo::CLINIC_ID, 5, 9, &text("Демо"))
            .unwrap();
        state
            .store
            .insert_protocol("clinic-1", LOCAL_ID_BASE + 1, 9, &text("Заявка"))
            .unwrap();
        let mis = FakeMis::default();
        send_protocols(&state, &mis).await.unwrap();
        assert!(mis.calls.lock().unwrap().is_empty());
    }
}
