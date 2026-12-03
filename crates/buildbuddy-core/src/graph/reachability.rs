//! Files that no import chain from an entry point reaches. Reported as inferred: code can also be
//! loaded by frameworks, plugins or scripts that static imports do not show.

use std::collections::{HashMap, HashSet, VecDeque};

use super::model::ImportEdge;
use crate::arch::model::EntryPoint;

const CODE_EXTENSIONS: &[&str] = &[".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".py"];

/// Directories and files that are loaded by convention rather than by import.
const EXEMPT_DIR_SEGMENTS: &[&str] = &[
    "pages", "app", "routes", "api", "scripts", "bin", "migrations", "public", "docs", "examples", "e2e",
    "cypress", "playwright", ".storybook", "stories", "plugins", "commands", "seeds", "fixtures", "__mocks__",
];

/// If more than this share of eligible files looks unreachable, entry detection probably missed the real roots.
const MAX_UNREACHABLE_SHARE: f64 = 0.4;

fn norm(path: &str) -> String {
    path.replace('\\', "/").trim_start_matches("./").to_string()
}

fn is_code(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    CODE_EXTENSIONS.iter().any(|e| lower.ends_with(e)) && !lower.ends_with(".d.ts")
}

fn is_exempt(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    !lower.contains('/') // root-level files are usually tool configs or scripts
        || crate::scanner::ignore::is_test_or_fixture_path(path)
        || name.contains(".config.")
        || name.contains(".stories.")
        || matches!(name, "__init__.py" | "__main__.py" | "conftest.py" | "setup.py" | "manage.py" | "wsgi.py" | "asgi.py")
        || lower.split('/').rev().skip(1).any(|seg| EXEMPT_DIR_SEGMENTS.contains(&seg))
}

/// Files a package.json `main`, `bin` or start script points at, relative to the project root.
fn manifest_targets(entry: &EntryPoint) -> Vec<String> {
    let dir = match entry.file_path.replace('\\', "/").rsplit_once('/') {
        Some((d, _)) => format!("{}/", d),
        None => String::new(),
    };
    let value = entry.snippet.split_once(':').map(|(_, v)| v.trim().trim_matches('"')).unwrap_or("");
    value
        .split_whitespace()
        .map(|token| token.trim_matches(|c| c == '"' || c == '\''))
        .filter(|token| is_code(token))
        .map(|token| norm(&format!("{}{}", dir, token.trim_start_matches("./"))))
        .collect()
}

/// Code files (TS/JS/Python) that no import chain from `entry_points` or `extra_roots` reaches.
pub fn unreachable_files(
    files: &[String],
    edges: &[ImportEdge],
    entry_points: &[EntryPoint],
    extra_roots: &[String],
) -> Vec<String> {
    let code: HashSet<String> = files.iter().map(|f| norm(f)).filter(|f| is_code(f)).collect();

    let mut roots: Vec<String> = extra_roots.iter().map(|r| norm(r)).collect();
    for entry in entry_points {
        if entry.file_path.to_ascii_lowercase().ends_with("package.json") {
            roots.extend(manifest_targets(entry));
        } else {
            roots.push(norm(&entry.file_path));
        }
    }
    // Conventionally loaded files are entry points too: everything they import is used.
    roots.extend(code.iter().filter(|f| is_exempt(f)).cloned());

    let mut graph: HashMap<String, Vec<String>> = HashMap::new();
    for edge in edges {
        if let Some(target) = &edge.target_file_path {
            graph.entry(norm(&edge.source_file_path)).or_default().push(norm(target));
        }
    }

    let mut seen: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<String> = roots.into_iter().filter(|r| code.contains(r)).collect();
    let real_roots = queue.iter().filter(|r| !is_exempt(r)).count();
    if real_roots == 0 {
        return Vec::new();
    }
    while let Some(file) = queue.pop_front() {
        if !seen.insert(file.clone()) {
            continue;
        }
        for next in graph.get(&file).into_iter().flatten() {
            if !seen.contains(next) {
                queue.push_back(next.clone());
            }
        }
    }

    let eligible: Vec<&String> = code.iter().filter(|f| !is_exempt(f)).collect();
    let mut unreachable: Vec<String> = eligible.iter().filter(|f| !seen.contains(f.as_str())).map(|f| (*f).clone()).collect();
    if eligible.is_empty() || unreachable.len() as f64 > eligible.len() as f64 * MAX_UNREACHABLE_SHARE {
        return Vec::new();
    }
    unreachable.sort();
    unreachable
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arch::model::Confidence;
    use crate::graph::ResolutionStatus;

    fn edge(from: &str, to: &str) -> ImportEdge {
        ImportEdge {
            source_file_id: 0,
            source_file_path: from.into(),
            target_file_id: Some(0),
            target_file_path: Some(to.into()),
            target_module: to.into(),
            imported_name: "x".into(),
            is_type_only: false,
            line_number: 1,
            resolution_status: ResolutionStatus::Internal,
            source_evidence_id: None,
        }
    }

    fn entry(path: &str, snippet: &str) -> EntryPoint {
        EntryPoint {
            name: "e".into(),
            entry_type: "main".into(),
            file_path: path.into(),
            start_line: 1,
            end_line: 1,
            snippet: snippet.into(),
            confidence: Confidence::Static,
        }
    }

    fn files(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn follows_imports_from_manifest_targets_and_exempts_conventional_files() {
        let all = files(&[
            "package.json", "vite.config.ts",
            "src/main.ts", "src/app.ts", "src/util.ts", "src/types.d.ts",
            "src/old/legacy.ts", "src/util.test.ts", "src/pages/about.tsx", "src/pages/helper.ts",
            "src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts",
        ]);
        let edges = vec![
            edge("src/main.ts", "src/app.ts"),
            edge("src/app.ts", "src/util.ts"),
            edge("src/pages/about.tsx", "src/pages/helper.ts"),
            edge("src/app.ts", "src/a.ts"),
            edge("src/app.ts", "src/b.ts"),
            edge("src/app.ts", "src/c.ts"),
            edge("src/app.ts", "src/d.ts"),
        ];
        let entries = vec![entry("package.json", "\"main\": \"./src/main.ts\"")];
        assert_eq!(unreachable_files(&all, &edges, &entries, &[]), vec!["src/old/legacy.ts".to_string()]);
    }

    #[test]
    fn stays_silent_without_entry_points_or_when_most_files_look_unused() {
        let all = files(&["src/main.ts", "src/a.ts", "src/b.ts", "src/c.ts"]);
        assert!(unreachable_files(&all, &[], &[], &[]).is_empty());
        // Entry found but it imports nothing: 3 of 4 files "unreachable" means the roots were missed.
        assert!(unreachable_files(&all, &[], &[entry("src/main.ts", "")], &[]).is_empty());
    }
}
