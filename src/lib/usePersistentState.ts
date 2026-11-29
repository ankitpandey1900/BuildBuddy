import { useCallback, useState } from "react";

function read<T>(key: string | null, fallback: T, isValid?: (v: unknown) => v is T): T {
  if (!key) return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (isValid) return isValid(parsed) ? parsed : fallback;
    return typeof parsed === typeof fallback ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string | null, value: unknown) {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked or full: the value just isn't remembered */
  }
}

/**
 * useState that is saved under `key` (per viewer, in localStorage). When `key` changes,
 * for example on switching projects, the value is reloaded for the new key.
 * A null key keeps plain in-memory state. Use only for conveniences such as filters.
 */
export function usePersistentState<T>(
  key: string | null,
  fallback: T,
  isValid?: (v: unknown) => v is T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState(() => ({ key, value: read(key, fallback, isValid) }));

  let current = state;
  if (state.key !== key) {
    // Key changed during render: load that key's value now (React's derived-state pattern).
    current = { key, value: read(key, fallback, isValid) };
    setState(current);
  }

  const set = useCallback((next: T | ((prev: T) => T)) => {
    setState((prev) => {
      const value = typeof next === "function" ? (next as (p: T) => T)(prev.value) : next;
      write(prev.key, value);
      return { key: prev.key, value };
    });
  }, []);

  return [current.value, set];
}

/** Storage key for a per-project preference, or null when no project is open. */
export function projectPrefKey(projectId: number | null | undefined, name: string): string | null {
  return projectId ? `buildbuddy:project:${projectId}:${name}` : null;
}
