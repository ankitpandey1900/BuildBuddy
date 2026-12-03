import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionProgressBar } from "@/components/ui/motion";
import { isTauri } from "@/lib/tauri";

/** The parts of a Tauri `Update` this prompt uses; injectable so tests do not need the desktop runtime. */
export interface AvailableUpdate {
  version: string;
  currentVersion: string;
  body?: string | null;
  downloadAndInstall: (onEvent?: (event: DownloadEvent) => void) => Promise<void>;
}

type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

interface Props {
  /** Defaults to the Tauri updater; returns null when the app is up to date. */
  checkForUpdate?: () => Promise<AvailableUpdate | null>;
  /** Defaults to restarting the app through the process plugin. */
  relaunch?: () => Promise<void>;
  /** Wait after launch before checking, so startup work is not slowed down. */
  delayMs?: number;
}

async function tauriCheck(): Promise<AvailableUpdate | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return (await check()) as AvailableUpdate | null;
}

async function tauriRelaunch(): Promise<void> {
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

/**
 * Checks GitHub Releases once per launch and offers the newer version in place.
 * Only runs in installed builds: dev servers and the browser have no updater.
 */
export const UpdatePrompt: React.FC<Props> = ({ checkForUpdate, relaunch = tauriRelaunch, delayMs = 4000 }) => {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const check = checkForUpdate ?? (isTauri() && !import.meta.env.DEV ? tauriCheck : null);
    if (!check) return;
    let alive = true;
    const timer = setTimeout(() => {
      check()
        .then((found) => alive && found && setUpdate(found))
        // Offline or GitHub unreachable: say nothing, the next launch tries again.
        .catch(() => {});
    }, delayMs);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [checkForUpdate, delayMs]);

  if (!update) return null;

  const install = async () => {
    setInstalling(true);
    setError(null);
    let total = 0;
    let done = 0;
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") {
          done += e.data.chunkLength;
          setPercent(total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null);
        }
        if (e.event === "Finished") setPercent(100);
      });
      await relaunch();
    } catch (err) {
      setInstalling(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const notes = (update.body ?? "").trim().split(/\r?\n/).filter(Boolean).slice(0, 4);

  return (
    <aside
      role="dialog"
      aria-label="Update available"
      className="fixed bottom-10 right-4 z-50 w-80 rounded-xl bg-surface dark:bg-elevated shadow-modal p-4"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 w-8 h-8 rounded-lg bg-accent-subtle text-accent-text flex items-center justify-center shrink-0">
          <Download className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-text-primary">BuildBuddy {update.version} is available</p>
          <p className="text-meta text-text-muted">You have {update.currentVersion}.</p>
        </div>
        {!installing && (
          <button
            type="button"
            aria-label="Remind me later"
            onClick={() => setUpdate(null)}
            className="p-1 -m-1 rounded-md text-text-muted hover:text-text-primary hover:bg-hover focus-ring"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {notes.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-meta text-text-secondary">
          {notes.map((line) => (
            <li key={line} className="truncate">
              {line.replace(/^[-*]\s*/, "")}
            </li>
          ))}
        </ul>
      )}

      {installing ? (
        <div className="mt-3 space-y-1.5">
          <MotionProgressBar percent={percent} />
          <p className="text-meta text-text-muted">
            {percent === 100 ? "Restarting…" : `Downloading${percent != null ? ` ${percent}%` : "…"}`}
          </p>
        </div>
      ) : (
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="plain" onClick={() => setUpdate(null)}>
            Later
          </Button>
          <Button variant="primary" onClick={() => void install()}>
            Install and restart
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-meta text-status-danger-text">Update failed: {error}</p>}
    </aside>
  );
};
