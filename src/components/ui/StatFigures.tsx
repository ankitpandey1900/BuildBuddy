import React from "react";
import { cn } from "@/lib/utils";

export interface StatFigure {
  label: string;
  value: React.ReactNode;
  /** Secondary line under the label, e.g. "2 urgent · 2 moderate". */
  detail?: React.ReactNode;
  /** Tooltip text explaining how the figure is counted. */
  hint?: string;
  onClick?: () => void;
  testId?: string;
  /** Marks the figure whose filter is currently applied. */
  selected?: boolean;
  /** Colors the number for figures that call for attention. */
  tone?: "danger" | "warning";
}

const TONE: Record<NonNullable<StatFigure["tone"]>, string> = {
  danger: "text-status-danger-text",
  warning: "text-status-warning-text",
};

/** Row of headline numbers. Plain type on the canvas, no boxes. */
export const StatFigures: React.FC<{ items: StatFigure[]; className?: string }> = ({ items, className }) => (
  <dl className={cn("flex flex-wrap gap-x-2 gap-y-1", className)}>
    {items.map((item) => {
      const body = (
        <>
          <dt className="text-meta text-text-muted">{item.label}</dt>
          <dd
            className={cn("text-heading font-semibold tabular-nums", item.tone ? TONE[item.tone] : "text-text-primary")}
          >
            {typeof item.value === "number" ? item.value.toLocaleString() : item.value}
          </dd>
          {item.detail && <dd className="text-meta text-text-muted">{item.detail}</dd>}
        </>
      );
      const cls = "min-w-[7.5rem] flex flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left";
      // Label is rendered first for reading order; the number is visually first.
      const layout = "[&>dt]:order-2 [&>dd:first-of-type]:order-1 [&>dd:last-of-type:not(:first-of-type)]:order-3";
      return item.onClick ? (
        <button
          key={item.label}
          type="button"
          title={item.hint}
          onClick={item.onClick}
          data-testid={item.testId}
          aria-pressed={item.selected}
          className={cn(cls, layout, item.selected ? "bg-active" : "hover:bg-hover", "active:bg-active transition-colors focus-ring")}
        >
          {body}
        </button>
      ) : (
        <div key={item.label} title={item.hint} data-testid={item.testId} className={cn(cls, layout)}>
          {body}
        </div>
      );
    })}
  </dl>
);
