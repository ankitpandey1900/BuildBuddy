#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthFinding {
    pub file_path: String,
    pub line_number: usize,
    pub category: &'static str,
    pub rule: &'static str,
    pub severity: &'static str,
    pub confidence: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub evidence_snippet: &'static str,
}

pub struct SecretDetector;

impl SecretDetector {
    /// Runs deterministic source rules. Credential values are never returned.
    pub fn scan(files: &[(String, &str)]) -> Vec<HealthFinding> {
        let mut findings = Vec::new();

        for (file_path, content) in files {
            if Self::is_excluded_path(file_path) {
                continue;
            }
            let lines: Vec<&str> = content.lines().collect();
            let mut in_block_comment = false;

            for (index, line) in lines.iter().enumerate() {
                let trimmed = line.trim();
                if in_block_comment {
                    if let Some((_, after)) = trimmed.split_once("*/") {
                        in_block_comment = false;
                        if after.trim().is_empty() {
                            continue;
                        }
                    } else {
                        continue;
                    }
                }
                if trimmed.starts_with("/*") {
                    if !trimmed.contains("*/") {
                        in_block_comment = true;
                    }
                    continue;
                }
                if trimmed.is_empty() || Self::is_comment_line(trimmed) {
                    continue;
                }

                let line_number = index + 1;
                if let Some(finding) = Self::credential_finding(file_path, line, line_number) {
                    findings.push(finding);
                }
                if let Some(finding) = Self::unsafe_pattern_finding(file_path, line, line_number) {
                    findings.push(finding);
                }
                if Self::is_unhandled_async_operation(&lines, index) {
                    findings.push(Self::finding(file_path, line_number, "dead_code", "missing_error_handling", "low", "inferred", "Async operation without nearby error handling", "An async network or file operation has no nearby try/catch marker. Review whether failures are handled by this function or its caller.", "Async operation pattern"));
                }
                if Self::is_unreachable_after(&lines, index) {
                    findings.push(Self::finding(file_path, line_number + 1, "dead_code", "unreachable_after_terminator", "medium", "static", "Potential unreachable statement", "A statement follows a terminating control-flow statement in the same block. Confirm it is not intentionally guarded.", "Control-flow statement"));
                }
            }
        }
        findings
    }

    fn finding(file_path: &str, line_number: usize, category: &'static str, rule: &'static str, severity: &'static str, confidence: &'static str, title: &'static str, description: &'static str, evidence_snippet: &'static str) -> HealthFinding {
        HealthFinding { file_path: file_path.to_string(), line_number, category, rule, severity, confidence, title, description, evidence_snippet }
    }

    fn is_excluded_path(path: &str) -> bool {
        let normalized = path.replace('\\', "/").to_ascii_lowercase();
        let file_name = normalized.rsplit('/').next().unwrap_or(&normalized);
        normalized.contains("/__tests__/")
            || normalized.contains("/__mocks__/")
            || normalized.contains("/fixtures/")
            || normalized.contains("android/app/src/main/assets/")
            || normalized.contains("ios/app/app/public/")
            || file_name == "sw.js"
            || file_name.starts_with("workbox-")
            || file_name.contains(".test.")
            || file_name.contains(".spec.")
            || file_name.ends_with(".min.js")
            || file_name.ends_with(".min.css")
            || file_name.ends_with(".bundle.js")
            || file_name.ends_with(".chunk.js")
            || file_name.ends_with(".md")
            || file_name.ends_with(".lock")
    }

    fn is_comment_line(trimmed: &str) -> bool {
        trimmed.starts_with("//") || trimmed.starts_with('#') || trimmed.starts_with('*')
    }

    fn has_token_boundary(haystack: &str, needle: &str) -> bool {
        let mut offset = 0;
        while let Some(pos) = haystack[offset..].find(needle) {
            let abs = offset + pos;
            let prev = haystack[..abs].chars().next_back();
            if prev.map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_') {
                return true;
            }
            offset = abs + needle.len();
        }
        false
    }

    fn has_aws_access_key_id(line: &str) -> bool {
        let mut offset = 0;
        while let Some(pos) = line[offset..].find("AKIA") {
            let abs = offset + pos;
            let prev_ok = line[..abs].chars().next_back().map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_');
            let tail: String = line[abs..].chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
            if prev_ok && tail.len() >= 16 && tail[4..].chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
                return true;
            }
            offset = abs + 4;
        }
        false
    }

    fn credential_finding(file_path: &str, line: &str, line_number: usize) -> Option<HealthFinding> {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("-----begin") && lower.contains("private key-----") {
            return Some(Self::finding(file_path, line_number, "security", "private_key_header", "high", "static", "Potential hardcoded private key", "A private-key header is present in source. Review the source and move active key material to an approved secret store.", "Sensitive value redacted"));
        }
        if lower.contains("sk_live_") || lower.contains("ghp_") || lower.contains("github_pat_") || lower.contains("xoxb-") || Self::has_aws_access_key_id(trimmed) {
            return Some(Self::finding(file_path, line_number, "security", "known_credential_prefix", "high", "static", "Potential hardcoded credential", "A known credential-shaped prefix is present in source. Review the source and revoke or rotate an active credential.", "Sensitive value redacted"));
        }
        // Ignore type declarations, equality checks, JSX UI inputs/attributes, switch cases, and env lookups.
        if lower.starts_with("type ")
            || lower.starts_with("export type ")
            || lower.starts_with("interface ")
            || lower.starts_with("export interface ")
            || lower.starts_with("case ")
            || trimmed.starts_with('<')
            || lower.contains("process.env")
            || lower.contains("import.meta.env")
            || lower.contains("os.getenv")
            || lower.contains("getenv(")
            || lower.contains("env[")
            || lower.contains("${")
        {
            return None;
        }

        let sep_pos = trimmed.find('=').or_else(|| trimmed.find(": "));
        let Some(pos) = sep_pos else { return None };
        let after_sep = &trimmed[pos..];
        if after_sep.starts_with("==") || after_sep.starts_with("=>") || after_sep.starts_with("= >") {
            return None;
        }
        let lhs_raw = trimmed[..pos].trim_end();
        if lhs_raw.ends_with('!') || lhs_raw.ends_with('=') || lhs_raw.ends_with('<') || lhs_raw.ends_with('>') {
            return None;
        }
        let lhs_ident: String = lhs_raw
            .split(':')
            .next()
            .unwrap_or(lhs_raw)
            .split_whitespace()
            .last()
            .unwrap_or_default()
            .trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .to_ascii_lowercase();

        let is_sensitive_ident = [
            "api_key",
            "apikey",
            "secret",
            "client_secret",
            "jwt_secret",
            "auth_secret",
            "password",
            "access_token",
            "auth_token",
            "private_key",
        ]
        .iter()
        .any(|key| lhs_ident == *key || lhs_ident.ends_with(&format!("_{}", key)) || lhs_ident.ends_with(key));

        if !is_sensitive_ident {
            return None;
        }

        let rhs = trimmed[pos + 1..].trim_start();
        let rhs_quote = rhs.chars().next()?;
        if rhs_quote != '\'' && rhs_quote != '"' {
            return None;
        }
        let rest = &rhs[1..];
        let end_quote = rest.find(rhs_quote)?;
        let literal_val = &rest[..end_quote];

        // Exclude empty strings, placeholder/mask text, routes, and human-readable validation copy with spaces.
        if literal_val.len() < 4
            || literal_val.contains(' ')
            || literal_val.starts_with('/')
            || literal_val.chars().all(|c| c == '*' || c == '•' || c == '-')
        {
            return None;
        }

        Some(Self::finding(
            file_path,
            line_number,
            "security",
            "literal_sensitive_assignment",
            "medium",
            "static",
            "Potential literal sensitive assignment",
            "A sensitive variable appears to receive a literal value. Review the source and use an approved secret store if the value is active.",
            "Sensitive value redacted",
        ))
    }

    fn unsafe_pattern_finding(file_path: &str, line: &str, line_number: usize) -> Option<HealthFinding> {
        let lower = line.trim().to_ascii_lowercase();
        if Self::has_token_boundary(&lower, "eval(") || Self::has_token_boundary(&lower, "new function(") {
            return Some(Self::finding(file_path, line_number, "security", "dynamic_code_execution", "high", "static", "Dynamic code execution", "Dynamic code execution is present. Verify that untrusted input cannot reach this operation.", "Dynamic code execution pattern"));
        }
        if lower.contains("dangerouslysetinnerhtml") || lower.contains(".innerhtml =") || lower.contains(".innerhtml=") {
            return Some(Self::finding(file_path, line_number, "security", "unsafe_html_sink", "medium", "static", "Unsafe HTML rendering sink", "An HTML rendering sink is present. Verify that its input is trusted or sanitized.", "HTML rendering sink"));
        }
        if lower.contains("verify=false") || lower.contains("ssl_verify=false") || lower.contains("rejectunauthorized: false") || lower.contains("rejectunauthorized:false") {
            return Some(Self::finding(file_path, line_number, "security", "tls_verification_disabled", "high", "static", "TLS verification disabled", "TLS certificate verification appears disabled. Do not use this setting for production traffic.", "TLS verification setting"));
        }
        None
    }

    fn is_unreachable_after(lines: &[&str], index: usize) -> bool {
        let current = lines[index].trim();
        let terminates = current.starts_with("return ") || current == "return;" || current.starts_with("throw ") || current.starts_with("panic!(");
        if !terminates {
            return false;
        }
        // Multi-line expressions (e.g. `return (\n  <div>...`, `return {\n  ok: true`, `return items.map(`) continue on the next line.
        if current.ends_with('(')
            || current.ends_with('{')
            || current.ends_with('[')
            || current.ends_with(',')
            || current.ends_with("&&")
            || current.ends_with("||")
            || current.ends_with('?')
            || current.ends_with(':')
            || current.ends_with('+')
            || current.ends_with("=>")
            || current.ends_with('<')
        {
            return false;
        }
        let open_parens = current.matches('(').count();
        let close_parens = current.matches(')').count();
        let open_braces = current.matches('{').count();
        let close_braces = current.matches('}').count();
        let open_brackets = current.matches('[').count();
        let close_brackets = current.matches(']').count();
        if open_parens > close_parens || open_braces > close_braces || open_brackets > close_brackets {
            return false;
        }

        let Some(next) = lines.get(index + 1).map(|line| line.trim()) else { return false };
        !next.is_empty()
            && !Self::is_comment_line(next)
            && !next.starts_with("/*")
            && !next.starts_with('}')
            && !next.starts_with(')')
            && !next.starts_with(']')
            && !next.starts_with('<')
            && !next.starts_with('.')
            && !next.starts_with('?')
            && !next.starts_with(':')
            && !next.starts_with("&&")
            && !next.starts_with("||")
            && !next.starts_with(',')
            && !next.starts_with(';')
            && !next.starts_with("else")
            && !next.starts_with("catch")
            && !next.starts_with("finally")
            && !next.starts_with("case ")
            && !next.starts_with("default:")
    }

    fn is_unhandled_async_operation(lines: &[&str], index: usize) -> bool {
        let line = lines[index].to_ascii_lowercase();
        if !line.contains("await ") || !(Self::has_token_boundary(&line, "fetch(") || line.contains("axios.") || line.contains("read_to_string") || Self::has_token_boundary(&line, "readfile(")) {
            return false;
        }
        let start = index.saturating_sub(15);
        let end = (index + 3).min(lines.len().saturating_sub(1));
        !lines[start..=end].iter().any(|candidate| {
            let lower = candidate.to_ascii_lowercase();
            lower.contains("try {") || lower.contains("try{") || lower.contains("try:") || lower.contains(".catch(")
        })
    }
}

#[cfg(test)]
mod tests {
    use super::SecretDetector;

    #[test]
    fn finds_rules_without_returning_credential_values() {
        let f = SecretDetector::scan(&[(
            "src/config.ts".to_string(),
            "const api_key = 'not-for-output';\neval(input);\nawait fetch('/orders');\nreturn result;\nconsole.log('never');",
        )]);
        assert!(f.iter().any(|item| item.rule == "literal_sensitive_assignment" && item.evidence_snippet == "Sensitive value redacted"));
        assert!(f.iter().any(|item| item.rule == "dynamic_code_execution"));
        assert!(f.iter().any(|item| item.rule == "missing_error_handling"));
        assert!(f.iter().any(|item| item.rule == "unreachable_after_terminator"));
    }

    #[test]
    fn excludes_environment_references_and_certificates() {
        let f = SecretDetector::scan(&[(
            "src/config.ts".to_string(),
            "const password = process.env.PASSWORD;\n-----BEGIN CERTIFICATE-----",
        )]);
        assert!(!f.iter().any(|item| item.category == "security"));
    }

    #[test]
    fn ignores_jsx_multiline_returns_substrings_ui_copy_and_tests() {
        let f = SecretDetector::scan(&[
            (
                "src/components/Card.tsx".to_string(),
                "export function Card() {\n  const errorMsg = \"Password must be at least 8 chars\";\n  const blank = { password: \"\" };\n  // const secret = 'comment-only-value';\n  handleRetrieval();\n  return (\n    <div>Hello</div>\n  );\n}",
            ),
            (
                "src/auth.test.ts".to_string(),
                "const api_key = 'test-only-value';\neval('1+1');",
            ),
        ]);
        assert!(f.is_empty(), "Expected zero false positives, got: {:?}", f);
    }
}
