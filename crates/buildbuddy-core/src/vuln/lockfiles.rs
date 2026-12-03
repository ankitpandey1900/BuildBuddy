//! Reads exact installed versions from lockfiles. Ranges are skipped rather than guessed.

use std::collections::HashSet;
use std::fs;
use std::path::Path;

use walkdir::WalkDir;

/// A resolved package version read from a lockfile, with where it was declared.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockedPackage {
    /// OSV ecosystem name: "npm", "crates.io", "PyPI" or "Go".
    pub ecosystem: &'static str,
    pub name: String,
    pub version: String,
    pub lockfile: String,
    pub line: usize,
}

const SKIP_DIRS: &[&str] = &["node_modules", ".git", "target", "dist", "build", "vendor", ".venv", "venv", "__pycache__"];

/// Reads every supported lockfile under `root` (up to four levels, for monorepos). Files are only read.
pub fn read_lockfiles(root: &Path) -> (Vec<LockedPackage>, Vec<String>) {
    let mut packages = Vec::new();
    let mut lockfiles = Vec::new();
    let walker = WalkDir::new(root).max_depth(4).into_iter().filter_entry(|e| {
        !(e.file_type().is_dir() && SKIP_DIRS.contains(&e.file_name().to_string_lossy().as_ref()))
    });
    for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let parser: fn(&str, &str) -> Vec<LockedPackage> = match name.as_str() {
            "package-lock.json" | "npm-shrinkwrap.json" => parse_package_lock,
            "yarn.lock" => parse_yarn_lock,
            "Cargo.lock" => |c, p| parse_toml_packages(c, p, "crates.io", true),
            "poetry.lock" | "uv.lock" => |c, p| parse_toml_packages(c, p, "PyPI", false),
            "Pipfile.lock" => parse_pipfile_lock,
            "go.sum" => parse_go_sum,
            "requirements.txt" => parse_requirements_pins,
            _ => continue,
        };
        let rel = entry.path().strip_prefix(root).unwrap_or(entry.path()).to_string_lossy().replace('\\', "/");
        // Lockfiles can be large; skip anything over 50 MB rather than stall the pipeline.
        if entry.metadata().map(|m| m.len() > 50 * 1024 * 1024).unwrap_or(true) {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else { continue };
        let found = parser(&content, &rel);
        if !found.is_empty() {
            lockfiles.push(rel);
            packages.extend(found);
        }
    }

    let mut seen = HashSet::new();
    packages.retain(|p| seen.insert((p.ecosystem, p.name.clone(), p.version.clone())));
    lockfiles.sort();
    (packages, lockfiles)
}

/// 1-based line of the first occurrence of `needle`, or 1.
fn line_of(content: &str, needle: &str) -> usize {
    content.find(needle).map(|pos| content[..pos].matches('\n').count() + 1).unwrap_or(1)
}

fn pkg(ecosystem: &'static str, name: &str, version: &str, lockfile: &str, line: usize) -> LockedPackage {
    LockedPackage { ecosystem, name: name.to_string(), version: version.to_string(), lockfile: lockfile.to_string(), line }
}

pub fn parse_package_lock(content: &str, path: &str) -> Vec<LockedPackage> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(content) else { return Vec::new() };
    let mut out = Vec::new();
    if let Some(packages) = json.get("packages").and_then(|v| v.as_object()) {
        // lockfileVersion 2/3: keys are install paths such as "node_modules/a/node_modules/@s/b".
        for (key, entry) in packages {
            let Some(idx) = key.rfind("node_modules/") else { continue };
            if entry.get("link").and_then(|v| v.as_bool()) == Some(true) {
                continue;
            }
            let name = &key[idx + "node_modules/".len()..];
            if let Some(version) = entry.get("version").and_then(|v| v.as_str()) {
                out.push(pkg("npm", name, version, path, line_of(content, &format!("\"{}\"", key))));
            }
        }
    } else if let Some(deps) = json.get("dependencies").and_then(|v| v.as_object()) {
        // lockfileVersion 1: nested "dependencies" maps.
        let mut stack: Vec<&serde_json::Map<String, serde_json::Value>> = vec![deps];
        while let Some(map) = stack.pop() {
            for (name, entry) in map {
                if let Some(version) = entry.get("version").and_then(|v| v.as_str()) {
                    out.push(pkg("npm", name, version, path, line_of(content, &format!("\"{}\": {{", name))));
                }
                if let Some(nested) = entry.get("dependencies").and_then(|v| v.as_object()) {
                    stack.push(nested);
                }
            }
        }
    }
    out
}

/// Yarn classic (`version "1.2.3"`) and Berry (`version: 1.2.3`) lockfiles.
pub fn parse_yarn_lock(content: &str, path: &str) -> Vec<LockedPackage> {
    let mut out = Vec::new();
    let mut current: Option<(String, usize)> = None;
    for (idx, line) in content.lines().enumerate() {
        if !line.starts_with(' ') && line.trim_end().ends_with(':') && !line.starts_with('#') {
            // Header: `"@scope/pkg@^1.0.0", "@scope/pkg@npm:^1.1.0":` — the name is the first spec minus its range.
            let first = line.trim_end_matches(':').split(',').next().unwrap_or("").trim().trim_matches('"');
            let name = match first.char_indices().skip(1).find(|&(_, c)| c == '@') {
                Some((at, _)) => &first[..at],
                None => first,
            };
            current = (!name.is_empty() && name != "__metadata").then(|| (name.to_string(), idx + 1));
            continue;
        }
        let trimmed = line.trim();
        if let Some((name, header_line)) = &current {
            let version = trimmed
                .strip_prefix("version \"")
                .and_then(|v| v.strip_suffix('"'))
                .or_else(|| trimmed.strip_prefix("version: ").map(|v| v.trim_matches('"')));
            if let Some(version) = version {
                out.push(pkg("npm", name, version, path, *header_line));
                current = None;
            }
        }
    }
    out
}

/// `[[package]]` tables with `name` and `version` (Cargo.lock, poetry.lock, uv.lock).
pub fn parse_toml_packages(content: &str, path: &str, ecosystem: &'static str, registry_only: bool) -> Vec<LockedPackage> {
    let Ok(doc) = content.parse::<toml::Table>() else { return Vec::new() };
    let Some(list) = doc.get("package").and_then(|v| v.as_array()) else { return Vec::new() };
    list.iter()
        .filter_map(|p| {
            let table = p.as_table()?;
            // Cargo workspace members have no `source`; they are this project, not a dependency.
            if registry_only && !table.get("source").and_then(|s| s.as_str()).is_some_and(|s| s.starts_with("registry+")) {
                return None;
            }
            let name = table.get("name")?.as_str()?;
            let version = table.get("version")?.as_str()?;
            Some(pkg(ecosystem, name, version, path, line_of(content, &format!("name = \"{}\"", name))))
        })
        .collect()
}

pub fn parse_pipfile_lock(content: &str, path: &str) -> Vec<LockedPackage> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(content) else { return Vec::new() };
    let mut out = Vec::new();
    for section in ["default", "develop"] {
        let Some(map) = json.get(section).and_then(|v| v.as_object()) else { continue };
        for (name, entry) in map {
            if let Some(version) = entry.get("version").and_then(|v| v.as_str()).and_then(|v| v.strip_prefix("==")) {
                out.push(pkg("PyPI", name, version, path, line_of(content, &format!("\"{}\": {{", name))));
            }
        }
    }
    out
}

/// go.sum lists every module version in the build graph; `/go.mod` lines duplicate a version.
pub fn parse_go_sum(content: &str, path: &str) -> Vec<LockedPackage> {
    let mut out = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        let mut fields = line.split_whitespace();
        let (Some(module), Some(version)) = (fields.next(), fields.next()) else { continue };
        let version = version.trim_end_matches("/go.mod");
        out.push(pkg("Go", module, version.trim_start_matches('v'), path, idx + 1));
    }
    out
}

/// Only exact pins (`name==1.2.3`) say which version is installed; ranges are skipped rather than guessed.
pub fn parse_requirements_pins(content: &str, path: &str) -> Vec<LockedPackage> {
    let mut out = Vec::new();
    for (idx, raw) in content.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        let Some((name, version)) = line.split_once("==") else { continue };
        let name = name.split('[').next().unwrap_or(name).trim();
        let version = version.split([';', ' ', ',']).next().unwrap_or("").trim();
        if !name.is_empty() && !version.is_empty() && !version.contains('*') {
            out.push(pkg("PyPI", name, version, path, idx + 1));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_npm_v3_and_v1_lockfiles() {
        let v3 = r#"{"lockfileVersion":3,"packages":{"":{"name":"app"},"node_modules/lodash":{"version":"4.17.20"},"node_modules/a/node_modules/@s/b":{"version":"1.0.0"},"node_modules/local":{"link":true}}}"#;
        let got = parse_package_lock(v3, "package-lock.json");
        assert!(got.contains(&pkg("npm", "lodash", "4.17.20", "package-lock.json", 1)));
        assert!(got.iter().any(|p| p.name == "@s/b" && p.version == "1.0.0"));
        assert!(!got.iter().any(|p| p.name == "local"));

        let v1 = r#"{"lockfileVersion":1,"dependencies":{"minimist":{"version":"0.0.8","dependencies":{"deep":{"version":"2.0.0"}}}}}"#;
        let names: Vec<_> = parse_package_lock(v1, "p").into_iter().map(|p| p.name).collect();
        assert!(names.contains(&"minimist".to_string()) && names.contains(&"deep".to_string()));
    }

    #[test]
    fn parses_yarn_classic_and_berry() {
        let classic = "\"@babel/core@^7.0.0\", \"@babel/core@^7.1.0\":\n  version \"7.1.2\"\n  resolved \"x\"\n\nlodash@^4.0.0:\n  version \"4.17.15\"\n";
        let got = parse_yarn_lock(classic, "yarn.lock");
        assert_eq!(got.iter().map(|p| (p.name.as_str(), p.version.as_str())).collect::<Vec<_>>(), vec![("@babel/core", "7.1.2"), ("lodash", "4.17.15")]);
        assert_eq!(got[1].line, 5);

        let berry = "__metadata:\n  version: 6\n\n\"left-pad@npm:^1.3.0\":\n  version: 1.3.0\n";
        let got = parse_yarn_lock(berry, "yarn.lock");
        assert_eq!(got.iter().map(|p| (p.name.as_str(), p.version.as_str())).collect::<Vec<_>>(), vec![("left-pad", "1.3.0")]);
    }

    #[test]
    fn parses_cargo_poetry_go_and_requirement_pins() {
        let cargo = "[[package]]\nname = \"app\"\nversion = \"0.1.0\"\n\n[[package]]\nname = \"time\"\nversion = \"0.1.40\"\nsource = \"registry+https://github.com/rust-lang/crates.io-index\"\n";
        let got = parse_toml_packages(cargo, "Cargo.lock", "crates.io", true);
        assert_eq!(got, vec![pkg("crates.io", "time", "0.1.40", "Cargo.lock", 6)]);

        let poetry = "[[package]]\nname = \"Django\"\nversion = \"3.2.0\"\n";
        assert_eq!(parse_toml_packages(poetry, "poetry.lock", "PyPI", false)[0].name, "Django");

        let go = "github.com/gin-gonic/gin v1.6.0 h1:abc=\ngithub.com/gin-gonic/gin v1.6.0/go.mod h1:def=\n";
        let got = parse_go_sum(go, "go.sum");
        assert!(got.iter().all(|p| p.version == "1.6.0" && p.ecosystem == "Go"));

        let req = "Django==3.2.0  # pinned\nrequests>=2.0\nuvicorn[standard]==0.20.0; python_version>'3.8'\n";
        let got = parse_requirements_pins(req, "requirements.txt");
        assert_eq!(got.iter().map(|p| (p.name.as_str(), p.version.as_str())).collect::<Vec<_>>(), vec![("Django", "3.2.0"), ("uvicorn", "0.20.0")]);
    }
}
