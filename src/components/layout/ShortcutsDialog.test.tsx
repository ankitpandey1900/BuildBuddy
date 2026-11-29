import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { AppShell } from "./AppShell";

function renderShell() {
  const noop = vi.fn();
  return render(
    <AppShell
      currentProject={null}
      recentProjects={[]}
      files={[]}
      selectedFile={null}
      isScanning={false}
      scanProgress={null}
      activeView="overview"
      theme="dark"
      inspectorOpen={false}
      inspectorWidth={300}
      onSelectView={noop}
      onOpenFolder={noop}
      onReopenProject={noop}
      onTriggerScan={noop}
      onCancelScan={noop}
      onToggleTheme={noop}
      onToggleInspector={noop}
      onOpenCommandPalette={noop}
    >
      <input aria-label="search box" />
    </AppShell>,
  );
}

describe("keyboard shortcut help", () => {
  it("opens on ? and lists the screen shortcuts", () => {
    renderShell();
    fireEvent.keyDown(window, { key: "?" });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Keyboard shortcuts")).toBeInTheDocument();
    expect(within(dialog).getByText("Security")).toBeInTheDocument();
  });

  it("ignores ? typed into a text field", () => {
    renderShell();
    fireEvent.keyDown(screen.getByLabelText("search box"), { key: "?" });
    expect(screen.queryByText("Keyboard shortcuts")).not.toBeInTheDocument();
  });
});
