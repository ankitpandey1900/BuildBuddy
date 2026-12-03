import type { Finding } from "@/types/ipc";

function readMeta(finding: Pick<Finding, "metadata_json">): Record<string, unknown> {
  try {
    const meta: unknown = JSON.parse(finding.metadata_json || "{}");
    return meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const metaString = (finding: Pick<Finding, "metadata_json">, key: string): string | null => {
  const value = readMeta(finding)[key];
  return typeof value === "string" && value ? value : null;
};

/** Rule id recorded in a finding's metadata_json by the backend detectors, if any. */
export const getFindingRule = (finding: Pick<Finding, "metadata_json">) => metaString(finding, "rule");

/** MITRE CWE id (e.g. "CWE-89") stored with the finding, if the rule maps to one. */
export const getFindingCwe = (finding: Pick<Finding, "metadata_json">) => metaString(finding, "cwe");

/** Public page for a CWE id. */
export const cweUrl = (cwe: string) => `https://cwe.mitre.org/data/definitions/${cwe.replace(/^CWE-/, "")}.html`;

/**
 * Category used for display, filtering and counts.
 * shortcut: the backend stores missing_error_handling under "dead_code" because the findings
 * table's CHECK constraint has no error-handling category; move it in the schema if that changes.
 */
export function getDisplayCategory(finding: Pick<Finding, "category" | "metadata_json">): string {
  return getFindingRule(finding) === "missing_error_handling" ? "error_handling" : finding.category;
}

export const CATEGORY_LABELS: Record<string, string> = {
  security: "Security",
  complexity: "Complexity",
  circular_dependency: "Import cycle",
  dead_code: "Dead code",
  error_handling: "Error handling",
  unused_dependency: "Unused package",
};

export const categoryLabel = (category: string) => CATEGORY_LABELS[category] ?? category.replace(/_/g, " ");

const RULE_ADVICE: Record<string, string> = {
  private_key_header:
    "Remove the private key from source, revoke it, and load key material from a secret store or a file excluded from version control.",
  known_credential_prefix:
    "Revoke or rotate this credential with its provider, remove it from source and history, and read it from an environment variable or secret store.",
  literal_sensitive_assignment:
    "Replace the literal with a value read at runtime from an environment variable or secret store. If it was a real secret, rotate it.",
  dynamic_code_execution:
    "Replace eval or new Function with explicit logic or a parser. If it must stay, make sure no user-controlled input reaches it.",
  unsafe_html_sink:
    "Render text instead of HTML, or pass the input through a sanitizer such as DOMPurify before it reaches this sink.",
  tls_verification_disabled:
    "Re-enable certificate verification. For self-signed services, trust the specific CA certificate instead of turning verification off.",
  hardcoded_jwt:
    "Treat the token as leaked: revoke it or rotate the signing key, and load tokens at runtime instead of embedding them.",
  env_file_not_ignored:
    "Add the file to .gitignore, commit a .env.example with placeholder values instead, and rotate any values that were already pushed.",
  sql_string_concatenation:
    "Use parameterized queries (placeholders such as $1, ? or :name) so input is sent as data, never as SQL text.",
  shell_command_injection:
    "Call the program with an argument list and no shell (execFile, subprocess.run([...]), exec.Command(name, args...)), and validate the input.",
  unsafe_deserialization:
    "Use JSON or yaml.safe_load for data from outside the process. Only unpickle or deserialize data you produced and signed.",
  weak_password_hash:
    "Hash passwords with bcrypt, scrypt or Argon2 and a per-user salt. Rehash existing hashes when users next sign in.",
  insecure_randomness:
    "Generate the value with a CSPRNG: crypto.randomBytes / crypto.getRandomValues in JS, the secrets module in Python, crypto/rand in Go.",
  known_vulnerable_dependency:
    "Upgrade the package to a fixed version listed in the advisory, then re-run analysis to confirm the lockfile no longer matches.",
  unreachable_file:
    "Check whether the file is loaded dynamically (routes, plugins, scripts). If not, delete it or wire it into the code that should use it.",
  unused_export:
    "Check for dynamic imports or external consumers. If there are none, remove the export or the unused code.",
  unreachable_after_terminator:
    "Remove the statement after the return, throw or panic, or move it before the terminator if it was meant to run.",
  missing_error_handling:
    "Wrap the call in try/catch (or add .catch), or confirm the caller handles the rejection, so a failed request or read is not silently dropped.",
};

const CATEGORY_ADVICE: Record<string, string> = {
  complexity:
    "Decompose this function into smaller, single-purpose helpers to reduce branching and make each path testable.",
  circular_dependency:
    "Break the loop by moving the shared types or helpers into a module both files import, or by inverting one dependency.",
  unused_dependency:
    "Confirm the package is not loaded by config files, scripts or tooling. If it is not, remove it from the manifest.",
};

/** Fix guidance for a finding, chosen by its detector rule first and its category second. */
export function getRemediationAdvice(finding: Pick<Finding, "category" | "metadata_json">): string {
  const rule = getFindingRule(finding);
  return (
    (rule && RULE_ADVICE[rule]) ||
    CATEGORY_ADVICE[finding.category] ||
    "Review the source at this location and decide whether the pattern is intended."
  );
}
