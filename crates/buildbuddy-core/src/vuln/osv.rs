//! Loads OSV advisories from a local folder and checks versions against their affected ranges.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde_json::Value;
use walkdir::WalkDir;

use super::lockfiles::LockedPackage;
use super::version::compare;

/// One OSV advisory, reduced to what matching and reporting need.
#[derive(Debug, Clone)]
pub struct Advisory {
    pub id: String,
    pub summary: String,
    pub aliases: Vec<String>,
    /// low | medium | high | critical
    pub severity: &'static str,
    pub cwe_ids: Vec<String>,
    affected: Vec<Affected>,
}

#[derive(Debug, Clone)]
struct Affected {
    ecosystem: String,
    name: String,
    versions: Vec<String>,
    /// Half-open or closed intervals: (introduced, end, end_inclusive). `None` start means "from 0".
    intervals: Vec<(Option<String>, Option<String>, bool)>,
    fixed: Vec<String>,
}

/// A locked package matched by an advisory.
#[derive(Debug, Clone)]
pub struct VulnerableMatch {
    pub package: LockedPackage,
    pub advisory: Advisory,
    /// Lowest fixed version above the installed one, when the advisory lists one.
    pub fixed_in: Option<String>,
}

#[derive(Debug, Default)]
pub struct OsvIndex {
    by_package: HashMap<(String, String), Vec<Advisory>>,
    pub advisories_loaded: usize,
    pub files_read: usize,
}

/// Name comparison rules per ecosystem: PyPI and crates.io ignore case and treat `-`, `_`, `.` alike.
pub fn normalize(ecosystem: &str, name: &str) -> String {
    match ecosystem {
        "PyPI" | "crates.io" => name.to_ascii_lowercase().replace(['_', '.'], "-"),
        _ => name.to_string(),
    }
}

/// Base ecosystem without a release suffix ("Debian:11" -> "Debian"); OSV packages use the plain names we match.
fn base_ecosystem(eco: &str) -> &str {
    eco.split(':').next().unwrap_or(eco)
}

impl OsvIndex {
    /// Loads OSV JSON records (one advisory per `.json` file, as in osv.dev's per-ecosystem `all.zip`
    /// once extracted) and keeps only advisories that mention one of `wanted` packages.
    pub fn load_dir(dir: &Path, wanted: &[LockedPackage]) -> Result<OsvIndex, String> {
        if !dir.is_dir() {
            return Err(format!("Vulnerability database folder not found: {}", dir.display()));
        }
        let wanted_keys: HashSet<(String, String)> =
            wanted.iter().map(|p| (p.ecosystem.to_string(), normalize(p.ecosystem, &p.name))).collect();
        // Both separator spellings, since PyPI and crates.io treat `-` and `_` as the same name.
        let wanted_names: HashSet<String> = wanted
            .iter()
            .flat_map(|p| {
                let lower = p.name.to_ascii_lowercase();
                [lower.replace('_', "-"), lower.replace('-', "_"), lower]
            })
            .collect();

        let mut index = OsvIndex::default();
        for entry in WalkDir::new(dir).max_depth(6).into_iter().flatten() {
            if !entry.file_type().is_file() || entry.path().extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            index.files_read += 1;
            let Ok(text) = fs::read_to_string(entry.path()) else { continue };
            // Cheap pre-filter: most records name none of our packages, so skip JSON parsing for them.
            let lower = text.to_ascii_lowercase();
            if !wanted_names.iter().any(|n| lower.contains(n.as_str())) {
                continue;
            }
            let Ok(json) = serde_json::from_str::<Value>(&text) else { continue };
            if json.get("withdrawn").is_some() {
                continue;
            }
            let Some(advisory) = parse_advisory(&json) else { continue };
            let keys: HashSet<(String, String)> = advisory
                .affected
                .iter()
                .map(|a| (a.ecosystem.clone(), normalize(&a.ecosystem, &a.name)))
                .filter(|k| wanted_keys.contains(k))
                .collect();
            if keys.is_empty() {
                continue;
            }
            index.advisories_loaded += 1;
            for key in keys {
                index.by_package.entry(key).or_default().push(advisory.clone());
            }
        }
        Ok(index)
    }

    pub fn matches(&self, packages: &[LockedPackage]) -> Vec<VulnerableMatch> {
        let mut out = Vec::new();
        for package in packages {
            let key = (package.ecosystem.to_string(), normalize(package.ecosystem, &package.name));
            let Some(advisories) = self.by_package.get(&key) else { continue };
            for advisory in advisories {
                let relevant: Vec<&Affected> = advisory
                    .affected
                    .iter()
                    .filter(|a| a.ecosystem == key.0 && normalize(&a.ecosystem, &a.name) == key.1)
                    .collect();
                if relevant.iter().any(|a| a.contains(&package.version)) {
                    let fixed_in = relevant
                        .iter()
                        .flat_map(|a| a.fixed.iter())
                        .filter(|f| compare(f, &package.version) == Ordering::Greater)
                        .min_by(|a, b| compare(a, b))
                        .cloned();
                    out.push(VulnerableMatch { package: package.clone(), advisory: advisory.clone(), fixed_in });
                }
            }
        }
        out
    }
}

impl Affected {
    fn contains(&self, version: &str) -> bool {
        if self.versions.iter().any(|v| compare(v, version) == Ordering::Equal) {
            return true;
        }
        self.intervals.iter().any(|(start, end, end_inclusive)| {
            let after_start = start.as_deref().map_or(true, |s| compare(version, s) != Ordering::Less);
            let before_end = match end.as_deref() {
                None => true,
                Some(e) if *end_inclusive => compare(version, e) != Ordering::Greater,
                Some(e) => compare(version, e) == Ordering::Less,
            };
            after_start && before_end
        })
    }
}

fn parse_advisory(json: &Value) -> Option<Advisory> {
    let id = json.get("id")?.as_str()?.to_string();
    let summary = json
        .get("summary")
        .and_then(|v| v.as_str())
        .or_else(|| json.get("details").and_then(|v| v.as_str()))
        .unwrap_or("")
        .lines()
        .next()
        .unwrap_or("")
        .chars()
        .take(240)
        .collect();
    let aliases = json
        .get("aliases")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default();
    let db = json.get("database_specific");
    let cwe_ids = db
        .and_then(|d| d.get("cwe_ids"))
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default();
    // MAL- records are published malware, not a coding flaw: always critical.
    let severity = if id.starts_with("MAL-") {
        "critical"
    } else {
        match db.and_then(|d| d.get("severity")).and_then(|v| v.as_str()).map(|s| s.to_ascii_uppercase()) {
            Some(s) if s == "CRITICAL" => "critical",
            Some(s) if s == "HIGH" => "high",
            Some(s) if s == "LOW" => "low",
            _ => "medium",
        }
    };

    let mut affected = Vec::new();
    for item in json.get("affected").and_then(|v| v.as_array()).into_iter().flatten() {
        let Some(package) = item.get("package") else { continue };
        let (Some(eco), Some(name)) = (
            package.get("ecosystem").and_then(|v| v.as_str()),
            package.get("name").and_then(|v| v.as_str()),
        ) else {
            continue;
        };
        let versions = item
            .get("versions")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let mut intervals = Vec::new();
        let mut fixed = Vec::new();
        for range in item.get("ranges").and_then(|v| v.as_array()).into_iter().flatten() {
            // GIT ranges are commit hashes; they cannot be compared with released versions.
            if range.get("type").and_then(|v| v.as_str()) == Some("GIT") {
                continue;
            }
            let mut start: Option<Option<String>> = None;
            for event in range.get("events").and_then(|v| v.as_array()).into_iter().flatten() {
                if let Some(v) = event.get("introduced").and_then(|v| v.as_str()) {
                    if let Some(open) = start.take() {
                        intervals.push((open, None, false));
                    }
                    start = Some(if v == "0" { None } else { Some(v.to_string()) });
                } else if let Some(v) = event.get("fixed").and_then(|v| v.as_str()) {
                    fixed.push(v.to_string());
                    if let Some(open) = start.take() {
                        intervals.push((open, Some(v.to_string()), false));
                    }
                } else if let Some(v) = event.get("last_affected").and_then(|v| v.as_str()) {
                    if let Some(open) = start.take() {
                        intervals.push((open, Some(v.to_string()), true));
                    }
                } else if let Some(v) = event.get("limit").and_then(|v| v.as_str()) {
                    if let Some(open) = start.take() {
                        intervals.push((open, Some(v.to_string()), false));
                    }
                }
            }
            if let Some(open) = start {
                intervals.push((open, None, false));
            }
        }
        affected.push(Affected { ecosystem: base_ecosystem(eco).to_string(), name: name.to_string(), versions, intervals, fixed });
    }
    Some(Advisory { id, summary, aliases, severity, cwe_ids, affected })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn locked(eco: &'static str, name: &str, version: &str) -> LockedPackage {
        LockedPackage { ecosystem: eco, name: name.into(), version: version.into(), lockfile: "lock".into(), line: 1 }
    }

    #[test]
    fn matches_ranges_explicit_versions_and_reports_the_fix() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("GHSA-lodash.json"),
            r#"{"id":"GHSA-p6mc-m468-83gw","summary":"Prototype pollution in lodash","aliases":["CVE-2020-8203"],
               "database_specific":{"severity":"HIGH","cwe_ids":["CWE-1321"]},
               "affected":[{"package":{"ecosystem":"npm","name":"lodash"},
                 "ranges":[{"type":"SEMVER","events":[{"introduced":"0"},{"fixed":"4.17.19"}]}]}]}"#,
        )
        .unwrap();
        fs::write(
            dir.path().join("PYSEC-django.json"),
            r#"{"id":"PYSEC-2021-1","summary":"Django issue","affected":[{"package":{"ecosystem":"PyPI","name":"django"},
               "versions":["3.2.0"],"ranges":[{"type":"ECOSYSTEM","events":[{"introduced":"3.2"},{"fixed":"3.2.4"}]}]}]}"#,
        )
        .unwrap();
        fs::write(
            dir.path().join("withdrawn.json"),
            r#"{"id":"GHSA-old","withdrawn":"2021-01-01","affected":[{"package":{"ecosystem":"npm","name":"lodash"},"versions":["4.17.20"]}]}"#,
        )
        .unwrap();

        let packages = vec![
            locked("npm", "lodash", "4.17.15"),
            locked("npm", "lodash", "4.17.21"),
            locked("PyPI", "Django", "3.2.3"),
            locked("npm", "left-pad", "1.3.0"),
        ];
        let index = OsvIndex::load_dir(dir.path(), &packages).unwrap();
        assert_eq!(index.advisories_loaded, 2);

        let found = index.matches(&packages);
        let hits: Vec<(String, String, Option<String>)> = found
            .iter()
            .map(|m| (m.package.name.clone(), m.package.version.clone(), m.fixed_in.clone()))
            .collect();
        assert_eq!(
            hits,
            vec![
                ("lodash".into(), "4.17.15".into(), Some("4.17.19".into())),
                ("Django".into(), "3.2.3".into(), Some("3.2.4".into())),
            ]
        );
        assert_eq!(found[0].advisory.severity, "high");
        assert_eq!(found[0].advisory.cwe_ids, vec!["CWE-1321".to_string()]);
    }

    #[test]
    fn last_affected_is_inclusive_and_missing_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("x.json"),
            r#"{"id":"RUSTSEC-1","affected":[{"package":{"ecosystem":"crates.io","name":"time"},
               "ranges":[{"type":"SEMVER","events":[{"introduced":"0.1.0"},{"last_affected":"0.1.43"}]}]}]}"#,
        )
        .unwrap();
        let packages = vec![locked("crates.io", "time", "0.1.43"), locked("crates.io", "time", "0.1.44")];
        let index = OsvIndex::load_dir(dir.path(), &packages).unwrap();
        let versions: Vec<String> = index.matches(&packages).into_iter().map(|m| m.package.version).collect();
        assert_eq!(versions, vec!["0.1.43".to_string()]);

        assert!(OsvIndex::load_dir(&dir.path().join("missing"), &packages).is_err());
    }
}
