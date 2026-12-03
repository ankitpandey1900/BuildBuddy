import React from "react";
import type { ViewType } from "@/types/ipc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/Kbd";

/** Ctrl/Cmd + digit jumps to a screen. Shared by the key handler and the help dialog. */
export const VIEW_SHORTCUTS: Record<string, ViewType> = {
  "1": "overview",
  "2": "explorer",
  "3": "architecture",
  "4": "dependencies",
  "5": "intelligence",
  "6": "apis",
  "7": "database",
  "8": "documentation",
  "9": "security",
};

const VIEW_LABELS: Record<ViewType, string> = {
  overview: "Overview",
  explorer: "Explorer",
  architecture: "Architecture",
  dependencies: "Dependencies",
  intelligence: "Code Intel",
  apis: "APIs",
  database: "Database",
  documentation: "Documentation",
  security: "Security",
  reports: "Reports",
};

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD_KEY = isMac ? "⌘" : "Ctrl";

const GROUPS: { title: string; rows: [string[], string][] }[] = [
  {
    title: "General",
    rows: [
      [[MOD_KEY, "K"], "Command palette: search files, symbols and actions"],
      [[MOD_KEY, "O"], "Open a project folder"],
      [[MOD_KEY, "B"], "Show or hide the navigation sidebar"],
      [[MOD_KEY, "I"], "Show or hide the inspector panel"],
      [[MOD_KEY, "+"], "Zoom in"],
      [[MOD_KEY, "−"], "Zoom out"],
      [[MOD_KEY, "0"], "Actual size"],
      [["?"], "Show this list"],
      [["Esc"], "Close a dialog or palette"],
    ],
  },
  {
    title: "Screens",
    rows: Object.entries(VIEW_SHORTCUTS).map(([key, view]) => [[MOD_KEY, key], VIEW_LABELS[view]]),
  },
  {
    title: "Code Intel",
    rows: [[["/"], "Focus symbol search"]],
  },
];

/** True when a key press is meant for a text field rather than an app shortcut. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export const ShortcutsDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
      <DialogHeader className="text-left">
        <DialogTitle className="text-subheading font-semibold text-text-primary">Keyboard shortcuts</DialogTitle>
        <DialogDescription className="text-meta text-text-muted">
          Screen shortcuts work while a project is open.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4 mt-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="text-meta font-semibold text-text-muted mb-1.5">{group.title}</h3>
            <dl className="divide-y divide-border-subtle border border-border-subtle rounded">
              {group.rows.map(([keys, label]) => (
                <div key={label} className="flex items-center justify-between gap-4 px-3 py-1.5 text-caption">
                  <dt className="text-text-secondary">{label}</dt>
                  <dd className="flex items-center gap-1 shrink-0">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </DialogContent>
  </Dialog>
);
