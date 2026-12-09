use std::collections::BTreeMap;

use serde::Serialize;

use super::{ApiError, MyDocClient};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Clinic {
    pub id: String,
    pub name: String,
}

pub struct ClinicRegistry {
    clinics: Vec<Clinic>,
    clients: BTreeMap<String, MyDocClient>,
}

impl ClinicRegistry {
    pub fn from_environment() -> Result<Self, ApiError> {
        let _ = dotenvy::dotenv();
        let mut entries = std::env::var("MY_DOC_CLINICS")
            .map(|value| parse_clinics(&value))
            .unwrap_or_default();
        if entries.is_empty() {
            if let Ok(token) = std::env::var("MY_DOC_API_TOKEN") {
                if !token.trim().is_empty() {
                    entries.push(("MyDoc".to_owned(), token.trim().to_owned()));
                }
            }
        }
        Self::from_entries(entries)
    }

    pub fn from_entries(entries: Vec<(String, String)>) -> Result<Self, ApiError> {
        let mut clinics = Vec::with_capacity(entries.len());
        let mut clients = BTreeMap::new();
        for (index, (name, token)) in entries.into_iter().enumerate() {
            let id = format!("clinic-{}", index + 1);
            clients.insert(id.clone(), MyDocClient::from_token(&token)?);
            clinics.push(Clinic { id, name });
        }
        Ok(Self { clinics, clients })
    }

    pub fn clinics(&self) -> &[Clinic] {
        &self.clinics
    }

    pub fn client(&self, clinic_id: &str) -> Result<&MyDocClient, ApiError> {
        if self.clients.is_empty() {
            return Err(ApiError::TokenNotConfigured);
        }
        self.clients.get(clinic_id).ok_or(ApiError::UnknownClinic)
    }
}

fn parse_clinics(value: &str) -> Vec<(String, String)> {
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
    fn parses_named_tokens_and_keeps_equals_inside_token() {
        let entries = parse_clinics(" Клиника А = abc== ; ;Клиника Б=xyz; broken");
        assert_eq!(
            entries,
            vec![
                ("Клиника А".to_owned(), "abc==".to_owned()),
                ("Клиника Б".to_owned(), "xyz".to_owned()),
            ]
        );
    }

    #[test]
    fn exposes_clinics_without_tokens() {
        let registry = ClinicRegistry::from_entries(vec![
            ("A".to_owned(), "t1".to_owned()),
            ("B".to_owned(), "t2".to_owned()),
        ])
        .unwrap();
        assert_eq!(
            registry.clinics()[1],
            Clinic {
                id: "clinic-2".to_owned(),
                name: "B".to_owned()
            }
        );
        assert!(registry.client("clinic-1").is_ok());
        assert!(matches!(
            registry.client("clinic-9"),
            Err(ApiError::UnknownClinic)
        ));
    }

    #[test]
    fn reports_missing_configuration() {
        let registry = ClinicRegistry::from_entries(Vec::new()).unwrap();
        assert!(matches!(
            registry.client("clinic-1"),
            Err(ApiError::TokenNotConfigured)
        ));
    }
}
