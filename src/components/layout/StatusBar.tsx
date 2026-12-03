import React from "react";
import { countLabel } from "@/lib/utils";
import { HardDrive, CheckCircle2, Minus, Plus } from "lucide-react";
import { MOD_KEY } from "./ShortcutsDialog";
import { ZOOM_STEPS } from "@/lib/zoom";
import type { FileRecord, Project } from "@/types/ipc";
import { version as APP_VERSION } from "../../../package.json";

interface StatusBarProps {
  currentProject: Project | null;
  files: FileRecord[];
  isScanning: boolean;
  zoom?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  currentProject,
  files,
  isScanning,
  zoom = 1,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}) => {
  const totalLines = files.reduce((acc, f) => acc + f.line_count, 0);
  const displayPath = currentProject
    ? currentProject.root_path.replace(/^(\\\\\?\\|\/\/\?\/)/, "")
    : "No project open";

  return (
    <footer className="h-6 bg-sidebar border-t border-border-subtle px-3 flex items-center justify-between text-caption font-sans text-text-muted select-none flex-shrink-0 z-10">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <HardDrive className="w-3 h-3 text-text-muted shrink-0" />
          <span className="truncate" title={displayPath}>{displayPath}</span>
        </div>

        {currentProject && (
          <>
            <span className="text-border-strong">·</span>
            <span className="whitespace-nowrap">{countLabel(files.length, "file")}</span>
            <span className="text-border-strong">·</span>
            <span className="whitespace-nowrap">{countLabel(totalLines, "line")}</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {onZoomIn && onZoomOut && onZoomReset && (
          <div className="flex items-center" role="group" aria-label="Zoom">
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              aria-label="Zoom out"
              title={`Zoom out (${MOD_KEY} −)`}
              className="p-0.5 rounded hover:bg-hover hover:text-text-primary disabled:opacity-40 focus-ring"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              aria-label="Reset zoom"
              title={`Actual size (${MOD_KEY} 0)`}
              className="w-10 text-center tabular-nums rounded hover:bg-hover hover:text-text-primary focus-ring"
              data-testid="zoom-level"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              aria-label="Zoom in"
              title={`Zoom in (${MOD_KEY} +)`}
              className="p-0.5 rounded hover:bg-hover hover:text-text-primary disabled:opacity-40 focus-ring"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        )}
        <span className="text-border-strong">·</span>
        {isScanning ? (
          <span className="text-text-primary font-medium">Analyzing codebase...</span>
        ) : (
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-status-success-text" />
            <span>Offline</span>
          </div>
        )}
        <span className="text-border-strong">·</span>
        <span>v{APP_VERSION}</span>
      </div>
    </footer>
  );
};

