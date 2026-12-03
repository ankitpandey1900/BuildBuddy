import type { Finding } from "@/types/ipc";
import { version as APP_VERSION } from "../../package.json";
import { categoryLabel, cweUrl, getDisplayCategory, getFindingCwe, getFindingRule, getRemediationAdvice } from "@/lib/findingRules";

/** SARIF levels: high and critical block, medium warns, the rest are notes. */
const LEVEL: Record<Finding["severity"], "error" | "warning" | "note"> = {
  critical: "error",
  high: "error",
  medium: "warning",
  low: "note",
  info: "note",
};

/** Numeric security-severity read by GitHub code scanning (0.0–10.0). */
const SECURITY_SEVERITY: Record<Finding["severity"], string> = {
  critical: "9.5",
  high: "8.0",
  medium: "5.5",
  low: "3.0",
  info: "1.0",
};

const ruleIdFor = (finding: Finding) => getFindingRule(finding) ?? finding.category;

/**
 * Converts findings to a SARIF 2.1.0 log, the format read by GitHub code scanning,
 * Azure DevOps and most security dashboards. Paths stay relative to the project root.
 */
export function buildFindingsSarif(findings: Finding[]) {
  const rules = new Map<string, Record<string, unknown>>();
  for (const finding of findings) {
    const id = ruleIdFor(finding);
    if (rules.has(id)) continue;
    const cwe = getFindingCwe(finding);
    rules.set(id, {
      id,
      name: id
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(""),
      shortDescription: { text: categoryLabel(getDisplayCategory(finding)) },
      help: { text: getRemediationAdvice(finding) },
      ...(cwe ? { helpUri: cweUrl(cwe) } : {}),
      properties: {
        tags: [getDisplayCategory(finding), ...(cwe ? [`external/cwe/${cwe.toLowerCase()}`] : [])],
        ...(finding.category === "security" ? { "security-severity": SECURITY_SEVERITY[finding.severity] } : {}),
      },
    });
  }
  const ruleIndex = [...rules.keys()];

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "BuildBuddy",
            version: APP_VERSION,
            informationUri: "https://buildbuddy-website.vercel.app",
            rules: [...rules.values()],
          },
        },
        results: findings.map((finding) => ({
          ruleId: ruleIdFor(finding),
          ruleIndex: ruleIndex.indexOf(ruleIdFor(finding)),
          level: LEVEL[finding.severity] ?? "note",
          message: { text: `${finding.title}. ${finding.description}` },
          ...(finding.file_path
            ? {
                locations: [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: finding.file_path.replace(/\\/g, "/"), uriBaseId: "%SRCROOT%" },
                      region: {
                        startLine: Math.max(1, finding.start_line ?? 1),
                        endLine: Math.max(1, finding.end_line ?? finding.start_line ?? 1),
                      },
                    },
                  },
                ],
              }
            : {}),
          // Stable across runs so dashboards can track a finding instead of treating it as new.
          partialFingerprints: {
            primaryLocationLineHash: `${ruleIdFor(finding)}:${finding.file_path ?? "repo"}:${finding.start_line ?? 0}:${finding.title}`,
          },
          properties: { confidence: finding.confidence },
        })),
      },
    ],
  };
}

export function exportFindingsToSarif(findings: Finding[], projectName = "buildbuddy"): void {
  const json = JSON.stringify(buildFindingsSarif(findings), null, 2);
  const safeBase = projectName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "buildbuddy";
  const blob = new Blob([json], { type: "application/sarif+json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeBase}-findings.sarif`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
