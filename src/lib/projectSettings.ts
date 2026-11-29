import type { Finding } from "@/types/ipc";

export interface DismissedFindingRecord {
  key: string;
  title: string;
  category: string;
  file_path?: string | null;
  reason: string;
  dismissed_at: string;
}

export interface ProjectSettingsData {
  ignore_patterns: string[];
  complexity_threshold: number;
  dismissed_findings: DismissedFindingRecord[];
  /** Re-run the analysis automatically when project files change. Default on. */
  auto_rescan: boolean;
  [key: string]: unknown;
}

export function getFindingTriageKey(
  finding: Pick<Finding, "category" | "title" | "file_path" | "start_line">
): string {
  return `${finding.category}:${finding.file_path ?? "repo"}:${finding.start_line ?? 0}:${finding.title}`;
}

export function parseProjectSettings(settingsJson?: string | null): ProjectSettingsData {
  let raw: Record<string, unknown> = {};
  if (settingsJson && settingsJson.trim()) {
    try {
      const parsed = JSON.parse(settingsJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        raw = parsed as Record<string, unknown>;
      }
    } catch {
      raw = {};
    }
  }

  const ignoreRaw = Array.isArray(raw.ignore_patterns) ? raw.ignore_patterns : [];
  const ignore_patterns = ignoreRaw
    .filter((v): v is string => typeof v === "string")
    .map((s) => s.trim())
    .filter(Boolean);

  const thresholdNum =
    typeof raw.complexity_threshold === "number" && Number.isFinite(raw.complexity_threshold)
      ? Math.min(50, Math.max(3, Math.round(raw.complexity_threshold)))
      : 10;

  const dismissedRaw = Array.isArray(raw.dismissed_findings) ? raw.dismissed_findings : [];
  const dismissed_findings: DismissedFindingRecord[] = dismissedRaw.filter(
    (item): item is DismissedFindingRecord =>
      Boolean(
        item &&
          typeof item === "object" &&
          typeof (item as DismissedFindingRecord).key === "string" &&
          typeof (item as DismissedFindingRecord).title === "string"
      )
  );

  return {
    ...raw,
    ignore_patterns,
    complexity_threshold: thresholdNum,
    dismissed_findings,
    auto_rescan: raw.auto_rescan !== false,
  };
}

export function serializeProjectSettings(settings: ProjectSettingsData): string {
  return JSON.stringify(settings);
}
