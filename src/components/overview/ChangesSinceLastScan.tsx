import React, { useEffect, useState } from "react";
import { getScanChanges } from "@/lib/tauri";
import type { FindingRef, PackageChange, ScanChanges } from "@/types/ipc";
import { Badge } from "@/components/ui/Badge";

const MAX_ROWS = 5;

interface Props {
  projectId?: number | null;
  lastAnalysisRunId?: number;
  /** Test hook: skip loading and render these changes. */
  initialChanges?: ScanChanges | null;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
}

/** "What changed since the previous analysis" card for the Overview. */
export const ChangesSinceLastScan: React.FC<Props> = ({
  projectId,
  lastAnalysisRunId,
  initialChanges,
  onNavigateToFileLine,
}) => {
  const [loaded, setLoaded] = useState<ScanChanges | null>(null);
  const changes = initialChanges !== undefined ? initialChanges : loaded;

  useEffect(() => {
    if (initialChanges !== undefined || !projectId) return;
    let alive = true;
    getScanChanges(projectId)
      .then((c) => alive && setLoaded(c))
      // The card is optional context; a failure just hides it.
      .catch(() => alive && setLoaded(null));
    return () => {
      alive = false;
    };
  }, [projectId, lastAnalysisRunId, initialChanges]);

  if (!changes) return null;

  const fileTotal = changes.files_added.count + changes.files_modified.count + changes.files_deleted.count;
  const packageTotal =
    changes.added_packages.length + changes.removed_packages.length + changes.changed_packages.length;
  const nothing = fileTotal === 0 && packageTotal === 0 && !changes.new_findings.length && !changes.resolved_findings.length;

  return (
    <section aria-label="Changes since last analysis" className="mx-6 mt-4 rounded-md border border-border-default bg-surface">
      <header className="px-4 py-2.5 border-b border-border-subtle flex items-center justify-between gap-2">
        <h2 className="text-body font-semibold text-text-primary">Since the previous analysis</h2>
        {changes.previous_completed_at && (
          <span className="text-caption text-text-muted">compared with {changes.previous_completed_at}</span>
        )}
      </header>

      {nothing ? (
        <p className="px-4 py-3 text-caption text-text-secondary">No changes to files, findings or packages.</p>
      ) : (
        <div className="grid gap-4 p-4 md:grid-cols-3">
          <Column title="Files" summary={fileSummary(changes)}>
            {[
              ...changes.files_added.paths.map((p) => ({ p, mark: "+" })),
              ...changes.files_modified.paths.map((p) => ({ p, mark: "~" })),
              ...changes.files_deleted.paths.map((p) => ({ p, mark: "−" })),
            ]
              .slice(0, MAX_ROWS)
              .map(({ p, mark }) => (
                <li key={mark + p} className="truncate font-mono" title={p}>
                  <span className="text-text-muted mr-1.5">{mark}</span>
                  {mark === "−" ? (
                    p
                  ) : (
                    <LinkButton onClick={() => onNavigateToFileLine?.(p, 1)}>{p}</LinkButton>
                  )}
                </li>
              ))}
          </Column>

          <Column
            title="Findings"
            summary={`${changes.new_findings.length} new · ${changes.resolved_findings.length} resolved`}
          >
            {changes.new_findings.slice(0, MAX_ROWS).map((f) => (
              <FindingRow key={`new-${f.category}-${f.file_path}-${f.title}`} finding={f} kind="new" onOpen={onNavigateToFileLine} />
            ))}
            {changes.resolved_findings.slice(0, Math.max(0, MAX_ROWS - changes.new_findings.length)).map((f) => (
              <FindingRow key={`res-${f.category}-${f.file_path}-${f.title}`} finding={f} kind="resolved" />
            ))}
          </Column>

          <Column title="Packages" summary={packageSummary(changes)}>
            {[...changes.added_packages, ...changes.changed_packages, ...changes.removed_packages]
              .slice(0, MAX_ROWS)
              .map((pkg) => (
                <li key={pkg.name} className="truncate">
                  <span className="font-medium text-text-primary">{pkg.name}</span>{" "}
                  <span className="text-text-muted font-mono">{describePackage(pkg)}</span>
                </li>
              ))}
          </Column>
        </div>
      )}
    </section>
  );
};

const Column: React.FC<{ title: string; summary: string; children: React.ReactNode }> = ({ title, summary, children }) => (
  <div className="min-w-0">
    <div className="text-caption font-medium text-text-primary">{title}</div>
    <div className="text-caption text-text-muted mb-1.5">{summary}</div>
    <ul className="flex flex-col gap-1 text-caption text-text-secondary">{children}</ul>
  </div>
);

const LinkButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className="hover:underline hover:text-text-primary text-left cursor-pointer">
    {children}
  </button>
);

const FindingRow: React.FC<{
  finding: FindingRef;
  kind: "new" | "resolved";
  onOpen?: (filePath: string, line: number) => void;
}> = ({ finding, kind, onOpen }) => (
  <li className="flex items-center gap-1.5 min-w-0">
    <Badge variant={kind === "new" ? "danger" : "success"} size="sm">
      {kind}
    </Badge>
    {kind === "new" && finding.file_path && onOpen ? (
      <span className="truncate">
        <LinkButton onClick={() => onOpen(finding.file_path!, finding.start_line ?? 1)}>{finding.title}</LinkButton>
      </span>
    ) : (
      <span className={kind === "resolved" ? "truncate line-through text-text-muted" : "truncate"}>{finding.title}</span>
    )}
  </li>
);

function fileSummary(c: ScanChanges): string {
  return `${c.files_added.count} added · ${c.files_modified.count} changed · ${c.files_deleted.count} deleted`;
}

function packageSummary(c: ScanChanges): string {
  return `${c.added_packages.length} added · ${c.changed_packages.length} updated · ${c.removed_packages.length} removed`;
}

function describePackage(pkg: PackageChange): string {
  if (pkg.from === null) return `added ${pkg.to || ""}`.trim();
  if (pkg.to === null) return "removed";
  return `${pkg.from || "?"} → ${pkg.to || "?"}`;
}
