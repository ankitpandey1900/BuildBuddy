import React, { useEffect, useState } from "react";
import { getScanChanges } from "@/lib/tauri";
import type { FindingRef, PackageChange, ScanChanges } from "@/types/ipc";
import { GroupNote, Section } from "./OverviewSections";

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
    <Section
      title="Since the previous analysis"
      footer={changes.previous_completed_at ? `Compared with the analysis from ${changes.previous_completed_at}.` : undefined}
    >
      {nothing ? (
        <GroupNote>No changes to files, findings or packages.</GroupNote>
      ) : (
        <div className="divide-y divide-border-subtle">
          <Block title="Files" summary={fileSummary(changes)}>
            {[
              ...changes.files_added.paths.map((p) => ({ p, mark: "+" })),
              ...changes.files_modified.paths.map((p) => ({ p, mark: "~" })),
              ...changes.files_deleted.paths.map((p) => ({ p, mark: "−" })),
            ]
              .slice(0, MAX_ROWS)
              .map(({ p, mark }) => (
                <li key={mark + p} className="truncate font-mono" title={p}>
                  <span className="inline-block w-3 text-text-faint">{mark}</span>
                  {mark === "−" ? (
                    <span className="text-text-muted">{p}</span>
                  ) : (
                    <LinkButton onClick={() => onNavigateToFileLine?.(p, 1)}>{p}</LinkButton>
                  )}
                </li>
              ))}
          </Block>

          <Block
            title="Findings"
            summary={`${changes.new_findings.length} new · ${changes.resolved_findings.length} resolved`}
          >
            {changes.new_findings.slice(0, MAX_ROWS).map((f) => (
              <FindingRow key={`new-${f.category}-${f.file_path}-${f.title}`} finding={f} kind="new" onOpen={onNavigateToFileLine} />
            ))}
            {changes.resolved_findings.slice(0, Math.max(0, MAX_ROWS - changes.new_findings.length)).map((f) => (
              <FindingRow key={`res-${f.category}-${f.file_path}-${f.title}`} finding={f} kind="resolved" />
            ))}
          </Block>

          <Block title="Packages" summary={packageSummary(changes)}>
            {[...changes.added_packages, ...changes.changed_packages, ...changes.removed_packages]
              .slice(0, MAX_ROWS)
              .map((pkg) => (
                <li key={pkg.name} className="truncate">
                  <span className="text-text-primary">{pkg.name}</span>{" "}
                  <span className="text-text-muted font-mono">{describePackage(pkg)}</span>
                </li>
              ))}
          </Block>
        </div>
      )}
    </Section>
  );
};

const Block: React.FC<{ title: string; summary: string; children: React.ReactNode }> = ({ title, summary, children }) => (
  <div className="px-4 py-3 min-w-0">
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-body text-text-primary">{title}</span>
      <span className="text-meta text-text-muted tabular-nums">{summary}</span>
    </div>
    <ul className="mt-1.5 flex flex-col gap-1 text-meta text-text-secondary empty:hidden">{children}</ul>
  </div>
);

const LinkButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button type="button" onClick={onClick} className="hover:text-accent-text text-left focus-ring rounded-sm">
    {children}
  </button>
);

const FindingRow: React.FC<{
  finding: FindingRef;
  kind: "new" | "resolved";
  onOpen?: (filePath: string, line: number) => void;
}> = ({ finding, kind, onOpen }) => (
  <li className="flex items-center gap-2 min-w-0">
    <span
      className={`w-1.5 h-1.5 rounded-full shrink-0 ${kind === "new" ? "bg-status-danger-text" : "bg-status-success-text"}`}
      aria-label={kind}
    />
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
