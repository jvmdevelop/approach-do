pub(super) fn is_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && value
            .chars()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub(super) fn is_time(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 5 && bytes[2] == b':' && value.chars().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
}

pub(super) fn is_id_list(value: &str) -> bool {
    !value.is_empty()
        && value
            .split(',')
            .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_inputs() {
        assert!(is_date("2026-12-10") && !is_date("10.12.2026"));
        assert!(is_time("09:30") && !is_time("9:30"));
        assert!(is_id_list("1,22,333") && !is_id_list("1,,2") && !is_id_list("1;2"));
    }
}
