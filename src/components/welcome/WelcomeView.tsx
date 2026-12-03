import React, { useState, useCallback, useMemo } from "react";
import {
  FolderOpen,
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
      className="flex-1 flex items-center justify-center p-6 md:p-10 overflow-y-auto bg-canvas text-text-primary select-none font-sans"
    >
      <div
        className={`w-full my-auto bg-surface rounded-xl border border-border-subtle shadow-modal overflow-hidden grid ${
          recentProjects.length > 0 ? "max-w-3xl md:grid-cols-[1fr_minmax(0,1fr)]" : "max-w-md"
        }`}
      >
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          data-testid="welcome-dropzone"
          className={`flex flex-col items-center text-center px-8 pt-12 pb-8 transition-colors ${
            isDragOver ? "bg-accent-subtle" : ""
          }`}
        >
          <img src="/app-icon.png" alt="BuildBuddy Logo" className="w-24 h-24 object-contain" />
          <h1 className="mt-5 text-display font-semibold text-text-primary">BuildBuddy</h1>
          <p className="mt-2 text-body text-text-secondary max-w-xs">
            Understand what you've built. Know how it works. Take control of your codebase.
          </p>

          <Button
            variant="primary"
            size="lg"
            onClick={onOpenFolder}
            data-testid="welcome-open-btn"
            icon={<FolderOpen className="w-4 h-4" />}
            className="mt-7 px-4"
          >
            Open Project Folder…
          </Button>
          <p className="mt-3 text-meta text-text-muted">
            {isDragOver ? "Drop the folder to analyze it." : "Or drag a project folder here."}
          </p>

          <p className="mt-auto pt-10 flex items-center gap-1.5 text-meta text-text-muted">
            <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text" />
            Analysis runs locally on this device. Files are only read, never changed.
          </p>
        </div>

        {recentProjects.length > 0 && (
          <div className="flex flex-col min-h-0 bg-canvas border-t md:border-t-0 md:border-l border-border-subtle">
            <div className="flex items-center justify-between gap-3 px-4 pt-5 pb-2">
              <h2 className="text-subheading font-semibold text-text-primary">Recent Projects</h2>
              {recentProjects.length > 2 && (
                <div className="w-40">
                  <SearchInput
                    size="sm"
                    placeholder="Filter projects"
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
                className="mx-3 mb-2 px-3 py-2 rounded-md bg-status-danger-bg text-meta text-status-danger-text"
              >
                {removeError}
              </div>
            )}

            <ul className="flex-1 overflow-y-auto px-2 pb-3 max-h-80 md:max-h-none">
              {filteredProjects.map((project) => (
                <li
                  key={project.id}
                  className="flex items-center rounded-md hover:bg-hover transition-colors group"
                >
                  <button
                    type="button"
                    disabled={removingId !== null}
                    onClick={() => onReopenProject(project.root_path)}
                    className="flex-1 flex items-center gap-3 min-w-0 px-2.5 py-2 text-left focus-ring rounded-md cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    <FolderOpen className="w-5 h-5 shrink-0 text-accent-text" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-medium text-text-primary truncate">{project.name}</span>
                      <span className="block text-meta text-text-muted truncate">
                        {project.root_path.replace(/^(\\\?\|\/\/\?\/)/, "")}
                      </span>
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
                      className={`p-1.5 mr-1.5 rounded-md text-text-muted hover:text-status-danger-text hover:bg-hover focus-visible:opacity-100 transition-opacity flex-shrink-0 cursor-pointer disabled:cursor-wait ${
                        removingId === project.id
                          ? "opacity-100"
                          : "opacity-0 group-hover:opacity-100 disabled:opacity-30"
                      }`}
                    >
                      {removingId === project.id ? (
                        <span className="text-caption">...</span>
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
