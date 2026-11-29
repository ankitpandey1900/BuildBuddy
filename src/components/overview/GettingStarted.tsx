import React from "react";
import { X } from "lucide-react";
import type { ViewType } from "@/types/ipc";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { usePersistentState } from "@/lib/usePersistentState";

const STEPS: { view: ViewType; title: string; text: string; cta: string }[] = [
  {
    view: "architecture",
    title: "See how it fits together",
    text: "Diagrams of modules, entry points and imports, each linked to the source line it came from.",
    cta: "Open Architecture",
  },
  {
    view: "security",
    title: "Check what needs attention",
    text: "Hardcoded secrets, risky calls, import cycles, unused packages and complex functions. Dismiss what does not apply.",
    cta: "Open Security",
  },
  {
    view: "reports",
    title: "Share the results",
    text: "Export findings as CSV or open generated documents for the project.",
    cta: "Open Reports",
  },
];

/** One-time guide shown on the Overview until the user hides it. */
export const GettingStarted: React.FC<{ onNavigateToView: (view: ViewType) => void }> = ({ onNavigateToView }) => {
  const [hidden, setHidden] = usePersistentState("buildbuddy:guide-hidden", false);
  if (hidden) return null;

  return (
    <section
      aria-label="Getting started"
      className="mx-6 mt-4 p-4 rounded-md border border-border-default bg-surface"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-body font-semibold text-text-primary">Getting started</h2>
          <p className="text-caption text-text-secondary mt-0.5">
            This page summarises the project. Three places to go next. Press <Kbd>?</Kbd> any time for keyboard shortcuts.
          </p>
        </div>
        <button
          type="button"
          aria-label="Hide getting started guide"
          onClick={() => setHidden(true)}
          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-hover cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <ol className="grid gap-3 md:grid-cols-3">
        {STEPS.map((step, i) => (
          <li key={step.view} className="flex flex-col gap-2 p-3 rounded border border-border-subtle bg-canvas">
            <span className="text-caption font-medium text-text-primary">
              {i + 1}. {step.title}
            </span>
            <span className="text-caption text-text-secondary flex-1">{step.text}</span>
            <Button variant="secondary" size="sm" className="self-start" onClick={() => onNavigateToView(step.view)}>
              {step.cta}
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
};
