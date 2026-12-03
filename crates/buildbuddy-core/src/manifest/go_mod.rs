//! Reads module requirements from go.mod.

use super::{DependencyType, ManifestDependency};

/// Dependencies from a go.mod `require` directive (single-line or block form).
/// `// indirect` requirements are listed as Optional: Go adds them for transitive needs,
/// so they are not expected to be imported by the project's own code.
pub fn parse_go_mod(content: &str, file_path: &str) -> Vec<ManifestDependency> {
    let mut deps = Vec::new();
    let mut in_require_block = false;

    for (idx, raw) in content.lines().enumerate() {
        let (code, comment) = match raw.split_once("//") {
            Some((c, rest)) => (c.trim(), rest.trim()),
            None => (raw.trim(), ""),
        };

        let spec = if in_require_block {
            if code == ")" {
                in_require_block = false;
                continue;
            }
            code
        } else if let Some(rest) = code.strip_prefix("require") {
            let rest = rest.trim();
            if rest == "(" {
                in_require_block = true;
                continue;
            }
            rest
        } else {
            continue;
        };

        let mut parts = spec.split_whitespace();
        let (Some(name), Some(version)) = (parts.next(), parts.next()) else { continue };
        deps.push(ManifestDependency {
            name: name.trim_matches('"').to_string(),
            version_spec: Some(version.to_string()),
            dep_type: if comment.starts_with("indirect") { DependencyType::Optional } else { DependencyType::Direct },
            source_file: file_path.to_string(),
            line_number: Some(idx + 1),
        });
    }
    deps
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_single_line_and_block_requires() {
        let go_mod = "module example.com/shop\n\ngo 1.22\n\nrequire github.com/google/uuid v1.6.0\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n\tgolang.org/x/text v0.14.0 // indirect\n)\n";
        let deps = parse_go_mod(go_mod, "go.mod");
        let summary: Vec<(&str, &str, &DependencyType, usize)> = deps
            .iter()
            .map(|d| (d.name.as_str(), d.version_spec.as_deref().unwrap(), &d.dep_type, d.line_number.unwrap()))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("github.com/google/uuid", "v1.6.0", &DependencyType::Direct, 5),
                ("github.com/gin-gonic/gin", "v1.10.0", &DependencyType::Direct, 8),
                ("golang.org/x/text", "v0.14.0", &DependencyType::Optional, 9),
            ]
        );
    }
}
