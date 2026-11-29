import React from "react";
import {
  Folder,
  FolderOpen,
  ChevronDown,
  Sun,
  Moon,
  Search,
  RefreshCw,
  XCircle,
  X,
  Settings,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import type { Project, ScanProgressPayload } from "@/types/ipc";

interface TopBarProps {
  currentProject: Project | null;
  recentProjects: Project[];
  isScanning: boolean;
  scanProgress: ScanProgressPayload | null;
  theme: "dark" | "light";
  onOpenFolder: () => void;
  onReopenProject: (path: string) => void;
  onRemoveProject?: (projectId: number) => void;
  onCloseProject?: () => void;
  onTriggerScan: () => void;
  onCancelScan: () => void;
  onToggleTheme: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentProject,
  recentProjects,
  isScanning,
  scanProgress,
  theme,
  onOpenFolder,
  onReopenProject,
  onRemoveProject,
  onCloseProject,
  onTriggerScan,
  onCancelScan,
  onToggleTheme,
  onOpenCommandPalette,
  onOpenSettings,
}) => {
  return (
    <header className="h-12 bg-surface border-b border-border-default px-4 flex items-center justify-between select-none z-40 flex-shrink-0 relative w-full min-w-0">
      {/* Left: Project Selector & Status */}
      <div className="flex items-center gap-2 relative z-50 min-w-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-hover text-text-primary text-body font-medium transition-colors duration-150 border border-transparent hover:border-border-default focus-ring cursor-pointer max-w-[280px] group"
            >
              <Folder className="w-[18px] h-[18px] text-text-muted group-hover:text-text-primary flex-shrink-0 transition-colors" strokeWidth={2} />
              <span className="truncate">
                {currentProject ? currentProject.name : "Select Project..."}
              </span>
              <ChevronDown className="w-4 h-4 text-text-muted flex-shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-80 p-1.5">
            <DropdownMenuItem
              onSelect={onOpenFolder}
              className="flex items-center gap-2 px-2.5 py-2 cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-text-muted shrink-0" />
              <span className="font-medium text-xs">Open Project Folder...</span>
            </DropdownMenuItem>
            {currentProject && onCloseProject && (
              <DropdownMenuItem
                onSelect={onCloseProject}
                className="flex items-center gap-2 px-2.5 py-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-text-muted shrink-0" />
                <span className="font-medium text-xs">Close Project</span>
              </DropdownMenuItem>
            )}

            {recentProjects.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-text-muted">
                  Recent Workspaces
                </DropdownMenuLabel>
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {recentProjects.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-sm hover:bg-hover group"
                    >
                      <DropdownMenuItem
                        onSelect={() => onReopenProject(p.root_path)}
                        className="flex-1 flex flex-col items-start min-w-0 cursor-pointer focus:bg-transparent"
                      >
                        <span className="font-medium text-body truncate w-full">{p.name}</span>
                        <span className="text-caption text-text-muted truncate w-full font-mono">
                          {p.root_path.replace(/^(\\\\\?\\|\/\/\?\/)/, "")}
                        </span>
                      </DropdownMenuItem>
                      {onRemoveProject && (
                        <button
                          type="button"
                          title="Remove from recent workspaces"
                          aria-label={`Remove ${p.name} from recent workspaces`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveProject(p.id);
                          }}
                          className="p-1.5 mr-1 rounded text-text-muted hover:text-status-danger-text hover:bg-surface opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity flex-shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Calm Offline Indicator */}
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-elevated/80 border border-border-subtle text-meta text-text-muted">
          <span className="w-1.5 h-1.5 rounded-full bg-status-success-text" />
          <span>Offline</span>
        </div>

        {/* Scan / Analysis Status */}
        {isScanning ? (
          <div className="flex items-center gap-2 px-2.5 py-1 bg-elevated border border-border-default rounded-md text-caption text-text-primary font-sans animate-in fade-in duration-150">
            <RefreshCw className="w-3 h-3 animate-spin flex-shrink-0 text-status-success-text" />
            <span className="truncate max-w-[180px]">
              {scanProgress?.stage === "parsing"
                ? `Parsing (${scanProgress.files_scanned} files)`
                : scanProgress?.stage === "analyzing"
                ? "Analyzing dependencies"
                : scanProgress?.stage === "scanned"
                ? `Scanned ${scanProgress.files_scanned} files`
                : `Scanning (${scanProgress ? scanProgress.files_scanned : 0})`}
            </span>
            <button
              onClick={onCancelScan}
              title="Cancel scan"
              className="text-text-muted hover:text-status-danger-text p-0.5 rounded-sm transition-colors cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : currentProject ? (
          <Button
            size="sm"
            variant="plain"
            onClick={onTriggerScan}
            title="Re-scan project"
            icon={<RefreshCw className="w-3 h-3 text-text-muted" />}
          >
            Re-scan
          </Button>
        ) : null}
      </div>

      {/* Middle: Command Palette Quick Trigger */}
      <div className="flex-1 max-w-md mx-2 sm:mx-6 min-w-0">
        <button
          onClick={onOpenCommandPalette}
          data-testid="topbar-search-trigger"
          className="w-full h-8 px-3 flex items-center justify-between bg-elevated/70 border border-border-default rounded-md text-body text-text-muted hover:border-border-strong hover:bg-elevated transition-colors duration-150 focus-ring cursor-pointer min-w-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 flex-shrink-0" />
            <span className="text-text-secondary text-body truncate">Search files, commands...</span>
          </div>
          <Kbd className="flex-shrink-0">Ctrl+K</Kbd>
        </button>
      </div>

      {/* Right: Settings & Theme Toggle */}
      <div className="flex items-center gap-1 pr-1 flex-shrink-0">
        {currentProject && onOpenSettings && (
          <button
            onClick={onOpenSettings}
            aria-label="Project settings"
            className="w-8 h-8 flex items-center justify-center rounded-sm hover:bg-hover text-text-muted hover:text-text-primary transition-colors duration-150 focus-ring cursor-pointer"
            title="Project analysis settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="w-8 h-8 flex items-center justify-center rounded-sm hover:bg-hover text-text-muted hover:text-text-primary transition-colors duration-150 focus-ring cursor-pointer"
          title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
        >
          {theme === "dark" ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>
      </div>
    </header>
  );
};
