//! Go import resolution using the module path from go.mod.

use std::collections::HashMap;

use super::model::ResolutionStatus;

/// Resolves Go import paths using the module path declared in the root go.mod.
pub struct GoResolver {
    module_path: Option<String>,
    /// Directory (relative, "/"-separated, "" for root) -> its non-test .go files, sorted.
    packages: HashMap<String, Vec<(String, i64)>>,
}

impl GoResolver {
    pub fn new(known_files: &HashMap<String, i64>, go_mod: Option<&str>) -> Self {
        let mut packages: HashMap<String, Vec<(String, i64)>> = HashMap::new();
        for (path, id) in known_files {
            let path = path.replace('\\', "/");
            if !path.ends_with(".go") || path.ends_with("_test.go") {
                continue;
            }
            let dir = path.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
            packages.entry(dir).or_default().push((path, *id));
        }
        for files in packages.values_mut() {
            files.sort();
        }
        Self {
            module_path: go_mod.and_then(parse_module_path),
            packages,
        }
    }

    /// Internal when the import is inside this module and its directory has Go files.
    /// A Go import names a package (a directory), but edges are file-to-file, so the edge
    /// points at the package's first file in path order.
    /// shortcut: one representative file per package; link every file if package-level graphs are added.
    pub fn resolve(&self, import_path: &str) -> (ResolutionStatus, Option<i64>, Option<String>) {
        if let Some(module) = &self.module_path {
            let rel = if import_path == module {
                Some("")
            } else {
                import_path.strip_prefix(module.as_str()).and_then(|r| r.strip_prefix('/'))
            };
            if let Some(dir) = rel {
                return match self.packages.get(dir).and_then(|files| files.first()) {
                    Some((path, id)) => (ResolutionStatus::Internal, Some(*id), Some(path.clone())),
                    None => (ResolutionStatus::Unresolved, None, None),
                };
            }
        }
        // Standard library ("fmt") and third-party modules ("github.com/x/y").
        (ResolutionStatus::External, None, None)
    }
}

/// The `module` line of a go.mod file.
pub fn parse_module_path(go_mod: &str) -> Option<String> {
    go_mod.lines().find_map(|line| {
        let line = line.split("//").next().unwrap_or("").trim();
        let rest = line.strip_prefix("module")?;
        if !rest.starts_with(char::is_whitespace) {
            return None;
        }
        let module = rest.trim().trim_matches('"');
        (!module.is_empty()).then(|| module.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resolver() -> GoResolver {
        let files = HashMap::from([
            ("main.go".to_string(), 1),
            ("internal/db/db.go".to_string(), 2),
            ("internal/db/conn.go".to_string(), 3),
            ("internal/db/db_test.go".to_string(), 4),
        ]);
        GoResolver::new(&files, Some("// app\nmodule example.com/shop // root\n\ngo 1.22\n"))
    }

    #[test]
    fn resolves_module_packages_to_their_first_file() {
        let r = resolver();
        assert_eq!(
            r.resolve("example.com/shop/internal/db"),
            (ResolutionStatus::Internal, Some(3), Some("internal/db/conn.go".to_string()))
        );
        assert_eq!(r.resolve("example.com/shop"), (ResolutionStatus::Internal, Some(1), Some("main.go".to_string())));
        assert_eq!(r.resolve("example.com/shop/missing").0, ResolutionStatus::Unresolved);
    }

    #[test]
    fn treats_stdlib_and_other_modules_as_external() {
        let r = resolver();
        assert_eq!(r.resolve("fmt").0, ResolutionStatus::External);
        assert_eq!(r.resolve("github.com/gin-gonic/gin").0, ResolutionStatus::External);
        // A module whose path merely starts with ours is not ours.
        assert_eq!(r.resolve("example.com/shopping").0, ResolutionStatus::External);
    }

    #[test]
    fn without_go_mod_everything_is_external() {
        let r = GoResolver::new(&HashMap::new(), None);
        assert_eq!(r.resolve("example.com/shop/internal/db").0, ResolutionStatus::External);
        assert_eq!(parse_module_path("modulex foo"), None);
    }
}
