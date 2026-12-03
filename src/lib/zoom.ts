import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauri } from "@/lib/tauri";

/** Zoom levels offered by Ctrl/Cmd +/-, matching common desktop app steps. */
export const ZOOM_STEPS = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_ZOOM = 1;
export const ZOOM_STORAGE_KEY = "buildbuddy:zoom";

export const isZoomLevel = (v: unknown): v is number =>
  typeof v === "number" && (ZOOM_STEPS as readonly number[]).includes(v);

/** Next level in `direction`, clamped to the ends of ZOOM_STEPS. Off-list values snap to the nearest step. */
export function stepZoom(current: number, direction: 1 | -1): number {
  const steps = ZOOM_STEPS as readonly number[];
  if (direction > 0) return steps.find((s) => s > current + 1e-6) ?? steps[steps.length - 1];
  return [...steps].reverse().find((s) => s < current - 1e-6) ?? steps[0];
}

/** Applies zoom to the native webview. Outside the desktop app (tests, browser) it does nothing. */
export async function applyZoom(level: number): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWebview().setZoom(level);
  } catch {
    // Zoom is a convenience; a failure leaves the page at its current scale.
  }
}
