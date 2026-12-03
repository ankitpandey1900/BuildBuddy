//! Line-based security rules: credentials, risky calls, injection patterns, weak crypto, disabled
//! TLS and unreachable code. Secret values are never stored, only "Sensitive value redacted".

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
            let is_rust = file_path.to_ascii_lowercase().ends_with(".rs");
            let is_js_or_py = Self::is_js_or_python_file(file_path);
            let lines: Vec<&str> = content.lines().collect();
            let mut in_block_comment = false;
            let mut pending_cfg_test = false;
            let mut cfg_test_depth: usize = 0;
            let mut in_rust_raw_string: Option<usize> = None;

            for (index, line) in lines.iter().enumerate() {
                let trimmed = line.trim();
                if is_rust {
                    if cfg_test_depth > 0 {
                        let (opens, closes) = Self::count_rust_code_braces(line, &mut in_rust_raw_string);
                        cfg_test_depth = cfg_test_depth.saturating_add(opens).saturating_sub(closes);
                        continue;
                    }
                    if Self::is_cfg_test_attr(trimmed) {
                        pending_cfg_test = true;
                        continue;
                    }
                    if pending_cfg_test {
                        let (opens, closes) = Self::count_rust_code_braces(line, &mut in_rust_raw_string);
                        if opens > 0 {
                            cfg_test_depth = opens.saturating_sub(closes);
                            pending_cfg_test = false;
                            continue;
                        }
                        if trimmed.ends_with(';') {
                            pending_cfg_test = false;
                        }
                    }
                }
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
                if is_js_or_py && Self::is_unhandled_async_operation(&lines, index) {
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
        if crate::scanner::ignore::is_test_or_fixture_path(path) {
            return true;
        }
        let normalized = path.replace('\\', "/").to_ascii_lowercase();
        let file_name = normalized.rsplit('/').next().unwrap_or(&normalized);
        normalized.contains("android/app/src/main/assets/")
            || normalized.contains("ios/app/app/public/")
            || file_name == "sw.js"
            || file_name.starts_with("workbox-")
            || file_name.ends_with(".min.js")
            || file_name.ends_with(".min.css")
            || file_name.ends_with(".bundle.js")
            || file_name.ends_with(".chunk.js")
            || file_name.ends_with(".md")
            || file_name.ends_with(".lock")
    }

    fn is_js_or_python_file(path: &str) -> bool {
        let lower = path.to_ascii_lowercase();
        lower.ends_with(".ts")
            || lower.ends_with(".tsx")
            || lower.ends_with(".js")
            || lower.ends_with(".jsx")
            || lower.ends_with(".mjs")
            || lower.ends_with(".cjs")
            || lower.ends_with(".py")
            || lower.ends_with(".pyw")
    }

    fn is_cfg_test_attr(trimmed: &str) -> bool {
        trimmed.starts_with("#[cfg(test)]") || trimmed.starts_with("#[cfg(all(test,")
    }

    /// Counts `{` and `}` outside Rust line comments, normal strings, and raw strings (`r#"..."#`).
    fn count_rust_code_braces(line: &str, in_raw_hashes: &mut Option<usize>) -> (usize, usize) {
        let bytes = line.as_bytes();
        let mut i = 0;
        let mut opens = 0usize;
        let mut closes = 0usize;

        while i < bytes.len() {
            if let Some(hashes) = *in_raw_hashes {
                if bytes[i] == b'"'
                    && i + 1 + hashes <= bytes.len()
                    && bytes[i + 1..i + 1 + hashes].iter().all(|&b| b == b'#')
                {
                    *in_raw_hashes = None;
                    i += 1 + hashes;
                } else {
                    i += 1;
                }
                continue;
            }
            if bytes[i] == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
                break;
            }
            if bytes[i] == b'r' {
                let mut h = 0usize;
                let mut j = i + 1;
                while j < bytes.len() && bytes[j] == b'#' {
                    h += 1;
                    j += 1;
                }
                if j < bytes.len()
                    && bytes[j] == b'"'
                    && (i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_'))
                {
                    *in_raw_hashes = Some(h);
                    i = j + 1;
                    continue;
                }
            }
            if bytes[i] == b'"' {
                i += 1;
                while i < bytes.len() {
                    if bytes[i] == b'\\' {
                        i += 2;
                        continue;
                    }
                    if bytes[i] == b'"' {
                        i += 1;
                        break;
                    }
                    i += 1;
                }
                continue;
            }
            if bytes[i] == b'{' {
                opens += 1;
            } else if bytes[i] == b'}' {
                closes += 1;
            }
            i += 1;
        }
        (opens, closes)
    }

    fn is_comment_line(trimmed: &str) -> bool {
        trimmed.starts_with("//") || trimmed.starts_with('#') || trimmed.starts_with('*')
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

    /// Provider token formats: (prefix, minimum characters after the prefix, case-sensitive).
    /// Lengths sit at or below each provider's real token length so short identifiers do not match.
    const SECRET_PREFIXES: &'static [(&'static str, usize, bool)] = &[
        ("sk_live_", 10, false),     // Stripe secret key
        ("rk_live_", 10, false),     // Stripe restricted key
        ("ghp_", 30, false),         // GitHub personal token
        ("gho_", 30, false),         // GitHub OAuth token
        ("ghu_", 30, false),         // GitHub user-to-server token
        ("ghs_", 30, false),         // GitHub server-to-server token
        ("ghr_", 30, false),         // GitHub refresh token
        ("github_pat_", 20, false),  // GitHub fine-grained token
        ("glpat-", 20, false),       // GitLab personal token
        ("xoxb-", 10, false),        // Slack bot token
        ("xoxp-", 10, false),        // Slack user token
        ("xoxa-", 10, false),        // Slack app token
        ("xapp-", 10, false),        // Slack app-level token
        ("sk-ant-", 30, false),      // Anthropic API key
        ("sk-proj-", 30, false),     // OpenAI project key
        ("sk-", 40, true),           // OpenAI legacy key
        ("AIza", 35, true),          // Google API key
        ("npm_", 36, false),         // npm access token
        ("shpat_", 32, false),       // Shopify admin token
        ("hf_", 30, true),           // Hugging Face token
        ("SG.", 20, true),           // SendGrid API key
    ];

    fn has_prefixed_secret(line: &str) -> bool {
        let lower = line.to_ascii_lowercase();
        for &(prefix, min_tail, case_sensitive) in Self::SECRET_PREFIXES {
            let (haystack, needle) = if case_sensitive {
                (line, prefix.to_string())
            } else {
                (lower.as_str(), prefix.to_ascii_lowercase())
            };
            let mut offset = 0;
            while let Some(pos) = haystack[offset..].find(&needle) {
                let abs = offset + pos;
                let prev = line[..abs].chars().next_back();
                let prev_ok = prev.map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_');
                let tail_len = line[abs + needle.len()..]
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .count();
                if prev_ok && tail_len >= min_tail {
                    return true;
                }
                offset = abs + needle.len();
            }
        }
        false
    }

    /// A JSON Web Token: three base64url segments, the first two starting with `eyJ` (`{"`).
    fn has_jwt(line: &str) -> bool {
        let mut offset = 0;
        while let Some(pos) = line[offset..].find("eyJ") {
            let abs = offset + pos;
            let prev_ok = line[..abs].chars().next_back().map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_' && c != '-');
            let token: String = line[abs..]
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .collect();
            let parts: Vec<&str> = token.split('.').collect();
            if prev_ok && parts.len() == 3 && parts.iter().all(|p| p.len() >= 10) && parts[1].starts_with("eyJ") {
                return true;
            }
            offset = abs + 3;
        }
        false
    }

    fn has_private_key_header(line: &str) -> bool {
        let lower = line.to_ascii_lowercase();
        let mut offset = 0;
        while let Some(pos) = lower[offset..].find("-----begin") {
            let abs = offset + pos;
            let rest = &lower[abs + "-----begin".len()..];
            if let Some(end_idx) = rest.find("private key-----") {
                let middle = &rest[..end_idx];
                if end_idx <= 32
                    && !middle.contains('"')
                    && !middle.contains('\'')
                    && !middle.contains("&&")
                {
                    return true;
                }
            }
            offset = abs + "-----begin".len();
        }
        false
    }

    fn is_inside_quotes(haystack: &str, target_byte_idx: usize) -> bool {
        let bytes = haystack.as_bytes();
        let mut active_quote: Option<u8> = None;
        let mut i = 0;

        while i < target_byte_idx && i < bytes.len() {
            let b = bytes[i];
            if let Some(q) = active_quote {
                if b == b'\\' && q != b'`' {
                    i += 2;
                    continue;
                }
                if b == q {
                    active_quote = None;
                }
            } else if matches!(b, b'"' | b'\'' | b'`') {
                active_quote = Some(b);
            }
            i += 1;
        }
        active_quote.is_some()
    }

    fn has_unquoted_match(haystack: &str, needle: &str, require_token_boundary: bool) -> bool {
        let mut offset = 0;
        while let Some(pos) = haystack[offset..].find(needle) {
            let abs = offset + pos;
            let prev = haystack[..abs].chars().next_back();
            let token_ok = !require_token_boundary
                || prev.map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_');
            if token_ok && !Self::is_inside_quotes(haystack, abs) {
                return true;
            }
            offset = abs + needle.len();
        }
        false
    }

    fn credential_finding(file_path: &str, line: &str, line_number: usize) -> Option<HealthFinding> {
        let trimmed = line.trim();
        if Self::has_private_key_header(trimmed) {
            return Some(Self::finding(file_path, line_number, "security", "private_key_header", "high", "static", "Potential hardcoded private key", "A private-key header is present in source. Review the source and move active key material to an approved secret store.", "Sensitive value redacted"));
        }
        if Self::has_prefixed_secret(trimmed) || Self::has_aws_access_key_id(trimmed) {
            return Some(Self::finding(file_path, line_number, "security", "known_credential_prefix", "high", "static", "Potential hardcoded credential", "A known credential-shaped prefix is present in source. Review the source and revoke or rotate an active credential.", "Sensitive value redacted"));
        }
        if Self::has_jwt(trimmed) {
            return Some(Self::finding(file_path, line_number, "security", "hardcoded_jwt", "medium", "static", "Hardcoded JSON Web Token", "A signed JSON Web Token is embedded in source. If it is still valid it grants the access it encodes; revoke it and load tokens at runtime.", "Sensitive value redacted"));
        }
        let lower = trimmed.to_ascii_lowercase();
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
        if Self::has_unquoted_match(&lower, "eval(", true)
            || Self::has_unquoted_match(&lower, "new function(", true)
        {
            return Some(Self::finding(file_path, line_number, "security", "dynamic_code_execution", "high", "static", "Dynamic code execution", "Dynamic code execution is present. Verify that untrusted input cannot reach this operation.", "Dynamic code execution pattern"));
        }
        if Self::has_unquoted_match(&lower, "dangerouslysetinnerhtml", false)
            || Self::has_unquoted_match(&lower, ".innerhtml =", false)
            || Self::has_unquoted_match(&lower, ".innerhtml=", false)
        {
            return Some(Self::finding(file_path, line_number, "security", "unsafe_html_sink", "medium", "static", "Unsafe HTML rendering sink", "An HTML rendering sink is present. Verify that its input is trusted or sanitized.", "HTML rendering sink"));
        }
        let compact: String = lower.chars().filter(|c| !c.is_whitespace()).collect();
        if Self::has_unquoted_match(&compact, "verify=false", false)
            || Self::has_unquoted_match(&compact, "rejectunauthorized:false", false)
            || Self::has_unquoted_match(&compact, "insecureskipverify:true", false)
            || Self::has_unquoted_match(&compact, "danger_accept_invalid_certs(true)", false)
            || Self::has_unquoted_match(&compact, "check_hostname=false", false)
        {
            return Some(Self::finding(file_path, line_number, "security", "tls_verification_disabled", "high", "static", "TLS verification disabled", "TLS certificate verification appears disabled. Do not use this setting for production traffic.", "TLS verification setting"));
        }
        if Self::is_sql_concatenation(&lower) {
            return Some(Self::finding(file_path, line_number, "security", "sql_string_concatenation", "high", "inferred", "SQL built from string concatenation", "A SQL statement is assembled by concatenation or interpolation. If any part comes from input, this allows SQL injection; use parameterized queries or the driver's placeholders.", "SQL construction pattern"));
        }
        if let Some(severity) = Self::shell_command_severity(&lower, &compact) {
            return Some(Self::finding(file_path, line_number, "security", "shell_command_injection", severity, "inferred", "Shell command built at runtime", "A command runs through a shell with a non-literal argument. If input reaches it, this allows command injection; pass an argument list without a shell.", "Shell execution pattern"));
        }
        if Self::is_unsafe_deserialization(&lower, &compact) {
            return Some(Self::finding(file_path, line_number, "security", "unsafe_deserialization", "high", "static", "Unsafe deserialization", "Data is deserialized with a loader that can construct arbitrary objects. Never use it on untrusted input; use JSON or a safe loader.", "Deserialization call"));
        }
        let mentions_password = ["password", "passwd", "pwd"].iter().any(|k| lower.contains(k));
        if mentions_password
            && ["md5(", "sha1(", "'md5'", "\"md5\"", "'sha1'", "\"sha1\"", "hashlib.md5", "hashlib.sha1", "md5::", "sha1::"]
                .iter()
                .any(|k| lower.contains(k))
        {
            return Some(Self::finding(file_path, line_number, "security", "weak_password_hash", "high", "inferred", "Password hashed with a fast digest", "MD5 and SHA-1 are fast and unsalted by default, so password hashes can be brute-forced. Use bcrypt, scrypt or Argon2.", "Weak hash pattern"));
        }
        let secret_context = ["token", "secret", "password", "otp", "nonce", "salt", "session", "apikey", "api_key", "reset"]
            .iter()
            .any(|k| lower.contains(k));
        if secret_context
            && ["math.random(", "random.random(", "random.randint(", "random.choice(", "random.choices(", "rand::random", "math/rand"]
                .iter()
                .any(|k| lower.contains(k))
        {
            return Some(Self::finding(file_path, line_number, "security", "insecure_randomness", "medium", "inferred", "Predictable random value for a secret", "A non-cryptographic random generator produces a security value. Use crypto.randomBytes / crypto.getRandomValues, Python's secrets module, or a CSPRNG.", "Random generator call"));
        }
        None
    }

    /// SQL keywords inside a string that is concatenated, interpolated or formatted on the same line,
    /// and either executed there or assigned to a query-like variable.
    fn is_sql_concatenation(lower: &str) -> bool {
        let has_sql = ["select ", "insert into ", "update ", "delete from "]
            .iter()
            .any(|kw| lower.find(kw).is_some_and(|pos| Self::is_inside_quotes(lower, pos)));
        if !has_sql {
            return false;
        }
        let builds_dynamically = lower.contains("\" +")
            || lower.contains("' +")
            || lower.contains("+ \"")
            || lower.contains("+ '")
            || (lower.contains('`') && lower.contains("${"))
            || lower.contains("f\"")
            || lower.contains("f'")
            || lower.contains(".format(")
            || lower.contains("format!(")
            || lower.contains("fmt.sprintf(")
            || lower.contains("\" %")
            || lower.contains("' %");
        let executed_or_named = ["query(", "execute(", "exec(", "raw(", "prepare(", "executemany(", "sql =", "query =", "sql:=", "query :="]
            .iter()
            .any(|k| lower.contains(k));
        builds_dynamically && executed_or_named
    }

    /// Shell execution whose command is not a plain literal. High when input is interpolated, medium for `shell=True`.
    fn shell_command_severity(lower: &str, compact: &str) -> Option<&'static str> {
        let dynamic_arg = |call: &str| -> bool {
            lower.find(call).is_some_and(|pos| {
                let rest = lower[pos + call.len()..].trim_start();
                let literal_only = (rest.starts_with('"') || rest.starts_with('\'')) && !rest.contains('+') && !rest.contains("${") && !rest.contains(".format(") && !rest.contains("%");
                !literal_only
            })
        };
        let js_or_py_call = ["execsync(", "child_process.exec(", "os.system(", "os.popen(", "subprocess.getoutput(", "subprocess.getstatusoutput("]
            .iter()
            .any(|call| Self::has_unquoted_match(lower, call, false) && dynamic_arg(call));
        let shell_dash_c = (compact.contains("command(\"sh\",\"-c\"")
            || compact.contains("command(\"bash\",\"-c\"")
            || compact.contains("command::new(\"sh\")")
            || compact.contains("command::new(\"bash\")"))
            && (lower.contains('+') || lower.contains("format!") || lower.contains("sprintf") || compact.contains(".arg(\"-c\")"));
        if js_or_py_call || shell_dash_c {
            return Some("high");
        }
        if compact.contains("shell=true") && Self::has_unquoted_match(lower, "subprocess.", false) {
            return Some("medium");
        }
        None
    }

    fn is_unsafe_deserialization(lower: &str, compact: &str) -> bool {
        let yaml_unsafe = (Self::has_unquoted_match(lower, "yaml.load(", true) || Self::has_unquoted_match(lower, "yaml.load_all(", true))
            && !compact.contains("safeloader")
            && !compact.contains("csafeloader");
        yaml_unsafe
            || compact.contains("yaml.unsafe_load(")
            || compact.contains("loader=yaml.unsafeloader")
            || compact.contains("loader=yaml.loader)")
            || ["pickle.loads(", "pickle.load(", "cpickle.loads(", "marshal.loads(", "jsonpickle.decode(", "dill.loads(", "shelve.open(", "unserialize("]
                .iter()
                .any(|call| Self::has_unquoted_match(lower, call, true))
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

        // A brace-less branch (`if (x)\n  return;`) makes the terminator conditional.
        let previous = lines[..index].iter().rev().map(|line| line.trim()).find(|line| !line.is_empty());
        if previous.is_some_and(|prev| {
            let starts_branch = ["if ", "if(", "else", "elif ", "for ", "for(", "while ", "while(", "} else"]
                .iter()
                .any(|kw| prev.starts_with(kw));
            starts_branch && !prev.ends_with('{') && !prev.ends_with(';')
        }) {
            return false;
        }

        let Some(next_raw) = lines.get(index + 1) else { return false };
        // A less-indented next line belongs to an enclosing block (Python has no closing brace).
        let indent = |line: &str| line.len() - line.trim_start().len();
        if indent(next_raw) < indent(lines[index]) {
            return false;
        }
        let next = next_raw.trim();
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
        if !line.contains("await ")
            || !(Self::has_unquoted_match(&line, "fetch(", true)
                || line.contains("axios.")
                || line.contains("read_to_string")
                || Self::has_unquoted_match(&line, "readfile(", true))
        {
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

    fn rules(path: &str, src: &str) -> Vec<&'static str> {
        SecretDetector::scan(&[(path.to_string(), src)]).into_iter().map(|f| f.rule).collect()
    }

    #[test]
    fn detects_provider_tokens_and_jwts_without_matching_ordinary_words() {
        let anthropic = format!("const k = \"sk-ant-{}\";", "a".repeat(40));
        let google = format!("key = \"AIza{}\"", "B".repeat(35));
        let jwt = "const t = \"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U\";";
        assert!(rules("src/a.ts", &anthropic).contains(&"known_credential_prefix"));
        assert!(rules("src/a.py", &google).contains(&"known_credential_prefix"));
        assert!(rules("src/a.ts", jwt).contains(&"hardcoded_jwt"));
        // Words that merely contain a prefix are not tokens.
        assert!(rules("src/a.ts", "const label = \"risk-assessment-for-the-quarterly-planning-cycle-2026\";").is_empty());
        assert!(rules("src/a.ts", "const t = \"task-runner\";").is_empty());
    }

    #[test]
    fn detects_injection_deserialization_crypto_and_tls_rules() {
        let cases = [
            ("src/db.ts", "await db.query(\"SELECT * FROM users WHERE id = \" + req.params.id);", "sql_string_concatenation"),
            ("src/db.py", "cursor.execute(f\"SELECT * FROM users WHERE id = {user_id}\")", "sql_string_concatenation"),
            ("src/run.ts", "execSync(`git checkout ${branch}`);", "shell_command_injection"),
            ("src/run.py", "os.system(\"rm -rf \" + path)", "shell_command_injection"),
            ("src/run.py", "subprocess.run(cmd, shell=True)", "shell_command_injection"),
            ("src/load.py", "data = pickle.loads(blob)", "unsafe_deserialization"),
            ("src/load.py", "cfg = yaml.load(text)", "unsafe_deserialization"),
            ("src/auth.py", "digest = hashlib.md5(password.encode()).hexdigest()", "weak_password_hash"),
            ("src/auth.ts", "const resetToken = Math.random().toString(36);", "insecure_randomness"),
            ("src/client.go", "cfg := &tls.Config{InsecureSkipVerify: true}", "tls_verification_disabled"),
        ];
        for (path, src, rule) in cases {
            assert!(rules(path, src).contains(&rule), "{rule} not found in {src:?}: {:?}", rules(path, src));
        }
    }

    #[test]
    fn safe_variants_of_risky_apis_are_not_flagged() {
        for (path, src) in [
            ("src/db.ts", "await db.query(\"SELECT * FROM users WHERE id = $1\", [id]);"),
            ("src/run.py", "os.system(\"ls\")"),
            ("src/run.py", "subprocess.run([\"git\", \"status\"])"),
            ("src/load.py", "cfg = yaml.load(text, Loader=yaml.SafeLoader)"),
            ("src/load.py", "cfg = yaml.safe_load(text)"),
            ("src/hash.py", "checksum = hashlib.md5(content).hexdigest()"),
            ("src/ui.ts", "const jitter = Math.random() * 10;"),
        ] {
            assert!(rules(path, src).is_empty(), "false positive for {src:?}: {:?}", rules(path, src));
        }
    }

    #[test]
    fn unreachable_rule_ignores_python_dedent_and_braceless_branches() {
        let python = "def a():\n    return 1\ndef b():\n    if x:\n        return 2\n    return 3\n";
        let js = "function f(x) {\n  if (!x)\n    return null;\n  work(x);\n}\n";
        let f = SecretDetector::scan(&[
            ("src/mod.py".to_string(), python),
            ("src/mod.ts".to_string(), js),
        ]);
        assert!(!f.iter().any(|item| item.rule == "unreachable_after_terminator"), "{f:?}");

        let dead = SecretDetector::scan(&[("src/dead.ts".to_string(), "function g() {\n  return 1;\n  cleanup();\n}\n")]);
        assert!(dead.iter().any(|item| item.rule == "unreachable_after_terminator" && item.line_number == 3));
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

    #[test]
    fn skips_rust_cfg_test_root_fixtures_rule_tables_and_short_specimen_prefixes() {
        let f = SecretDetector::scan(&[
            (
                "fixtures/sample/app.ts".to_string(),
                "const key = 'sk_live_1234567890abcdef';",
            ),
            (
                "crates/app/src/detector.rs".to_string(),
                r#"
pub fn rules(line: &str) {
    let prefixes = ["sk_live_", "ghp_", "github_pat_", "xoxb-"];
    let msg = "Avoid `eval()`, `new Function()`, and `verify=False`.";
    let quoted_multiword = "Never pass verify=false or ssl_verify=false in production";
    if line.contains("verify=false") || line.contains("ssl_verify=false") {}
    if line.contains("-----begin") && line.contains("private key-----") {}
    let _ = (prefixes, msg, quoted_multiword);
}

#[cfg(test)]
mod tests {
    #[test]
    fn dummy() {
        let s = "sk_live_1234567890abcdef";
        let _ = "-----BEGIN RSA PRIVATE KEY-----";
    }
}
"#,
            ),
            (
                "website/index.html".to_string(),
                r#"const STRIPE_KEY = "sk_live_51Hx…";"#,
            ),
        ]);
        assert!(f.is_empty(), "Unexpected findings: {:?}", f);

        // Real secrets and unsafe sinks must still trigger cleanly.
        let real = SecretDetector::scan(&[
            (
                "src/prod.ts".to_string(),
                "const key = 'sk_live_51RealSecretValue99';\neval(\"alert(1)\");\n<div dangerouslySetInnerHTML={{ __html: body }} />",
            ),
            (
                "src/client.py".to_string(),
                "requests.get(url, verify=False)",
            ),
            (
                "crates/app/src/main.rs".to_string(),
                "const PEM: &str = \"-----BEGIN RSA PRIVATE KEY-----\";",
            ),
        ]);
        assert!(real.iter().any(|x| x.file_path == "src/prod.ts" && x.rule == "known_credential_prefix"));
        assert!(real.iter().any(|x| x.file_path == "src/prod.ts" && x.rule == "dynamic_code_execution"));
        assert!(real.iter().any(|x| x.file_path == "src/prod.ts" && x.rule == "unsafe_html_sink"));
        assert!(real.iter().any(|x| x.file_path == "src/client.py" && x.rule == "tls_verification_disabled"));
        assert!(real.iter().any(|x| x.file_path == "crates/app/src/main.rs" && x.rule == "private_key_header"));
    }
}
