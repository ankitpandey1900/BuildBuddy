import React, { useState, useCallback, useMemo } from "react";
import {
  FolderOpen,
  Clock,
  X,
  CheckCircle2,
} from "lucide-react";
import type { Project } from "@/types/ipc";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/Input";

export interface WelcomeViewProps {
  onOpenFolder: () => void;
  onReopenProject: (path: string) => void;
  onRemoveProject?: (projectId: number) => void | Promise<void>;
  removeError?: string | null;
  recentProjects: Project[];
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  onOpenFolder,
  onReopenProject,
  onRemoveProject,
  removeError,
  recentProjects = [],
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [removingId, setRemovingId] = useState<number | null>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const item = e.dataTransfer.files[0];
        const filePath = (item as unknown as { path?: string }).path;
        if (filePath) {
          onReopenProject(filePath);
          return;
        }
      }
      onOpenFolder();
    },
    [onOpenFolder, onReopenProject]
  );

  const filteredProjects = useMemo(() => {
    if (!searchQuery.trim()) return recentProjects;
    const q = searchQuery.toLowerCase();
    return recentProjects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.root_path.toLowerCase().includes(q)
    );
  }, [recentProjects, searchQuery]);

  return (
    <div
      data-testid="welcome-screen"
      className="flex-1 flex flex-col items-center justify-center p-6 md:p-10 overflow-y-auto bg-canvas text-text-primary select-none font-sans"
    >
      <div className="w-full max-w-xl flex flex-col space-y-6 my-auto">
        {/* Header Branding */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-24 h-24 flex items-center justify-center flex-shrink-0">
            <img src="/app-icon.png" alt="BuildBuddy Logo" className="w-full h-full object-contain" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
              BuildBuddy
            </h1>
            <p className="text-xs text-text-secondary max-w-md mx-auto leading-relaxed">
              Understand what you've built. Know how it works. Take control of your codebase.
            </p>
          </div>
        </div>

        {/* Dropzone Hero */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          data-testid="welcome-dropzone"
          className={`w-full p-6 rounded-lg border border-dashed transition-colors duration-150 flex flex-col items-center justify-center text-center gap-3 ${
            isDragOver
              ? "border-border-strong bg-hover"
              : "border-border-default bg-surface hover:border-border-strong"
          }`}
        >
          <div className="flex flex-col items-center gap-1">
            <span className="text-sm font-medium text-text-primary">
              {isDragOver ? "Drop directory to analyze" : "Open a repository"}
            </span>
            <span className="text-xs text-text-muted">
              Drag and drop any project folder, or browse your local disk.
            </span>
          </div>

          <div className="flex items-center gap-2 mt-1">
            <Button
              variant="primary"
              size="md"
              onClick={onOpenFolder}
              data-testid="welcome-open-btn"
              icon={<FolderOpen className="w-4 h-4" />}
            >
              Open Project Folder...
            </Button>
          </div>
        </div>

        {/* Recent Workspaces */}
        {recentProjects.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-border-default">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Clock className="w-3.5 h-3.5 text-text-muted" />
                <span>Recent Projects</span>
                <span className="text-[11px] text-text-muted font-mono">({recentProjects.length})</span>
              </div>

              {recentProjects.length > 2 && (
                <div className="w-44">
                  <SearchInput
                    size="sm"
                    placeholder="Filter projects..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onClear={() => setSearchQuery("")}
                  />
                </div>
              )}
            </div>

            {removeError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-md border border-status-danger-border bg-status-danger-bg text-xs text-status-danger-text"
              >
                {removeError}
              </div>
            )}

            <div className="rounded-md border border-border-default bg-surface divide-y divide-border-subtle max-h-56 overflow-y-auto">
              {filteredProjects.map((project) => (
                <div
                  key={project.id}
                  className="flex items-center justify-between px-3 py-2 hover:bg-hover transition-colors group text-left"
                >
                  <button
                    type="button"
                    disabled={removingId !== null}
                    onClick={() => onReopenProject(project.root_path)}
                    className="flex-1 flex flex-col items-start min-w-0 text-left focus:outline-none cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    <span className="text-xs font-medium text-text-primary group-hover:text-text-primary transition-colors truncate w-full">
                      {project.name}
                    </span>
                    <span className="text-[11px] text-text-muted font-mono truncate w-full">
                      {project.root_path.replace(/^(\\\\\?\\|\/\/\?\/)/, "")}
                    </span>
                  </button>

                  {onRemoveProject && (
                    <button
                      type="button"
                      data-testid={`remove-project-${project.id}`}
                      aria-label={`Remove ${project.name} from recent projects`}
                      title="Remove from recent"
                      disabled={removingId !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        setRemovingId(project.id);
                        void Promise.resolve(onRemoveProject(project.id)).finally(() => {
                          setRemovingId((prev) => (prev === project.id ? null : prev));
                        });
                      }}
                      className={`p-1.5 rounded text-text-muted hover:text-status-danger-text focus-visible:opacity-100 transition-opacity ml-2 flex-shrink-0 cursor-pointer disabled:cursor-wait ${
                        removingId === project.id
                          ? "opacity-100"
                          : "opacity-0 group-hover:opacity-100 disabled:opacity-30"
                      }`}
                    >
                      {removingId === project.id ? (
                        <span className="text-[11px] font-mono">...</span>
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Minimal Offline Guarantee Footer */}
        <div className="flex items-center justify-center gap-3 text-[11px] text-text-muted pt-2">
          <div className="flex items-center gap-1 text-status-success-text">
            <CheckCircle2 className="w-3 h-3" />
            <span>Analysis runs locally on this device</span>
          </div>
          <span>•</span>
          <span>Read-only inspection</span>
          <span>•</span>
          <span>Zero telemetry</span>
        </div>
      </div>
    </div>
  );
};
