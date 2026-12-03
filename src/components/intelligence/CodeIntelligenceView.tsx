import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  createColumnHelper,
  flexRender,
  SortingState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileCode,
  Filter,
} from "lucide-react";
import { listSymbols } from "@/lib/tauri";
import type { ListSymbolsFilter, SymbolRecord } from "@/types/ipc";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatFigures } from "@/components/ui/StatFigures";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/Input";
import { Toolbar, ToolbarGroup } from "@/components/ui/Toolbar";
import { EmptyState } from "@/components/ui/EmptyState";
import { Kbd } from "@/components/ui/Kbd";
import { Popover } from "@/components/ui/Popover";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { SymbolDossierDrawer } from "./SymbolDossierDrawer";

type SymbolColumnAlign = "left" | "right";

interface SymbolColumnLayout {
  track: string;
  align: SymbolColumnAlign;
}

const SYMBOL_COLUMN_LAYOUT: Record<string, SymbolColumnLayout> = {
  name: { track: "minmax(150px, 1.4fr)", align: "left" },
  kind: { track: "148px", align: "left" },
  file: { track: "minmax(170px, 1.7fr)", align: "left" },
  line: { track: "64px", align: "right" },
  complexity: { track: "104px", align: "right" },
  callers: { track: "80px", align: "right" },
  callees: { track: "82px", align: "right" },
  flags: { track: "146px", align: "left" },
};

const SYMBOL_TABLE_GRID_COLS = [
  SYMBOL_COLUMN_LAYOUT.name.track,
  SYMBOL_COLUMN_LAYOUT.kind.track,
  SYMBOL_COLUMN_LAYOUT.file.track,
  SYMBOL_COLUMN_LAYOUT.line.track,
  SYMBOL_COLUMN_LAYOUT.complexity.track,
  SYMBOL_COLUMN_LAYOUT.callers.track,
  SYMBOL_COLUMN_LAYOUT.callees.track,
  SYMBOL_COLUMN_LAYOUT.flags.track,
].join(" ");

function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export interface CodeIntelligenceViewProps {
  projectId?: number | null;
  lastAnalysisRunId?: number;
  selectedSymbol?: SymbolRecord | null;
  onSelectSymbol?: (symbol: SymbolRecord | null) => void;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  initialSymbols?: SymbolRecord[];
  /** Project complexity threshold (settings); the same cut-off the Security findings use. */
  complexityThreshold?: number;
}

/** A symbol counts as a call hub when this many distinct functions call it (callers_json is deduplicated by name). */
const HUB_MIN_CALLERS = 3;

export type PerspectiveTab =
  | "all"
  | "hotspots"
  | "functions"
  | "classes"
  | "exports"
  | "side_effects";

const columnHelper = createColumnHelper<SymbolRecord>();

export const CodeIntelligenceView: React.FC<CodeIntelligenceViewProps> = ({
  projectId,
  lastAnalysisRunId,
  selectedSymbol,
  onSelectSymbol,
  onNavigateToFileLine,
  initialSymbols,
  complexityThreshold = 10,
}) => {
  const [symbols, setSymbols] = useState<SymbolRecord[]>(initialSymbols || []);
  const [isLoading, setIsLoading] = useState<boolean>(!initialSymbols && !!projectId);
  const [error, setError] = useState<string | null>(null);

  // Active Perspective
  const [activePerspective, setActivePerspective] = useState<PerspectiveTab>("all");

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [languageFilter, setLanguageFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [pathPrefix, setPathPrefix] = useState<string>("");
  const [minComplexity, setMinComplexity] = useState<number | "all">("all");
  const [isExportedOnly, setIsExportedOnly] = useState<boolean>(false);
  const [hasErrorHandlingOnly, setHasErrorHandlingOnly] = useState<boolean>(false);
  const [hasSideEffectsOnly, setHasSideEffectsOnly] = useState<boolean>(false);

  // Sorting (default alphabetical by name)
  const [sorting, setSorting] = useState<SortingState>([
    { id: "name", desc: false },
  ]);

  // Selected row index and explicit selected record for dossier inspection
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [selectedRecord, setSelectedRecord] = useState<SymbolRecord | null>(
    selectedSymbol || null
  );
  const [showDetailDrawer, setShowDetailDrawer] = useState<boolean>(!!selectedSymbol);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Sync selectedRecord when selectedSymbol prop changes
  useEffect(() => {
    if (selectedSymbol) {
      setSelectedRecord(selectedSymbol);
      setShowDetailDrawer(true);
    }
  }, [selectedSymbol]);

  // Load symbols from backend when filters change
  const fetchSymbols = useCallback(async () => {
    if (initialSymbols) {
      setSymbols(initialSymbols);
      return;
    }
    if (!projectId) {
      setSymbols([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    const sortCol = sorting[0]?.id;
    const sortDir = sorting[0]?.desc ? "desc" : "asc";

    const filter: ListSymbolsFilter = {
      language: languageFilter === "all" ? null : languageFilter,
      kind: kindFilter === "all" ? null : kindFilter,
      path_prefix: pathPrefix.trim() ? pathPrefix.trim() : null,
      min_complexity: minComplexity === "all" ? null : minComplexity,
      is_exported: isExportedOnly ? true : null,
      has_error_handling: hasErrorHandlingOnly ? true : null,
      has_side_effects: hasSideEffectsOnly ? true : null,
      fts_query: searchQuery.trim() ? searchQuery.trim() : null,
      sort_by: sortCol || "name",
      sort_direction: sortDir,
      limit: 1000,
      offset: 0,
    };

    try {
      const records = await listSymbols(projectId, filter);
      setSymbols(records);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [
    initialSymbols,
    projectId,
    languageFilter,
    kindFilter,
    pathPrefix,
    minComplexity,
    isExportedOnly,
    hasErrorHandlingOnly,
    hasSideEffectsOnly,
    searchQuery,
    sorting,
    lastAnalysisRunId,
  ]);

  useEffect(() => {
    fetchSymbols();
  }, [fetchSymbols]);

  // Compute overall Project Intelligence KPI stats from available symbols
  const stats = useMemo(() => {
    const dataset = initialSymbols || symbols;
    let total = dataset.length;
    let functions = 0;
    let classes = 0;
    let types = 0;
    let hotspots = 0;
    let hubs = 0;
    let exported = 0;
    let sideEffects = 0;
    let errorHandling = 0;

    for (const s of dataset) {
      const k = (s.kind || "").toLowerCase();
      if (k === "function" || k === "method") {
        functions++;
      } else if (k === "class") {
        classes++;
      } else if (k === "interface" || k === "type" || k === "struct" || k === "enum") {
        types++;
      }

      if ((s.complexity ?? 0) >= complexityThreshold) hotspots++;
      if ((s.callers?.length ?? 0) >= HUB_MIN_CALLERS) hubs++;
      if (s.is_exported) exported++;
      if (s.has_side_effects) sideEffects++;
      if (s.has_error_handling) errorHandling++;
    }

    return {
      total,
      functions,
      classes,
      types,
      hotspots,
      hubs,
      exported,
      sideEffects,
      errorHandling,
    };
  }, [initialSymbols, symbols, complexityThreshold]);

  // Handle switching perspective tabs
  const handleSelectPerspective = (perspective: PerspectiveTab) => {
    setActivePerspective(perspective);
    switch (perspective) {
      case "all":
        setKindFilter("all");
        setMinComplexity("all");
        setIsExportedOnly(false);
        setHasSideEffectsOnly(false);
        break;
      case "hotspots":
        setKindFilter("all");
        setMinComplexity(complexityThreshold);
        setIsExportedOnly(false);
        setHasSideEffectsOnly(false);
        break;
      case "functions":
        setKindFilter("function");
        setMinComplexity("all");
        setIsExportedOnly(false);
        setHasSideEffectsOnly(false);
        break;
      case "classes":
        setKindFilter("class");
        setMinComplexity("all");
        setIsExportedOnly(false);
        setHasSideEffectsOnly(false);
        break;
      case "exports":
        setKindFilter("all");
        setMinComplexity("all");
        setIsExportedOnly(true);
        setHasSideEffectsOnly(false);
        break;
      case "side_effects":
        setKindFilter("all");
        setMinComplexity("all");
        setIsExportedOnly(false);
        setHasSideEffectsOnly(true);
        break;
    }
  };

  // If initialSymbols were supplied (e.g. testing), filter them client-side too
  const filteredData = useMemo(() => {
    if (!initialSymbols) return symbols;

    return initialSymbols.filter((sym) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !sym.name.toLowerCase().includes(q) &&
          !sym.file_path.toLowerCase().includes(q) &&
          !(sym.docstring || "").toLowerCase().includes(q) &&
          !(sym.signature || "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (languageFilter !== "all") {
        const ext = sym.file_path.split(".").pop()?.toLowerCase();
        if (
          languageFilter === "typescript" &&
          ext !== "ts" &&
          ext !== "tsx" &&
          ext !== "js" &&
          ext !== "jsx"
        ) {
          return false;
        }
        if (languageFilter === "python" && ext !== "py") {
          return false;
        }
        if (languageFilter === "go" && ext !== "go") {
          return false;
        }
      }
      if (kindFilter !== "all" && sym.kind.toLowerCase() !== kindFilter.toLowerCase()) {
        return false;
      }
      if (pathPrefix.trim() && !sym.file_path.startsWith(pathPrefix.trim())) {
        return false;
      }
      if (minComplexity !== "all" && (sym.complexity || 0) < minComplexity) {
        return false;
      }
      if (isExportedOnly && !sym.is_exported) {
        return false;
      }
      if (hasErrorHandlingOnly && !sym.has_error_handling) {
        return false;
      }
      if (hasSideEffectsOnly && !sym.has_side_effects) {
        return false;
      }
      return true;
    });
  }, [
    initialSymbols,
    symbols,
    searchQuery,
    languageFilter,
    kindFilter,
    pathPrefix,
    minComplexity,
    isExportedOnly,
    hasErrorHandlingOnly,
    hasSideEffectsOnly,
  ]);

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Name",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="flex items-center min-w-0 w-full">
              <span
                className="font-mono text-text-primary text-meta truncate"
                title={row.parent_name ? `${row.parent_name}.${row.name}` : row.name}
              >
                {row.parent_name ? (
                  <span className="text-text-muted font-normal">{row.parent_name}.</span>
                ) : null}
                {row.name}
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor("kind", {
        header: "Kind",
        cell: (info) => (
          <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap overflow-hidden">
            <span className="text-meta text-text-secondary truncate capitalize">{info.getValue()}</span>
            <span className="text-meta text-text-faint shrink-0">{info.row.original.confidence}</span>
          </div>
        ),
      }),
      columnHelper.accessor("file_path", {
        id: "file",
        header: "File",
        cell: (info) => (
          <div
            className="flex items-center gap-1 text-text-muted text-meta font-mono min-w-0 w-full"
            title={info.getValue()}
          >
            <FileCode className="w-3 h-3 flex-shrink-0 text-text-muted" />
            <span className="truncate">{info.getValue()}</span>
          </div>
        ),
      }),
      columnHelper.accessor("start_line", {
        id: "line",
        header: "Line",
        cell: (info) => (
          <span className="text-meta text-text-muted tabular-nums text-right block w-full">
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor("complexity", {
        header: "Complexity",
        cell: (info) => {
          const val = info.getValue();
          if (val === null || val === undefined) {
            return <span className="text-caption text-text-muted text-right block w-full">—</span>;
          }
          const cognitive = info.row.original.cognitive_complexity;
          const isHigh = val >= complexityThreshold;
          const isMedium = val >= Math.ceil(complexityThreshold / 2);
          return (
            <div
              className="flex items-center justify-end gap-1.5 w-full"
              title={`Cyclomatic ${val} (independent paths)${cognitive != null ? ` · Cognitive ${cognitive} (how hard to read; nesting costs extra)` : ""}`}
            >
              {isHigh && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-status-danger-text inline-block shrink-0"
                  title={`Cyclomatic complexity ≥ ${complexityThreshold}: above the project threshold`}
                />
              )}
              <span
                className={`tabular-nums text-meta font-medium ${isHigh
                  ? "text-status-danger-text"
                  : isMedium
                    ? "text-status-warning-text"
                    : "text-text-secondary"
                  }`}
              >
                {val}
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => row.callers?.length ?? 0, {
        id: "callers",
        header: "Callers",
        cell: (info) => {
          const count = info.getValue();
          return (
            <span
              className={`tabular-nums text-caption text-right block w-full ${count > 0 ? "text-text-primary font-medium" : "text-text-muted"
                }`}
            >
              {count}
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => row.callees?.length ?? 0, {
        id: "callees",
        header: "Callees",
        cell: (info) => {
          const count = info.getValue();
          return (
            <span
              className={`tabular-nums text-caption text-right block w-full ${count > 0 ? "text-text-primary font-medium" : "text-text-muted"
                }`}
            >
              {count}
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => row, {
        id: "flags",
        header: "Flags",
        enableSorting: false,
        cell: (info) => {
          const row = info.getValue();
          return (
            <div className="text-meta text-text-muted truncate w-full">
              {[
                row.is_exported && "export",
                row.is_async && "async",
                row.has_error_handling && "errors",
                row.has_side_effects && "effects",
              ]
                .filter(Boolean)
                .map((flag, idx) => (
                  <span key={flag as string}>
                    {idx > 0 && ", "}
                    {flag}
                  </span>
                ))}
            </div>
          );
        },
      }),
    ],
    [complexityThreshold]
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: {
      sorting,
    },
    enableSortingRemoval: false,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const { rows } = table.getRowModel();

  // Virtualizer for the table rows
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 36,
    overscan: 20,
    initialRect: { width: 1000, height: 600 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        const width = rect.width > 0 ? rect.width : 1000;
        const height = rect.height > 0 ? rect.height : 600;
        cb({ width: Math.round(width), height: Math.round(height) });
      };
      update();
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => update());
        ro.observe(el);
        return () => ro.unobserve(el);
      }
    },
  });

  const virtualRows = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // Keyboard navigation handler
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (rows.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => {
        const next = Math.min(prev + 1, rows.length - 1);
        const targetRow = rows[next]?.original;
        if (targetRow) {
          setSelectedRecord(targetRow);
          if (onSelectSymbol) {
            onSelectSymbol(targetRow);
          }
        }
        virtualizer.scrollToIndex(next);
        return next;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => {
        const next = Math.max(prev - 1, 0);
        const targetRow = rows[next]?.original;
        if (targetRow) {
          setSelectedRecord(targetRow);
          if (onSelectSymbol) {
            onSelectSymbol(targetRow);
          }
        }
        virtualizer.scrollToIndex(next);
        return next;
      });
    } else if (e.key === "Enter") {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        target?.isContentEditable ||
        target?.closest('[role="dialog"]')
      ) {
        return;
      }
      e.preventDefault();
      const current = selectedRecord || rows[selectedIndex]?.original;
      if (current && onNavigateToFileLine) {
        onNavigateToFileLine(current.file_path, current.start_line);
      }
    } else if (e.key === "Escape") {
      if (searchQuery) {
        e.preventDefault();
        setSearchQuery("");
      }
    }
  };

  // Global keydown for "/" shortcut to focus search
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const activeTag = active?.tagName;
      if (
        e.key === "/" &&
        active !== searchInputRef.current &&
        activeTag !== "INPUT" &&
        activeTag !== "TEXTAREA" &&
        activeTag !== "SELECT" &&
        !active?.isContentEditable &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  // Check how many custom filters are applied
  const activeCustomFilterCount = useMemo(() => {
    let count = 0;
    if (languageFilter !== "all") count++;
    if (kindFilter !== "all") count++;
    if (pathPrefix.trim()) count++;
    if (minComplexity !== "all") count++;
    if (isExportedOnly) count++;
    if (hasErrorHandlingOnly) count++;
    if (hasSideEffectsOnly) count++;
    return count;
  }, [
    languageFilter,
    kindFilter,
    pathPrefix,
    minComplexity,
    isExportedOnly,
    hasErrorHandlingOnly,
    hasSideEffectsOnly,
  ]);

  const renderSymbolFilters = () => (
    <div className="flex flex-col gap-2 text-caption font-sans">
      <div className="flex items-center justify-between pb-1 border-b border-border-subtle font-medium text-text-primary">
        <span>Filter Symbols</span>
        {activeCustomFilterCount > 0 && (
          <button
            onClick={() => {
              setLanguageFilter("all");
              setKindFilter("all");
              setPathPrefix("");
              setMinComplexity("all");
              setIsExportedOnly(false);
              setHasErrorHandlingOnly(false);
              setHasSideEffectsOnly(false);
              setActivePerspective("all");
            }}
            className="text-micro text-text-muted hover:text-text-primary underline"
          >
            Reset
          </button>
        )}
      </div>
      <label className="flex flex-col gap-1 text-text-muted">
        Language
        <Select
          size="sm"
          value={languageFilter}
          onChange={(e) => setLanguageFilter(e.target.value)}
          data-testid="filter-language"
        >
          <option value="all">All Languages</option>
          <option value="typescript">TypeScript / JS</option>
          <option value="python">Python</option>
          <option value="go">Go</option>
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-text-muted">
        Kind
        <Select
          size="sm"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          data-testid="filter-kind"
        >
          <option value="all">All Kinds</option>
          <option value="function">Function</option>
          <option value="class">Class</option>
          <option value="method">Method</option>
          <option value="interface">Interface</option>
          <option value="variable">Variable</option>
          <option value="constant">Constant</option>
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-text-muted">
        Path prefix
        <SearchInput
          size="sm"
          placeholder="e.g. src/"
          value={pathPrefix}
          onChange={(e) => setPathPrefix(e.target.value)}
          onClear={() => setPathPrefix("")}
          data-testid="filter-path-prefix"
        />
      </label>
      <label className="flex flex-col gap-1 text-text-muted">
        Minimum complexity
        <Select
          size="sm"
          value={minComplexity}
          onChange={(e) =>
            setMinComplexity(e.target.value === "all" ? "all" : Number(e.target.value))
          }
          data-testid="filter-min-complexity"
        >
          <option value="all">All</option>
          {Array.from(new Set([2, 5, complexityThreshold])).sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>
              ≥ {n}{n === complexityThreshold ? " (project threshold)" : ""}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
        <Checkbox
          checked={isExportedOnly}
          onChange={(e) => setIsExportedOnly(e.target.checked)}
          data-testid="filter-exported"
        />
        Exported only
      </label>
      <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
        <Checkbox
          checked={hasErrorHandlingOnly}
          onChange={(e) => setHasErrorHandlingOnly(e.target.checked)}
          data-testid="filter-error-handling"
        />
        Has error handling
      </label>
      <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
        <Checkbox
          checked={hasSideEffectsOnly}
          onChange={(e) => setHasSideEffectsOnly(e.target.checked)}
          data-testid="filter-side-effects"
        />
        Has side effects (I/O, state)
      </label>
    </div>
  );

  return (
    <div
      className="flex-1 flex flex-col h-full bg-canvas text-text-primary overflow-hidden font-sans select-none"
      onKeyDown={handleKeyDown}
      tabIndex={0}
      data-testid="code-intelligence-view"
    >
      <PageHeader
        title="Code Intel"
        subtitle="Functions, classes and types from the symbol index, with complexity and call counts."
      />

      <StatFigures
        className="px-5 sm:px-7 pb-2"
        items={[
          {
            testId: "kpi-card-total",
            label: "Symbols",
            value: stats.total,
            detail: `${formatCount(stats.functions, "function")} • ${formatCount(stats.classes, "class", "classes")} • ${formatCount(stats.types, "type")}`,
            hint: "Show all indexed symbols",
            selected: activePerspective === "all",
            onClick: () => handleSelectPerspective("all"),
          },
          {
            testId: "kpi-card-hotspots",
            label: "Complex functions",
            value: stats.hotspots,
            detail: `Cyclomatic complexity of ${complexityThreshold} or more`,
            hint: `Filter to functions with cyclomatic complexity ≥ ${complexityThreshold}`,
            tone: stats.hotspots > 0 ? "warning" : undefined,
            selected: activePerspective === "hotspots",
            onClick: () => handleSelectPerspective("hotspots"),
          },
          {
            testId: "kpi-card-hubs",
            label: "Call hubs",
            value: stats.hubs,
            detail: `Called by ${HUB_MIN_CALLERS} or more functions`,
            hint: "Sort by caller count to inspect central call targets",
            selected: sorting[0]?.id === "callers" && sorting[0]?.desc,
            onClick: () => setSorting([{ id: "callers", desc: true }]),
          },
          {
            testId: "kpi-card-exports",
            label: "Exported",
            value: stats.exported,
            detail: `${stats.sideEffects} with I/O, ${stats.errorHandling} with error handling`,
            hint: "Filter to exported symbols",
            selected: activePerspective === "exports",
            onClick: () => handleSelectPerspective("exports"),
          },
        ]}
      />

      {/* Toolbar: Search, Perspective Filters, Advanced Filter, and Result Count */}
      <Toolbar className="px-5 sm:px-7 py-2 flex-wrap gap-2">
        <ToolbarGroup className="flex-1 min-w-0 gap-3 items-center">
          {/* FTS Search Input */}
          <div className="w-52 shrink-0">
            <SearchInput
              ref={searchInputRef}
              placeholder="Search symbols"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery("")}
              size="sm"
              data-testid="symbol-search-input"
              suffix={<Kbd>/</Kbd>}
            />
          </div>

          {/* Instant Perspective Pills (1-Click Filters) */}
          <div
            className="flex items-center gap-0.5 h-7 bg-elevated p-0.5 rounded-md overflow-x-auto max-w-full"
            data-testid="perspective-pills"
          >
            {(
              [
                { id: "all", label: "All" },
                {
                  id: "hotspots",
                  label: "Hotspots",
                  badge: stats.hotspots > 0 ? stats.hotspots : undefined,
                  title: `Cyclomatic complexity ≥ ${complexityThreshold}`,
                },
                { id: "functions", label: "Functions" },
                { id: "classes", label: "Classes and types" },
                { id: "exports", label: "Exports" },
                { id: "side_effects", label: "With I/O" },
              ] as const
            ).map((pill) => {
              const isActive = activePerspective === pill.id;
              return (
                <button
                  key={pill.id}
                  onClick={() => handleSelectPerspective(pill.id)}
                  title={"title" in pill ? pill.title : undefined}
                  className={`h-6 px-2.5 rounded-[6px] text-meta font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${isActive
                    ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
                    : "text-text-secondary hover:text-text-primary"
                    }`}
                >
                  <span>{pill.label}</span>
                  {"badge" in pill && pill.badge !== undefined && (
                    <span className="font-normal text-text-muted tabular-nums">
                      {pill.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </ToolbarGroup>

        <div className="flex items-center gap-2 shrink-0">
          {/* Advanced Filter Popover */}
          <Popover
            align="right"
            className="w-72 p-2.5"
            trigger={
              <Button
                variant={activeCustomFilterCount > 0 ? "secondary" : "ghost"}
                size="sm"
                icon={<Filter className="w-3.5 h-3.5" />}
              >
                <span>Filter</span>
                {activeCustomFilterCount > 0 && (
                  <span className="ml-1 text-meta text-accent-text tabular-nums">
                    {activeCustomFilterCount}
                  </span>
                )}
              </Button>
            }
          >
            {renderSymbolFilters()}
          </Popover>

          <div className="h-4 w-px bg-border-default" role="separator" />

          <div className="text-meta text-text-muted tabular-nums whitespace-nowrap" data-testid="result-count">
            {isLoading
              ? "Loading..."
              : `${rows.length.toLocaleString()} symbol${rows.length === 1 ? "" : "s"}`}
          </div>
        </div>
      </Toolbar>

      {/* Main Table / View Area */}
      <div className="flex-1 flex flex-col min-h-0 relative">
        {isLoading && (
          <div
            className="absolute inset-0 bg-canvas flex items-center justify-center z-20"
            data-testid="loading-state"
          >
            <EmptyState
              title="Loading symbols"
              description="Reading the local symbol index. Run analysis if this project has not been scanned."
            />
          </div>
        )}

        {error && (
          <div className="flex-1 flex items-center justify-center" data-testid="error-state">
            <EmptyState
              title="Symbols failed to load"
              description={error}
            />
          </div>
        )}

        {!isLoading && !error && rows.length === 0 && (
          <div className="flex-1 flex items-center justify-center" data-testid="empty-state">
            <EmptyState
              title="No symbols match the current filters"
              description="No symbols are in the current result. Clear filters, or run analysis if this project has not been scanned."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setLanguageFilter("all");
                    setKindFilter("all");
                    setPathPrefix("");
                    setMinComplexity("all");
                    setIsExportedOnly(false);
                    setHasErrorHandlingOnly(false);
                    setHasSideEffectsOnly(false);
                    setActivePerspective("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          </div>
        )}

        {!error && rows.length > 0 && (
          <div
            ref={tableContainerRef}
            className="flex-1 overflow-auto outline-none"
            tabIndex={-1}
            data-testid="symbols-table-container"
          >
            <table className="min-w-[944px] w-full text-left border-collapse block">
              <thead className="block bg-surface sticky top-0 z-10 text-text-secondary text-caption font-sans font-medium border-b border-border-default select-none">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: SYMBOL_TABLE_GRID_COLS,
                      alignItems: "center",
                      width: "100%",
                    }}
                  >
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sortDir = header.column.getIsSorted();
                      const isRight = SYMBOL_COLUMN_LAYOUT[header.id]?.align === "right";
                      return (
                        <th
                          key={header.id}
                          onClick={header.column.getToggleSortingHandler()}
                          className={`group h-8 px-2.5 flex items-center min-w-0 font-medium ${isRight ? "justify-end text-right" : "justify-start text-left"
                            } ${canSort ? "cursor-pointer hover:text-text-primary hover:bg-hover transition-colors" : ""
                            }`}
                        >
                          <div className={`flex items-center gap-1 min-w-0 ${isRight ? "justify-end" : ""}`}>
                            <span className="truncate">
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                            </span>
                            {canSort && (
                              <span className="text-text-muted shrink-0">
                                {sortDir === "asc" ? (
                                  <ArrowUp className="w-3 h-3 text-accent-text" />
                                ) : sortDir === "desc" ? (
                                  <ArrowDown className="w-3 h-3 text-accent-text" />
                                ) : (
                                  <ArrowUpDown className="w-3 h-3 opacity-35 group-hover:opacity-80 transition-opacity" />
                                )}
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody
                className="block"
                style={{
                  height: `${totalSize}px`,
                  position: "relative",
                }}
              >
                {virtualRows.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  const isSelected =
                    selectedRecord?.id === row.original.id ||
                    selectedSymbol?.id === row.original.id;
                  return (
                    <tr
                      key={row.id}
                      data-index={virtualRow.index}
                      onClick={() => {
                        setSelectedIndex(virtualRow.index);
                        setSelectedRecord(row.original);
                        setShowDetailDrawer(true);
                        if (onSelectSymbol) {
                          onSelectSymbol(row.original);
                        }
                      }}
                      onDoubleClick={() => {
                        if (onNavigateToFileLine) {
                          onNavigateToFileLine(
                            row.original.file_path,
                            row.original.start_line
                          );
                        }
                      }}
                      style={{
                        display: "grid",
                        gridTemplateColumns: SYMBOL_TABLE_GRID_COLS,
                        alignItems: "center",
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className={`h-9 border-b border-border-subtle cursor-pointer transition-colors ${isSelected
                        ? "bg-accent-subtle text-text-primary"
                        : "hover:bg-hover text-text-secondary"
                        }`}
                      data-testid={`symbol-row-${virtualRow.index}`}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const isRight = SYMBOL_COLUMN_LAYOUT[cell.column.id]?.align === "right";
                        return (
                          <td
                            key={cell.id}
                            className={`h-full px-2.5 flex items-center min-w-0 overflow-hidden text-xs ${isRight ? "justify-end text-right" : "justify-start text-left"
                              }`}
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext()
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Selected Symbol Intelligence Dossier (Split Drawer / Inspector) */}
        {!isLoading && !error && selectedRecord && showDetailDrawer && (
          <SymbolDossierDrawer
            complexityThreshold={complexityThreshold}
            record={selectedRecord}
            onFilterBySymbol={setSearchQuery}
            onNavigateToFileLine={onNavigateToFileLine}
            onClose={() => setShowDetailDrawer(false)}
          />
        )}
      </div>
    </div>
  );
};
