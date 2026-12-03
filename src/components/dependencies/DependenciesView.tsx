import React, { useEffect, useState, useCallback } from "react";
import { Boxes, GitBranch } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatFigures } from "@/components/ui/StatFigures";
import type {
  CircularDependencyCycle,
  DependencyOverview,
  GitRepoStatus,
  ImportEdge,
  PackageInventoryItem,
  Project,
} from "@/types/ipc";
import {
  getCircularDependencies,
  getDependenciesOverview,
  getGitStatus,
  getImportEdges,
  getPackageInventory,
} from "@/lib/tauri";
import { DependenciesTable } from "./DependenciesTable";
import { CircularDependencyList } from "./CircularDependencyList";

interface DependenciesViewProps {
  currentProject: Project | null;
  lastAnalysisRunId?: number;
  onSelectFile?: (filePath: string) => void;
  /** When set, the view renders this index and does not call the backend. */
  initialEdges?: ImportEdge[];
  initialCycles?: CircularDependencyCycle[];
  initialOverview?: DependencyOverview | null;
}

export const DependenciesView: React.FC<DependenciesViewProps> = ({
  currentProject,
  lastAnalysisRunId,
  onSelectFile,
  initialEdges,
  initialCycles,
  initialOverview,
}) => {
  const [overview, setOverview] = useState<DependencyOverview | null>(null);
  const [edges, setEdges] = useState<ImportEdge[]>([]);
  const [cycles, setCycles] = useState<CircularDependencyCycle[]>([]);
  const [packages, setPackages] = useState<PackageInventoryItem[]>([]);
  const [gitStatus, setGitStatus] = useState<GitRepoStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentProject) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, ed, cy, pkgs, git] = await Promise.all([
        getDependenciesOverview(currentProject.id),
        getImportEdges(currentProject.id),
        getCircularDependencies(currentProject.id),
        getPackageInventory(currentProject.id),
        // Git info is a header extra; a folder that is not a repository is not an error.
        getGitStatus(currentProject.id).catch(() => null),
      ]);

      setOverview(ov);
      setEdges(ed);
      setCycles(cy);
      setPackages(pkgs);
      setGitStatus(git);
    } catch (e: any) {
      setError(e?.toString() || "Failed to load dependency data");
    } finally {
      setLoading(false);
    }
  }, [currentProject]);

  useEffect(() => {
    if (initialEdges) {
      setEdges(initialEdges);
      setCycles(initialCycles ?? []);
      setOverview(initialOverview ?? null);
      setLoading(false);
      setError(null);
      return;
    }
    loadData();
  }, [loadData, lastAnalysisRunId, initialEdges, initialCycles, initialOverview]);

  if (!currentProject) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          icon={<Boxes className="w-5 h-5" />}
          title="No project open"
          description="Open a project folder, then run analysis. Dependency edges are read from the local index."
        />
      </div>
    );
  }

  if (error && !overview && edges.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          title="Dependencies failed to load"
          description={error}
          action={
            <Button variant="secondary" onClick={loadData}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const figures = [
    {
      label: "Internal edges",
      value: overview?.internal_edges_count ?? edges.filter((e) => e.resolution_status === "internal").length,
      hint: "Import edges resolved to a file inside this repository.",
    },
    {
      label: "External packages",
      value: overview?.external_dependencies_count ?? edges.filter((e) => e.resolution_status === "external").length,
      hint: "Imports resolved to a package outside this repository.",
    },
    {
      label: "Cycles",
      value: cycles.length,
      hint: "Strongly connected groups of internal imports.",
    },
    {
      label: "Unused packages",
      value: overview?.unused_dependencies_count ?? 0,
      hint: "Packages declared in a manifest with no matching import in the index.",
    },
  ];

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader
        title="Dependencies"
        subtitle="How files import each other and which packages they use."
        actions={
          gitStatus?.is_git_repo ? (
            <span className="inline-flex items-center gap-1.5 text-body text-text-secondary">
              <GitBranch className="w-3.5 h-3.5 text-text-muted" />
              {gitStatus.current_branch || "HEAD"}
              {gitStatus.commit_hash && (
                <span className="font-mono text-meta text-text-muted">{gitStatus.commit_hash.substring(0, 7)}</span>
              )}
            </span>
          ) : undefined
        }
      />

      {loading && edges.length === 0 && (
        <EmptyState title="Loading dependencies" description="Reading import edges from the local database." />
      )}

      {error && (
        <p className="px-8 py-2 text-body text-status-danger-text">{error}</p>
      )}

      <StatFigures
        className="px-5 sm:px-7 pb-3 border-b border-border-subtle"
        items={figures.map((f) => ({ ...f, tone: f.label === "Cycles" && f.value > 0 ? ("warning" as const) : undefined }))}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0 overflow-hidden">
          <DependenciesTable edges={edges} packages={packages} onSelectFile={onSelectFile} />
        </div>
        <div className="w-72 xl:w-80 border-l border-border-subtle overflow-y-auto bg-canvas shrink-0">
          <CircularDependencyList cycles={cycles} onSelectFile={onSelectFile} />
        </div>
      </div>
    </div>
  );
};

