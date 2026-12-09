use sys_locale::get_locale;

pub fn configure_system_locale() {
    rust_i18n::set_locale(language_from(get_locale().as_deref()));
}

fn language_from(locale: Option<&str>) -> &'static str {
    match locale.map(|value| value.to_ascii_lowercase()) {
        Some(value) if value.starts_with("ru") => "ru",
        Some(value) if value.starts_with("kk") || value.starts_with("kz") => "kz",
        _ => "en",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_system_locale_to_available_bundle() {
        assert_eq!(language_from(Some("ru-KZ")), "ru");
        assert_eq!(language_from(Some("kk-KZ")), "kz");
        assert_eq!(language_from(Some("kz-KZ")), "kz");
        assert_eq!(language_from(Some("en-US")), "en");
        assert_eq!(language_from(None), "en");
    }
}
