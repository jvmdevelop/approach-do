use serde_json::Value;

const FIELDS: [&str; 7] = [
    "name",
    "onlinename",
    "cat_name",
    "category_name",
    "service_name",
    "serv_name",
    "position",
];

const WHOLE: [(&str, &str); 8] = [
    ("Оснновная", "Основная"),
    ("Узи почее", "УЗИ почек"),
    ("1 скрининг по беременности", "Первый скрининг при беременности"),
    ("Мазок на ВПЧ 16,18 тип.", "Мазок на ВПЧ 16 и 18 типов"),
    ("ОАК", "Общий анализ крови (ОАК)"),
    ("ОАМ", "Общий анализ мочи (ОАМ)"),
    ("ХГЧ", "Анализ крови на ХГЧ"),
    ("ЛГ", "Анализ крови на ЛГ"),
];

const PARTS: [(&str, &str); 2] = [
    ("Онлайн кон-ция", "Онлайн-консультация"),
    ("акушера гинеколога", "акушера-гинеколога"),
];

pub fn text(value: &str) -> String {
    if let Some((_, fixed)) = WHOLE.iter().find(|(from, _)| value.trim() == *from) {
        return (*fixed).to_owned();
    }
    PARTS
        .iter()
        .fold(value.to_owned(), |out, (from, to)| out.replace(from, to))
}

pub fn names(value: &mut Value) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(names),
        Value::Object(map) => {
            for (key, item) in map.iter_mut() {
                match item {
                    Value::String(s) if FIELDS.contains(&key.as_str()) => *s = text(s),
                    Value::Array(_) | Value::Object(_) => names(item),
                    _ => {}
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn fixes_only_name_fields() {
        let mut data = json!({
            "services": [
                { "name": "Узи почее", "onlinename": "Онлайн кон-ция акушера гинеколога" },
                { "name": "ОАК", "comment": "ОАК" },
            ],
            "categories": [{ "name": "Оснновная" }],
        });
        names(&mut data);
        assert_eq!(
            data,
            json!({
                "services": [
                    { "name": "УЗИ почек", "onlinename": "Онлайн-консультация акушера-гинеколога" },
                    { "name": "Общий анализ крови (ОАК)", "comment": "ОАК" },
                ],
                "categories": [{ "name": "Основная" }],
            })
        );
    }

    #[test]
    fn abbreviation_inside_a_name_is_kept() {
        assert_eq!(text("ОАК и ОАМ"), "ОАК и ОАМ");
    }
}
