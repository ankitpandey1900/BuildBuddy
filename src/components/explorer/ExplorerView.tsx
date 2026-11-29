import React from "react";
import { FileTree } from "./FileTree";
import { SourceViewer } from "@/components/viewer/SourceViewer";
import type { FileContentDto, FileRecord } from "@/types/ipc";

interface ExplorerViewProps {
  files: FileRecord[];
  selectedFile: FileRecord | null;
  fileContent: FileContentDto | null;
  isLoadingContent: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  languageFilter: string;
  onLanguageFilterChange: (lang: string) => void;
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
  onSelectFile: (file: FileRecord) => void;
  onOpenFolder: () => void;
  theme: "dark" | "light";
  targetLine?: number | null;
}

export const ExplorerView: React.FC<ExplorerViewProps> = ({
  files,
  selectedFile,
  fileContent,
  isLoadingContent,
  searchQuery,
  onSearchChange,
  languageFilter,
  onLanguageFilterChange,
  statusFilter = "all",
  onStatusFilterChange,
  onSelectFile,
  onOpenFolder,
  theme,
  targetLine,
}) => {
  const handleSelectByPath = (filePath: string) => {
    const normalized = filePath.replace(/\\/g, "/");
    const target = files.find((f) => f.relative_path.replace(/\\/g, "/") === normalized);
    if (target) {
      onSelectFile(target);
    }
  };

  return (
    <div className="flex-1 flex h-full overflow-hidden">
      <div className="flex flex-col h-full shrink-0">
        {statusFilter && statusFilter !== "all" && (
          <div className="px-2.5 py-1.5 border-b border-r border-border-default bg-surface flex items-center justify-between gap-2 text-caption font-sans">
            <span className="text-text-secondary truncate">
              Status: <span className="font-mono text-text-primary">{statusFilter}</span>
            </span>
            {onStatusFilterChange && (
              <button
                type="button"
                onClick={() => onStatusFilterChange("all")}
                className="text-micro text-text-muted hover:text-text-primary underline shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 flex">
          <FileTree
            files={files}
            selectedFile={selectedFile}
            searchQuery={searchQuery}
            onSearchChange={onSearchChange}
            languageFilter={languageFilter}
            onLanguageFilterChange={onLanguageFilterChange}
            statusFilter={statusFilter}
            onStatusFilterChange={onStatusFilterChange}
            onSelectFile={onSelectFile}
            onOpenFolder={onOpenFolder}
          />
        </div>
      </div>

      <SourceViewer
        selectedFile={selectedFile}
        fileContent={fileContent}
        isLoading={isLoadingContent}
        theme={theme}
        targetLine={targetLine}
        onSelectFileByPath={handleSelectByPath}
      />
    </div>
  );
};

