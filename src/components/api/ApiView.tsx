import React, { useEffect, useState, useMemo } from "react";
import {
  Network,
  Database,
  ExternalLink,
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
  PageHeader,
  SegmentedControl,
} from "@/components/ui";
import { countLabel } from "@/lib/utils";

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
    const [label, dot] =
      radius === "critical"
        ? ["Critical", "bg-status-danger-text"]
        : radius === "warning"
          ? ["Warning", "bg-status-warning-text"]
          : ["Low", "bg-text-faint"];
    return (
      <span className="inline-flex items-center gap-1.5 text-meta text-text-secondary">
        <span className={`w-1.5 h-1.5 rounded-full ${dot}`} aria-hidden="true" />
        {label}
      </span>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-canvas" data-testid="api-view">
      <PageHeader
        title="APIs"
        meta={`${endpoints.length} route${endpoints.length === 1 ? "" : "s"}`}
        subtitle="HTTP routes found in the source, the code that calls them, and the tables they touch."
      />

      <Toolbar className="px-5 sm:px-7 py-2 flex-wrap gap-2">
        <ToolbarGroup className="flex-1 min-w-0 items-center gap-3">
          <div className="w-60 shrink-0">
            <SearchInput
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search routes, callers, models"
            />
          </div>
          <SegmentedControl
            ariaLabel="HTTP method"
            size="sm"
            value={selectedMethod}
            onChange={setSelectedMethod}
            items={methods.map((m) => ({ id: m, label: m === "ALL" ? "All" : m }))}
          />
        </ToolbarGroup>
        <span className="text-meta text-text-muted tabular-nums whitespace-nowrap shrink-0">
          {filtered.length} of {endpoints.length}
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
          <div className="flex-1 min-w-0 min-h-0 overflow-auto bg-surface border-t border-border-subtle">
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
                  <TableHead>Tables</TableHead>
                  <TableHead
                    onClick={() => toggleSort("blast_radius")}
                    className="cursor-pointer hover:text-text-primary"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>Impact</span>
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
                        <span className={`font-mono text-meta font-semibold ${getMethodBadgeClass(endpoint.method)}`}>
                          {endpoint.method}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-meta text-text-primary">
                        {endpoint.route}
                      </TableCell>
                      <TableCell className="font-mono text-meta text-text-muted">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEndpoint(endpoint);
                            onNavigateToFileLine?.(endpoint.file_path, endpoint.start_line);
                          }}
                          className="hover:text-accent-text text-left font-mono"
                          title="Open file at declaration"
                        >
                          {endpoint.file_path}:{endpoint.start_line}
                        </button>
                      </TableCell>
                      <TableCell>
                        {callersCount > 0 ? (
                          <span className="text-meta text-text-secondary tabular-nums">
                            {callersCount} caller{callersCount > 1 ? "s" : ""}
                          </span>
                        ) : (
                          <span className="text-meta text-text-faint">None</span>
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
                                  className="inline-flex items-center gap-1 font-mono text-meta text-text-primary hover:text-accent-text transition-colors"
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
                              <span className="text-meta text-text-muted">
                                +{modelsCount - 2}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-meta text-text-faint">—</span>
                        )}
                      </TableCell>
                      <TableCell>{getBlastRadiusBadge(endpoint.blast_radius)}</TableCell>
                      <TableCell>
                        <span className="text-meta text-text-muted">{endpoint.confidence}</span>
                      </TableCell>
                      <TableCell className="text-meta text-text-secondary">
                        {endpoint.framework}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Endpoint detail */}
          {selectedEndpoint && (
            <MotionDrawer
              key={`${selectedEndpoint.method}-${selectedEndpoint.route}`}
              direction="right"
              className="w-full lg:w-80 xl:w-96 max-h-[45%] lg:max-h-none border-t lg:border-t-0 lg:border-l border-border-subtle bg-canvas flex flex-col min-h-0 min-w-0 shrink-0 overflow-y-auto px-5 py-5 space-y-6"
              data-testid="api-detail-drawer"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className={`font-mono text-meta font-semibold ${getMethodBadgeClass(selectedEndpoint.method)}`}>
                    {selectedEndpoint.method}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedEndpoint(null)}
                    className="p-1 -m-1 rounded-md text-text-muted hover:text-text-primary hover:bg-hover transition-colors shrink-0 focus-ring"
                    title="Close endpoint inspector"
                    aria-label="Close endpoint inspector"
                    data-testid="close-api-drawer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <h2 className="font-mono text-subheading font-semibold text-text-primary mt-1 break-all">
                  {selectedEndpoint.route}
                </h2>
                <p className="mt-1 text-meta text-text-muted">
                  {selectedEndpoint.framework} · {selectedEndpoint.confidence} evidence
                </p>
              </div>

              <DetailSection
                title="Declared in"
                action={
                  <button
                    type="button"
                    onClick={() => onNavigateToFileLine?.(selectedEndpoint.file_path, selectedEndpoint.start_line)}
                    className="inline-flex items-center gap-1 text-meta text-accent-text hover:underline"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </button>
                }
              >
                <p className="font-mono text-meta text-text-primary break-all">
                  {selectedEndpoint.file_path}:{selectedEndpoint.start_line}
                </p>
                {selectedEndpoint.snippet && (
                  <pre className="mt-2 p-3 rounded-md bg-surface font-mono text-meta text-text-secondary overflow-x-auto whitespace-pre-wrap break-all border border-border-subtle">
                    {selectedEndpoint.snippet}
                  </pre>
                )}
              </DetailSection>

              <DetailSection title="What it does">
                <p className="text-body text-text-secondary leading-relaxed break-words">
                  Handles HTTP {selectedEndpoint.method} requests at{" "}
                  <code className="text-text-primary font-mono break-all">{selectedEndpoint.route}</code>.
                  {selectedEndpoint.caller_files && selectedEndpoint.caller_files.length > 0 ? (
                    <>
                      {" "}Called from {selectedEndpoint.caller_files.length} client file
                      {selectedEndpoint.caller_files.length > 1 ? "s" : ""}.
                    </>
                  ) : (
                    <> No client callers were found by static analysis.</>
                  )}
                  {selectedEndpoint.affected_models && selectedEndpoint.affected_models.length > 0 && (
                    <>
                      {" "}Reads or writes{" "}
                      <span className="text-text-primary">{selectedEndpoint.affected_models.join(", ")}</span>.
                    </>
                  )}
                </p>
              </DetailSection>

              {selectedEndpoint.affected_models && selectedEndpoint.affected_models.length > 0 && (
                <DetailSection title="Tables" count={selectedEndpoint.affected_models.length}>
                  <ul className="bg-surface rounded-lg border border-border-subtle divide-y divide-border-subtle overflow-hidden">
                    {selectedEndpoint.affected_models.map((model) => (
                      <li key={model}>
                        {onNavigateToDatabase ? (
                          <button
                            type="button"
                            onClick={() => onNavigateToDatabase(model)}
                            className="w-full flex items-center gap-2 px-3 py-2 text-left font-mono text-meta text-text-primary hover:bg-hover transition-colors"
                            title={`Open ${model} in Database view`}
                          >
                            <Database className="w-3.5 h-3.5 text-text-muted shrink-0" />
                            <span className="flex-1 truncate">{model}</span>
                            <ExternalLink className="w-3 h-3 text-text-faint shrink-0" />
                          </button>
                        ) : (
                          <span className="flex items-center gap-2 px-3 py-2 font-mono text-meta text-text-primary">
                            <Database className="w-3.5 h-3.5 text-text-muted shrink-0" />
                            {model}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </DetailSection>
              )}

              <DetailSection title="Called from" count={selectedEndpoint.caller_files?.length || 0}>
                {selectedEndpoint.caller_files && selectedEndpoint.caller_files.length > 0 ? (
                  <ul className="bg-surface rounded-lg border border-border-subtle divide-y divide-border-subtle overflow-hidden">
                    {selectedEndpoint.caller_files.map((caller) => {
                      const colonMatch = caller.match(/^(.*):(\d+)$/);
                      const file = colonMatch ? colonMatch[1] : caller;
                      const lineNum = colonMatch ? parseInt(colonMatch[2], 10) || 1 : 1;
                      return (
                        <li key={caller}>
                          <button
                            type="button"
                            onClick={() => onNavigateToFileLine?.(file, lineNum)}
                            className="w-full text-left flex items-center gap-2 px-3 py-2 hover:bg-hover transition-colors"
                          >
                            <FileCode className="w-3.5 h-3.5 text-text-muted shrink-0" />
                            <span className="flex-1 font-mono text-meta text-text-primary truncate">{file}</span>
                            <span className="font-mono text-meta text-text-muted shrink-0">L{lineNum}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-body text-text-muted">
                    No client callers found. The route may be called by an external service or webhook.
                  </p>
                )}
              </DetailSection>

              <DetailSection title="Impact of changing it">
                {getBlastRadiusBadge(selectedEndpoint.blast_radius)}
                <p className="mt-1.5 text-body text-text-secondary leading-relaxed break-words">
                  {selectedEndpoint.blast_radius === "critical"
                    ? `Changing this route's signature or response affects ${countLabel(selectedEndpoint.caller_files?.length || 0, "client file")} and the ${selectedEndpoint.affected_models?.join(", ")} tables.`
                    : selectedEndpoint.blast_radius === "warning"
                      ? `Changes reach ${selectedEndpoint.caller_files?.length || 0} calling files directly. Check input validation before editing.`
                      : "No dependent client files were found."}
                </p>
              </DetailSection>
            </MotionDrawer>
          )}
        </div>
      )}
    </div>
  );
};

const DetailSection: React.FC<{
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, count, action, children }) => (
  <section className="min-w-0">
    <div className="flex items-baseline justify-between gap-2 mb-1.5">
      <h3 className="text-meta font-semibold text-text-secondary">
        {title}
        {count !== undefined && <span className="ml-1.5 font-normal text-text-muted tabular-nums">{count}</span>}
      </h3>
      {action}
    </div>
    {children}
  </section>
);
