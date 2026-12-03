/**
 * The window frame: top bar, sidebar, main area, inspector and status bar, plus app-wide
 * keyboard shortcuts (sidebar, inspector, palette, zoom, screen switching).
 */
import React, { useState, useEffect } from "react";
import { TopBar } from "./TopBar";
import { NavRail } from "./NavRail";
import { InspectorPanel } from "./InspectorPanel";
import { StatusBar } from "./StatusBar";
import { PipelineProgress } from "@/components/pipeline/PipelineProgress";
import { ShortcutsDialog, VIEW_SHORTCUTS, isTypingTarget } from "./ShortcutsDialog";
import type { FileRecord, Project, ScanProgressPayload, SymbolRecord, ViewType } from "@/types/ipc";
import type { SelectedDiagramElement } from "@/types/diagram";
import { usePersistentState } from "@/lib/usePersistentState";
import { DEFAULT_ZOOM, ZOOM_STORAGE_KEY, applyZoom, isZoomLevel, stepZoom } from "@/lib/zoom";

export interface AppShellProps {
  currentProject: Project | null;
  recentProjects: Project[];
  files: FileRecord[];
  selectedFile: FileRecord | null;
  selectedSymbol?: SymbolRecord | null;
  selectedDiagramElement?: SelectedDiagramElement | null;
  onClearDiagramElement?: () => void;
  isScanning: boolean;
  scanProgress: ScanProgressPayload | null;
  activeView: ViewType;
  theme: "dark" | "light";
  inspectorOpen: boolean;
  inspectorWidth: number;
  onResizeInspector?: (width: number) => void;
  onSelectView: (view: ViewType) => void;
  onOpenFolder: () => void;
  onReopenProject: (path: string) => void;
  onRemoveProject?: (projectId: number) => void;
  onCloseProject?: () => void;
  onTriggerScan: () => void;
  onCancelScan: () => void;
  onToggleTheme: () => void;
  onToggleInspector: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings?: () => void;
  onSelectSymbol?: (symbol: SymbolRecord | null) => void;
  onNavigateToSource?: (filePath: string, line: number) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  currentProject,
  recentProjects,
  files,
  selectedFile,
  selectedSymbol,
  selectedDiagramElement,
  onClearDiagramElement,
  isScanning,
  scanProgress,
  activeView,
  theme,
  inspectorOpen,
  inspectorWidth,
  onResizeInspector,
  onSelectView,
  onOpenFolder,
  onReopenProject,
  onRemoveProject,
  onCloseProject,
  onTriggerScan,
  onCancelScan,
  onToggleTheme,
  onToggleInspector,
  onOpenCommandPalette,
  onOpenSettings,
  onSelectSymbol,
  onNavigateToSource,
  children,
}) => {
  const [isNavCollapsed, setIsNavCollapsed] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [zoom, setZoom] = usePersistentState(ZOOM_STORAGE_KEY, DEFAULT_ZOOM, isZoomLevel);

  useEffect(() => {
    void applyZoom(zoom);
  }, [zoom]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Shortcut list with "?" (not while typing in a field)
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      // Zoom with Cmd/Ctrl + "+" / "-" / "0" ("=" is the unshifted "+" key)
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          setZoom((z) => stepZoom(z, 1));
          return;
        }
        if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          setZoom((z) => stepZoom(z, -1));
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          setZoom(DEFAULT_ZOOM);
          return;
        }
      }
      // Toggle nav sidebar with Cmd/Ctrl + B
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setIsNavCollapsed((prev) => !prev);
      }
      // Toggle inspector with Cmd/Ctrl + I
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i") {
        e.preventDefault();
        onToggleInspector();
      }
      // Open Command Palette with Cmd/Ctrl + K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenCommandPalette();
      }
      // Open folder with Cmd/Ctrl + O
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        onOpenFolder();
      }
      // Quick view switch with Cmd/Ctrl + 1..9 when a project is open
      const mappedView = VIEW_SHORTCUTS[e.key];
      if ((e.metaKey || e.ctrlKey) && mappedView && currentProject) {
        e.preventDefault();
        onSelectView(mappedView);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentProject, onSelectView, onToggleInspector, onOpenFolder, onOpenCommandPalette, setZoom]);

  return (
    <div className="h-screen w-full flex flex-col bg-canvas text-text-primary overflow-hidden font-sans">
      <TopBar
        currentProject={currentProject}
        recentProjects={recentProjects}
        isScanning={isScanning}
        scanProgress={scanProgress}
        theme={theme}
        onOpenFolder={onOpenFolder}
        onReopenProject={onReopenProject}
        onRemoveProject={onRemoveProject}
        onCloseProject={onCloseProject}
        onTriggerScan={onTriggerScan}
        onCancelScan={onCancelScan}
        onToggleTheme={onToggleTheme}
        onOpenCommandPalette={onOpenCommandPalette}
        onOpenSettings={onOpenSettings}
      />

      {isScanning && (
        <PipelineProgress
          stage={
            scanProgress?.stage === "parsing"
              ? "parse"
              : scanProgress?.stage === "analyzing"
              ? "analyze"
              : "scan"
          }
          filesProcessed={scanProgress?.files_scanned || 0}
          totalFiles={scanProgress?.total_files || undefined}
          currentFile={scanProgress?.current_file}
          onCancel={onCancelScan}
        />
      )}

      <div className="flex-1 flex overflow-hidden">
        <NavRail
          activeView={activeView}
          onSelectView={onSelectView}
          isCollapsed={isNavCollapsed}
          onToggleCollapse={() => setIsNavCollapsed((prev) => !prev)}
          badges={
            currentProject && files.length > 0
              ? {
                  explorer: {
                    count: files.length,
                    title: `${files.length.toLocaleString()} indexed workspace files`,
                  },
                }
              : undefined
          }
        />

        <main className="flex-1 min-w-0 flex overflow-hidden bg-canvas">
          {children}
        </main>

        {(inspectorOpen ||
          activeView === "explorer" ||
          activeView === "architecture" ||
          activeView === "intelligence") && (
          <InspectorPanel
            isOpen={inspectorOpen}
            onToggle={onToggleInspector}
            width={inspectorWidth}
            onResize={onResizeInspector}
            selectedFile={selectedFile}
            selectedSymbol={selectedSymbol}
            selectedDiagramElement={selectedDiagramElement}
            onClearDiagramElement={onClearDiagramElement}
            onSelectSymbol={onSelectSymbol}
            onNavigateToSource={onNavigateToSource}
            onTriggerScan={onTriggerScan}
          />
        )}
      </div>

      <StatusBar
        currentProject={currentProject}
        files={files}
        isScanning={isScanning}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => stepZoom(z, 1))}
        onZoomOut={() => setZoom((z) => stepZoom(z, -1))}
        onZoomReset={() => setZoom(DEFAULT_ZOOM)}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
};

