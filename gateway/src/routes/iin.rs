use super::input::is_date;
use crate::requests::{almaty_midnight, iso_day, today};

fn is_birth_date(value: &str) -> bool {
    if !is_date(value) {
        return false;
    }
    let midnight = almaty_midnight(value);
    iso_day(midnight) == value && midnight <= today()
}

fn checksum_matches(iin: &str) -> bool {
    let digits: Vec<usize> = iin.bytes().map(|b| usize::from(b - b'0')).collect();
    let control = |shift: usize| (0..11).map(|i| digits[i] * ((i + shift) % 11 + 1)).sum::<usize>() % 11;
    let first = control(0);
    digits[11] == if first == 10 { control(2) } else { first }
}

fn birth_dates(iin: &str) -> Vec<String> {
    let centuries: &[&str] = match iin.as_bytes()[6] {
        b'0' => &["19", "20"],
        b'3' | b'4' => &["19"],
        b'5' | b'6' => &["20"],
        _ => &[],
    };
    centuries
        .iter()
        .map(|century| format!("{century}{}-{}-{}", &iin[0..2], &iin[2..4], &iin[4..6]))
        .filter(|date| is_birth_date(date))
        .collect()
}

pub(super) fn is_iin(iin: &str) -> bool {
    iin.len() == 12 && iin.bytes().all(|b| b.is_ascii_digit()) && !birth_dates(iin).is_empty() && checksum_matches(iin)
}

pub(super) fn matches_dob(iin: &str, dob: &str) -> bool {
    birth_dates(iin).iter().any(|date| date == dob)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_iin() {
        for iin in ["900515300994", "850930300459", "900515300908"] {
            assert!(is_iin(iin), "{iin}");
        }
        for iin in [
            "",
            "90051530099",
            "90051530099x",
            "900515300995",
            "901315300994",
            "900230300994",
            "991231500000",
            "000000000000",
            "жжжжжж",
        ] {
            assert!(!is_iin(iin), "{iin}");
        }
    }

    #[test]
    fn compares_birth_date() {
        assert!(matches_dob("900515300994", "1990-05-15"));
        assert!(!matches_dob("900515300994", "1990-05-16"));
        assert!(!matches_dob("900515300994", "2090-05-15"));
        assert!(matches_dob("050515000000", "2005-05-15") && matches_dob("050515000000", "1905-05-15"));
    }
}
