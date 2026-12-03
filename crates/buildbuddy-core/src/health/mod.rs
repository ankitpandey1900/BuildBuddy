//! Static security and reliability checks, and the CWE id for each rule.

mod env_files;
mod secrets;

pub use env_files::scan_env_files;
pub use secrets::{HealthFinding, SecretDetector};

/// MITRE CWE identifier for a detector rule, stored in finding metadata and SARIF output.
pub fn cwe_for_rule(rule: &str) -> Option<&'static str> {
    Some(match rule {
        "private_key_header" | "known_credential_prefix" | "literal_sensitive_assignment" | "hardcoded_jwt" => "CWE-798",
        "env_file_not_ignored" => "CWE-538",
        "dynamic_code_execution" => "CWE-95",
        "unsafe_html_sink" => "CWE-79",
        "tls_verification_disabled" => "CWE-295",
        "sql_string_concatenation" => "CWE-89",
        "shell_command_injection" => "CWE-78",
        "unsafe_deserialization" => "CWE-502",
        "weak_password_hash" => "CWE-916",
        "insecure_randomness" => "CWE-338",
        "known_vulnerable_dependency" => "CWE-1395",
        "unreachable_after_terminator" => "CWE-561",
        "missing_error_handling" => "CWE-755",
        "unused_export" | "unreachable_file" => "CWE-1164",
        _ => return None,
    })
}
