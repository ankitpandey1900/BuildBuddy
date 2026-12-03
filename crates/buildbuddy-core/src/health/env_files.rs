//! Finds `.env` files that git would commit. Only file names are checked; contents are never opened.

use std::path::Path;

use ignore::WalkBuilder;

use super::secrets::HealthFinding;

/// Suffixes that mark a committed template rather than a live environment file.
const TEMPLATE_SUFFIXES: &[&str] = &[".example", ".sample", ".template", ".dist", ".defaults", ".schema"];
const SKIP_DIRS: &[&str] = &["node_modules", ".git", "target", "dist", "build", "vendor", ".venv", "venv"];

/// Finds `.env` files inside a git repository that `.gitignore` does not exclude, so they would be committed.
/// Only file names are inspected; contents are never read.
pub fn scan_env_files(root: &Path) -> Vec<HealthFinding> {
    if !root.join(".git").exists() {
        return Vec::new();
    }
    let mut findings = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_exclude(true)
        .git_global(false)
        .parents(false)
        .max_depth(Some(4))
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !(entry.file_type().is_some_and(|t| t.is_dir()) && SKIP_DIRS.contains(&name.as_ref()))
        })
        .build();

    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        let is_env = name == ".env" || name.starts_with(".env.");
        if !is_env || TEMPLATE_SUFFIXES.iter().any(|s| name.ends_with(s)) {
            continue;
        }
        let rel = entry
            .path()
            .strip_prefix(root)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        findings.push(HealthFinding {
            file_path: rel,
            line_number: 1,
            category: "security",
            rule: "env_file_not_ignored",
            severity: "high",
            confidence: "static",
            title: "Environment file is not ignored by git",
            description: "This .env file is not matched by .gitignore, so it can be committed with the secrets it holds. Add it to .gitignore, and rotate any values that were already pushed.",
            evidence_snippet: "File name only; contents not read",
        });
    }
    findings.sort_by(|a, b| a.file_path.cmp(&b.file_path));
    findings
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn flags_only_unignored_env_files_in_git_repos() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join(".env"), "A=1").unwrap();
        fs::write(root.join(".env.example"), "A=").unwrap();
        fs::create_dir_all(root.join("apps/web")).unwrap();
        fs::write(root.join("apps/web/.env.local"), "B=2").unwrap();

        // Not a git repository: nothing to commit, nothing reported.
        assert!(scan_env_files(root).is_empty());

        fs::create_dir(root.join(".git")).unwrap();
        let paths: Vec<String> = scan_env_files(root).into_iter().map(|f| f.file_path).collect();
        assert_eq!(paths, vec![".env".to_string(), "apps/web/.env.local".to_string()]);

        fs::write(root.join(".gitignore"), ".env*\n!.env.example\n").unwrap();
        assert!(scan_env_files(root).is_empty());
    }
}
