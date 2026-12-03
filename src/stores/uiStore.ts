/**
 * UI-only state: active screen, theme, inspector width and the command palette. The active screen
 * is remembered per project and the theme across the whole app.
 */
import { useState, useEffect } from "react";
import { isViewType, type ViewType } from "@/types/ipc";
import { projectPrefKey, usePersistentState } from "@/lib/usePersistentState";

/** UI state. The active screen is remembered per project. */
export function useUIState(projectId?: number | null) {
  const [activeView, setActiveView] = usePersistentState<ViewType>(
    projectPrefKey(projectId, "view"),
    "overview",
    isViewType,
  );
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("buildbuddy-theme");
      if (saved === "light" || saved === "dark") return saved;
    }
    return "dark";
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(340);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.classList.toggle("light", theme === "light");
    localStorage.setItem("buildbuddy-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const toggleInspector = () => {
    setInspectorOpen((prev) => !prev);
  };

  return {
    activeView,
    setActiveView,
    theme,
    setTheme,
    toggleTheme,
    inspectorOpen,
    setInspectorOpen,
    toggleInspector,
    inspectorWidth,
    setInspectorWidth,
    commandPaletteOpen,
    setCommandPaletteOpen,
  };
}

