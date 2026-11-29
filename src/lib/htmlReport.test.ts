import { describe, expect, it } from "vitest";
import { buildHtmlReport } from "./htmlReport";
import type { Finding, OverviewDataDto } from "@/types/ipc";

const overview: OverviewDataDto = {
  project_name: "<script>alert(1)</script>",
  root_path: "C:/work/shop",
  metrics: {
    total_files: 12,
    total_modules: 2,
    total_symbols: 40,
    total_functions: 20,
    total_classes: 3,
    total_entry_points: 1,
    total_dependencies: 4,
    unsupported_files_count: 0,
    partial_files_count: 0,
  },
  languages: [{ name: "TypeScript", file_count: 10, line_count: 900, percentage: 90 }],
  frameworks: [{ name: "React", version: "18.3.1", confidence: "confirmed", evidence: [] }],
  entry_points: [],
  modules: [],
  completion: null,
};

function finding(id: number, severity: Finding["severity"], title: string, line: number): Finding {
  return {
    id,
    category: "security",
    title,
    description: "",
    severity,
    confidence: "static",
    file_path: "src/a.ts",
    start_line: line,
    end_line: line,
    source_evidence_id: null,
    metadata_json: "{}",
  };
}

describe("buildHtmlReport", () => {
  const html = buildHtmlReport({
    overview,
    findings: [
      finding(1, "low", "Low thing", 1),
      finding(2, "critical", "Critical <b>thing</b>", 2),
      finding(3, "high", "Dismissed thing", 3),
    ],
    packages: [],
    endpoints: [],
    tables: [],
    diagramSvg: "<svg><g/></svg>",
    appVersion: "1.0.0",
    generatedAt: new Date("2026-11-29T10:00:00Z"),
    settingsJson: JSON.stringify({
      dismissed_findings: [{ key: "security:src/a.ts:3:Dismissed thing", title: "Dismissed thing" }],
    }),
  });

  it("escapes project text", () => {
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Critical &lt;b&gt;thing&lt;/b&gt;");
  });

  it("leaves out dismissed findings and orders by severity", () => {
    expect(html).not.toContain("Dismissed thing</td>");
    expect(html).toContain("1 dismissed and not shown");
    expect(html.indexOf("Critical &lt;b&gt;")).toBeLessThan(html.indexOf("Low thing"));
    expect(html).toContain("1 critical · 1 low");
  });

  it("embeds the diagram and shows empty states", () => {
    expect(html).toContain('<div class="diagram"><svg><g/></svg></div>');
    expect(html).toContain("No API routes detected.");
    expect(html).toContain("BuildBuddy 1.0.0");
  });
});
