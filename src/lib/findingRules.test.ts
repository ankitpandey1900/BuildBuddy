import { describe, expect, it } from "vitest";
import { getDisplayCategory, getFindingRule, getRemediationAdvice } from "./findingRules";

const f = (category: string, rule?: string) => ({
  category,
  metadata_json: rule ? JSON.stringify({ rule }) : "{}",
});

describe("findingRules", () => {
  it("gives rule-specific advice instead of credential advice for every security finding", () => {
    expect(getRemediationAdvice(f("security", "dynamic_code_execution"))).toMatch(/eval/);
    expect(getRemediationAdvice(f("security", "unsafe_html_sink"))).toMatch(/sanitizer/);
    expect(getRemediationAdvice(f("security", "tls_verification_disabled"))).toMatch(/certificate verification/);
    expect(getRemediationAdvice(f("security", "known_credential_prefix"))).toMatch(/Revoke or rotate/);
  });

  it("separates dead-code rules and falls back to category advice", () => {
    expect(getRemediationAdvice(f("dead_code", "unreachable_after_terminator"))).toMatch(/after the return/);
    expect(getRemediationAdvice(f("dead_code", "unused_export"))).toMatch(/remove the export/);
    expect(getRemediationAdvice(f("complexity"))).toMatch(/Decompose this function/);
  });

  it("shows missing error handling as its own category and tolerates bad metadata", () => {
    expect(getDisplayCategory(f("dead_code", "missing_error_handling"))).toBe("error_handling");
    expect(getDisplayCategory(f("dead_code", "unused_export"))).toBe("dead_code");
    expect(getFindingRule({ metadata_json: "not json" })).toBeNull();
  });
});

describe("getFindingCwe", () => {
  it("reads the CWE id written by the backend and links to MITRE", async () => {
    const { getFindingCwe, cweUrl } = await import("./findingRules");
    expect(getFindingCwe({ metadata_json: JSON.stringify({ rule: "sql_string_concatenation", cwe: "CWE-89" }) })).toBe("CWE-89");
    expect(getFindingCwe({ metadata_json: "{}" })).toBeNull();
    expect(cweUrl("CWE-89")).toBe("https://cwe.mitre.org/data/definitions/89.html");
  });
});
