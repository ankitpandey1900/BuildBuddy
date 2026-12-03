import React, { useEffect, useMemo, useState } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  ExternalLink,
  RotateCcw,
  Download,
  Eye,
  EyeOff,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { getFindings } from "@/lib/tauri";
import { exportFindingsToCsv } from "@/lib/csvExport";
import { exportFindingsToSarif } from "@/lib/sarifExport";
import { VulnCheckNote } from "./VulnCheckNote";
import {
  getFindingTriageKey,
  parseProjectSettings,
  serializeProjectSettings,
} from "@/lib/projectSettings";
import type { Finding } from "@/types/ipc";
import { Button, EmptyState, PageHeader, SearchInput, SegmentedControl, Select, Skeleton, StatFigures, Toolbar, ToolbarGroup } from "@/components/ui";
import { projectPrefKey, usePersistentState } from "@/lib/usePersistentState";
import { categoryLabel, getDisplayCategory, getFindingCwe, getRemediationAdvice } from "@/lib/findingRules";

export interface FindingsViewProps {
  projectId?: number | null;
  projectName?: string;
  projectSettingsJson?: string | null;
  onUpdateProjectSettings?: (settingsJson: string) => Promise<void>;
  lastAnalysisRunId?: number;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  initialFindings?: Finding[];
}

const severityDotClass = (severity: Finding["severity"]): string =>
  severity === "critical" || severity === "high"
    ? "bg-status-danger-text"
    : severity === "medium"
    ? "bg-status-warning-text"
    : "bg-text-muted";

const severityTextClass = (severity: Finding["severity"]): string =>
  severity === "critical" || severity === "high"
    ? "text-status-danger-text"
    : severity === "medium"
    ? "text-status-warning-text"
    : "text-text-secondary";

export const FindingsView: React.FC<FindingsViewProps> = ({
  projectId,
  projectName,
  projectSettingsJson,
  onUpdateProjectSettings,
  lastAnalysisRunId,
  onNavigateToFileLine,
  initialFindings,
}) => {
  const [findings, setFindings] = useState<Finding[]>(initialFindings ?? []);
  const [query, setQuery] = usePersistentState(projectPrefKey(projectId, "security.query"), "");
  const [severityFilter, setSeverityFilter] = usePersistentState(projectPrefKey(projectId, "security.severity"), "all");
  const [categoryFilter, setCategoryFilter] = usePersistentState(projectPrefKey(projectId, "security.category"), "all");
  const [showDismissed, setShowDismissed] = usePersistentState(projectPrefKey(projectId, "security.showDismissed"), false);
  const [expandedGuidanceIds, setExpandedGuidanceIds] = useState<Record<number, boolean>>({});
  const [triageBusyKey, setTriageBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleGuidance = (id: number) => {
    setExpandedGuidanceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const loadFindings = async () => {
    if (!projectId) {
      setFindings([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getFindings(projectId);
      setFindings(data);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFindings) {
      setFindings(initialFindings);
      return;
    }
    if (projectId) {
      void loadFindings();
    }
  }, [initialFindings, projectId, lastAnalysisRunId]);

  const parsedSettings = useMemo(
    () => parseProjectSettings(projectSettingsJson),
    [projectSettingsJson],
  );

  const dismissedKeys = useMemo(
    () => new Set(parsedSettings.dismissed_findings.map((item) => item.key)),
    [parsedSettings.dismissed_findings],
  );

  const dismissedCount = useMemo(
    () => findings.filter((f) => dismissedKeys.has(getFindingTriageKey(f))).length,
    [findings, dismissedKeys],
  );

  const activeFindings = useMemo(
    () => findings.filter((f) => !dismissedKeys.has(getFindingTriageKey(f))),
    [findings, dismissedKeys],
  );

  const handleToggleDismissFinding = async (finding: Finding, currentlyDismissed: boolean) => {
    if (!onUpdateProjectSettings) return;
    const key = getFindingTriageKey(finding);
    setTriageBusyKey(key);
    try {
      const nextDismissed = currentlyDismissed
        ? parsedSettings.dismissed_findings.filter((item) => item.key !== key)
        : [
            ...parsedSettings.dismissed_findings.filter((item) => item.key !== key),
            {
              key,
              title: finding.title,
              category: finding.category,
              file_path: finding.file_path ?? null,
              reason: "Dismissed during triage",
              dismissed_at: new Date().toISOString(),
            },
          ];
      await onUpdateProjectSettings(
        serializeProjectSettings({
          ...parsedSettings,
          dismissed_findings: nextDismissed,
        }),
      );
    } finally {
      setTriageBusyKey(null);
    }
  };

  // Compute security metrics over active (non-dismissed) findings
  const metrics = useMemo(() => {
    const total = activeFindings.length;
    const critical = activeFindings.filter((f) => f.severity === "critical").length;
    const high = activeFindings.filter((f) => f.severity === "high").length;
    const medium = activeFindings.filter((f) => f.severity === "medium").length;
    const low = activeFindings.filter((f) => f.severity === "low" || f.severity === "info").length;
    const criticalHigh = critical + high;

    const securityCount = activeFindings.filter((f) => f.category === "security").length;
    const complexityCount = activeFindings.filter((f) => f.category === "complexity").length;
    const cycleCount = activeFindings.filter((f) => f.category === "circular_dependency").length;
    const deadCodeCount = activeFindings.filter((f) => getDisplayCategory(f) === "dead_code").length;

    return {
      total,
      critical,
      high,
      medium,
      low,
      criticalHigh,
      securityCount,
      complexityCount,
      cycleCount,
      deadCodeCount,
    };
  }, [activeFindings]);

  // Filtered findings based on dismissal visibility, search, severity, and category
  const filtered = useMemo(() => {
    return findings.filter((finding) => {
      if (!showDismissed && dismissedKeys.has(getFindingTriageKey(finding))) {
        return false;
      }
      // Severity filter
      if (severityFilter === "critical_high") {
        if (finding.severity !== "critical" && finding.severity !== "high") return false;
      } else if (severityFilter === "medium") {
        if (finding.severity !== "medium") return false;
      } else if (severityFilter === "low") {
        if (finding.severity !== "low" && finding.severity !== "info") return false;
      }

      // Category filter
      if (categoryFilter !== "all" && getDisplayCategory(finding) !== categoryFilter) {
        return false;
      }

      // Text query
      if (query.trim()) {
        const normalized = query.trim().toLowerCase();
        const matches = `${categoryLabel(getDisplayCategory(finding))} ${finding.title} ${finding.description} ${finding.file_path ?? ""}`
          .toLowerCase()
          .includes(normalized);
        if (!matches) return false;
      }

      return true;
    });
  }, [findings, showDismissed, dismissedKeys, severityFilter, categoryFilter, query]);

  if (!projectId && !initialFindings) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          icon={<ShieldAlert className="w-6 h-6" />}
          title="No project open"
          description="Open a project, then run analysis to inspect static security findings and structural debt."
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 flex flex-col p-6 gap-4 bg-canvas" aria-label="Loading security posture">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState title="Findings failed to load" description={error} />
      </div>
    );
  }

  return (
    <section
      className="flex-1 min-h-0 flex flex-col bg-canvas select-text font-sans"
      data-testid="findings-view"
    >
      <PageHeader
        title="Security"
        meta={metrics.total > 0 && metrics.criticalHigh === 0 ? "No critical risks" : undefined}
        subtitle="Secrets, unsafe calls, complex functions, import cycles and unused code found by static analysis."
        actions={
          <>
            {(dismissedCount > 0 || showDismissed) && (
              <Button
                variant="plain"
                size="lg"
                onClick={() => setShowDismissed((prev) => !prev)}
                data-testid="toggle-dismissed-findings"
                icon={showDismissed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              >
                {showDismissed ? "Hide dismissed" : `Show dismissed (${dismissedCount})`}
              </Button>
            )}
            <Button
              variant="secondary"
              size="lg"
              onClick={() => exportFindingsToCsv(filtered, projectName)}
              disabled={filtered.length === 0}
              data-testid="export-findings-csv"
              icon={<Download className="w-3.5 h-3.5" />}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => exportFindingsToSarif(filtered, projectName)}
              disabled={filtered.length === 0}
              data-testid="export-findings-sarif"
              title="SARIF 2.1.0 for GitHub code scanning and other security dashboards"
            >
              Export SARIF
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => void loadFindings()}
              disabled={loading}
              title="Reload findings"
              aria-label="Reload findings"
              icon={<RotateCcw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />}
            />
          </>
        }
      />

      {!initialFindings && <VulnCheckNote projectId={projectId} lastAnalysisRunId={lastAnalysisRunId} />}

      <StatFigures
        className="px-5 sm:px-7 pb-2"
        items={[
          {
            label: "Open findings",
            value: metrics.total,
            detail: `${metrics.criticalHigh} urgent, ${metrics.medium} moderate`,
            onClick: () => {
              setSeverityFilter("all");
              setCategoryFilter("all");
            },
          },
          {
            label: "Critical and high",
            value: metrics.criticalHigh,
            tone: metrics.criticalHigh > 0 ? "danger" : undefined,
            onClick: () => {
              setSeverityFilter("critical_high");
              setCategoryFilter("all");
            },
          },
          {
            label: "Complex functions",
            value: metrics.complexityCount,
            onClick: () => {
              setSeverityFilter("all");
              setCategoryFilter("complexity");
            },
          },
          {
            label: "Import cycles",
            value: metrics.cycleCount,
            onClick: () => {
              setSeverityFilter("all");
              setCategoryFilter("circular_dependency");
            },
          },
          {
            label: "Dead code",
            value: metrics.deadCodeCount,
            detail: "Unused exports, unreachable code and unused files",
            onClick: () => {
              setSeverityFilter("all");
              setCategoryFilter("dead_code");
            },
          },
        ]}
      />

      <Toolbar className="px-5 sm:px-7 py-2 flex flex-wrap items-center justify-between gap-2">
        <ToolbarGroup className="flex-1 min-w-0 items-center gap-3">
          <div className="w-56 shrink-0">
            <SearchInput
              size="sm"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search findings"
            />
          </div>
          <SegmentedControl
            ariaLabel="Severity"
            size="sm"
            value={severityFilter}
            onChange={setSeverityFilter}
            items={[
              { id: "all", label: "All", badge: metrics.total },
              { id: "critical_high", label: "Critical and high", badge: metrics.criticalHigh },
              { id: "medium", label: "Medium", badge: metrics.medium },
              { id: "low", label: "Low", badge: metrics.low },
            ]}
          />
          <div className="w-44 shrink-0">
            <Select
              size="sm"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              data-testid="category-filter-select"
              aria-label="Filter by category"
            >
              <option value="all">All categories</option>
              <option value="security">Secrets and security</option>
              <option value="complexity">Complex functions</option>
              <option value="circular_dependency">Circular dependencies</option>
              <option value="dead_code">Dead code</option>
              <option value="error_handling">Error handling</option>
              <option value="unused_dependency">Unused packages</option>
            </Select>
          </div>
        </ToolbarGroup>

        <div className="flex items-center gap-3 shrink-0 text-meta">
          <span className="text-text-muted tabular-nums whitespace-nowrap">
            {filtered.length} shown
          </span>
          {(severityFilter !== "all" || categoryFilter !== "all" || query) && (
            <button
              type="button"
              onClick={() => {
                setSeverityFilter("all");
                setCategoryFilter("all");
                setQuery("");
              }}
              className="text-accent-text hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      </Toolbar>

      {/* Borderless Findings List */}
      <div className="flex-1 overflow-auto">
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center p-6">
            <EmptyState
              icon={<ShieldCheck className="w-6 h-6 text-status-success-text" />}
              title={findings.length ? "No findings match the current filters" : "No issues found"}
              description={
                findings.length
                  ? "Try adjusting search terms or clearing the severity and category filters."
                  : "No active security or code health issues detected in this repository."
              }
              action={
                (severityFilter !== "all" || categoryFilter !== "all" || query) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSeverityFilter("all");
                      setCategoryFilter("all");
                      setQuery("");
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="px-5 sm:px-8 pt-3 pb-10">
            <div className="max-w-5xl border border-border-subtle rounded-lg bg-surface divide-y divide-border-subtle overflow-hidden">
              {filtered.map((finding) => {
                const triageKey = getFindingTriageKey(finding);
                const isDismissed = dismissedKeys.has(triageKey);
                const isTriageBusy = triageBusyKey === triageKey;
                const isGuidanceOpen = !!expandedGuidanceIds[finding.id];
                return (
                  <article
                    key={finding.id}
                    className={`px-4 py-3.5 ${isDismissed ? "opacity-60" : ""}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
                          <span className={`inline-flex items-center gap-1.5 font-medium capitalize ${severityTextClass(finding.severity)}`}>
                            <span className={`w-2 h-2 rounded-full ${severityDotClass(finding.severity)}`} />
                            {finding.severity}
                          </span>
                          <span className="text-text-muted">{categoryLabel(getDisplayCategory(finding))}</span>
                          <span className="text-text-muted">{finding.confidence}</span>
                          {getFindingCwe(finding) && (
                            <span className="text-text-muted tabular-nums" title="Common Weakness Enumeration id">
                              {getFindingCwe(finding)}
                            </span>
                          )}
                          {isDismissed && <span className="text-text-muted">Dismissed</span>}
                        </div>

                        <h2 className="text-body font-semibold text-text-primary mt-1">{finding.title}</h2>
                        <p className="mt-0.5 text-body text-text-secondary leading-relaxed">{finding.description}</p>

                        {isGuidanceOpen && (
                          <p className="mt-2.5 px-3 py-2 rounded-md bg-canvas text-body text-text-secondary leading-relaxed">
                            {getRemediationAdvice(finding)}
                          </p>
                        )}

                        <div className="mt-2 flex items-center gap-4 text-meta">
                          <button
                            type="button"
                            onClick={() => toggleGuidance(finding.id)}
                            aria-expanded={isGuidanceOpen}
                            data-testid={`remediation-toggle-${finding.id}`}
                            className="text-accent-text hover:underline inline-flex items-center gap-0.5"
                          >
                            {isGuidanceOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                            How to fix
                          </button>
                          {onUpdateProjectSettings && (
                            <button
                              type="button"
                              disabled={isTriageBusy}
                              onClick={() => void handleToggleDismissFinding(finding, isDismissed)}
                              className="text-text-muted hover:text-text-primary inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                              data-testid={isDismissed ? `restore-finding-${finding.id}` : `dismiss-finding-${finding.id}`}
                              title={isDismissed ? "Restore finding to active posture" : "Dismiss finding across re-scans"}
                            >
                              {isDismissed ? <ArchiveRestore className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              {isDismissed ? "Restore" : "Dismiss"}
                            </button>
                          )}
                        </div>
                      </div>

                      {finding.file_path && finding.start_line && (
                        <button
                          type="button"
                          onClick={() => onNavigateToFileLine?.(finding.file_path!, finding.start_line!)}
                          className="max-w-full sm:max-w-[45%] shrink-0 inline-flex items-center gap-1 font-mono text-meta text-text-secondary hover:text-accent-text focus-ring rounded-sm transition-colors"
                          title="Open this line in Explorer"
                        >
                          <span className="truncate">
                            {finding.file_path}:{finding.start_line}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0 text-text-faint" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
