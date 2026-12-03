//! Ignore rules: .gitignore, .buildbuddyignore, built-in defaults (node_modules, build output,
//! lockfiles, .env) and test/fixture detection.

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use std::path::Path;

/// Returns true when any directory segment of `path` matches `segment` (case-insensitive).
pub fn has_dir_segment(path: &str, segment: &str) -> bool {
    let normalized = path.replace('\\', "/").to_ascii_lowercase();
    let trimmed = normalized.trim_start_matches("./").trim_start_matches('/');
    let Some((dir_part, _)) = trimmed.rsplit_once('/') else {
        return false;
    };
    let seg = segment.to_ascii_lowercase();
    dir_part.split('/').any(|part| part == seg)
}

/// Returns true for test or fixture source paths (`fixtures/`, `__tests__/`, `__mocks__/`, `*.test.*`, `*.spec.*`).
pub fn is_test_or_fixture_path(path: &str) -> bool {
    let normalized = path.replace('\\', "/").to_ascii_lowercase();
    let trimmed = normalized.trim_start_matches("./").trim_start_matches('/');
    let file_name = trimmed.rsplit('/').next().unwrap_or(trimmed);
    let in_special_dir = trimmed
        .rsplit_once('/')
        .map(|(dir_part, _)| {
            dir_part
                .split('/')
                .any(|part| matches!(part, "fixtures" | "__tests__" | "__mocks__"))
        })
        .unwrap_or(false);
    in_special_dir || file_name.contains(".test.") || file_name.contains(".spec.")
}

pub struct IgnoreFilter {
    matcher: Gitignore,
}

impl IgnoreFilter {
    pub fn new(project_root: &Path, custom_patterns: &[String]) -> Self {
        let mut builder = GitignoreBuilder::new(project_root);

        // Always ignored folders & files
        let default_ignores = [
            ".git",
            "node_modules",
            "target",
            "dist",
            "build",
            ".next",
            ".nuxt",
            "__pycache__",
            ".venv",
            "venv",
            "env",
            ".env",
            ".DS_Store",
            "Thumbs.db",
            "*.pyc",
            "*.pyo",
            "*.pyd",
            "*.lock",
            "package-lock.json",
            "pnpm-lock.yaml",
            "yarn.lock",
            // Android & iOS build outputs & bundled web assets
            ".gradle",
            "android/.gradle",
            "android/build",
            "android/app/build",
            "android/app/src/main/assets",
            "ios/build",
            "ios/Pods",
            "ios/App/App/public",
            "Pods",
            "DerivedData",
            "ios/DerivedData",
            "*.apk",
            "*.aab",
            "*.aar",
            "*.dex",
            "*.ipa",
            "*.xcarchive",
            "*.dSYM",
            // Generated / minified bundles & service workers
            "public/sw.js",
            "sw.js",
            "workbox-*.js",
            "*.min.js",
            "*.min.css",
            "*.bundle.js",
            "*.chunk.js",
        ];

        for pattern in default_ignores {
            builder.add_line(None, pattern).ok();
        }

        // Add project's .gitignore if present
        let gitignore_path = project_root.join(".gitignore");
        if gitignore_path.exists() {
            builder.add(&gitignore_path);
        }

        // Add project's .buildbuddyignore if present
        let bb_ignore_path = project_root.join(".buildbuddyignore");
        if bb_ignore_path.exists() {
            builder.add(&bb_ignore_path);
        }

        // Add any user-supplied custom patterns
        for pat in custom_patterns {
            builder.add_line(None, pat).ok();
        }

        let matcher = builder.build().unwrap_or_else(|_| Gitignore::empty());
        Self { matcher }
    }

    pub fn is_ignored(&self, path: &Path, is_dir: bool) -> bool {
        match self.matcher.matched(path, is_dir) {
            ignore::Match::Ignore(_) => true,
            ignore::Match::Whitelist(_) => false,
            ignore::Match::None => false,
        }
    }

    /// True when a changed path is inside the project and neither it nor any parent folder
    /// is ignored. Used to decide whether a file-system event should trigger a re-scan.
    pub fn is_change_relevant(&self, path: &Path) -> bool {
        // matched_path_or_any_parents panics for paths outside the matcher root.
        if !path.starts_with(self.matcher.path()) {
            return false;
        }
        !matches!(
            self.matcher.matched_path_or_any_parents(path, path.is_dir()),
            ignore::Match::Ignore(_)
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn change_relevance_checks_parent_folders_and_root() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        let filter = IgnoreFilter::new(root, &["generated/**".to_string()]);

        assert!(filter.is_change_relevant(&root.join("src/app.ts")));
        assert!(!filter.is_change_relevant(&root.join("node_modules/react/index.js")));
        assert!(!filter.is_change_relevant(&root.join("target/debug/build/x.o")));
        assert!(!filter.is_change_relevant(&root.join(".git/index")));
        assert!(!filter.is_change_relevant(&root.join("generated/api.ts")));
        assert!(!filter.is_change_relevant(&std::env::temp_dir().join("elsewhere.ts")));
    }

    #[test]
    fn test_default_ignores() {
        let dir = tempdir().unwrap();
        let filter = IgnoreFilter::new(dir.path(), &[]);

        assert!(filter.is_ignored(dir.path().join("node_modules").as_path(), true));
        assert!(filter.is_ignored(dir.path().join(".git").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("target").as_path(), true));
        assert!(filter.is_ignored(dir.path().join(".venv").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("file.pyc").as_path(), false));
        assert!(filter.is_ignored(dir.path().join(".gradle").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("android/build").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("android/app/src/main/assets").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("ios/Pods").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("ios/App/App/public").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("DerivedData").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("public/sw.js").as_path(), false));
        assert!(filter.is_ignored(dir.path().join("workbox-abc123.js").as_path(), false));
        assert!(filter.is_ignored(dir.path().join("vendor.min.js").as_path(), false));
        assert!(filter.is_ignored(dir.path().join("app.apk").as_path(), false));
        assert!(filter.is_ignored(dir.path().join("app.ipa").as_path(), false));

        // Normal files should not be ignored
        assert!(!filter.is_ignored(dir.path().join("src/main.rs").as_path(), false));
        assert!(!filter.is_ignored(dir.path().join("package.json").as_path(), false));
    }

    #[test]
    fn test_custom_ignores() {
        let dir = tempdir().unwrap();
        let custom = vec!["*.generated.ts".to_string(), "temp_folder/".to_string()];
        let filter = IgnoreFilter::new(dir.path(), &custom);

        assert!(filter.is_ignored(dir.path().join("foo.generated.ts").as_path(), false));
        assert!(filter.is_ignored(dir.path().join("temp_folder").as_path(), true));
        assert!(!filter.is_ignored(dir.path().join("foo.normal.ts").as_path(), false));
    }

    #[test]
    fn test_gitignore_file_respected() {
        let dir = tempdir().unwrap();
        let gitignore = dir.path().join(".gitignore");
        std::fs::write(&gitignore, "custom_ignored_dir/\n*.secret").unwrap();

        let filter = IgnoreFilter::new(dir.path(), &[]);
        assert!(filter.is_ignored(dir.path().join("custom_ignored_dir").as_path(), true));
        assert!(filter.is_ignored(dir.path().join("key.secret").as_path(), false));
        assert!(!filter.is_ignored(dir.path().join("key.public").as_path(), false));
    }

    #[test]
    fn test_has_dir_segment_and_test_fixture_paths() {
        assert!(has_dir_segment("fixtures/arch-fastapi/routes.py", "fixtures"));
        assert!(has_dir_segment("nested/fixtures/sample.ts", "fixtures"));
        assert!(!has_dir_segment("src/fixtures.ts", "fixtures"));
        assert!(!has_dir_segment("package.json", "fixtures"));

        assert!(is_test_or_fixture_path("fixtures/arch-fastapi/api/routes.py"));
        assert!(is_test_or_fixture_path("__tests__/app.ts"));
        assert!(is_test_or_fixture_path("src/utils/foo.spec.tsx"));
        assert!(!is_test_or_fixture_path("src/fixtures_helper.ts"));
    }
}

