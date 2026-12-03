import { describe, expect, it } from "vitest";
import type { Finding } from "@/types/ipc";
import { buildFindingsSarif } from "./sarifExport";

const base: Finding = {
  id: 1,
  category: "security",
  title: "SQL built from string concatenation",
  description: "d",
  severity: "high",
  confidence: "inferred",
  file_path: "src\\db.ts",
  start_line: 12,
  end_line: 12,
  source_evidence_id: 3,
  metadata_json: JSON.stringify({ rule: "sql_string_concatenation", cwe: "CWE-89" }),
};

describe("buildFindingsSarif", () => {
  it("produces a SARIF 2.1.0 log with one rule per detector and CWE tags", () => {
    const log = buildFindingsSarif([
      base,
      { ...base, id: 2, start_line: 40, end_line: 40 },
      { ...base, id: 3, category: "circular_dependency", severity: "medium", file_path: null, start_line: null, end_line: null, metadata_json: "{}" },
    ]);
    const run = log.runs[0];

    expect(log.version).toBe("2.1.0");
    expect(run.tool.driver.rules.map((r) => r.id)).toEqual(["sql_string_concatenation", "circular_dependency"]);
    expect(run.tool.driver.rules[0]).toMatchObject({
      helpUri: "https://cwe.mitre.org/data/definitions/89.html",
      properties: { tags: ["security", "external/cwe/cwe-89"], "security-severity": "8.0" },
    });

    expect(run.results).toHaveLength(3);
    expect(run.results[0]).toMatchObject({ ruleIndex: 0, level: "error" });
    expect(run.results[0].locations?.[0].physicalLocation.artifactLocation.uri).toBe("src/db.ts");
    // Repository-level findings have no location rather than a made-up one.
    expect(run.results[2]).toMatchObject({ ruleIndex: 1, level: "warning" });
    expect(run.results[2].locations).toBeUndefined();
  });
});
