import React, { useMemo, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  createColumnHelper,
  flexRender,
  SortingState,
} from "@tanstack/react-table";
import { ArrowUpDown, ArrowUp, ArrowDown, FileCode, ExternalLink } from "lucide-react";
import type { ImportEdge, PackageInventoryItem } from "@/types/ipc";
import { SearchInput } from "@/components/ui/Input";
import { Toolbar, ToolbarGroup } from "@/components/ui/Toolbar";
import { Badge } from "@/components/ui/Badge";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/Table";

export interface DependencyRow {
  name: string;
  kind: "internal" | "external" | "dev";
  version: string;
  import_count: number;
  fan_in: number;
  fan_out: number;
  filePath?: string;
}

interface DependenciesTableProps {
  edges: ImportEdge[];
  packages?: PackageInventoryItem[];
  onSelectFile?: (filePath: string) => void;
}

const columnHelper = createColumnHelper<DependencyRow>();

function normalizeExternalSpec(targetModule: string): string {
  return targetModule.startsWith("@")
    ? targetModule.split("/").slice(0, 2).join("/")
    : targetModule.split("/")[0];
}

export function computeDependencyRows(
  edges: ImportEdge[],
  packages?: PackageInventoryItem[]
): DependencyRow[] {
  const rowMap = new Map<string, DependencyRow>();
  const packageMetaMap = new Map<string, PackageInventoryItem>();
  if (packages) {
    for (const pkg of packages) {
      if (!packageMetaMap.has(pkg.name)) {
        packageMetaMap.set(pkg.name, pkg);
      }
    }
  }

  // 1. Map of internal files and their inbound/outbound edges
  const internalOutbound = new Map<string, Set<string>>();
  const internalInbound = new Map<string, Set<string>>();
  const internalImportCounts = new Map<string, number>();

  // External package inbound and counts
  const externalInbound = new Map<string, Set<string>>();
  const externalImportCounts = new Map<string, number>();

  for (const edge of edges) {
    // Record normalized outbound target for source file
    if (!internalOutbound.has(edge.source_file_path)) {
      internalOutbound.set(edge.source_file_path, new Set());
    }
    const outboundKey =
      edge.resolution_status === "internal" && edge.target_file_path
        ? edge.target_file_path
        : edge.resolution_status === "external"
        ? normalizeExternalSpec(edge.target_module)
        : edge.target_module;
    internalOutbound.get(edge.source_file_path)!.add(outboundKey);

    if (edge.resolution_status === "internal" && edge.target_file_path) {
      if (!internalInbound.has(edge.target_file_path)) {
        internalInbound.set(edge.target_file_path, new Set());
      }
      internalInbound.get(edge.target_file_path)!.add(edge.source_file_path);
      internalImportCounts.set(
        edge.target_file_path,
        (internalImportCounts.get(edge.target_file_path) || 0) + 1
      );
    } else if (edge.resolution_status === "external") {
      const pkg = normalizeExternalSpec(edge.target_module);

      if (!externalInbound.has(pkg)) {
        externalInbound.set(pkg, new Set());
      }
      externalInbound.get(pkg)!.add(edge.source_file_path);
      externalImportCounts.set(pkg, (externalImportCounts.get(pkg) || 0) + 1);
    }
  }

  // Add internal file entries
  const allInternalFiles = new Set<string>([
    ...internalOutbound.keys(),
    ...internalInbound.keys(),
  ]);

  for (const filePath of allInternalFiles) {
    const fanIn = internalInbound.get(filePath)?.size || 0;
    const fanOut = internalOutbound.get(filePath)?.size || 0;
    const count = internalImportCounts.get(filePath) || 0;

    rowMap.set(filePath, {
      name: filePath,
      kind: "internal",
      version: "-",
      import_count: count,
      fan_in: fanIn,
      fan_out: fanOut,
      filePath,
    });
  }

  // Add external package entries (using manifest metadata when available)
  for (const [pkg, inbounds] of externalInbound) {
    const count = externalImportCounts.get(pkg) || 0;
    const manifestMeta = packageMetaMap.get(pkg);
    // Only the manifest says whether a package is a dev dependency; never guess from its name.
    rowMap.set(pkg, {
      name: pkg,
      kind: manifestMeta?.dep_type === "dev" ? "dev" : "external",
      version: manifestMeta?.version ?? "*",
      import_count: count,
      fan_in: inbounds.size,
      fan_out: 0,
      filePath: manifestMeta?.manifest_file,
    });
  }

  return Array.from(rowMap.values());
}

export const DependenciesTable: React.FC<DependenciesTableProps> = ({
  edges,
  packages,
  onSelectFile,
}) => {
  const [sorting, setSorting] = useState<SortingState>([
    { id: "fan_in", desc: true },
  ]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "internal" | "external" | "dev">("all");
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const data = useMemo(() => {
    const rows = computeDependencyRows(edges, packages);
    if (kindFilter === "all") return rows;
    return rows.filter((r) => r.kind === kindFilter);
  }, [edges, packages, kindFilter]);

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Dependency / Module",
        cell: (info) => {
          const row = info.row.original;
          return row.kind === "internal" ? (
            <button
              type="button"
              onClick={() => onSelectFile?.(row.filePath || row.name)}
              className="text-text-primary hover:underline hover:text-accent flex items-center gap-1.5 truncate text-left"
              title={row.name}
            >
              <FileCode className="w-3 h-3 text-text-muted flex-shrink-0" />
              <span className="truncate font-mono text-caption">{row.name}</span>
            </button>
          ) : row.filePath ? (
            <button
              type="button"
              onClick={() => onSelectFile?.(row.filePath!)}
              className="font-semibold text-text-primary hover:underline flex items-center gap-1.5 truncate text-left"
              title={`Declared in ${row.filePath}`}
            >
              <ExternalLink className="w-3 h-3 text-text-muted flex-shrink-0" />
              <span className="truncate">{row.name}</span>
            </button>
          ) : (
            <span
              className="font-semibold text-text-primary flex items-center gap-1.5 truncate"
              title="Imported but not declared in a manifest"
            >
              <ExternalLink className="w-3 h-3 text-text-muted flex-shrink-0" />
              <span className="truncate">{row.name}</span>
            </span>
          );
        },
      }),
      columnHelper.accessor("kind", {
        header: "Category",
        cell: (info) => {
          const kind = info.getValue();
          switch (kind) {
            case "internal":
              return (
                <Badge variant="confirmed" size="sm">
                  internal
                </Badge>
              );
            case "external":
              return (
                <Badge variant="static" size="sm">
                  external
                </Badge>
              );
            case "dev":
              return (
                <Badge variant="unknown" size="sm">
                  dev
                </Badge>
              );
          }
        },
      }),
      columnHelper.accessor("version", {
        header: "Version",
        cell: (info) => (
          <span className="text-text-muted tabular-nums">{info.getValue()}</span>
        ),
      }),
      columnHelper.accessor("import_count", {
        header: "Imports",
        cell: (info) => (
          <span className="tabular-nums text-right block">{info.getValue()}</span>
        ),
      }),
      columnHelper.accessor("fan_in", {
        header: "Fan-In",
        cell: (info) => (
          <span className="tabular-nums text-right block font-medium text-text-primary">
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor("fan_out", {
        header: "Fan-Out",
        cell: (info) => (
          <span className="tabular-nums text-right block text-text-secondary">
            {info.getValue()}
          </span>
        ),
      }),
    ],
    [onSelectFile]
  );

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      globalFilter,
    },
    enableSortingRemoval: false,
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="flex flex-col h-full bg-surface border border-border-default rounded-md overflow-hidden text-body">
      <Toolbar>
        <ToolbarGroup>
          <SegmentedControl
            ariaLabel="Dependency category"
            size="sm"
            value={kindFilter}
            onChange={(v) => setKindFilter(v)}
            items={[
              { id: "all", label: "all" },
              { id: "internal", label: "internal" },
              { id: "external", label: "external" },
              { id: "dev", label: "dev" },
            ]}
          />
        </ToolbarGroup>
        <div className="w-64">
          <SearchInput
            placeholder="Search dependencies..."
            value={globalFilter ?? ""}
            onChange={(e) => setGlobalFilter(e.target.value)}
            size="sm"
          />
        </div>
      </Toolbar>

      {/* Table Content */}
      <div className="flex-1 overflow-auto">
        <Table className="min-w-[640px]">
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      className={canSort ? "cursor-pointer hover:text-text-primary" : undefined}
                    >
                      <div className="flex items-center gap-1.5">
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
                        {canSort && (
                          <span className="text-text-muted">
                            {sortDir === "asc" ? (
                              <ArrowUp className="w-3 h-3 text-text-primary" />
                            ) : sortDir === "desc" ? (
                              <ArrowDown className="w-3 h-3 text-text-primary" />
                            ) : (
                              <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
                            )}
                          </span>
                        )}
                      </div>
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className="text-body">
            {table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="py-8 text-center text-text-muted">
                  No dependencies found matching filters.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={() => setSelectedName(row.original.name)}
                  className={`h-9 cursor-default ${
                    selectedName === row.original.name ? "bg-accent-subtle text-text-primary" : ""
                  }`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="py-1.5">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Footer summary */}
      <div className="p-2 px-3 border-t border-border-default bg-canvas/30 text-micro text-text-muted flex items-center justify-between">
        <span>
          Showing {table.getRowModel().rows.length} of {data.length} dependencies
        </span>
      </div>
    </div>
  );
};
