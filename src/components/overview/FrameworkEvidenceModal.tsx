import React from "react";
import { FileCode, CheckCircle2, AlertTriangle, HelpCircle } from "lucide-react";
import type { FrameworkDetection } from "@/types/ipc";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";

interface FrameworkEvidenceModalProps {
  framework: FrameworkDetection | null;
  onClose: () => void;
  onNavigateToFileLine?: (filePath: string, line: number) => void;
}

export const FrameworkEvidenceModal: React.FC<FrameworkEvidenceModalProps> = ({
  framework,
  onClose,
  onNavigateToFileLine,
}) => {
  if (!framework) return null;

  const getSignalLabel = (signalType: string) => {
    switch (signalType) {
      case "manifest_dependency":
        return "Manifest";
      case "config_file":
        return "Config";
      case "import_usage":
        return "AST Import";
      case "source_pattern":
        return "Source Pattern";
      default:
        return signalType;
    }
  };

  const getConfidenceIcon = (confidence: string) => {
    switch (confidence.toLowerCase()) {
      case "confirmed":
        return <CheckCircle2 className="w-3.5 h-3.5 text-status-success-text" />;
      case "static":
        return <CheckCircle2 className="w-3.5 h-3.5 text-text-secondary" />;
      case "inferred":
        return <AlertTriangle className="w-3.5 h-3.5 text-status-warning-text" />;
      default:
        return <HelpCircle className="w-3.5 h-3.5 text-text-muted" />;
    }
  };

  return (
    <Dialog open={Boolean(framework)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="px-4 py-3 border-b border-border-default bg-canvas text-left">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="text-subheading font-semibold text-text-primary">
              {framework.name} Evidence
            </DialogTitle>
            {framework.version && (
              <Badge variant="neutral" size="sm" className="font-mono">
                {framework.version}
              </Badge>
            )}
            <Badge
              variant={
                framework.confidence as "static" | "confirmed" | "inferred" | "unknown"
              }
              size="sm"
            >
              {getConfidenceIcon(framework.confidence)}
              <span>{framework.confidence}</span>
            </Badge>
          </div>
          <DialogDescription className="text-body text-text-secondary">
            Detected from {framework.evidence.length} concrete verifiable signal
            {framework.evidence.length === 1 ? "" : "s"} in workspace source code and manifests.
          </DialogDescription>
        </DialogHeader>

        <div className="p-4 overflow-y-auto flex-1 space-y-2">
          {framework.evidence.map((ev, index) => (
            <div
              key={`${ev.file_path}-${ev.start_line}-${index}`}
              className="p-3 bg-subtle/60 border border-border-subtle rounded-md flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Badge variant="neutral" size="sm" className="font-mono shrink-0">
                    {getSignalLabel(ev.signal_type)}
                  </Badge>
                  <span className="text-body font-medium text-text-primary">
                    {ev.description}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onNavigateToFileLine) {
                      onNavigateToFileLine(ev.file_path, ev.start_line);
                      onClose();
                    }
                  }}
                  className="flex items-center gap-1 text-micro font-mono text-text-primary hover:underline shrink-0"
                  title="Jump to source line"
                >
                  <FileCode className="w-3.5 h-3.5 text-text-muted" />
                  <span>
                    {ev.file_path}:{ev.start_line}
                  </span>
                </button>
              </div>

              {ev.snippet && (
                <pre className="mt-1 p-2 bg-canvas border border-border-subtle rounded-sm text-micro font-mono text-text-secondary overflow-x-auto whitespace-pre-wrap">
                  <code>{ev.snippet}</code>
                </pre>
              )}
            </div>
          ))}
        </div>

        <DialogFooter className="px-4 py-2.5 border-t border-border-default bg-canvas">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
