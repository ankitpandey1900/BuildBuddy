import React from "react";
import { HardDrive, CheckCircle2 } from "lucide-react";
import { Kbd } from "@/components/ui/Kbd";
import type { FileRecord, Project } from "@/types/ipc";
import { version as APP_VERSION } from "../../../package.json";

interface StatusBarProps {
  currentProject: Project | null;
  files: FileRecord[];
  isScanning: boolean;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  currentProject,
  files,
  isScanning,
}) => {
  const totalLines = files.reduce((acc, f) => acc + f.line_count, 0);
  const displayPath = currentProject
    ? currentProject.root_path.replace(/^(\\\\\?\\|\/\/\?\/)/, "")
    : "No project open";

  return (
    <footer className="h-6 bg-surface border-t border-border-default px-3 flex items-center justify-between text-caption font-sans text-text-muted select-none flex-shrink-0 z-10">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <HardDrive className="w-3 h-3 text-text-muted" />
          <span className="font-mono" title={displayPath}>{displayPath}</span>
        </div>

        {currentProject && (
          <>
            <span className="text-border-strong">•</span>
            <span>{files.length.toLocaleString()} files</span>
            <span className="text-border-strong">•</span>
            <span>{totalLines.toLocaleString()} lines</span>
          </>
        )}
      </div>

      {/* Center: Quick Keyboard Navigation Hints */}
      <div className="hidden lg:flex items-center gap-3 text-[11px] text-text-muted">
        <span className="flex items-center gap-1">
          <Kbd className="px-1 py-0 text-[10px] font-mono">Ctrl+K</Kbd>
          <span>Palette</span>
        </span>
        <span className="flex items-center gap-1">
          <Kbd className="px-1 py-0 text-[10px] font-mono">Ctrl+B</Kbd>
          <span>Nav</span>
        </span>
        <span className="flex items-center gap-1">
          <Kbd className="px-1 py-0 text-[10px] font-mono">Ctrl+I</Kbd>
          <span>Inspector</span>
        </span>
      </div>

      <div className="flex items-center gap-3">
        {isScanning ? (
          <span className="text-text-primary font-medium">Analyzing codebase...</span>
        ) : (
          <div className="flex items-center gap-1 text-status-success-text font-medium">
            <CheckCircle2 className="w-3 h-3" />
            <span>Offline Analysis Engine</span>
          </div>
        )}
        <span className="text-border-strong">•</span>
        <span>BuildBuddy v{APP_VERSION}</span>
      </div>
    </footer>
  );
};

