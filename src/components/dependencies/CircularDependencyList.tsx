import React from "react";
import { CornerDownRight, Repeat } from "lucide-react";
import type { CircularDependencyCycle } from "@/types/ipc";

interface CircularDependencyListProps {
  cycles: CircularDependencyCycle[];
  onSelectFile?: (filePath: string) => void;
}

export const CircularDependencyList: React.FC<CircularDependencyListProps> = ({ cycles, onSelectFile }) => {
  if (cycles.length === 0) {
    return <p className="p-5 text-body text-text-secondary">No circular dependency cycles detected.</p>;
  }

  return (
    <div className="p-4 space-y-3">
      <h2 className="px-1 text-subheading font-semibold text-text-primary">
        {cycles.length} circular import cycle{cycles.length > 1 ? "s" : ""}
      </h2>

      {cycles.map((cycle, idx) => (
        <section key={idx} className="bg-surface rounded-lg border border-border-subtle overflow-hidden">
          <header className="px-3.5 pt-3 pb-1.5 flex items-center justify-between text-meta text-text-muted">
            <span className="inline-flex items-center gap-1.5 text-body font-medium text-text-primary">
              <Repeat className="w-3.5 h-3.5 text-status-warning-text" />
              Cycle {idx + 1}
            </span>
            {cycle.cycle_files.length} files
          </header>
          <ol className="pb-2">
            {cycle.cycle_files.map((file, fileIdx) => (
              <li key={fileIdx}>
                <button
                  type="button"
                  onClick={() => onSelectFile?.(file)}
                  title={file}
                  className="w-full flex items-center gap-1.5 px-3.5 py-1 text-left font-mono text-meta text-text-secondary hover:text-accent-text hover:bg-hover transition-colors focus-ring"
                >
                  {fileIdx > 0 && <CornerDownRight className="w-3 h-3 shrink-0 text-text-faint" />}
                  <span className="truncate">{file}</span>
                </button>
              </li>
            ))}
            <li className="px-3.5 pt-1 text-meta text-text-muted truncate">{`Loops back to ${cycle.cycle_files[0]}`}</li>
          </ol>
        </section>
      ))}
    </div>
  );
};
