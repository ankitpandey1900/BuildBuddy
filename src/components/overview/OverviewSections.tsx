import React, { useMemo, useState } from "react";
import { countLabel } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import type { EntryPoint, FrameworkDetection, LanguageMetric, ModuleGroup } from "@/types/ipc";
import { getLayerTokenStyle } from "./overviewSummary";

/** Theme-aware series colors, taken from the system palette tokens. */
const SERIES_COLORS = [
  "var(--domain-frontend-border)",
  "var(--domain-backend-border)",
  "var(--domain-database-border)",
  "var(--domain-shared-border)",
  "var(--domain-external-border)",
];
const OTHER_COLOR = "var(--domain-config-border)";
const seriesColor = (idx: number) => SERIES_COLORS[idx] ?? OTHER_COLOR;

const LIST_LIMIT = 6;

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

interface SectionProps {
  id?: string;
  title: string;
  /** Right-aligned text button in the section header. */
  action?: { label: string; onClick: () => void };
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** Section header above a grouped inset list, as in macOS System Settings. */
export const Section: React.FC<SectionProps> = ({ id, title, action, footer, children }) => (
  <section id={id} aria-label={title} className="min-w-0 scroll-mt-6">
    <div className="flex items-baseline justify-between gap-3 px-1 mb-2">
      <h2 className="text-subheading font-semibold text-text-primary">{title}</h2>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="text-body text-accent-text hover:underline underline-offset-2 focus-ring rounded-sm shrink-0"
        >
          {action.label}
        </button>
      )}
    </div>
    <div className="bg-surface rounded-lg border border-border-subtle overflow-hidden">{children}</div>
    {footer && <p className="px-1 mt-2 text-meta text-text-muted">{footer}</p>}
  </section>
);

/** Plain inset text inside a group, for empty states. */
export const GroupNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="px-4 py-3.5 text-body text-text-secondary">{children}</p>
);

interface RowProps {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  ariaLabel?: string;
}

/** One row of a grouped list. Inset separators sit between rows only. */
export const Row: React.FC<RowProps> = ({ leading, title, subtitle, trailing, onClick, chevron, ariaLabel }) => {
  const body = (
    <>
      {leading && <span className="shrink-0 flex items-center">{leading}</span>}
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-body text-text-primary truncate">{title}</span>
        {subtitle && <span className="block text-meta text-text-muted truncate mt-px">{subtitle}</span>}
      </span>
      {trailing && <span className="shrink-0 flex items-center gap-3 text-body text-text-muted tabular-nums">{trailing}</span>}
      {chevron && <ChevronRight className="w-4 h-4 shrink-0 text-text-faint" aria-hidden="true" />}
    </>
  );
  const cls = "w-full min-h-[44px] flex items-center gap-3 px-4 py-2";
  return (
    <li className="relative [&+li]:before:absolute [&+li]:before:top-0 [&+li]:before:right-0 [&+li]:before:left-4 [&+li]:before:h-px [&+li]:before:bg-border-subtle">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={`${cls} hover:bg-hover active:bg-active transition-colors focus-ring`}
        >
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
};

const Dot: React.FC<{ color: string }> = ({ color }) => (
  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
);

/** Proportional bar made of rounded segments. */
const ProportionBar: React.FC<{
  label: string;
  role?: "img";
  segments: { key: string; value: number; color: string; title: string }[];
}> = ({ label, role, segments }) => {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return null;
  return (
    <div role={role} aria-label={label} className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full">
      {segments.map((seg) => (
        <span
          key={seg.key}
          title={seg.title}
          className="h-full first:rounded-l-full last:rounded-r-full"
          style={{ width: `${Math.max((seg.value / total) * 100, 1.5)}%`, backgroundColor: seg.color }}
        />
      ))}
    </div>
  );
};

/** "Show all N" toggle row for long lists. */
const ShowAllRow: React.FC<{ expanded: boolean; total: number; onToggle: () => void }> = ({ expanded, total, onToggle }) => (
  <li className="relative before:absolute before:top-0 before:right-0 before:left-4 before:h-px before:bg-border-subtle">
    <button
      type="button"
      onClick={onToggle}
      className="w-full px-4 py-2.5 text-left text-body text-accent-text hover:bg-hover transition-colors focus-ring"
    >
      {expanded ? "Show fewer" : `Show all ${total}`}
    </button>
  </li>
);

function useExpandable<T>(items: T[]) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, LIST_LIMIT);
  return { visible, expanded, toggle: () => setExpanded((e) => !e), hasMore: items.length > LIST_LIMIT };
}

/* ------------------------------------------------------------------ */
/* Languages                                                           */
/* ------------------------------------------------------------------ */

export const LanguagesSection: React.FC<{
  languages: LanguageMetric[];
  unsupportedCount: number;
  onSelectLanguage: (language: string) => void;
  onInspectUnsupported: () => void;
}> = ({ languages, unsupportedCount, onSelectLanguage, onInspectUnsupported }) => {
  const { visible, expanded, toggle, hasMore } = useExpandable(languages);

  return (
    <Section
      title="Languages"
      footer={
        <>
          AST symbols cover TS/JS, Python, and Go; other files are still indexed and checked for secrets.
          {unsupportedCount > 0 && (
            <>
              {" "}
              <button
                type="button"
                onClick={onInspectUnsupported}
                className="text-accent-text hover:underline underline-offset-2 focus-ring rounded-sm"
              >
                Show {unsupportedCount} file{unsupportedCount === 1 ? "" : "s"} without symbols
              </button>
            </>
          )}
        </>
      }
    >
      {languages.length === 0 ? (
        <GroupNote>No source languages detected.</GroupNote>
      ) : (
        <>
          <div className="px-4 pt-4 pb-3">
            <ProportionBar
              role="img"
              label="Language distribution bar"
              segments={languages
                .filter((l) => l.percentage > 0)
                .map((l, idx) => ({
                  key: l.name,
                  value: l.percentage,
                  color: seriesColor(idx),
                  title: `${l.name}: ${l.percentage}%`,
                }))}
            />
          </div>
          <ul>
            {visible.map((lang, idx) => (
              <Row
                key={lang.name}
                leading={<Dot color={seriesColor(idx)} />}
                title={lang.name}
                onClick={() => onSelectLanguage(lang.name)}
                trailing={
                  <>
                    <span className="hidden sm:inline">{countLabel(lang.file_count, "file")}</span>
                    <span className="hidden md:inline">{countLabel(lang.line_count, "line")}</span>
                    <span className="w-14 text-right text-text-primary">{lang.percentage}%</span>
                  </>
                }
                chevron
              />
            ))}
            {hasMore && <ShowAllRow expanded={expanded} total={languages.length} onToggle={toggle} />}
          </ul>
        </>
      )}
    </Section>
  );
};

/* ------------------------------------------------------------------ */
/* Frameworks                                                          */
/* ------------------------------------------------------------------ */

const CONFIDENCE_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  static: "Static evidence",
  inferred: "Inferred",
  unknown: "Unknown",
};

export const FrameworksSection: React.FC<{
  frameworks: FrameworkDetection[];
  declaredOnly: { name: string; version?: string | null; dependency_type: string }[];
  onInspect: (fw: FrameworkDetection) => void;
}> = ({ frameworks, declaredOnly, onInspect }) => (
  <Section
    title="Frameworks"
    footer={
      declaredOnly.length > 0 ? (
        <span data-testid="declared-only-section">
          Declared in a manifest but never imported:{" "}
          {declaredOnly.map((d, i) => (
            <span key={d.name} data-testid={`declared-framework-${d.name.toLowerCase()}`}>
              {i > 0 && ", "}
              <span className="text-text-secondary">{d.name}</span>
              {d.version && <span className="font-mono"> {d.version}</span>}
              <span> ({d.dependency_type})</span>
            </span>
          ))}
        </span>
      ) : undefined
    }
  >
    {frameworks.length === 0 ? (
      <GroupNote>No active frameworks detected based on code and manifest evidence.</GroupNote>
    ) : (
      <ul>
        {frameworks.map((fw) => (
          <Row
            key={fw.name}
            ariaLabel={`Inspect evidence for ${fw.name}`}
            onClick={() => onInspect(fw)}
            title={
              <span data-testid={`framework-card-${fw.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`}>
                {fw.name}
                {fw.version && <span className="ml-2 font-mono text-meta text-text-muted">{fw.version}</span>}
              </span>
            }
            subtitle={`${CONFIDENCE_LABEL[fw.confidence] ?? fw.confidence} · ${fw.evidence.length} source${
              fw.evidence.length === 1 ? "" : "s"
            }`}
            chevron
          />
        ))}
      </ul>
    )}
  </Section>
);

/* ------------------------------------------------------------------ */
/* Entry points                                                        */
/* ------------------------------------------------------------------ */

const ENTRY_TYPE_LABEL: Record<string, string> = {
  main: "Package main",
  framework_entry: "Framework entry",
};

export const EntryPointsSection: React.FC<{
  entryPoints: EntryPoint[];
  onOpen?: (filePath: string, line: number) => void;
}> = ({ entryPoints, onOpen }) => {
  const { visible, expanded, toggle, hasMore } = useExpandable(entryPoints);
  return (
    <Section id="entry-points-section" title="Entry points">
      {entryPoints.length === 0 ? (
        <GroupNote>No entry points detected.</GroupNote>
      ) : (
        <ul data-testid="entry-points-table">
          {visible.map((ep, idx) => (
            <Row
              key={`${ep.file_path}-${ep.start_line}-${idx}`}
              title={ep.name}
              subtitle={
                <span className="font-mono">
                  {ep.file_path}:{ep.start_line}
                </span>
              }
              trailing={<span className="text-meta">{ENTRY_TYPE_LABEL[ep.entry_type] ?? ep.entry_type}</span>}
              onClick={onOpen ? () => onOpen(ep.file_path, ep.start_line) : undefined}
              chevron={Boolean(onOpen)}
            />
          ))}
          {hasMore && <ShowAllRow expanded={expanded} total={entryPoints.length} onToggle={toggle} />}
        </ul>
      )}
    </Section>
  );
};

/* ------------------------------------------------------------------ */
/* Structure                                                           */
/* ------------------------------------------------------------------ */

export const StructureSection: React.FC<{
  modules: ModuleGroup[];
  onOpenArchitecture: () => void;
}> = ({ modules, onOpenArchitecture }) => {
  const layers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of modules) counts.set(m.layer, (counts.get(m.layer) ?? 0) + m.file_count);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [modules]);
  const { visible, expanded, toggle, hasMore } = useExpandable(modules);

  return (
    <Section
      title="Structure"
      action={modules.length > 0 ? { label: "Open Architecture", onClick: onOpenArchitecture } : undefined}
    >
      {modules.length === 0 ? (
        <GroupNote>No modules detected.</GroupNote>
      ) : (
        <>
          <div className="px-4 pt-4 pb-3 space-y-2.5">
            <ProportionBar
              label="Architecture layer distribution"
              segments={layers.map(([layer, count]) => ({
                key: layer,
                value: count,
                color: getLayerTokenStyle(layer).dotColor,
                title: `${layer}: ${countLabel(count, "file")}`,
              }))}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-text-muted">
              {layers.map(([layer, count]) => (
                <span key={layer} className="inline-flex items-center gap-1.5 capitalize">
                  <Dot color={getLayerTokenStyle(layer).dotColor} />
                  {layer}
                  <span className="tabular-nums text-text-secondary">{count}</span>
                </span>
              ))}
            </div>
          </div>
          <ul>
            {visible.map((m) => (
              <Row
                key={m.name}
                leading={<Dot color={getLayerTokenStyle(m.layer).dotColor} />}
                title={<span className="font-mono text-meta">{m.name}</span>}
                trailing={
                  <span className="text-meta">
                    {m.file_count} file{m.file_count === 1 ? "" : "s"}
                  </span>
                }
              />
            ))}
            {hasMore && <ShowAllRow expanded={expanded} total={modules.length} onToggle={toggle} />}
          </ul>
        </>
      )}
    </Section>
  );
};
