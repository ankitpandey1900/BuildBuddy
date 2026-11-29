import type { Finding } from "@/types/ipc";

function escapeCsvCell(value: unknown): string {
  let raw = value === null || value === undefined ? "" : String(value);
  // Neutralise spreadsheet formulas: cell text comes from the analyzed project.
  if (/^[=+\-@\t\r]/.test(raw)) raw = `'${raw}`;
  if (raw.includes('"') || raw.includes(",") || raw.includes("\n") || raw.includes("\r")) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildFindingsCsv(findings: Finding[]): string {
  const headers = [
    "id",
    "severity",
    "category",
    "confidence",
    "title",
    "description",
    "file_path",
    "start_line",
    "end_line",
    "source_evidence_id",
  ];
  const lines = [headers.join(",")];
  for (const finding of findings) {
    lines.push(
      [
        finding.id,
        finding.severity,
        finding.category,
        finding.confidence,
        finding.title,
        finding.description,
        finding.file_path ?? "",
        finding.start_line ?? "",
        finding.end_line ?? "",
        finding.source_evidence_id ?? "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

export function exportFindingsToCsv(findings: Finding[], projectName = "buildbuddy"): void {
  const csv = buildFindingsCsv(findings);
  const safeBase = projectName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "buildbuddy";
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeBase}-findings.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
