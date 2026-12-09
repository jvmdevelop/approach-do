use serde::{Deserialize, Serialize};

use super::SessionError;

/// Safe profile exposed to the frontend. It deliberately never contains a token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentUser {
    pub staff_id: Option<u64>,
    pub display_name: String,
}

/// Input for starting an application session.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInRequest {
    token: String,
    staff_id: Option<u64>,
    display_name: String,
}

impl SignInRequest {
    pub(crate) fn into_parts(self) -> Result<(String, CurrentUser), SessionError> {
        let display_name = self.display_name.trim().to_owned();
        if display_name.is_empty() || display_name.chars().count() > 120 {
            return Err(SessionError::InvalidDisplayName);
        }

        Ok((
            self.token,
            CurrentUser {
                staff_id: self.staff_id,
                display_name,
            },
        ))
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct StoredSession {
    pub(crate) token: String,
    pub(crate) user: CurrentUser,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_display_name_before_creating_session_user() {
        let request: SignInRequest =
            serde_json::from_str(r#"{"token":"secret","staffId":7,"displayName":"  Алия  "}"#)
                .unwrap();

        let (_, user) = request.into_parts().unwrap();
        assert_eq!(user.display_name, "Алия");
        assert_eq!(user.staff_id, Some(7));
    }
}
