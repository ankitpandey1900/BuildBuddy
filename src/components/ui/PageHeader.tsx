import React from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: React.ReactNode;
  /** One plain sentence on what the page shows. */
  subtitle?: React.ReactNode;
  /** Short quantitative note shown next to the title, e.g. "42 routes". */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/** Large-title page header shared by every top-level view. No box, no fill. */
export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, meta, actions, className }) => (
  <header
    className={cn(
      "px-6 sm:px-8 pt-6 pb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 shrink-0",
      className
    )}
  >
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-title font-semibold text-text-primary">{title}</h1>
        {meta && <span className="text-body text-text-muted tabular-nums">{meta}</span>}
      </div>
      {subtitle && <p className="mt-1 text-body text-text-secondary max-w-2xl">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </header>
);
