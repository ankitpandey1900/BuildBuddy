import React, { useEffect, useMemo, useState } from "react";
import {
  FileBarChart,
  RotateCcw,
  ChevronRight,
  Zap,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
} from "lucide-react";
import type { Finding } from "@/types/ipc";
import {
  exportDiagramFile,
  getApiEndpoints,
  getDatabaseTables,
  getDiagram,
  getFindings,
  getOverviewData,
  getPackageInventory,
} from "@/lib/tauri";
import { buildHtmlReport } from "@/lib/htmlReport";
import { version as APP_VERSION } from "../../../package.json";
import { exportFindingsToCsv } from "@/lib/csvExport";
import { exportFindingsToSarif } from "@/lib/sarifExport";
import { getFindingTriageKey, parseProjectSettings } from "@/lib/projectSettings";
import { categoryLabel, getDisplayCategory } from "@/lib/findingRules";
import {
  Button,
  EmptyState,
  PageHeader,
  SearchInput,
  StatFigures,
  SegmentedControl,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { projectPrefKey, usePersistentState } from "@/lib/usePersistentState";

export interface ReportsViewProps {
  projectId?: number | null;
  projectName?: string;
  lastAnalysisRunId?: number;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  onNavigateToDocs?: (docType: string) => void;
  initialFindings?: Finding[];
  /** Project settings JSON; findings dismissed there are left out of reports. */
  projectSettingsJson?: string | null;
}

const SEV_TEXT = { danger: "text-status-danger-text", warning: "text-status-warning-text", neutral: "text-text-secondary" } as const;
const SEV_DOT = { danger: "bg-status-danger-text", warning: "bg-status-warning-text", neutral: "bg-text-faint" } as const;

export const ReportsView: React.FC<ReportsViewProps> = ({
  projectId,
  projectName,
  lastAnalysisRunId,
  onNavigateToFileLine,
  onNavigateToDocs,
  initialFindings,
  projectSettingsJson,
}) => {
  const [allFindings, setFindings] = useState<Finding[]>(initialFindings || []);
  const findings = useMemo(() => {
    const dismissed = new Set(parseProjectSettings(projectSettingsJson).dismissed_findings.map((d) => d.key));
    return allFindings.filter((f) => !dismissed.has(getFindingTriageKey(f)));
  }, [allFindings, projectSettingsJson]);
  const [loading, setLoading] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [selectedCategory, setSelectedCategory] = usePersistentState(projectPrefKey(projectId, "reports.category"), "all");
  const [searchQuery, setSearchQuery] = usePersistentState(projectPrefKey(projectId, "reports.query"), "");
  const [sortBy, setSortBy] = useState<"severity" | "category" | "title" | "file">("severity");
  const [sortDesc, setSortDesc] = useState(false);

  const toggleSort = (col: "severity" | "category" | "title" | "file") => {
    if (sortBy === col) {
      setSortDesc((d) => !d);
    } else {
      setSortBy(col);
      setSortDesc(false);
    }
  };

  const loadReportData = async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await getFindings(projectId);
      setFindings(data);
    } catch (err) {
      toast.error("Could not load report data", err, { label: "Retry", onClick: () => void loadReportData() });
    } finally {
      setLoading(false);
    }
  };

  const exportHtmlReport = async () => {
    if (!projectId) return;
    setExportingHtml(true);
    try {
      const [overview, allProjectFindings, packages, endpoints, tables] = await Promise.all([
        getOverviewData(projectId),
        getFindings(projectId),
        getPackageInventory(projectId),
        getApiEndpoints(projectId),
        getDatabaseTables(projectId),
      ]);
      let diagramSvg: string | null = null;
      try {
        const diagram = await getDiagram("architecture_overview", projectId, "LR");
        if (diagram.nodes.length > 0) {
          const { renderMermaidSvg } = await import("@/components/docs/MermaidViewer");
          diagramSvg = await renderMermaidSvg(diagram.code);
        }
      } catch {
        diagramSvg = null; // the report is still useful without the diagram
      }
      const html = buildHtmlReport({
        overview,
        findings: allProjectFindings,
        packages,
        endpoints,
        tables,
        diagramSvg,
        appVersion: APP_VERSION,
        generatedAt: new Date(),
        settingsJson: projectSettingsJson,
      });
      const { save } = await import("@tauri-apps/plugin-dialog");
      const base = (projectName || "buildbuddy").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
      const target = await save({
        defaultPath: `${base}-report.html`,
        filters: [{ name: "HTML report", extensions: ["html"] }],
      });
      if (!target) return;
      const savedPath = await exportDiagramFile(target, projectId, html);
      toast.success(`Report saved to ${savedPath}`);
    } catch (err) {
      toast.error("Could not export the HTML report", err);
    } finally {
      setExportingHtml(false);
    }
  };

  useEffect(() => {
    if (initialFindings) {
      setFindings(initialFindings);
      return;
    }
    if (projectId) {
      void loadReportData();
    }
  }, [projectId, initialFindings, lastAnalysisRunId]);

  const metrics = useMemo(() => {
    const total = findings.length;
    const criticalHigh = findings.filter(
      (f) => f.severity === "critical" || f.severity === "high"
    ).length;
    const complexityCount = findings.filter((f) => f.category === "complexity").length;
    const securityCount = findings.filter((f) => f.category === "security").length;
    const circularCount = findings.filter((f) => f.category === "circular_dependency").length;
    const deadCodeCount = findings.filter((f) => getDisplayCategory(f) === "dead_code").length;
    const errorHandlingCount = findings.filter((f) => getDisplayCategory(f) === "error_handling").length;
    const unusedDepCount = findings.filter((f) => f.category === "unused_dependency").length;

    return {
      total,
      criticalHigh,
      complexityCount,
      securityCount,
      circularCount,
      deadCodeCount,
      errorHandlingCount,
      unusedDepCount,
    };
  }, [findings]);

  const filteredFindings = useMemo(() => {
    const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    const base = findings.filter((item) => {
      if (selectedCategory !== "all" && getDisplayCategory(item) !== selectedCategory) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(query);
        const matchesDesc = item.description.toLowerCase().includes(query);
        const matchesPath = (item.file_path || "").toLowerCase().includes(query);
        if (!matchesTitle && !matchesDesc && !matchesPath) return false;
      }
      return true;
    });
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "severity") {
        cmp = (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9);
      } else if (sortBy === "category") {
        cmp = categoryLabel(getDisplayCategory(a)).localeCompare(categoryLabel(getDisplayCategory(b)));
      } else if (sortBy === "title") {
        cmp = a.title.localeCompare(b.title);
      } else {
        cmp = (a.file_path || "").localeCompare(b.file_path || "");
      }
      return sortDesc ? -cmp : cmp;
    });
  }, [findings, selectedCategory, searchQuery, sortBy, sortDesc]);

  if (!projectId && !initialFindings) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-canvas">
        <EmptyState
          icon={<FileBarChart className="w-6 h-6" />}
          title="No project open"
          description="Open a project to see its findings and export reports."
        />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas overflow-hidden select-text">
      <PageHeader
        title="Reports"
        subtitle="Everything the last analysis flagged, in one table you can export."
        actions={
          <>
            {onNavigateToDocs && (
              <>
                <Button variant="plain" size="lg" onClick={() => onNavigateToDocs("security_report")}>
                  Security report
                </Button>
                <Button variant="plain" size="lg" onClick={() => onNavigateToDocs("tech_debt_report")}>
                  Debt report
                </Button>
              </>
            )}
            <Button
              variant="secondary"
              size="lg"
              onClick={() => exportFindingsToCsv(filteredFindings, projectName)}
              disabled={filteredFindings.length === 0}
              data-testid="export-reports-csv"
              icon={<Download className="w-3.5 h-3.5" />}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => exportFindingsToSarif(filteredFindings, projectName)}
              disabled={filteredFindings.length === 0}
              data-testid="export-reports-sarif"
              title="SARIF 2.1.0 for GitHub code scanning and other security dashboards"
            >
              Export SARIF
            </Button>
            {projectId && (
              <Button
                variant="primary"
                size="lg"
                onClick={() => void exportHtmlReport()}
                disabled={exportingHtml}
                data-testid="export-reports-html"
                title="One HTML file with the overview, architecture diagram, findings, packages, routes and tables"
              >
                {exportingHtml ? "Exporting…" : "Export HTML report"}
              </Button>
            )}
            <Button
              variant="secondary"
              size="lg"
              onClick={() => void loadReportData()}
              disabled={loading}
              title="Reload report data"
              aria-label="Reload report data"
              icon={<RotateCcw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />}
            />
          </>
        }
      />

      <StatFigures
        className="px-5 sm:px-7 pb-2"
        items={[
          { label: "Critical and high", value: metrics.criticalHigh, tone: metrics.criticalHigh > 0 ? "danger" : undefined },
          { label: "Complex functions", value: metrics.complexityCount },
          { label: "Import cycles", value: metrics.circularCount },
          { label: "Security alerts", value: metrics.securityCount },
        ]}
      />

      <div className="px-5 sm:px-7 py-2 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap min-w-0 flex-1">
          <div className="w-56 shrink-0">
            <SearchInput
              size="sm"
              placeholder="Search report items"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery("")}
            />
          </div>
          <div className="overflow-x-auto max-w-full">
            <SegmentedControl
              ariaLabel="Category"
              value={selectedCategory}
              onChange={setSelectedCategory}
              size="sm"
              items={[
                { id: "all", label: "All", badge: metrics.total },
                { id: "security", label: "Security", badge: metrics.securityCount },
                { id: "complexity", label: "Complexity", badge: metrics.complexityCount },
                { id: "circular_dependency", label: "Cycles", badge: metrics.circularCount },
                { id: "dead_code", label: "Dead code", badge: metrics.deadCodeCount },
                { id: "error_handling", label: "Error handling", badge: metrics.errorHandlingCount },
                { id: "unused_dependency", label: "Unused packages", badge: metrics.unusedDepCount },
              ]}
            />
          </div>
        </div>

        <span className="text-meta text-text-muted tabular-nums whitespace-nowrap shrink-0">
          {filteredFindings.length} of {findings.length}
        </span>
      </div>

      {/* Flush Findings Inventory Table */}
      <div className="flex-1 overflow-auto">
        {filteredFindings.length === 0 ? (
          <div className="h-full flex items-center justify-center p-6">
            <EmptyState
              icon={<Zap className="w-6 h-6" />}
              title={findings.length ? "No findings match the current filters" : "No issues found"}
              description={
                findings.length
                  ? "Change the category or search to see more findings."
                  : "The last analysis found no security, dependency, complexity or dead-code issues."
              }
              action={
                findings.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedCategory("all");
                      setSearchQuery("");
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="min-w-0">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {(
                    [
                      { id: "severity", label: "Severity", cls: "w-28 px-4" },
                      { id: "category", label: "Category", cls: "w-32 px-4" },
                      { id: "title", label: "Finding", cls: "px-4" },
                      { id: "file", label: "Location", cls: "w-64 px-4" },
                    ] as const
                  ).map((col) => {
                    const active = sortBy === col.id;
                    return (
                      <TableHead
                        key={col.id}
                        onClick={() => toggleSort(col.id)}
                        className={`${col.cls} cursor-pointer hover:text-text-primary`}
                      >
                        <span className="inline-flex items-center gap-1">
                          <span>{col.label}</span>
                          {active ? (
                            sortDesc ? (
                              <ArrowDown className="w-3 h-3 text-text-primary" />
                            ) : (
                              <ArrowUp className="w-3 h-3 text-text-primary" />
                            )
                          ) : (
                            <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
                          )}
                        </span>
                      </TableHead>
                    );
                  })}
                  <TableHead className="w-28 px-4">Confidence</TableHead>
                  <TableHead className="w-12 px-4"><span className="sr-only">Open</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredFindings.map((item) => {
                  const sevVariant: "danger" | "warning" | "neutral" =
                    item.severity === "critical" || item.severity === "high"
                      ? "danger"
                      : item.severity === "medium"
                      ? "warning"
                      : "neutral";

                  return (
                    <TableRow key={item.id} className="group">
                      <TableCell className="py-2.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 text-meta font-medium capitalize ${SEV_TEXT[sevVariant]}`}>
                          <span className={`w-2 h-2 rounded-full ${SEV_DOT[sevVariant]}`} aria-hidden="true" />
                          {item.severity}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-meta text-text-secondary">
                        {categoryLabel(getDisplayCategory(item))}
                      </TableCell>
                      <TableCell className="py-2.5 px-4 whitespace-normal">
                        <div className="font-medium text-text-primary text-body">
                          {item.title}
                        </div>
                        <div className="text-text-muted text-meta mt-0.5 leading-relaxed line-clamp-2">
                          {item.description}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 font-mono text-meta text-text-secondary truncate max-w-xs">
                        {item.file_path ? (
                          <span
                            title={`${item.file_path}:${item.start_line || 1}`}
                            className="cursor-pointer hover:text-accent-text"
                            onClick={() =>
                              onNavigateToFileLine?.(item.file_path!, item.start_line || 1)
                            }
                          >
                            {item.file_path}
                            {item.start_line ? `:${item.start_line}` : ""}
                          </span>
                        ) : (
                          <span className="font-sans text-text-muted">Whole project</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 px-4">
                        <span className="text-meta text-text-muted">{item.confidence}</span>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-right">
                        {item.file_path && onNavigateToFileLine && (
                          <Button
                            variant="plain"
                            size="sm"
                            className="h-7 w-7 p-0"
                            title="Jump to source code"
                            onClick={() =>
                              onNavigateToFileLine(item.file_path!, item.start_line || 1)
                            }
                          >
                            <ChevronRight className="w-4 h-4 text-text-muted hover:text-text-primary" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
};
