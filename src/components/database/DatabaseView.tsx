import React, { useEffect, useMemo, useState } from "react";
import { countLabel } from "@/lib/utils";
import { Database, KeyRound, Link2 } from "lucide-react";
import { getDatabaseTables } from "@/lib/tauri";
import type { DatabaseTable } from "@/types/ipc";
import { Badge, Button, EmptyState, PageHeader, SearchInput, Toolbar, ToolbarGroup } from "@/components/ui";

interface DatabaseViewProps {
  projectId?: number | null;
  lastAnalysisRunId?: number;
  onNavigateToFileLine?: (path: string, line: number) => void;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  projectId,
  lastAnalysisRunId,
  onNavigateToFileLine,
}) => {
  const [tables, setTables] = useState<DatabaseTable[]>([]);
  const [query, setQuery] = useState("");
  const [keysOnly, setKeysOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) {
      setTables([]);
      return;
    }
    setError(null);
    getDatabaseTables(projectId)
      .then(setTables)
      .catch((reason) => setError(String(reason)));
  }, [projectId, lastAnalysisRunId]);

  const totalColumns = useMemo(
    () => tables.reduce((sum, table) => sum + table.fields.length, 0),
    [tables],
  );

  const filteredTables = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tables
      .map((table) => {
        const matchesTableMeta =
          !q ||
          table.name.toLowerCase().includes(q) ||
          table.file_path.toLowerCase().includes(q);
        const visibleFields = table.fields.filter((field) => {
          if (keysOnly && !field.is_primary_key && !field.is_foreign_key) {
            return false;
          }
          if (!q || matchesTableMeta) return true;
          return (
            field.name.toLowerCase().includes(q) ||
            field.declared_type.toLowerCase().includes(q)
          );
        });
        if (visibleFields.length === 0 && (keysOnly || !matchesTableMeta)) {
          return null;
        }
        return {
          ...table,
          visibleFields: keysOnly || !matchesTableMeta ? visibleFields : table.fields,
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);
  }, [tables, query, keysOnly]);

  if (!projectId) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          icon={<Database className="w-6 h-6" />}
          title="No project open"
          description="Open a project and run analysis to inspect declared schemas."
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState title="Database schema failed to load" description={error} />
      </div>
    );
  }

  if (!tables.length) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <EmptyState
          icon={<Database className="w-6 h-6" />}
          title="No database schema detected"
          description="Run analysis on a project containing explicit SQL CREATE TABLE declarations or Prisma schema models (.prisma)."
        />
      </div>
    );
  }

  return (
    <section className="flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden" data-testid="database-view">
      <PageHeader
        title="Database"
        meta={`${countLabel(tables.length, "table")} · ${countLabel(totalColumns, "column")}`}
        subtitle="Tables declared in SQL or Prisma schema files. Relationships that are only inferred are not shown."
      />

      <Toolbar className="px-5 sm:px-7 py-2 flex-wrap gap-2">
        <ToolbarGroup className="flex-1 min-w-0 items-center gap-3">
          <div className="w-60 shrink-0">
            <SearchInput
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search tables, columns or types"
            />
          </div>
          <button
            type="button"
            aria-pressed={keysOnly}
            onClick={() => setKeysOnly((prev) => !prev)}
            className={`h-7 px-3 rounded-md text-meta font-medium inline-flex items-center gap-1.5 transition-colors focus-ring ${
              keysOnly ? "bg-accent-subtle text-accent-text" : "bg-elevated text-text-secondary hover:text-text-primary"
            }`}
          >
            <KeyRound className="w-3 h-3" />
            <span>PK / FK only</span>
          </button>
        </ToolbarGroup>
        <span className="text-meta text-text-muted tabular-nums whitespace-nowrap shrink-0">
          {filteredTables.length} of {tables.length}
        </span>
      </Toolbar>

      <div className="flex-1 overflow-auto px-5 sm:px-8 pt-2 pb-10">
        {filteredTables.length === 0 ? (
          <EmptyState
            icon={<Database className="w-6 h-6" />}
            title="No schemas match current filters"
            description="Adjust your search query or turn off PK / FK filtering."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setKeysOnly(false);
                }}
              >
                Reset filters
              </Button>
            }
          />
        ) : (
          <div className="max-w-6xl grid gap-5 xl:grid-cols-2 items-start">
            {filteredTables.map((table) => (
              <article
                key={`${table.file_path}:${table.start_line}:${table.name}`}
                className="border border-border-subtle rounded-lg bg-surface overflow-hidden"
              >
                <button
                  type="button"
                  className="w-full flex items-start justify-between gap-3 text-left px-4 py-3 hover:bg-hover focus-ring"
                  onClick={() => onNavigateToFileLine?.(table.file_path, table.start_line)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="font-mono text-body font-semibold text-text-primary">
                        {table.name}
                      </h2>
                      <span className="text-meta text-text-muted tabular-nums">
                        {countLabel(table.visibleFields.length, "column")}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-meta text-text-muted truncate">
                      {table.file_path}:{table.start_line}
                    </p>
                  </div>
                  <span className="text-meta text-text-muted capitalize shrink-0">{table.confidence}</span>
                </button>
                <div className="border-t border-border-subtle divide-y divide-border-subtle [&>*]:ml-0">
                  {table.visibleFields.map((field) => (
                    <div
                      key={`${field.name}:${field.line}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-meta text-text-primary">{field.name}</span>
                        <span className="ml-2 font-mono text-meta text-text-muted">
                          {field.declared_type}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {field.is_primary_key && (
                          <Badge variant="accent" size="sm">
                            <KeyRound className="w-3 h-3" />
                            PK
                          </Badge>
                        )}
                        {field.is_foreign_key && (
                          <Badge variant="neutral" size="sm">
                            <Link2 className="w-3 h-3" />
                            FK
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
