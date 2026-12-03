//! Plain-language description of a file, built only from what the file and the index contain.
//! Nothing here guesses intent from words in the path: every sentence has a data source.

use std::path::Path;

/// What kind of file this is: well-known file names first, then language and convention.
pub fn file_kind(relative_path: &str, renders_ui: bool) -> String {
    let norm = relative_path.replace('\\', "/");
    let lower = norm.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);

    let known = match name {
        "package.json" => Some("npm package manifest: name, scripts and dependencies"),
        "package-lock.json" | "npm-shrinkwrap.json" | "yarn.lock" | "pnpm-lock.yaml" | "cargo.lock" | "poetry.lock" | "uv.lock" | "pipfile.lock" | "go.sum" | "bun.lockb" => {
            Some("Dependency lockfile: the exact versions that get installed")
        }
        "cargo.toml" => Some("Rust package manifest: crate settings and dependencies"),
        "pyproject.toml" => Some("Python project settings and dependencies"),
        "requirements.txt" | "requirements-dev.txt" => Some("Python dependency list"),
        "go.mod" => Some("Go module definition and dependencies"),
        "dockerfile" | "containerfile" => Some("Docker image build instructions"),
        "docker-compose.yml" | "docker-compose.yaml" | "compose.yml" | "compose.yaml" => Some("Docker Compose service definitions"),
        "makefile" | "gnumakefile" => Some("Make build targets"),
        ".gitignore" => Some("Git ignore rules: files git does not track"),
        "license" | "license.md" | "license.txt" | "copying" => Some("License text"),
        "readme.md" | "readme" | "readme.txt" => Some("Project readme"),
        "changelog.md" => Some("Change log"),
        "tauri.conf.json" => Some("Tauri desktop app configuration"),
        "schema.prisma" => Some("Prisma database schema"),
        ".env.example" | ".env.sample" | ".env.template" => Some("Example environment variables (placeholders, safe to commit)"),
        _ => None,
    };
    if let Some(k) = known {
        return k.to_string();
    }
    if name.starts_with("tsconfig") && name.ends_with(".json") {
        return "TypeScript compiler settings".into();
    }
    let config_of = [
        ("vite.config.", "Vite build configuration"),
        ("vitest.config.", "Vitest test runner configuration"),
        ("jest.config.", "Jest test runner configuration"),
        ("tailwind.config.", "Tailwind CSS configuration"),
        ("postcss.config.", "PostCSS configuration"),
        ("next.config.", "Next.js configuration"),
        ("nuxt.config.", "Nuxt configuration"),
        ("webpack.config.", "Webpack build configuration"),
        ("eslint.config.", "ESLint lint rules"),
        (".eslintrc", "ESLint lint rules"),
        (".prettierrc", "Prettier formatting rules"),
        ("babel.config.", "Babel compiler configuration"),
    ];
    if let Some((_, label)) = config_of.iter().find(|(prefix, _)| name.starts_with(prefix)) {
        return (*label).to_string();
    }
    if lower.contains(".github/workflows/") && (name.ends_with(".yml") || name.ends_with(".yaml")) {
        return "GitHub Actions workflow".into();
    }
    if name.ends_with(".prisma") {
        return "Prisma database schema".into();
    }

    let ext = name.rsplit('.').next().unwrap_or("");
    let language = match ext {
        "ts" | "mts" | "cts" | "tsx" => "TypeScript",
        "js" | "mjs" | "cjs" | "jsx" => "JavaScript",
        _ => crate::scanner::classifier::classify_file(Path::new(&norm)).map(|l| l.name).unwrap_or(""),
    };
    if language.is_empty() {
        return format!("{} file", if ext.is_empty() { "Unrecognised" } else { ext });
    }
    if crate::scanner::ignore::is_test_or_fixture_path(&norm) {
        return format!("{} test file", language);
    }
    if renders_ui {
        return format!("React component ({})", language);
    }
    match ext {
        "css" | "scss" | "sass" | "less" => format!("{} stylesheet", language),
        "md" | "markdown" | "txt" | "rst" => format!("{} document", language),
        "json" | "yaml" | "yml" | "toml" | "xml" | "ini" => format!("{} data or configuration file", language),
        "sql" => "SQL script".into(),
        "html" | "htm" => "HTML page".into(),
        _ => format!("{} source file", language),
    }
}

fn is_noise_line(t: &str) -> bool {
    t.is_empty()
        || t.starts_with("#!")
        || t.starts_with("'use ")
        || t.starts_with("\"use ")
        || t.contains("-*- coding")
        || ["eslint-disable", "prettier-ignore", "@ts-nocheck", "@ts-check", "biome-ignore", "noqa", "pragma", "@flow"]
            .iter()
            .any(|k| t.contains(k))
}

fn is_license(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("copyright") || lower.contains("license") || lower.contains("spdx")
}

/// Joins comment lines into readable prose: stops at `@tags`, collapses whitespace, keeps at most ~2 sentences.
fn tidy(lines: &[String]) -> Option<String> {
    let mut words = Vec::new();
    for line in lines {
        let line = line.trim();
        if line.starts_with('@') {
            break;
        }
        words.extend(line.split_whitespace().map(String::from));
    }
    let text = words.join(" ");
    if text.len() < 8 || is_license(&text) {
        return None;
    }
    // Keep it readable in a side panel: first two sentences, hard cap 360 characters.
    let mut end = text.len();
    let mut sentences = 0;
    for (i, c) in text.char_indices() {
        if matches!(c, '.' | '!' | '?') && text[i + 1..].starts_with(' ') {
            sentences += 1;
            if sentences == 2 {
                end = i + 1;
                break;
            }
        }
    }
    let mut out: String = text[..end].chars().take(360).collect();
    if out.len() < text[..end].len() {
        out.push('…');
    }
    Some(out)
}

/// The author's own description at the top of the file: a module docstring, `//!` docs,
/// a leading block comment, or a leading run of line comments. License headers are skipped.
pub fn leading_description(content: &str, relative_path: &str) -> Option<String> {
    let lower_path = relative_path.to_ascii_lowercase();
    let lines: Vec<&str> = content.trim_start_matches('\u{feff}').lines().take(80).collect();

    if lower_path.ends_with(".md") || lower_path.ends_with(".markdown") {
        // First paragraph after the title.
        let mut para = Vec::new();
        for line in &lines {
            let t = line.trim();
            if t.starts_with('#') || t.starts_with("<!--") || t.starts_with('[') || t.starts_with('!') {
                if para.is_empty() {
                    continue;
                }
                break;
            }
            if t.is_empty() {
                if para.is_empty() {
                    continue;
                }
                break;
            }
            para.push(t.to_string());
        }
        return tidy(&para);
    }

    let is_python = lower_path.ends_with(".py") || lower_path.ends_with(".pyi");
    let hash_comments = is_python
        || [".sh", ".bash", ".zsh", ".yml", ".yaml", ".toml", ".rb", ".r", ".ps1", "dockerfile", "makefile"]
            .iter()
            .any(|e| lower_path.ends_with(e));

    let mut i = 0;
    let mut attempts = 0;
    while i < lines.len() && attempts < 3 {
        let t = lines[i].trim();
        if is_noise_line(t) {
            i += 1;
            continue;
        }
        attempts += 1;
        let mut block: Vec<String> = Vec::new();
        if is_python && (t.starts_with("\"\"\"") || t.starts_with("'''") || t.starts_with("r\"\"\"")) {
            let quote = if t.contains("'''") { "'''" } else { "\"\"\"" };
            let first = t.trim_start_matches('r').trim_start_matches(quote);
            if let Some(end) = first.find(quote) {
                block.push(first[..end].to_string());
                i += 1;
            } else {
                block.push(first.to_string());
                i += 1;
                while i < lines.len() {
                    let l = lines[i];
                    if let Some(end) = l.find(quote) {
                        block.push(l[..end].to_string());
                        i += 1;
                        break;
                    }
                    block.push(l.to_string());
                    i += 1;
                }
            }
        } else if t.starts_with("//!") {
            while i < lines.len() && lines[i].trim().starts_with("//!") {
                block.push(lines[i].trim().trim_start_matches("//!").to_string());
                i += 1;
            }
        } else if t.starts_with("/*") {
            let mut first = t.trim_start_matches("/**").trim_start_matches("/*").to_string();
            let closed = first.contains("*/");
            if closed {
                first = first.split("*/").next().unwrap_or("").to_string();
            }
            block.push(first);
            i += 1;
            if !closed {
                while i < lines.len() {
                    let l = lines[i].trim();
                    if let Some(before) = l.split_once("*/").map(|(b, _)| b) {
                        block.push(before.trim_start_matches('*').to_string());
                        i += 1;
                        break;
                    }
                    block.push(l.trim_start_matches('*').to_string());
                    i += 1;
                }
            }
        } else if t.starts_with("//") && !t.starts_with("///") {
            while i < lines.len() && lines[i].trim().starts_with("//") && !lines[i].trim().starts_with("//!") {
                block.push(lines[i].trim().trim_start_matches('/').to_string());
                i += 1;
            }
        } else if hash_comments && t.starts_with('#') && !t.starts_with("#[") && !t.starts_with("#!") {
            while i < lines.len() && lines[i].trim().starts_with('#') {
                block.push(lines[i].trim().trim_start_matches('#').to_string());
                i += 1;
            }
        } else {
            // First code line reached without a description.
            return None;
        }
        if let Some(text) = tidy(&block) {
            return Some(text);
        }
        // Licence or too short: look at the next block.
    }
    None
}

/// Plain verb phrase for a detected side-effect category.
pub fn behaviour_phrase(category: &str) -> Option<&'static str> {
    Some(match category {
        "network" => "Makes network requests",
        "fs" => "Reads or writes files",
        "db" => "Queries or updates a database",
        _ => return None,
    })
}

/// Joins names as "a, b and c", or "a, b, c and 4 more".
pub fn list_names(names: &[String], max: usize) -> String {
    let shown: Vec<&str> = names.iter().take(max).map(String::as_str).collect();
    let rest = names.len().saturating_sub(max);
    match (shown.len(), rest) {
        (0, _) => String::new(),
        (1, 0) => shown[0].to_string(),
        (_, 0) => format!("{} and {}", shown[..shown.len() - 1].join(", "), shown[shown.len() - 1]),
        (_, n) => format!("{} and {} more", shown.join(", "), n),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_kinds_from_conventions_not_keywords() {
        assert_eq!(file_kind("package.json", false), "npm package manifest: name, scripts and dependencies");
        assert_eq!(file_kind("web/tsconfig.node.json", false), "TypeScript compiler settings");
        assert_eq!(file_kind(".github/workflows/ci.yml", false), "GitHub Actions workflow");
        assert_eq!(file_kind("src/components/Overview.tsx", true), "React component (TypeScript)");
        assert_eq!(file_kind("src/components/Overview.test.tsx", true), "TypeScript test file");
        assert_eq!(file_kind("src/api/client.ts", false), "TypeScript source file");
        assert_eq!(file_kind("crates/core/src/lib.rs", false), "Rust source file");
    }

    #[test]
    fn reads_the_authors_own_header_and_skips_licences() {
        let rust = "//! Offline dependency check: lockfile versions matched against OSV.\n//! Second line.\nuse std::path::Path;";
        assert_eq!(leading_description(rust, "src/vuln/mod.rs").as_deref(), Some("Offline dependency check: lockfile versions matched against OSV. Second line."));

        let py = "#!/usr/bin/env python\n# Copyright 2024 Acme. Licensed under MIT.\n\"\"\"Sync invoices from the billing API into the local cache.\n\nRuns hourly.\n\"\"\"\nimport os";
        assert_eq!(leading_description(py, "jobs/sync.py").as_deref(), Some("Sync invoices from the billing API into the local cache. Runs hourly."));

        let ts = "'use client';\n/**\n * Shared date helpers.\n * @module dates\n */\nexport const x = 1;";
        assert_eq!(leading_description(ts, "src/dates.ts").as_deref(), Some("Shared date helpers."));

        let go = "// Package store reads and writes orders.\npackage store";
        assert_eq!(leading_description(go, "store/store.go").as_deref(), Some("Package store reads and writes orders."));

        let md = "# BuildBuddy\n\n![logo](x.png)\n\nA desktop app that maps a codebase offline.\nIt never uploads code.\n\n## Install";
        assert_eq!(leading_description(md, "README.md").as_deref(), Some("A desktop app that maps a codebase offline. It never uploads code."));

        assert_eq!(leading_description("import x from 'y';\n// later comment", "src/a.ts"), None);
    }

    #[test]
    fn lists_names_readably() {
        let n = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(list_names(&n(&["a"]), 3), "a");
        assert_eq!(list_names(&n(&["a", "b"]), 3), "a and b");
        assert_eq!(list_names(&n(&["a", "b", "c", "d", "e"]), 3), "a, b, c and 2 more");
    }
}
