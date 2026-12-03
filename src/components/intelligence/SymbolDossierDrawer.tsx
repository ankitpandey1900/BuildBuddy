import React from "react";
import { ExternalLink, X } from "lucide-react";
import type { SymbolRecord } from "@/types/ipc";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { MotionDrawer } from "@/components/ui/motion";

export interface SymbolDossierDrawerProps {
  record: SymbolRecord;
  onFilterBySymbol: (symbolName: string) => void;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
  onClose: () => void;
  complexityThreshold?: number;
}

export const SymbolDossierDrawer: React.FC<SymbolDossierDrawerProps> = ({
  record,
  onFilterBySymbol,
  onNavigateToFileLine,
  onClose,
  complexityThreshold = 10,
}) => {
  return (
    <MotionDrawer
      key={record.stable_id}
      direction="bottom"
      className="border-t border-border-default bg-surface flex flex-col max-h-56 overflow-hidden flex-shrink-0"
      data-testid="symbol-detail-drawer"
    >
      {/* Dossier Header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle bg-elevated/40 text-caption font-sans">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-meta font-semibold text-text-muted">
            Symbol Dossier
          </span>
          <span className="text-text-muted">•</span>
          <Badge variant="neutral" size="sm">
            {record.kind}
          </Badge>
          <span
            className="font-mono font-semibold text-text-primary truncate"
            data-testid="dossier-symbol-title"
            title={record.name}
          >
            Symbol: {record.parent_name ? `${record.parent_name}.${record.name}` : record.name}
          </span>
          <Badge variant={record.confidence} size="sm">
            {record.confidence}
          </Badge>
          <span className="text-text-muted text-micro font-mono truncate">
            {record.file_path}:{record.start_line}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigateToFileLine?.(record.file_path, record.start_line)}
            icon={<ExternalLink className="w-3 h-3" />}
            data-testid="dossier-jump-btn"
          >
            Jump to Code
          </Button>
          <button
            onClick={onClose}
            className="p-1 text-text-muted hover:text-text-primary rounded transition-colors"
            title="Close Preview Drawer"
            data-testid="close-detail-drawer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Dossier Grid Body */}
      <div className="p-3 overflow-y-auto grid grid-cols-1 md:grid-cols-3 gap-3 text-caption font-sans">
        {/* Column 1: Signature & Docstring */}
        <div className="flex flex-col gap-1.5 md:col-span-1 min-w-0">
          <span className="text-meta font-semibold text-text-muted">Signature & Purpose</span>
          <div className="bg-canvas border border-border-subtle rounded p-2 text-micro font-mono text-text-primary overflow-x-auto whitespace-pre max-h-16">
            {record.signature || `${record.kind} ${record.name}`}
          </div>
          {record.docstring ? (
            <div className="text-caption text-text-secondary text-xs line-clamp-2" title={record.docstring}>
              {record.docstring}
            </div>
          ) : (
            <span className="text-text-muted italic text-micro">No inline documentation comment.</span>
          )}
        </div>

        {/* Column 2: Complexity & Risk Assessment */}
        <div className="flex flex-col gap-1.5 md:col-span-1">
          <span className="text-meta font-semibold text-text-muted">Complexity & Health</span>
          <div className="bg-canvas border border-border-subtle rounded p-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={`font-mono text-base font-bold ${
                  (record.complexity ?? 0) >= complexityThreshold
                    ? "text-status-danger-text"
                    : (record.complexity ?? 0) >= Math.ceil(complexityThreshold / 2)
                    ? "text-status-warning-text"
                    : "text-status-success-text"
                }`}
              >
                CC {record.complexity ?? "—"}
              </span>
              <span className="text-micro text-text-muted">
                {(record.complexity ?? 0) >= complexityThreshold
                  ? "Many paths through it"
                  : (record.complexity ?? 0) >= Math.ceil(complexityThreshold / 2)
                  ? "Some branching"
                  : "Straightforward"}
                {record.cognitive_complexity != null && ` · readability score ${record.cognitive_complexity}`}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {record.is_exported && (
                <Badge variant="neutral" size="sm">
                  Exported
                </Badge>
              )}
              {record.has_side_effects && (
                <Badge variant="neutral" size="sm">
                  Side Effects
                </Badge>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 text-micro text-text-muted">
            <span>Lines: {record.start_line} – {record.end_line}</span>
            <span>•</span>
            <span>{record.has_error_handling ? "Handled Errors" : "No Error Blocks"}</span>
          </div>
        </div>

        {/* Column 3: Call Graph Fan-in / Fan-out */}
        <div className="flex flex-col gap-1.5 md:col-span-1 min-w-0">
          <span className="text-meta font-semibold text-text-muted">
            Call Graph Relationships
          </span>
          <div className="flex flex-col gap-1 text-xs">
            <div className="flex items-center gap-1.5 overflow-hidden">
              <span className="text-text-muted text-micro w-14 flex-shrink-0">Callers:</span>
              {record.callers && record.callers.length > 0 ? (
                <div className="flex items-center gap-1 overflow-x-auto truncate">
                  {record.callers.slice(0, 3).map((caller) => (
                    <button
                      key={caller}
                      onClick={() => onFilterBySymbol(caller)}
                      className="bg-elevated hover:bg-hover border border-border-subtle rounded px-1.5 py-px text-micro font-mono text-text-primary"
                      title={`Click to filter by ${caller}`}
                    >
                      @{caller}
                    </button>
                  ))}
                  {record.callers.length > 3 && (
                    <span className="text-micro text-text-muted">+{record.callers.length - 3}</span>
                  )}
                </div>
              ) : (
                <span className="text-text-muted italic text-micro">None detected</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-hidden">
              <span className="text-text-muted text-micro w-14 flex-shrink-0">Callees:</span>
              {record.callees && record.callees.length > 0 ? (
                <div className="flex items-center gap-1 overflow-x-auto truncate">
                  {record.callees.slice(0, 3).map((callee) => (
                    <button
                      key={callee}
                      onClick={() => onFilterBySymbol(callee)}
                      className="bg-elevated hover:bg-hover border border-border-subtle rounded px-1.5 py-px text-micro font-mono text-text-primary"
                      title={`Click to filter by ${callee}`}
                    >
                      @{callee}
                    </button>
                  ))}
                  {record.callees.length > 3 && (
                    <span className="text-micro text-text-muted">+{record.callees.length - 3}</span>
                  )}
                </div>
              ) : (
                <span className="text-text-muted italic text-micro">None detected</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </MotionDrawer>
  );
};
