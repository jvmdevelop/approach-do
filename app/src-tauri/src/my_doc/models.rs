use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type Query = BTreeMap<String, String>;

/// Стандартный конверт ответа MY-DOC.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiResponse<T> {
    #[serde(rename = "IsSuccess")]
    pub is_success: bool,
    #[serde(rename = "Error")]
    pub error: Option<String>,
    #[serde(rename = "Data")]
    pub data: Option<T>,
    #[serde(rename = "Pagination")]
    pub pagination: Option<Pagination>,
}

/// Offset- и cursor-пагинации различаются, поэтому поля хранятся без потерь.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pagination {
    #[serde(flatten)]
    pub values: serde_json::Map<String, Value>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_api_field_names() {
        let response: ApiResponse<Value> = serde_json::from_str(
            r#"{"IsSuccess":false,"Error":"no access","Data":null,"Pagination":null}"#,
        )
        .unwrap();

        assert!(!response.is_success);
        assert_eq!(response.error.as_deref(), Some("no access"));
    }
}
