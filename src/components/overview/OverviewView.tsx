import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Check,
  Copy,
  Database,
  Folder,
  Loader2,
  Network,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type {
  ApiEndpoint,
  DatabaseTable,
  FrameworkDetection,
  OverviewDataDto,
  PackageInventoryItem,
  Project,
  ViewType,
} from "@/types/ipc";
import { getApiEndpoints, getDatabaseTables, getOverviewData, getPackageInventory } from "@/lib/tauri";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatFigures, type StatFigure } from "@/components/ui/StatFigures";
import { FrameworkEvidenceModal } from "./FrameworkEvidenceModal";
import { ChangesSinceLastScan } from "./ChangesSinceLastScan";
import { buildOverviewMarkdown } from "./overviewSummary";
import {
  EntryPointsSection,
  FrameworksSection,
  LanguagesSection,
  Row,
  Section,
  StructureSection,
} from "./OverviewSections";

interface OverviewViewProps {
  projectId?: number;
  currentProject: Project | null;
  lastAnalysisRunId?: number;
  isScanning?: boolean;
  scanProgress?: { stage?: string; current_file?: string; files_scanned?: number } | null;
  onNavigateToView: (view: ViewType) => void;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  onFilterFilesByLanguage?: (lang: string) => void;
  onFilterFilesByStatus?: (status: string) => void;
  onOpenFolder?: () => void;
  onReanalyze?: () => void;
  initialData?: OverviewDataDto;
}

const stripUncPrefix = (path: string) => path.replace(/^(\\{2}\?\\|\/\/\?\/)/u, "");

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/** Small tinted glyph tile used as the leading element of navigation rows. */
const Glyph: React.FC<{ tone: string; children: React.ReactNode }> = ({ tone, children }) => (
  <span
    className="w-7 h-7 rounded-[7px] flex items-center justify-center"
    style={{ backgroundColor: `var(--domain-${tone}-bg)`, color: `var(--domain-${tone}-border)` }}
    aria-hidden="true"
  >
    {children}
  </span>
);

const CenteredState: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 flex items-center justify-center bg-canvas">{children}</div>
);

export const OverviewView: React.FC<OverviewViewProps> = ({
  projectId,
  currentProject,
  lastAnalysisRunId,
  isScanning,
  scanProgress,
  onNavigateToView,
  onNavigateToFileLine,
  onFilterFilesByLanguage,
  onFilterFilesByStatus,
  onOpenFolder,
  onReanalyze,
  initialData,
}) => {
  const [data, setData] = useState<OverviewDataDto | null>(initialData || null);
  const [isLoading, setIsLoading] = useState(!initialData && !!projectId);
  const [error, setError] = useState<string | null>(null);
  const [selectedFramework, setSelectedFramework] = useState<FrameworkDetection | null>(null);
  const [packages, setPackages] = useState<PackageInventoryItem[]>([]);
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>([]);
  const [tables, setTables] = useState<DatabaseTable[]>([]);
  const [copied, setCopied] = useState(false);

  const id = projectId || currentProject?.id;

  const loadOverview = useCallback(
    (isMounted: () => boolean) => {
      if (!id) return;
      setIsLoading(true);
      setError(null);
      getOverviewData(id)
        .then((res) => {
          if (!isMounted()) return;
          setData(res);
          setIsLoading(false);
        })
        .catch((err) => {
          if (!isMounted()) return;
          setError(err instanceof Error ? err.message : String(err));
          setIsLoading(false);
        });
    },
    [id]
  );

  useEffect(() => {
    if (initialData) {
      setData(initialData);
      setIsLoading(false);
      setError(null);
      return;
    }
    if (!id) {
      setData(null);
      setIsLoading(false);
      return;
    }

    let mounted = true;
    const isMounted = () => mounted;
    loadOverview(isMounted);
    // Counts for the navigation rows; a failure leaves the count at zero.
    getPackageInventory(id).then((v) => isMounted() && setPackages(v)).catch(() => {});
    getApiEndpoints(id).then((v) => isMounted() && setEndpoints(v)).catch(() => {});
    getDatabaseTables(id).then((v) => isMounted() && setTables(v)).catch(() => {});
    return () => {
      mounted = false;
    };
  }, [id, lastAnalysisRunId, initialData, loadOverview]);

  const handleCopySummary = async () => {
    if (!data) return;
    try {
      await navigator.clipboard?.writeText(buildOverviewMarkdown(data));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard can be unavailable in headless environments.
    }
  };

  if (!currentProject && !data) {
    return (
      <CenteredState>
        <EmptyState
          icon={<Folder className="w-5 h-5" />}
          title="No project open"
          description="Open a project folder to see its languages, frameworks, entry points and structure."
          action={
            onOpenFolder ? (
              <Button variant="primary" size="lg" onClick={onOpenFolder}>
                Open Project Folder…
              </Button>
            ) : undefined
          }
        />
      </CenteredState>
    );
  }

  if (error) {
    return (
      <CenteredState>
        <EmptyState
          icon={<AlertTriangle className="w-5 h-5" />}
          title="The overview could not be loaded"
          description={error}
          action={
            <Button variant="secondary" onClick={() => loadOverview(() => true)}>
              Try again
            </Button>
          }
        />
      </CenteredState>
    );
  }

  if (isLoading || !data) {
    return (
      <CenteredState>
        <EmptyState
          icon={
            isScanning ? <Loader2 className="w-5 h-5 animate-spin" /> : <RefreshCw className="w-5 h-5" />
          }
          title={isScanning ? "Analyzing project" : "No analysis yet"}
          description={
            isScanning
              ? scanProgress?.current_file
                ? `Reading ${scanProgress.current_file}`
                : "Scanning files, parsing syntax trees and indexing symbols."
              : "Run an analysis to fill in this overview."
          }
          action={
            !isScanning && onReanalyze ? (
              <Button variant="primary" size="lg" onClick={onReanalyze}>
                Run analysis
              </Button>
            ) : undefined
          }
        />
      </CenteredState>
    );
  }

  const { metrics, languages, frameworks, entry_points, completion } = data;
  const unsupportedCount = metrics.unsupported_files_count + metrics.partial_files_count;
  const showUnsupported = () => {
    onFilterFilesByStatus?.("unsupported");
    onNavigateToView("explorer");
  };

  const metaParts: string[] = [];
  if (completion?.completed_at) metaParts.push(`Analyzed ${formatDate(completion.completed_at)}`);
  if (completion?.duration_ms != null) metaParts.push(`Scan time ${(completion.duration_ms / 1000).toFixed(2)}s`);
  if (completion?.files_parsed != null)
    metaParts.push(`${completion.files_parsed} of ${completion.files_scanned} files parsed`);

  const figures: StatFigure[] = [
    {
      testId: "metric-files",
      value: metrics.total_files,
      label: "Files",
      hint: "Total source and asset files tracked in workspace. Opens Explorer.",
      onClick: () => onNavigateToView("explorer"),
    },
    {
      testId: "metric-modules",
      value: metrics.total_modules,
      label: "Modules",
      hint: "Directory modules clustered by import cohesion and directory structure. Opens Architecture.",
      onClick: () => onNavigateToView("architecture"),
    },
    {
      testId: "metric-symbols",
      value: metrics.total_symbols,
      label: "Symbols",
      hint: "Functions, classes, interfaces, and methods parsed into SQLite index. Opens Code Intel.",
      onClick: () => onNavigateToView("intelligence"),
    },
    {
      testId: "metric-entry-points",
      value: metrics.total_entry_points,
      label: "Entry points",
      hint: "Application entry points from package manifests, server listeners, and main blocks.",
      onClick: () => document.getElementById("entry-points-section")?.scrollIntoView({ behavior: "smooth" }),
    },
    {
      testId: "metric-dependencies",
      value: metrics.total_dependencies,
      label: "Dependencies",
      hint: "External libraries declared in package manifests. Opens Dependencies.",
      onClick: () => onNavigateToView("dependencies"),
    },
    {
      testId: "metric-unsupported",
      value: unsupportedCount,
      label: "Without symbols",
      hint: "Files skipped due to unsupported language, binary content, size limits, or parse syntax issues. Opens Explorer.",
      onClick: showUnsupported,
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-canvas">
      <div className="max-w-[1040px] mx-auto px-5 sm:px-10 pt-9 pb-16 space-y-9">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <h1 className="text-display font-semibold text-text-primary truncate">{data.project_name}</h1>
            <p className="text-body text-text-secondary truncate" title={stripUncPrefix(data.root_path)}>
              {stripUncPrefix(data.root_path)}
            </p>
            <p className="text-meta text-text-muted tabular-nums">
              {metaParts.length > 0 ? metaParts.join("  ·  ") : "No completed analysis yet"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="lg"
              onClick={() => void handleCopySummary()}
              title="Copy a Markdown summary of this overview"
              icon={copied ? <Check className="w-3.5 h-3.5 text-status-success-text" /> : <Copy className="w-3.5 h-3.5" />}
            >
              {copied ? "Copied" : "Copy summary"}
            </Button>
            {onReanalyze && (
              <Button variant="primary" size="lg" onClick={onReanalyze} disabled={isScanning}>
                Re-analyze
              </Button>
            )}
          </div>
        </header>

        {completion && completion.status !== "completed" && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-3"
          >
            <div className="flex items-center gap-2.5 text-body text-text-primary">
              <AlertTriangle className="w-4 h-4 shrink-0 text-status-warning-text" />
              <span>
                The last analysis {completion.status === "failed" ? "did not finish" : `is ${completion.status}`}.
                Results below may be incomplete.
              </span>
            </div>
            {onReanalyze && completion.status === "failed" && (
              <Button variant="secondary" onClick={onReanalyze}>
                Run again
              </Button>
            )}
          </div>
        )}

        <div className="-mx-3">
          <StatFigures items={figures} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" />
        </div>

        <LanguagesSection
          languages={languages}
          unsupportedCount={unsupportedCount}
          onSelectLanguage={(lang) => {
            onFilterFilesByLanguage?.(lang);
            onNavigateToView("explorer");
          }}
          onInspectUnsupported={showUnsupported}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-9 items-start">
          <div className="space-y-9 min-w-0">
            <FrameworksSection
              frameworks={frameworks}
              declaredOnly={data.declared_only ?? []}
              onInspect={setSelectedFramework}
            />
            <EntryPointsSection entryPoints={entry_points} onOpen={onNavigateToFileLine} />
          </div>
          <div className="space-y-9 min-w-0">
            <StructureSection modules={data.modules} onOpenArchitecture={() => onNavigateToView("architecture")} />
            <ChangesSinceLastScan
              projectId={projectId}
              lastAnalysisRunId={lastAnalysisRunId}
              initialChanges={initialData ? null : undefined}
              onNavigateToFileLine={onNavigateToFileLine}
            />
          </div>
        </div>

        <Section title="More in this project">
          <ul>
            <Row
              leading={<Glyph tone="backend"><Boxes className="w-4 h-4" /></Glyph>}
              title="Packages"
              trailing={packages.length > 0 ? packages.length.toLocaleString() : undefined}
              onClick={() => onNavigateToView("dependencies")}
              chevron
            />
            <Row
              leading={<Glyph tone="frontend"><Network className="w-4 h-4" /></Glyph>}
              title="API endpoints"
              trailing={endpoints.length > 0 ? endpoints.length.toLocaleString() : undefined}
              onClick={() => onNavigateToView("apis")}
              chevron
            />
            <Row
              leading={<Glyph tone="database"><Database className="w-4 h-4" /></Glyph>}
              title="Database tables"
              trailing={tables.length > 0 ? tables.length.toLocaleString() : undefined}
              onClick={() => onNavigateToView("database")}
              chevron
            />
            <Row
              leading={<Glyph tone="external"><ShieldAlert className="w-4 h-4" /></Glyph>}
              title="Security and code health"
              subtitle="Secrets, risky calls, import cycles, unused packages"
              onClick={() => onNavigateToView("security")}
              chevron
            />
            <Row
              leading={<Glyph tone="shared"><BookOpen className="w-4 h-4" /></Glyph>}
              title="Documentation"
              subtitle="Generated design documents with source references"
              onClick={() => onNavigateToView("documentation")}
              chevron
            />
          </ul>
        </Section>
      </div>

      <FrameworkEvidenceModal
        framework={selectedFramework}
        onClose={() => setSelectedFramework(null)}
        onNavigateToFileLine={onNavigateToFileLine}
      />
    </div>
  );
};
