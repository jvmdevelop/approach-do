use sys_locale::get_locale;

/// Выбирает доступный resource bundle по языку операционной системы.
pub fn configure_system_locale() {
    rust_i18n::set_locale(language_from(get_locale().as_deref()));
}

fn language_from(locale: Option<&str>) -> &'static str {
    if locale.is_some_and(|value| value.to_ascii_lowercase().starts_with("ru")) {
        "ru"
    } else {
        "en"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_system_locale_to_available_bundle() {
        assert_eq!(language_from(Some("ru-KZ")), "ru");
        assert_eq!(language_from(Some("en-US")), "en");
        assert_eq!(language_from(None), "en");
    }
}
