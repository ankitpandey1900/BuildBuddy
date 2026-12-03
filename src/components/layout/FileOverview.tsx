import React, { useState } from "react";
import { AlertTriangle, Check, Copy, FileCode, RefreshCw } from "lucide-react";
import type { FileIntelligenceDto, FileRecord, SymbolSummaryDto } from "@/types/ipc";
import { categoryLabel } from "@/lib/findingRules";

interface FileOverviewProps {
  file: FileRecord;
  intel: FileIntelligenceDto | null;
  onNavigateToSource?: (filePath: string, line: number) => void;
  onTriggerScan?: () => void;
}

const KIND_WORD: Record<string, string> = {
  function: "function",
  method: "method",
  class: "class",
  struct: "struct",
  interface: "interface",
  trait: "trait",
  type: "type",
  type_alias: "type",
  enum: "enum",
  variable: "value",
  constant: "constant",
};

/** Complexity is only worth mentioning when it makes the code hard to follow. */
const HARD_TO_FOLLOW = 10;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const Heading: React.FC<{ children: React.ReactNode; count?: number }> = ({ children, count }) => (
  <h3 className="text-meta font-semibold text-text-secondary mb-1.5">
    {children}
    {count !== undefined && <span className="ml-1.5 font-normal text-text-muted tabular-nums">{count}</span>}
  </h3>
);

const PathList: React.FC<{ paths: string[]; onOpen?: (path: string) => void }> = ({ paths, onOpen }) => (
  <ul className="bg-surface rounded-lg border border-border-subtle divide-y divide-border-subtle overflow-hidden max-h-44 overflow-y-auto">
    {paths.map((path) => (
      <li key={path}>
        <button
          type="button"
          onClick={() => onOpen?.(path)}
          title={path}
          className="w-full text-left px-3 py-1.5 font-mono text-meta text-text-secondary hover:text-accent-text hover:bg-hover truncate transition-colors focus-ring"
        >
          {path}
        </button>
      </li>
    ))}
  </ul>
);

/**
 * Plain-language view of one file: what it is, what its author says it is for, what it defines,
 * what it does, who depends on it and what it depends on. Every line comes from the index or the file.
 */
export const FileOverview: React.FC<FileOverviewProps> = ({ file, intel, onNavigateToSource, onTriggerScan }) => {
  const [copied, setCopied] = useState(false);
  const definitions: SymbolSummaryDto[] = (intel?.exported_symbols ?? []).filter((s) => !s.parent_name);
  const methodsByParent = new Map<string, number>();
  for (const s of intel?.exported_symbols ?? []) {
    // Only real methods: locals inside a function also carry a parent_name.
    if (s.parent_name && s.kind === "method") methodsByParent.set(s.parent_name, (methodsByParent.get(s.parent_name) ?? 0) + 1);
  }
  const findingTotal = (intel?.finding_counts ?? []).reduce((n, f) => n + f.count, 0);

  return (
    <div className="flex flex-col gap-5" data-testid="file-inspector-section">
      {/* Identity */}
      <header className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode className="w-4 h-4 text-accent-text shrink-0" aria-hidden="true" />
            <h2 className="text-subheading font-semibold text-text-primary truncate" title={file.file_name}>
              {file.file_name}
            </h2>
          </div>
          {onNavigateToSource && (
            <button
              type="button"
              onClick={() => onNavigateToSource(file.relative_path, 1)}
              className="text-meta text-accent-text hover:underline shrink-0 focus-ring rounded-sm"
              data-testid="file-inspector-view-source"
            >
              Open
            </button>
          )}
        </div>
        {intel && <p className="text-meta text-text-secondary">{intel.role}</p>}
        <div className="flex items-center gap-1 min-w-0">
          <span className="font-mono text-caption text-text-muted truncate" title={file.relative_path}>
            {file.relative_path}
          </span>
          <button
            type="button"
            aria-label="Copy file path"
            onClick={() => {
              void navigator.clipboard?.writeText(file.relative_path);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="p-0.5 rounded text-text-faint hover:text-text-primary shrink-0 focus-ring"
          >
            {copied ? <Check className="w-3 h-3 text-status-success-text" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
      </header>

      {file.status === "error" && (
        <div className="rounded-lg bg-status-warning-bg px-3 py-2.5 flex flex-col gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-status-warning-text shrink-0 mt-px" />
            <div className="min-w-0">
              <p className="text-body font-medium text-text-primary">This file could not be fully read</p>
              <p className="text-meta text-text-secondary">
                Its functions and imports may be missing below. Run the analysis again to retry.
              </p>
            </div>
          </div>
          {onTriggerScan && (
            <button
              type="button"
              onClick={onTriggerScan}
              className="self-start inline-flex items-center gap-1.5 text-meta text-accent-text hover:underline"
            >
              <RefreshCw className="w-3 h-3" />
              Analyze again
            </button>
          )}
          {file.error_message && (
            <details className="text-meta text-text-muted">
              <summary className="cursor-pointer hover:text-text-primary select-none">Error details</summary>
              <pre className="mt-1 p-2 rounded-md bg-surface font-mono text-caption text-text-secondary whitespace-pre-wrap select-text">
                {file.error_message}
              </pre>
            </details>
          )}
        </div>
      )}

      {/* Summary */}
      {intel && intel.explanation && <p className="text-body text-text-primary leading-relaxed">{intel.explanation}</p>}

      {intel?.self_description && (
        <figure>
          <figcaption className="text-meta font-semibold text-text-secondary mb-1">In the file’s own words</figcaption>
          <blockquote className="border-l-2 border-border-strong pl-3 text-body text-text-secondary leading-relaxed">
            {intel.self_description}
          </blockquote>
        </figure>
      )}

      {intel && intel.behaviours.length > 0 && (
        <section>
          <Heading>What it does</Heading>
          <ul className="space-y-1">
            {intel.behaviours.map((b) => (
              <li key={b} className="flex gap-2 text-body text-text-primary">
                <span className="mt-2 w-1 h-1 rounded-full bg-text-muted shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{b}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {findingTotal > 0 && (
        <p className="rounded-lg bg-status-warning-bg px-3 py-2 text-meta text-text-primary">
          {findingTotal} open finding{findingTotal === 1 ? "" : "s"} in this file:{" "}
          {intel!.finding_counts.map((f) => `${f.count} ${categoryLabel(f.category).toLowerCase()}`).join(", ")}. See the
          Security page.
        </p>
      )}

      {definitions.length > 0 && (
        <section>
          <Heading count={definitions.length}>What’s inside</Heading>
          <ul className="bg-surface rounded-lg border border-border-subtle divide-y divide-border-subtle overflow-hidden max-h-72 overflow-y-auto">
            {definitions.map((sym) => {
              const methods = methodsByParent.get(sym.name) ?? 0;
              const kind = KIND_WORD[sym.kind] ?? sym.kind.replace(/_/g, " ");
              return (
                <li key={`${sym.name}-${sym.line_number}`}>
                  <button
                    type="button"
                    onClick={() => onNavigateToSource?.(file.relative_path, sym.line_number)}
                    className="w-full text-left px-3 py-2 hover:bg-hover transition-colors focus-ring"
                    title={`Open at line ${sym.line_number}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-meta text-text-primary truncate">{sym.name}</span>
                      <span className="text-caption text-text-muted shrink-0 tabular-nums">line {sym.line_number}</span>
                    </span>
                    <span className="block text-meta text-text-muted">
                      {sym.is_exported ? "Exported " : ""}
                      {sym.is_exported ? kind : kind.charAt(0).toUpperCase() + kind.slice(1)}
                      {methods > 0 && ` with ${methods} method${methods === 1 ? "" : "s"}`}
                      {sym.complexity != null && sym.complexity >= HARD_TO_FOLLOW && (
                        <span className="text-status-warning-text">
                          {" "}
                          · hard to follow ({sym.complexity} decision points)
                        </span>
                      )}
                    </span>
                    {sym.doc && <span className="block mt-0.5 text-meta text-text-secondary leading-snug">{sym.doc}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {intel && intel.direct_dependants.length > 0 && (
        <section>
          <Heading count={intel.direct_dependants.length}>Used by</Heading>
          <PathList paths={intel.direct_dependants} onOpen={(p) => onNavigateToSource?.(p, 1)} />
        </section>
      )}

      {intel && (intel.internal_dependencies.length > 0 || intel.external_packages_used.length > 0) && (
        <section>
          <Heading count={intel.internal_dependencies.length + intel.external_packages_used.length}>Uses</Heading>
          {intel.internal_dependencies.length > 0 && (
            <PathList paths={intel.internal_dependencies} onOpen={(p) => onNavigateToSource?.(p, 1)} />
          )}
          {intel.external_packages_used.length > 0 && (
            <p className="mt-2 text-meta text-text-secondary">
              Packages: <span className="font-mono text-text-primary">{intel.external_packages_used.join(", ")}</span>
            </p>
          )}
        </section>
      )}

      {!intel && file.status !== "error" && (
        <p className="text-body text-text-muted">No analysis data for this file yet. Run the analysis to describe it.</p>
      )}

      <p className="text-meta text-text-muted tabular-nums">
        {file.line_count.toLocaleString()} lines · {formatBytes(file.size_bytes)}
        {file.status === "parsed" ? "" : file.status === "error" ? " · read with errors" : ` · ${file.status}`}
      </p>
    </div>
  );
};
