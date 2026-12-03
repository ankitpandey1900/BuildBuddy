import type {
  ApiEndpoint,
  DatabaseTable,
  Finding,
  OverviewDataDto,
  PackageInventoryItem,
} from "@/types/ipc";
import { getFindingTriageKey, parseProjectSettings } from "@/lib/projectSettings";

export interface HtmlReportInput {
  overview: OverviewDataDto;
  findings: Finding[];
  packages: PackageInventoryItem[];
  endpoints: ApiEndpoint[];
  tables: DatabaseTable[];
  /** Rendered architecture diagram, or null when there is none. */
  diagramSvg: string | null;
  appVersion: string;
  generatedAt: Date;
  settingsJson?: string | null;
}

const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"] as const;

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function table(headers: string[], rows: unknown[][], empty: string): string {
  if (rows.length === 0) return `<p class="muted">${escapeHtml(empty)}</p>`;
  const head = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
    .join("\n");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function location(path: string | null | undefined, line: number | null | undefined): string {
  if (!path) return "repository";
  return line ? `${path}:${line}` : path;
}

/** Builds a self-contained, offline HTML report. All project text is escaped. */
export function buildHtmlReport(input: HtmlReportInput): string {
  const { overview, packages, endpoints, tables } = input;
  const dismissed = new Set(parseProjectSettings(input.settingsJson).dismissed_findings.map((d) => d.key));
  const findings = input.findings
    .filter((f) => !dismissed.has(getFindingTriageKey(f)))
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));

  const counts = SEVERITY_ORDER.map((s) => [s, findings.filter((f) => f.severity === s).length] as const).filter(
    ([, n]) => n > 0,
  );
  const m = overview.metrics;
  const completion = overview.completion;

  const summaryCards = [
    ["Files", m.total_files],
    ["Functions", m.total_functions],
    ["Classes", m.total_classes],
    ["Packages", packages.length],
    ["API routes", endpoints.length],
    ["Findings", findings.length],
  ]
    .map(([label, value]) => `<div class="card"><div class="num">${escapeHtml(value)}</div><div class="muted">${escapeHtml(label)}</div></div>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(overview.project_name)} - BuildBuddy report</title>
<style>
  :root { --fg:#18181b; --muted:#6b6b73; --line:#e6e6e2; --bg:#ffffff; --soft:#f6f6f4; }
  @media (prefers-color-scheme: dark) { :root { --fg:#f2f2f3; --muted:#a6a8b1; --line:#2b2d33; --bg:#0d0e10; --soft:#141518; } }
  body { font-family: -apple-system, "Segoe UI", Inter, sans-serif; color: var(--fg); background: var(--bg); max-width: 1000px; margin: 32px auto; padding: 0 20px; line-height: 1.5; font-size: 14px; }
  h1 { margin: 0 0 4px; font-size: 24px; } h2 { margin: 32px 0 8px; font-size: 17px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
  .muted { color: var(--muted); } .mono { font-family: ui-monospace, Consolas, monospace; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin-top: 16px; }
  .card { border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; background: var(--soft); } .num { font-size: 20px; font-weight: 600; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 13px; }
  th, td { border: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; } th { background: var(--soft); }
  .diagram { border: 1px solid var(--line); border-radius: 6px; padding: 12px; overflow-x: auto; background: #fff; }
  .diagram svg { max-width: 100%; height: auto; }
  footer { margin: 40px 0 16px; font-size: 12px; }
  @media print { .diagram { break-inside: avoid; } }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(overview.project_name)}</h1>
  <div class="muted mono">${escapeHtml(overview.root_path)}</div>
  <div class="muted">${
    completion?.completed_at ? `Analysis completed ${escapeHtml(completion.completed_at)}` : "No completed analysis"
  } · Report generated ${escapeHtml(input.generatedAt.toISOString().replace("T", " ").slice(0, 16))} UTC</div>
</header>

<div class="cards">${summaryCards}</div>

<h2>Languages and frameworks</h2>
${table(
  ["Language", "Files", "Lines", "Share"],
  overview.languages.map((l) => [l.name, l.file_count, l.line_count, `${l.percentage.toFixed(1)}%`]),
  "No source languages detected.",
)}
${table(
  ["Framework", "Version", "Confidence"],
  overview.frameworks.map((f) => [f.name, f.version ?? "-", f.confidence]),
  "No frameworks detected.",
)}

<h2>Architecture</h2>
${
  input.diagramSvg
    ? `<div class="diagram">${input.diagramSvg}</div>`
    : `<p class="muted">No architecture diagram available.</p>`
}
${table(
  ["Entry point", "Type", "Location"],
  overview.entry_points.map((e) => [e.name, e.entry_type, location(e.file_path, e.start_line)]),
  "No entry points detected.",
)}

<h2>Findings</h2>
<p class="muted">${
  counts.length ? counts.map(([s, n]) => `${n} ${s}`).join(" · ") : "No open findings."
}${dismissed.size ? ` · ${dismissed.size} dismissed and not shown` : ""}</p>
${table(
  ["Severity", "Category", "Finding", "Location", "Confidence"],
  findings.map((f) => [f.severity, f.category.replace(/_/g, " "), f.title, location(f.file_path, f.start_line), f.confidence]),
  "Nothing to report.",
)}

<h2>Packages</h2>
${table(
  ["Package", "Version", "Type", "Declared in", "Used in files"],
  packages.map((p) => [p.name, p.version ?? "-", p.dep_type, p.manifest_file, p.usage_count]),
  "No declared packages.",
)}

<h2>API routes</h2>
${table(
  ["Method", "Route", "Framework", "Location"],
  endpoints.map((e) => [e.method, e.route, e.framework, location(e.file_path, e.start_line)]),
  "No API routes detected.",
)}

<h2>Database tables</h2>
${table(
  ["Table", "Fields", "Location"],
  tables.map((t) => [t.name, t.fields.length, location(t.file_path, t.start_line)]),
  "No database tables detected.",
)}

<footer class="muted">Generated by BuildBuddy ${escapeHtml(input.appVersion)} using static analysis only. Each finding links to the file and line it was found in; confidence shows how directly it was observed.</footer>
</body>
</html>
`;
}
