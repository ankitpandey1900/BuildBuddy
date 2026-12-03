import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppShell } from "./AppShell";
import { WorkbenchTooltipProvider } from "@/components/ui/Tooltip";
import type { Project, ViewType } from "@/types/ipc";

const mockProject: Project = {
  id: 1,
  name: "BuildBuddy",
  root_path: "D:/repo/buildbuddy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  settings_json: "{}",
};

function renderShell(activeView: ViewType, inspectorOpen = false) {
  return render(
    <WorkbenchTooltipProvider>
      <AppShell
        currentProject={mockProject}
        recentProjects={[mockProject]}
        files={[]}
        selectedFile={null}
        isScanning={false}
        scanProgress={null}
        activeView={activeView}
        theme="dark"
        inspectorOpen={inspectorOpen}
        inspectorWidth={320}
        onSelectView={vi.fn()}
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        onTriggerScan={vi.fn()}
        onCancelScan={vi.fn()}
        onToggleTheme={vi.fn()}
        onToggleInspector={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      >
        <div>workspace-content</div>
      </AppShell>
    </WorkbenchTooltipProvider>
  );
}

describe("AppShell Inspector Scoping", () => {
  it("hides the collapsed Inspector edge strip on overview and security views", () => {
    const { rerender } = renderShell("overview", false);
    expect(screen.queryByTestId("toggle-inspector-open")).not.toBeInTheDocument();

    rerender(
      <WorkbenchTooltipProvider>
        <AppShell
          currentProject={mockProject}
          recentProjects={[mockProject]}
          files={[]}
          selectedFile={null}
          isScanning={false}
          scanProgress={null}
          activeView="security"
          theme="dark"
          inspectorOpen={false}
          inspectorWidth={320}
          onSelectView={vi.fn()}
          onOpenFolder={vi.fn()}
          onReopenProject={vi.fn()}
          onTriggerScan={vi.fn()}
          onCancelScan={vi.fn()}
          onToggleTheme={vi.fn()}
          onToggleInspector={vi.fn()}
          onOpenCommandPalette={vi.fn()}
        >
          <div>workspace-content</div>
        </AppShell>
      </WorkbenchTooltipProvider>
    );
    expect(screen.queryByTestId("toggle-inspector-open")).not.toBeInTheDocument();
  });

  it("shows the collapsed Inspector toggle strip on explorer and opens when inspectorOpen is true", () => {
    renderShell("explorer", false);
    expect(screen.getByTestId("toggle-inspector-open")).toBeInTheDocument();

    renderShell("overview", true);
    expect(screen.getByTestId("toggle-inspector-collapse")).toBeInTheDocument();
  });
});

describe("AppShell zoom", () => {
  it("zooms with Ctrl +/- and resets from the status bar", () => {
    localStorage.removeItem("buildbuddy:zoom");
    renderShell("overview");
    const level = screen.getByTestId("zoom-level");
    expect(level).toHaveTextContent("100%");

    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(level).toHaveTextContent("125%");

    fireEvent.keyDown(window, { key: "-", ctrlKey: true });
    expect(level).toHaveTextContent("110%");

    fireEvent.click(level);
    expect(level).toHaveTextContent("100%");
  });
});
