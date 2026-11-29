import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastKind = "error" | "success" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  detail?: string;
  action?: { label: string; onClick: () => void };
}

type Listener = (items: ToastItem[]) => void;

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const MAX_VISIBLE = 4;

function emit() {
  listeners.forEach((l) => l(items));
}

export function dismissToast(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

function push(kind: ToastKind, message: string, opts: Omit<ToastItem, "id" | "kind" | "message"> = {}) {
  const id = nextId++;
  items = [...items, { id, kind, message, ...opts }].slice(-MAX_VISIBLE);
  emit();
  // Errors stay until dismissed so they are not missed; others clear themselves.
  if (kind !== "error") setTimeout(() => dismissToast(id), 4000);
  return id;
}

function describe(err: unknown): string | undefined {
  if (err === undefined || err === null) return undefined;
  if (err instanceof Error) return err.message;
  return String(err);
}

/** App-wide notifications. Safe to call from stores and plain functions. */
export const toast = {
  error: (message: string, err?: unknown, action?: ToastItem["action"]) => {
    console.error(message, err);
    return push("error", message, { detail: describe(err), action });
  },
  success: (message: string) => push("success", message),
  info: (message: string) => push("info", message),
};

/** Test helper: clears every toast. */
export function resetToasts() {
  items = [];
  emit();
}

const ICONS: Record<ToastKind, React.ReactNode> = {
  error: <AlertCircle className="w-4 h-4 text-status-danger-text" />,
  success: <CheckCircle2 className="w-4 h-4 text-status-success-text" />,
  info: <Info className="w-4 h-4 text-text-muted" />,
};

export const Toaster: React.FC = () => {
  const [visible, setVisible] = useState<ToastItem[]>(items);

  useEffect(() => {
    listeners.add(setVisible);
    return () => {
      listeners.delete(setVisible);
    };
  }, []);

  if (visible.length === 0) return null;

  return (
    <div
      className="fixed bottom-9 right-4 z-[100] flex flex-col gap-2 w-[360px] max-w-[calc(100vw-2rem)]"
      aria-live="polite"
    >
      {visible.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2.5 p-3 rounded-md border bg-elevated shadow-menu text-body",
            t.kind === "error" ? "border-status-danger-border" : "border-border-default"
          )}
        >
          <span className="mt-0.5 shrink-0">{ICONS[t.kind]}</span>
          <div className="flex-1 min-w-0">
            <p className="text-text-primary font-medium">{t.message}</p>
            {t.detail && (
              <p className="text-text-secondary text-xs mt-0.5 break-words line-clamp-3">{t.detail}</p>
            )}
            {t.action && (
              <button
                type="button"
                className="mt-1.5 text-xs font-medium text-text-primary underline underline-offset-2 hover:text-text-secondary cursor-pointer"
                onClick={() => {
                  dismissToast(t.id);
                  t.action?.onClick();
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            className="shrink-0 p-0.5 rounded text-text-muted hover:text-text-primary hover:bg-hover cursor-pointer"
            onClick={() => dismissToast(t.id)}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
