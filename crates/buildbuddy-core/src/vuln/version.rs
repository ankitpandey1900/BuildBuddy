//! Version ordering for SemVer, Cargo, Go and (close enough) PEP 440.

use std::cmp::Ordering;

/// One dot- or dash-separated piece of a version: numbers compare numerically, words lexically.
#[derive(Debug, PartialEq, Eq)]
enum Part {
    Num(u64),
    Word(String),
}

impl Part {
    fn parse(s: &str) -> Part {
        s.parse::<u64>().map(Part::Num).unwrap_or_else(|_| Part::Word(s.to_ascii_lowercase()))
    }
}

fn cmp_parts(a: &[Part], b: &[Part]) -> Ordering {
    for i in 0..a.len().max(b.len()) {
        let ord = match (a.get(i), b.get(i)) {
            (Some(Part::Num(x)), Some(Part::Num(y))) => x.cmp(y),
            (Some(Part::Word(x)), Some(Part::Word(y))) => x.cmp(y),
            (Some(Part::Num(_)), Some(Part::Word(_))) => Ordering::Greater,
            (Some(Part::Word(_)), Some(Part::Num(_))) => Ordering::Less,
            // A missing trailing number counts as 0 (1.2 == 1.2.0); a missing word sorts first.
            (Some(Part::Num(x)), None) => x.cmp(&0),
            (None, Some(Part::Num(y))) => 0.cmp(y),
            (Some(Part::Word(_)), None) => Ordering::Greater,
            (None, Some(Part::Word(_))) => Ordering::Less,
            (None, None) => Ordering::Equal,
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    Ordering::Equal
}

struct Parsed {
    epoch: u64,
    core: Vec<Part>,
    pre: Option<Vec<Part>>,
    post: Option<Vec<Part>>,
}

fn split_alnum(s: &str) -> Vec<Part> {
    // "1rc2" -> [1, rc, 2] so PEP 440 forms without separators compare piecewise.
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut last_digit: Option<bool> = None;
    for c in s.chars() {
        if c == '.' || c == '-' || c == '_' {
            if !current.is_empty() {
                parts.push(Part::parse(&current));
                current.clear();
            }
            last_digit = None;
            continue;
        }
        let digit = c.is_ascii_digit();
        if last_digit.is_some_and(|d| d != digit) && !current.is_empty() {
            parts.push(Part::parse(&current));
            current.clear();
        }
        current.push(c);
        last_digit = Some(digit);
    }
    if !current.is_empty() {
        parts.push(Part::parse(&current));
    }
    parts
}

fn parse(raw: &str) -> Parsed {
    let mut v = raw.trim().trim_start_matches(['v', 'V', '=']).to_ascii_lowercase();
    v = v.replace("+incompatible", "");
    if let Some(plus) = v.find('+') {
        v.truncate(plus); // Build metadata never affects ordering.
    }
    let (epoch, rest) = match v.split_once('!') {
        Some((e, r)) => (e.parse().unwrap_or(0), r.to_string()),
        None => (0, v),
    };
    // SemVer: everything after the first '-' is a pre-release ("1.0.0-rc.1", Go "0.0.0-2021...-abc").
    let (main, dash_tail) = match rest.split_once('-') {
        Some((m, t)) => (m.to_string(), Some(t.to_string())),
        None => (rest, None),
    };

    let mut core = Vec::new();
    let mut pre: Option<Vec<Part>> = None;
    let mut post: Option<Vec<Part>> = None;
    let mut parts = split_alnum(&main).into_iter();
    // PEP 440 writes markers inline ("1.0rc1", "1.0.post2"): numbers until the first word are the release.
    while let Some(part) = parts.next() {
        match part {
            Part::Num(n) => core.push(Part::Num(n)),
            Part::Word(w) => {
                let tail: Vec<Part> = parts.by_ref().collect();
                if w == "post" || w == "r" || w == "rev" {
                    post = Some(tail);
                } else {
                    let mut marker = vec![Part::Word(w)];
                    marker.extend(tail);
                    pre = Some(marker);
                }
                break;
            }
        }
    }
    if let Some(tail) = dash_tail {
        let tail_parts = split_alnum(&tail);
        match tail_parts.first() {
            Some(Part::Word(w)) if w == "post" => post = Some(tail_parts.into_iter().skip(1).collect()),
            _ => pre = Some(tail_parts),
        }
    }
    Parsed { epoch, core, pre, post }
}

/// Orders versions the way SemVer, Cargo, Go modules and (approximately) PEP 440 do.
/// shortcut: pre-release markers compare alphabetically, so PEP 440 ".dev" sorts after "a"/"b" instead of before;
/// local versions ("+local") are ignored. OSV records use plain versions, so ranges stay correct for releases.
pub fn compare(a: &str, b: &str) -> Ordering {
    let (pa, pb) = (parse(a), parse(b));
    pa.epoch
        .cmp(&pb.epoch)
        .then_with(|| cmp_parts(&pa.core, &pb.core))
        .then_with(|| match (&pa.pre, &pb.pre) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Greater,
            (Some(_), None) => Ordering::Less,
            (Some(x), Some(y)) => cmp_parts(x, y),
        })
        .then_with(|| match (&pa.post, &pb.post) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Less,
            (Some(_), None) => Ordering::Greater,
            (Some(x), Some(y)) => cmp_parts(x, y),
        })
}

#[cfg(test)]
mod tests {
    use super::compare;
    use std::cmp::Ordering::*;

    #[test]
    fn orders_semver_go_cargo_and_pep440_versions() {
        let cases = [
            ("1.2.3", "1.2.10", Less),
            ("1.2", "1.2.0", Equal),
            ("v1.4.0", "1.4.0", Equal),
            ("1.0.0-alpha", "1.0.0", Less),
            ("1.0.0-alpha.2", "1.0.0-alpha.10", Less),
            ("1.0.0-rc.1", "1.0.0-beta.9", Greater),
            ("2.0.0+build.5", "2.0.0", Equal),
            ("0.0.0-20210101000000-abcdef", "0.1.0", Less),
            ("1.0rc1", "1.0", Less),
            ("1.0.post1", "1.0", Greater),
            ("1!0.1", "2.0", Greater),
            ("4.17.20", "4.17.21", Less),
        ];
        for (a, b, want) in cases {
            assert_eq!(compare(a, b), want, "{a} vs {b}");
        }
    }
}
