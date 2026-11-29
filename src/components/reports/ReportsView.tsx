import React, { useEffect, useMemo, useState } from "react";
import {
  FileBarChart,
  ShieldAlert,
  AlertTriangle,
  RotateCcw,
  ChevronRight,
  Code,
  Boxes,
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
import { getFindingTriageKey, parseProjectSettings } from "@/lib/projectSettings";
import {
  Badge,
  Button,
  EmptyState,
  SearchInput,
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
    const deadCodeCount = findings.filter((f) => f.category === "dead_code").length;

    return {
      total,
      criticalHigh,
      complexityCount,
      securityCount,
      circularCount,
      deadCodeCount,
    };
  }, [findings]);

  const filteredFindings = useMemo(() => {
    const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    const base = findings.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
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
        cmp = a.category.localeCompare(b.category);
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
          title="No Project Selected"
          description="Open a project workspace to inspect engineering health and technical debt audits."
        />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas overflow-hidden select-text">
      {/* Header bar */}
      <div className="px-6 py-4 border-b border-border-default bg-surface flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-md bg-elevated border border-border-default text-text-secondary shrink-0">
            <FileBarChart className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-text-primary tracking-tight">
              Engineering Health & Quality Audit
            </h1>
            <p className="text-xs text-text-muted">
              Objective static analysis audit of structural debt, security posture, and complexity.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateToDocs && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigateToDocs("security_report")}
                className="gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-text-secondary" />
                Security Report
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigateToDocs("tech_debt_report")}
                className="gap-1.5"
              >
                <FileBarChart className="w-3.5 h-3.5 text-text-secondary" />
                Debt Report
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => exportFindingsToCsv(filteredFindings, projectName)}
            disabled={filteredFindings.length === 0}
            className="gap-1.5"
            data-testid="export-reports-csv"
          >
            <Download className="w-3.5 h-3.5 text-text-secondary" />
            Export CSV
          </Button>
          {projectId && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void exportHtmlReport()}
              disabled={exportingHtml}
              className="gap-1.5"
              data-testid="export-reports-html"
              title="One HTML file with the overview, architecture diagram, findings, packages, routes and tables"
            >
              <FileBarChart className="w-3.5 h-3.5 text-text-secondary" />
              {exportingHtml ? "Exporting..." : "Export HTML report"}
            </Button>
          )}
          <Button
            variant="plain"
            size="sm"
            onClick={() => void loadReportData()}
            disabled={loading}
            className="gap-1"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Metric Cards Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-6 border-b border-border-default bg-canvas">
        <div className="p-4 rounded-lg bg-surface border border-border-default flex flex-col justify-between hover:border-border-strong transition-colors">
          <div className="flex items-center justify-between text-text-muted text-xs font-medium">
            <span>Critical / High Issues</span>
            <AlertTriangle className="w-4 h-4 text-text-muted" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-primary">
            {metrics.criticalHigh}
          </div>
          <div className="text-[11px] text-text-muted mt-1">Requires immediate attention</div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border-default flex flex-col justify-between hover:border-border-strong transition-colors">
          <div className="flex items-center justify-between text-text-muted text-xs font-medium">
            <span>Complexity Hotspots</span>
            <Code className="w-4 h-4 text-text-muted" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-primary">
            {metrics.complexityCount}
          </div>
          <div className="text-[11px] text-text-muted mt-1">Functions with Cyclomatic ≥ 10</div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border-default flex flex-col justify-between hover:border-border-strong transition-colors">
          <div className="flex items-center justify-between text-text-muted text-xs font-medium">
            <span>Dependency Loops</span>
            <Boxes className="w-4 h-4 text-text-muted" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-primary">
            {metrics.circularCount}
          </div>
          <div className="text-[11px] text-text-muted mt-1">Circular import cycles</div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border-default flex flex-col justify-between hover:border-border-strong transition-colors">
          <div className="flex items-center justify-between text-text-muted text-xs font-medium">
            <span>Security Alerts</span>
            <ShieldAlert className="w-4 h-4 text-text-muted" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-text-primary">
            {metrics.securityCount}
          </div>
          <div className="text-[11px] text-text-muted mt-1">Hardcoded secrets & sinks</div>
        </div>
      </div>

      {/* Toolbar / Filters */}
      <div className="px-6 py-3 border-b border-border-default bg-surface flex flex-wrap items-center justify-between gap-4">
        <div className="overflow-x-auto max-w-full">
          <SegmentedControl
            value={selectedCategory}
            onChange={setSelectedCategory}
            items={[
              { id: "all", label: `All (${metrics.total})` },
              { id: "security", label: `Security (${metrics.securityCount})` },
              { id: "complexity", label: `Complexity (${metrics.complexityCount})` },
              { id: "circular_dependency", label: `Cycles (${metrics.circularCount})` },
              { id: "dead_code", label: `Dead Code (${metrics.deadCodeCount})` },
            ]}
          />
        </div>

        <div className="w-72 max-w-full">
          <SearchInput
            size="sm"
            placeholder="Search report items..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
          />
        </div>
      </div>

      {/* Findings Inventory Table */}
      <div className="flex-1 overflow-auto p-6">
        {filteredFindings.length === 0 ? (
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
        ) : (
          <div className="border border-border-default rounded-lg overflow-hidden bg-surface">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {(
                    [
                      { id: "severity", label: "Severity", cls: "w-28 px-4" },
                      { id: "category", label: "Category", cls: "w-32 px-4" },
                      { id: "title", label: "Finding Description", cls: "px-4" },
                      { id: "file", label: "File Location", cls: "w-64 px-4" },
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
                  <TableHead className="w-20 px-4 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono text-[11px]">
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
                        <Badge variant={sevVariant}>
                          {item.severity.toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 font-sans text-xs text-text-secondary">
                        {item.category.replace(/_/g, " ")}
                      </TableCell>
                      <TableCell className="py-2.5 px-4 font-sans whitespace-normal">
                        <div className="font-medium text-text-primary text-xs">
                          {item.title}
                        </div>
                        <div className="text-text-muted text-[11px] mt-0.5 leading-relaxed line-clamp-2">
                          {item.description}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-text-secondary truncate max-w-xs">
                        {item.file_path ? (
                          <span
                            title={`${item.file_path}:${item.start_line || 1}`}
                            className="cursor-pointer hover:underline hover:text-text-primary"
                            onClick={() =>
                              onNavigateToFileLine?.(item.file_path!, item.start_line || 1)
                            }
                          >
                            {item.file_path}
                            {item.start_line ? `:${item.start_line}` : ""}
                          </span>
                        ) : (
                          <span className="text-text-muted">Repository level</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 px-4">
                        <span className="text-[11px] text-text-muted uppercase tracking-wider">
                          {item.confidence}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-right">
                        {item.file_path && onNavigateToFileLine && (
                          <Button
                            variant="plain"
                            size="sm"
                            className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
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
