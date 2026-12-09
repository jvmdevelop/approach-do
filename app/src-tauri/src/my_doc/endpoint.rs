use reqwest::Method;
use serde::Deserialize;

/// Разрешённые GET-коллекции. Нельзя отправить запрос на произвольный путь.
#[derive(Debug, Clone, Copy, Deserialize)]
pub enum Resource {
    #[serde(rename = "branches")]
    Branches,
    #[serde(rename = "patients")]
    Patients,
    #[serde(rename = "patientsources")]
    PatientSources,
    #[serde(rename = "services")]
    Services,
    #[serde(rename = "servicecategories")]
    ServiceCategories,
    #[serde(rename = "patient-seeing")]
    PatientSeeing,
    #[serde(rename = "journal")]
    Journal,
    #[serde(rename = "journaldatalog")]
    JournalDataLog,
    #[serde(rename = "journalpayments")]
    JournalPayments,
    #[serde(rename = "cashboxes")]
    Cashboxes,
    #[serde(rename = "cashboxitems")]
    CashboxItems,
    #[serde(rename = "cashshifts")]
    CashShifts,
    #[serde(rename = "worktime")]
    WorkTime,
    #[serde(rename = "users")]
    Users,
    #[serde(rename = "positions")]
    Positions,
    #[serde(rename = "userpositions")]
    UserPositions,
    #[serde(rename = "paymentchecks")]
    PaymentChecks,
    #[serde(rename = "countries")]
    Countries,
    #[serde(rename = "bookingservices")]
    BookingServices,
    #[serde(rename = "bookingstaff")]
    BookingStaff,
    #[serde(rename = "bookingavailability")]
    BookingAvailability,
    #[serde(rename = "reviews")]
    Reviews,
}

impl Resource {
    pub(crate) const fn path(self) -> &'static str {
        match self {
            Self::Branches => "branches",
            Self::Patients => "patients",
            Self::PatientSources => "patientsources",
            Self::Services => "services",
            Self::ServiceCategories => "servicecategories",
            Self::PatientSeeing => "patient-seeing",
            Self::Journal => "journal",
            Self::JournalDataLog => "journaldatalog",
            Self::JournalPayments => "journalpayments",
            Self::Cashboxes => "cashboxes",
            Self::CashboxItems => "cashboxitems",
            Self::CashShifts => "cashshifts",
            Self::WorkTime => "worktime",
            Self::Users => "users",
            Self::Positions => "positions",
            Self::UserPositions => "userpositions",
            Self::PaymentChecks => "paymentchecks",
            Self::Countries => "countries",
            Self::BookingServices => "bookingservices",
            Self::BookingStaff => "bookingstaff",
            Self::BookingAvailability => "bookingavailability",
            Self::Reviews => "reviews",
        }
    }
}

/// Операции изменения данных, разрешённые контрактом API.
#[derive(Debug, Clone, Deserialize)]
pub enum Mutation {
    #[serde(rename = "create_patient")]
    CreatePatient,
    #[serde(rename = "create_payment")]
    CreatePayment,
    #[serde(rename = "cancel_payment")]
    CancelPayment,
    #[serde(rename = "create_appointment")]
    CreateAppointment,
}

impl Mutation {
    pub(crate) const fn request(self) -> (Method, &'static str) {
        match self {
            Self::CreatePatient => (Method::POST, "patients"),
            Self::CreatePayment => (Method::POST, "payments"),
            Self::CancelPayment => (Method::POST, "payments/cancel"),
            Self::CreateAppointment => (Method::POST, "appointments"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resources_are_whitelisted() {
        assert_eq!(Resource::BookingAvailability.path(), "bookingavailability");
    }
}
