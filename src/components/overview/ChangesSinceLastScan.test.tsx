import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChangesSinceLastScan } from "./ChangesSinceLastScan";
import type { ScanChanges } from "@/types/ipc";

const empty = { count: 0, paths: [] };

const changes: ScanChanges = {
  previous_completed_at: "2026-11-28 10:00:00",
  current_completed_at: "2026-11-29 10:00:00",
  files_added: { count: 1, paths: ["src/new.ts"] },
  files_modified: { count: 1, paths: ["src/a.ts"] },
  files_deleted: { count: 1, paths: ["src/old.ts"] },
  new_findings: [
    { category: "security", title: "Hardcoded key", severity: "high", file_path: "src/a.ts", start_line: 12 },
  ],
  resolved_findings: [
    { category: "circular_dependency", title: "Cycle a-b", severity: "medium", file_path: null, start_line: null },
  ],
  added_packages: [{ name: "zod", from: null, to: "^3" }],
  removed_packages: [],
  changed_packages: [{ name: "react", from: "^18.0.0", to: "^18.3.0" }],
};

describe("ChangesSinceLastScan", () => {
  it("summarises files, findings and packages and opens new findings at their line", () => {
    const open = vi.fn();
    render(<ChangesSinceLastScan initialChanges={changes} onNavigateToFileLine={open} />);

    expect(screen.getByText("1 added · 1 changed · 1 deleted")).toBeInTheDocument();
    expect(screen.getByText("1 new · 1 resolved")).toBeInTheDocument();
    expect(screen.getByText("^18.0.0 → ^18.3.0")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Hardcoded key"));
    expect(open).toHaveBeenCalledWith("src/a.ts", 12);
    // deleted files cannot be opened
    expect(screen.getByText("src/old.ts").tagName).not.toBe("BUTTON");
  });

  it("says so when nothing changed, and renders nothing before a second analysis", () => {
    const { rerender } = render(
      <ChangesSinceLastScan
        initialChanges={{
          ...changes,
          files_added: empty,
          files_modified: empty,
          files_deleted: empty,
          new_findings: [],
          resolved_findings: [],
          added_packages: [],
          changed_packages: [],
        }}
      />,
    );
    expect(screen.getByText("No changes to files, findings or packages.")).toBeInTheDocument();

    rerender(<ChangesSinceLastScan initialChanges={null} />);
    expect(screen.queryByLabelText("Changes since last analysis")).not.toBeInTheDocument();
  });
});
