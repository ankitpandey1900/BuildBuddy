import { describe, expect, it } from "vitest";
import { buildFindingsCsv } from "./csvExport";
import type { Finding } from "@/types/ipc";

describe("buildFindingsCsv", () => {
  it("quotes separators and neutralises formula cells", () => {
    const finding = {
      id: 1,
      severity: "low",
      category: "security",
      confidence: "static",
      title: '=HYPERLINK("http://x")',
      description: "a, b",
      file_path: "src/a.ts",
      start_line: 3,
      end_line: 4,
      source_evidence_id: null,
    } as unknown as Finding;
    const row = buildFindingsCsv([finding]).split("\r\n")[1];
    expect(row).toBe(`1,low,security,static,"'=HYPERLINK(""http://x"")","a, b",src/a.ts,3,4,`);
  });
});
