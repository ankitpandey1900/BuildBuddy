import React, { useEffect, useState, useMemo } from "react";
import {
  Network,
  ArrowRight,
  Database,
  Code2,
  ExternalLink,
  ShieldAlert,
  Radio,
  FileCode,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { getApiEndpoints } from "@/lib/tauri";
import { getHttpMethodBadgeClass } from "@/lib/httpMethod";
import type { ApiEndpoint } from "@/types/ipc";
import {
  Badge,
  EmptyState,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Toolbar,
  ToolbarGroup,
  SearchInput,
  MotionDrawer,
} from "@/components/ui";

interface ApiViewProps {
  projectId?: number | null;
  lastAnalysisRunId?: number;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  onNavigateToDatabase?: (tableName?: string) => void;
  initialEndpoints?: ApiEndpoint[];
}

export const ApiView: React.FC<ApiViewProps> = ({
  projectId,
  lastAnalysisRunId,
  onNavigateToFileLine,
  onNavigateToDatabase,
  initialEndpoints,
}) => {
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>(initialEndpoints ?? []);
  const [query, setQuery] = useState("");
  const [selectedMethod, setSelectedMethod] = useState<string>("ALL");
  const [selectedEndpoint, setSelectedEndpoint] = useState<ApiEndpoint | null>(null);
  const [sortBy, setSortBy] = useState<"method" | "route" | "source" | "callers" | "blast_radius">("route");
  const [sortDesc, setSortDesc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleSort = (col: "method" | "route" | "source" | "callers" | "blast_radius") => {
    if (sortBy === col) {
      setSortDesc((d) => !d);
    } else {
      setSortBy(col);
      setSortDesc(false);
    }
  };

  useEffect(() => {
    if (initialEndpoints) {
      setEndpoints(initialEndpoints);
      return;
    }
    if (!projectId) {
      setEndpoints([]);
      return;
    }
    setLoading(true);
    setError(null);
    getApiEndpoints(projectId)
      .then((data) => {
        setEndpoints(data);
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [projectId, lastAnalysisRunId, initialEndpoints]);

  const methods = useMemo(() => {
    const set = new Set<string>();
    endpoints.forEach((e) => set.add(e.method.toUpperCase()));
    return ["ALL", ...Array.from(set).sort()];
  }, [endpoints]);

  const filtered = useMemo(() => {
    const blastOrder: Record<string, number> = { critical: 0, warning: 1, low: 2 };
    const base = endpoints.filter((endpoint) => {
      const matchesMethod =
        selectedMethod === "ALL" || endpoint.method.toUpperCase() === selectedMethod;
      const q = query.toLowerCase();
      const matchesQuery =
        !query ||
        endpoint.route.toLowerCase().includes(q) ||
        endpoint.file_path.toLowerCase().includes(q) ||
        endpoint.framework.toLowerCase().includes(q) ||
        (endpoint.caller_files && endpoint.caller_files.some((c) => c.toLowerCase().includes(q))) ||
        (endpoint.affected_models && endpoint.affected_models.some((m) => m.toLowerCase().includes(q)));
      return matchesMethod && matchesQuery;
    });
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "method") {
        cmp = a.method.localeCompare(b.method);
      } else if (sortBy === "route") {
        cmp = a.route.localeCompare(b.route);
      } else if (sortBy === "source") {
        cmp = a.file_path.localeCompare(b.file_path) || a.start_line - b.start_line;
      } else if (sortBy === "callers") {
        cmp = (a.caller_files?.length ?? 0) - (b.caller_files?.length ?? 0);
      } else {
        cmp =
          (blastOrder[a.blast_radius ?? "low"] ?? 9) -
          (blastOrder[b.blast_radius ?? "low"] ?? 9);
      }
      return sortDesc ? -cmp : cmp;
    });
  }, [endpoints, query, selectedMethod, sortBy, sortDesc]);

  // Keep selected endpoint synchronized if filtered out
  useEffect(() => {
    if (selectedEndpoint && !filtered.some((e) => e.id === selectedEndpoint.id)) {
      setSelectedEndpoint(null);
    }
  }, [filtered, selectedEndpoint]);

  if (!projectId) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          icon={<Network className="w-5 h-5 text-text-muted" />}
          title="No project open"
          description="Open a project, then run analysis to build the API inventory."
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 flex flex-col p-6 gap-4 bg-canvas" aria-label="Loading API inventory">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="flex-1 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState title="API inventory failed to load" description={error} />
      </div>
    );
  }

  const getMethodBadgeClass = (method: string) => getHttpMethodBadgeClass(method);

  const getBlastRadiusBadge = (radius?: string) => {
    switch (radius) {
      case "critical":
        return (
          <Badge variant="danger" size="sm">
            Critical
          </Badge>
        );
      case "warning":
        return (
          <Badge variant="warning" size="sm">
            Warning
          </Badge>
        );
      default:
        return (
          <Badge variant="neutral" size="sm">
            Low
          </Badge>
        );
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-canvas" data-testid="api-view">
      {/* Header */}
      <div className="px-5 py-3 border-b border-border-default bg-surface/40 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-subheading font-semibold text-text-primary">
              API Communication & Workflow Map
            </h1>
            <span className="text-caption font-mono px-2 py-0.5 rounded bg-elevated text-text-muted border border-border-default">
              {endpoints.length} routes detected
            </span>
          </div>
          <p className="text-caption text-text-muted mt-0.5">
            Full-stack call paths tracing Client Caller Components to API Endpoints and Database Models.
          </p>
        </div>
      </div>

      {/* Visual Workflow Pipeline Banner */}
      {selectedEndpoint && (
        <div className="px-5 py-3 border-b border-border-default bg-surface/20">
          <div className="flex flex-wrap items-center gap-2.5 text-xs py-0.5">
            {/* Step 1: Client Callers */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-canvas border border-border-default min-w-0">
              <Radio className="w-3.5 h-3.5 text-text-muted shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase font-mono text-text-muted tracking-wider">
                  Client Callers
                </div>
                <div className="font-mono text-text-primary font-medium truncate">
                  {selectedEndpoint.caller_files && selectedEndpoint.caller_files.length > 0
                    ? `${selectedEndpoint.caller_files.length} UI Component${selectedEndpoint.caller_files.length > 1 ? "s" : ""
                    }`
                    : "No direct callers detected"}
                </div>
              </div>
            </div>

            <ArrowRight className="w-4 h-4 text-text-muted shrink-0 hidden sm:block" />

            {/* Step 2: API Gateway Handler */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-canvas border border-border-default min-w-0 max-w-full">
              <Code2 className="w-3.5 h-3.5 text-text-muted shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase font-mono text-text-muted tracking-wider">
                  API Gateway Handler
                </div>
                <div className="font-mono text-text-primary font-medium flex items-center gap-1.5 min-w-0">
                  <span
                    className={`px-1 rounded text-[10px] border shrink-0 ${getMethodBadgeClass(
                      selectedEndpoint.method
                    )}`}
                  >
                    {selectedEndpoint.method}
                  </span>
                  <span className="truncate">{selectedEndpoint.route}</span>
                </div>
              </div>
            </div>

            <ArrowRight className="w-4 h-4 text-text-muted shrink-0 hidden sm:block" />

            {/* Step 3: Database Entity */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-canvas border border-border-default min-w-0">
              <Database className="w-3.5 h-3.5 text-text-muted shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase font-mono text-text-muted tracking-wider">
                  Downstream Database
                </div>
                <div className="font-mono text-text-primary font-medium truncate">
                  {selectedEndpoint.affected_models && selectedEndpoint.affected_models.length > 0
                    ? selectedEndpoint.affected_models.join(", ")
                    : "No specific model mapped"}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar & Filter Pills */}
      <Toolbar className="px-5 py-2 flex-wrap gap-2">
        <ToolbarGroup className="flex-1 min-w-0 flex-wrap items-center gap-3">
          <div className="w-72 max-w-full">
            <SearchInput
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search routes, callers, models, files..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {methods.map((m) => (
              <button
                key={m}
                onClick={() => setSelectedMethod(m)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium transition-colors border ${
                  selectedMethod === m
                    ? m === "ALL"
                      ? "bg-text-primary text-canvas border-text-primary"
                      : getMethodBadgeClass(m)
                    : "bg-surface/50 text-text-secondary hover:bg-surface border-border-subtle"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </ToolbarGroup>
        <span className="text-caption text-text-muted font-mono tabular-nums whitespace-nowrap shrink-0">
          {filtered.length} of {endpoints.length} routes
        </span>
      </Toolbar>

      {/* Main Split Layout */}
      {endpoints.length === 0 ? (
        <EmptyState
          title="No API endpoints detected"
          description="Run analysis on an Express, Next.js, FastAPI, or Flask project with literal route declarations."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No API endpoints match the filter"
          description="Try broadening your search query or selecting 'ALL' methods."
        />
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0 overflow-hidden">
          {/* Table Area */}
          <div className="flex-1 min-w-0 min-h-0 overflow-auto bg-surface">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {(
                    [
                      { id: "method", label: "Method", cls: "w-20" },
                      { id: "route", label: "Route", cls: "" },
                      { id: "source", label: "Source", cls: "" },
                      { id: "callers", label: "Callers", cls: "" },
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
                  <TableHead>Database Models</TableHead>
                  <TableHead
                    onClick={() => toggleSort("blast_radius")}
                    className="cursor-pointer hover:text-text-primary"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>Blast Radius</span>
                      {sortBy === "blast_radius" ? (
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
                  <TableHead>Confidence</TableHead>
                  <TableHead>Framework</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((endpoint) => {
                  const isSelected = selectedEndpoint?.id === endpoint.id;
                  const callersCount = endpoint.caller_files?.length || 0;
                  const modelsCount = endpoint.affected_models?.length || 0;

                  return (
                    <TableRow
                      key={endpoint.id}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-accent-subtle" : "hover:bg-hover"
                      }`}
                      onClick={() => {
                        setSelectedEndpoint(endpoint);
                      }}
                    >
                      <TableCell>
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-mono font-medium border ${getMethodBadgeClass(
                            endpoint.method
                          )}`}
                        >
                          {endpoint.method}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-caption text-text-primary font-medium">
                        {endpoint.route}
                      </TableCell>
                      <TableCell className="font-mono text-caption text-text-muted">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEndpoint(endpoint);
                            onNavigateToFileLine?.(endpoint.file_path, endpoint.start_line);
                          }}
                          className="hover:text-text-primary hover:underline text-left font-mono"
                          title="Open file at declaration"
                        >
                          {endpoint.file_path}:{endpoint.start_line}
                        </button>
                      </TableCell>
                      <TableCell>
                        {callersCount > 0 ? (
                          <Badge variant="neutral" size="sm" className="font-mono">
                            {callersCount} caller{callersCount > 1 ? "s" : ""}
                          </Badge>
                        ) : (
                          <span className="font-mono text-[11px] text-text-muted">None</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {modelsCount > 0 ? (
                          <div className="flex items-center gap-1 flex-wrap">
                            {endpoint.affected_models?.slice(0, 2).map((m) =>
                              onNavigateToDatabase ? (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onNavigateToDatabase(m);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-default hover:border-border-strong font-mono text-[11px] text-text-primary transition-colors cursor-pointer"
                                  title={`Inspect ${m} in Database view`}
                                >
                                  <Database className="w-2.5 h-2.5 text-text-muted shrink-0" />
                                  {m}
                                </button>
                              ) : (
                                <Badge key={m} variant="neutral" size="sm" className="font-mono">
                                  {m}
                                </Badge>
                              ),
                            )}
                            {modelsCount > 2 && (
                              <span className="text-[10px] font-mono text-text-muted">
                                +{modelsCount - 2}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-text-muted">—</span>
                        )}
                      </TableCell>
                      <TableCell>{getBlastRadiusBadge(endpoint.blast_radius)}</TableCell>
                      <TableCell>
                        <Badge variant={endpoint.confidence} size="sm">
                          {endpoint.confidence}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-caption text-text-secondary">
                        {endpoint.framework}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Right Inspector Drawer */}
          {selectedEndpoint && (
            <MotionDrawer
              key={`${selectedEndpoint.method}-${selectedEndpoint.route}`}
              direction="right"
              className="w-full lg:w-80 xl:w-96 max-h-[45%] lg:max-h-none border-t lg:border-t-0 lg:border-l border-border-default bg-surface/40 flex flex-col min-h-0 min-w-0 shrink-0 overflow-y-auto p-4 space-y-4"
              data-testid="api-detail-drawer"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold border shrink-0 ${getMethodBadgeClass(
                        selectedEndpoint.method
                      )}`}
                    >
                      {selectedEndpoint.method}
                    </span>
                    {getBlastRadiusBadge(selectedEndpoint.blast_radius)}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEndpoint(null)}
                    className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-hover transition-colors shrink-0"
                    title="Close endpoint inspector"
                    aria-label="Close endpoint inspector"
                    data-testid="close-api-drawer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <h2 className="font-mono text-sm font-semibold text-text-primary mt-2 break-all">
                  {selectedEndpoint.route}
                </h2>
                <div className="flex items-center gap-1.5 text-xs text-text-muted mt-1">
                  <span>{selectedEndpoint.framework}</span>
                  <span>•</span>
                  <Badge variant={selectedEndpoint.confidence} size="sm">
                    {selectedEndpoint.confidence}
                  </Badge>
                </div>
              </div>

              {/* Source Implementation */}
              <div className="p-3 rounded-md bg-canvas border border-border-default min-w-0">
                <div className="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1 flex items-center justify-between gap-2">
                  <span>Source File</span>
                  <button
                    onClick={() =>
                      onNavigateToFileLine?.(selectedEndpoint.file_path, selectedEndpoint.start_line)
                    }
                    className="text-text-primary hover:underline flex items-center gap-1 font-mono text-[10px] shrink-0"
                  >
                    Jump to code <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
                <div className="font-mono text-xs text-text-primary break-all">
                  {selectedEndpoint.file_path}:{selectedEndpoint.start_line}
                </div>
                {selectedEndpoint.snippet && (
                  <pre className="mt-2 p-2 rounded bg-surface font-mono text-[11px] text-text-secondary overflow-x-auto whitespace-pre-wrap break-all border border-border-subtle">
                    {selectedEndpoint.snippet}
                  </pre>
                )}
              </div>

              {/* Plain English Workflow Explanation */}
              <div className="p-3 rounded-md bg-canvas border border-border-default min-w-0">
                <div className="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1">
                  Workflow Explanation
                </div>
                <p className="text-xs text-text-secondary leading-relaxed break-words">
                  Handles incoming HTTP {selectedEndpoint.method} requests at{" "}
                  <code className="text-text-primary font-mono break-all">{selectedEndpoint.route}</code>.
                  {selectedEndpoint.caller_files && selectedEndpoint.caller_files.length > 0 ? (
                    <>
                      {" "}Called by {selectedEndpoint.caller_files.length} client component
                      {selectedEndpoint.caller_files.length > 1 ? "s" : ""} to orchestrate user
                      actions.
                    </>
                  ) : (
                    <> No direct client callers detected via static pattern analysis.</>
                  )}
                  {selectedEndpoint.affected_models && selectedEndpoint.affected_models.length > 0 && (
                    <>
                      {" "}Mutates or reads data from the{" "}
                      <strong>{selectedEndpoint.affected_models.join(", ")}</strong> schema entity.
                    </>
                  )}
                </p>
              </div>

              {/* Linked Database Models */}
              {selectedEndpoint.affected_models && selectedEndpoint.affected_models.length > 0 && (
                <div className="p-3 rounded-md bg-canvas border border-border-default min-w-0">
                  <div className="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center justify-between">
                    <span>Database Models</span>
                    <span className="font-mono text-[10px] text-text-muted">
                      {selectedEndpoint.affected_models.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedEndpoint.affected_models.map((model) =>
                      onNavigateToDatabase ? (
                        <button
                          key={model}
                          type="button"
                          onClick={() => onNavigateToDatabase(model)}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-surface hover:bg-hover border border-border-default hover:border-border-strong font-mono text-xs text-text-primary transition-colors cursor-pointer"
                          title={`Open ${model} in Database view`}
                        >
                          <Database className="w-3 h-3 text-text-muted shrink-0" />
                          <span>{model}</span>
                          <ExternalLink className="w-2.5 h-2.5 text-text-muted shrink-0" />
                        </button>
                      ) : (
                        <Badge key={model} variant="neutral" size="sm" className="font-mono">
                          {model}
                        </Badge>
                      ),
                    )}
                  </div>
                </div>
              )}

              {/* Client Caller Files */}
              <div className="p-3 rounded-md bg-canvas border border-border-default min-w-0">
                <div className="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center justify-between">
                  <span>Calling Components</span>
                  <span className="font-mono text-[10px] text-text-muted">
                    {selectedEndpoint.caller_files?.length || 0}
                  </span>
                </div>
                {selectedEndpoint.caller_files && selectedEndpoint.caller_files.length > 0 ? (
                  <div className="space-y-1.5">
                    {selectedEndpoint.caller_files.map((caller) => {
                      const colonMatch = caller.match(/^(.*):(\d+)$/);
                      const file = colonMatch ? colonMatch[1] : caller;
                      const lineNum = colonMatch ? parseInt(colonMatch[2], 10) || 1 : 1;
                      return (
                        <button
                          key={caller}
                          type="button"
                          onClick={() => onNavigateToFileLine?.(file, lineNum)}
                          className="w-full text-left flex items-center justify-between p-1.5 rounded bg-surface hover:bg-hover cursor-pointer border border-border-subtle group"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FileCode className="w-3.5 h-3.5 text-text-muted shrink-0" />
                            <span className="font-mono text-xs text-text-primary truncate">
                              {file}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-text-muted group-hover:text-text-primary shrink-0 ml-2">
                            L{lineNum}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-text-muted italic">
                    No client callers detected. (Could be an external webhook or internal microservice route)
                  </div>
                )}
              </div>

              {/* Blast Radius / Impact Warning */}
              <div className="p-3 rounded-md bg-canvas border border-border-default min-w-0">
                <div className="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-text-muted" />
                  <span>Blast Radius Analysis</span>
                </div>
                <p className="text-xs text-text-secondary leading-relaxed mt-1 break-words">
                  {selectedEndpoint.blast_radius === "critical" ? (
                    <span className="text-status-danger-text font-medium">
                      High Impact: Modifying this route signature or response payload will break{" "}
                      {selectedEndpoint.caller_files?.length || 0} client components and may affect{" "}
                      {selectedEndpoint.affected_models?.join(", ")} database models.
                    </span>
                  ) : selectedEndpoint.blast_radius === "warning" ? (
                    <span className="text-status-warning-text font-medium">
                      Moderate Impact: Changes will directly propagate to{" "}
                      {selectedEndpoint.caller_files?.length || 0} calling components. Verify input
                      validation before modifying.
                    </span>
                  ) : (
                    <span className="text-text-muted">
                      Low Impact: No direct dependent client components detected. Safe to refactor or
                      extend.
                    </span>
                  )}
                </p>
              </div>
            </MotionDrawer>
          )}
        </div>
      )}
    </div>
  );
};
