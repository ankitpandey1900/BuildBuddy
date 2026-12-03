//! Security report: active findings with their rule and CWE, and fix guidance only for the rules found.

use rusqlite::{params, Connection, Result};

use crate::docs::model::{drop_secret_sentences, DocumentSection, DocumentType, GeneratedDocument};

pub struct SecurityReportGenerator;

impl SecurityReportGenerator {
    pub fn generate(conn: &Connection, project_id: i64) -> Result<GeneratedDocument> {
        let project_name: String = conn.query_row(
            "SELECT name FROM projects WHERE id = ?1",
            params![project_id],
            |r| r.get(0),
        )?;

        let mut sections = Vec::new();
        let mut sort_order = 10;

        // 1. Executive Summary
        let (summary_content, summary_ev) = Self::generate_summary(conn, project_id)?;
        sections.push(DocumentSection::new(
            "summary",
            "Executive Security Summary",
            sort_order,
            drop_secret_sentences(&summary_content),
            summary_ev,
        ));
        sort_order += 10;

        // 2. Findings Inventory
        let (findings_content, findings_ev) = Self::generate_findings(conn, project_id)?;
        sections.push(DocumentSection::new(
            "findings",
            "Security Findings Inventory",
            sort_order,
            drop_secret_sentences(&findings_content),
            findings_ev,
        ));
        sort_order += 10;

        // 3. Remediation Guidance
        let (guidance_content, guidance_ev) = Self::generate_remediation(conn, project_id)?;
        sections.push(DocumentSection::new(
            "remediation",
            "Remediation Guidance",
            sort_order,
            drop_secret_sentences(&guidance_content),
            guidance_ev,
        ));

        Ok(GeneratedDocument {
            doc_type: DocumentType::SecurityReport,
            title: format!("Security Audit Report: {}", project_name),
            sections,
        })
    }

    fn generate_summary(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();

        let total_security: i64 = conn.query_row(
            "SELECT COUNT(*) FROM active_findings
             WHERE project_id = ?1 AND category = 'security'",
            params![project_id],
            |r| r.get(0),
        ).unwrap_or(0);

        let high_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM active_findings
             WHERE project_id = ?1 AND severity IN ('critical', 'high') AND category = 'security'",
            params![project_id],
            |r| r.get(0),
        ).unwrap_or(0);

        let med_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM active_findings
             WHERE project_id = ?1 AND severity = 'medium' AND category = 'security'",
            params![project_id],
            |r| r.get(0),
        ).unwrap_or(0);

        let mut text = String::from("### Security Assessment Summary\n\n");
        text.push_str(&format!(
            "Static analysis identified **{}** security-sensitive findings across the repository.\n\n",
            total_security
        ));
        text.push_str(&format!("- High Severity: **{}**\n", high_count));
        text.push_str(&format!("- Medium Severity: **{}**\n\n", med_count));

        if total_security == 0 {
            text.push_str("No hardcoded secrets, dangerous execution sinks, or disabled TLS configurations were detected.\n");
        } else {
            text.push_str("Review the specific findings below to isolate vulnerabilities prior to production deployment.\n");
            evidence.push(format!("security-findings:{}", total_security));
        }

        Ok((text, evidence))
    }

    fn generate_findings(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let mut text = String::from("### Detected Security Issues\n\n");

        let mut stmt = conn.prepare(
            "SELECT COALESCE(json_extract(f.metadata_json, '$.rule'), f.category), f.title, f.description, f.severity, f.confidence,
                    COALESCE(se.file_path, 'unknown'), COALESCE(se.start_line, 0)
             FROM active_findings f
             LEFT JOIN source_evidence se ON f.source_evidence_id = se.id
             WHERE f.project_id = ?1 AND f.category = 'security'
             ORDER BY CASE f.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, f.id ASC",
        )?;

        let rows = stmt.query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
            ))
        })?;

        let findings: Vec<_> = rows.collect::<Result<Vec<_>>>()?;

        if findings.is_empty() {
            text.push_str("No security issues detected.\n");
        } else {
            text.push_str("| Severity | Rule | CWE | Title | File Location | Line | Confidence |\n");
            text.push_str("|---|---|---|---|---|---|---|\n");
            for (cat, title, _desc, sev, conf, path, line) in &findings {
                let norm = path.replace('\\', "/");
                text.push_str(&format!(
                    "| `{}` | {} | {} | {} | `{}` | {} | {} |\n",
                    sev.to_uppercase(),
                    rule_label(cat),
                    crate::health::cwe_for_rule(cat).unwrap_or("—"),
                    title,
                    norm,
                    line,
                    conf
                ));
                evidence.push(format!("{}:{}:{}", norm, line, cat));
            }
        }

        Ok((text, evidence))
    }

    /// Guidance only for rules that have active findings, so the section never lists unrelated advice.
    fn generate_remediation(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut stmt = conn.prepare(
            "SELECT json_extract(metadata_json, '$.rule') AS rule, COUNT(*)
             FROM active_findings
             WHERE project_id = ?1 AND category = 'security'
             GROUP BY rule
             ORDER BY rule",
        )?;
        let rules: Vec<(Option<String>, i64)> = stmt
            .query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>>>()?;

        let mut text = String::from("### Security Remediation Guidance\n\n");
        if rules.is_empty() {
            text.push_str("No active security findings, so no remediation steps apply.\n");
            return Ok((text, Vec::new()));
        }
        let mut evidence = Vec::new();
        for (n, (rule, count)) in rules.iter().enumerate() {
            let rule = rule.as_deref().unwrap_or("unclassified");
            text.push_str(&format!(
                "{}. **{}** ({} finding{}): {}\n",
                n + 1,
                rule_label(rule),
                count,
                if *count == 1 { "" } else { "s" },
                rule_guidance(rule)
            ));
            evidence.push(format!("security-rule:{}={}", rule, count));
        }
        Ok((text, evidence))
    }
}

/// Reader-facing name for a detector rule id stored in findings.metadata_json.
fn rule_label(rule: &str) -> &'static str {
    match rule {
        "private_key_header" => "Private key in source",
        "known_credential_prefix" => "Credential with a known provider prefix",
        "literal_sensitive_assignment" => "Literal value assigned to a sensitive variable",
        "dynamic_code_execution" => "Dynamic code execution",
        "unsafe_html_sink" => "Unsafe HTML rendering",
        "tls_verification_disabled" => "TLS verification disabled",
        "hardcoded_jwt" => "Hardcoded JSON Web Token",
        "env_file_not_ignored" => "Environment file not ignored by git",
        "sql_string_concatenation" => "SQL built from strings",
        "shell_command_injection" => "Shell command built at runtime",
        "unsafe_deserialization" => "Unsafe deserialization",
        "weak_password_hash" => "Weak password hashing",
        "insecure_randomness" => "Predictable randomness for secrets",
        "known_vulnerable_dependency" => "Dependency with a known vulnerability",
        _ => "Other security pattern",
    }
}

fn rule_guidance(rule: &str) -> &'static str {
    match rule {
        "private_key_header" => "Remove the key from source and history, revoke it, and load key material from a secret store or an untracked file.",
        "known_credential_prefix" => "Revoke or rotate the credential with its provider, remove it from source and history, and read it from an environment variable or secret store.",
        "literal_sensitive_assignment" => "Read the value at runtime from an environment variable or secret store. Rotate it if it was a real secret.",
        "dynamic_code_execution" => "Replace `eval()` or `new Function()` with explicit logic or a parser, and confirm no user-controlled input reaches it.",
        "unsafe_html_sink" => "Render text instead of HTML, or sanitize the input before it reaches the sink.",
        "tls_verification_disabled" => "Re-enable certificate verification; trust the specific CA certificate for self-signed services instead.",
        "hardcoded_jwt" => "Revoke the token or rotate its signing key, and load tokens at runtime.",
        "env_file_not_ignored" => "Add the file to `.gitignore`, commit a `.env.example` with placeholders, and rotate values that were pushed.",
        "sql_string_concatenation" => "Use parameterized queries so input is sent as data, never as SQL text.",
        "shell_command_injection" => "Run programs with an argument list and no shell, and validate input that reaches the command.",
        "unsafe_deserialization" => "Use JSON or a safe YAML loader for external data; only deserialize data you produced and signed.",
        "weak_password_hash" => "Hash passwords with bcrypt, scrypt or Argon2 and rehash existing hashes on next sign-in.",
        "insecure_randomness" => "Generate security values with a CSPRNG such as `crypto.randomBytes`, Python's `secrets`, or Go's `crypto/rand`.",
        "known_vulnerable_dependency" => "Upgrade each package to a fixed version from its advisory and re-run analysis.",
        _ => "Review the reported line and confirm whether the pattern is intended.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    fn remediation(conn: &Connection) -> String {
        let doc = SecurityReportGenerator::generate(conn, 1).unwrap();
        doc.sections.iter().find(|s| s.section_key == "remediation").unwrap().content.clone()
    }

    #[test]
    fn remediation_lists_only_rules_that_were_found() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'p', '/p')", []).unwrap();
        assert!(remediation(&conn).contains("No active security findings"));

        conn.execute_batch(
            r#"INSERT INTO findings (project_id, category, title, description, severity, confidence, metadata_json) VALUES
               (1, 'security', 'Unsafe HTML rendering sink', 'd', 'medium', 'static', '{"rule":"unsafe_html_sink"}'),
               (1, 'security', 'Unsafe HTML rendering sink', 'd', 'medium', 'static', '{"rule":"unsafe_html_sink"}');"#,
        ).unwrap();
        let text = remediation(&conn);
        assert!(text.contains("**Unsafe HTML rendering** (2 findings)"), "{text}");
        assert!(!text.contains("eval"), "unrelated guidance leaked: {text}");
        assert!(!text.contains("TLS"), "unrelated guidance leaked: {text}");
    }
}
