import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ArchitectureView } from "./ArchitectureView";
import type { MermaidDiagram } from "@/types/diagram";
import * as tauriLib from "@/lib/tauri";

const mockArchDiagram: MermaidDiagram = {
  diagram_type: "architecture_overview",
  title: "Architecture Overview",
  direction: "TD",
  code: `flowchart TD
  n_index["index.ts"] -->|"import [static]"| n_ui["Button.tsx"]
  n_index -.->|"calls [inferred]"| n_api["fetchApi"]`,
  nodes: [
    {
      id: "file:src/index.ts",
      mermaid_id: "n_index",
      label: "index.ts",
      kind: "file",
      group: "core",
      source_ref: {
        file_path: "src/index.ts",
        start_line: 1,
        end_line: 25,
      },
    },
    {
      id: "file:src/ui/Button.tsx",
      mermaid_id: "n_ui",
      label: "Button.tsx",
      kind: "component",
      group: "ui",
      source_ref: {
        file_path: "src/ui/Button.tsx",
        start_line: 5,
        end_line: 40,
      },
    },
    {
      id: "external:fetchApi",
      mermaid_id: "n_api",
      label: "fetchApi",
      kind: "external",
    },
  ],
  edges: [
    {
      id: "edge:1",
      from: "file:src/index.ts",
      to: "file:src/ui/Button.tsx",
      relationship: "import",
      confidence: "static",
      evidence_id: 101,
      evidence_key: "src/index.ts:1-1:import_stmt",
      label: "import Button",
    },
    {
      id: "edge:2",
      from: "file:src/index.ts",
      to: "external:fetchApi",
      relationship: "calls",
      confidence: "inferred",
      evidence_id: 102,
      evidence_key: "src/index.ts:12-12:call_site",
    },
  ],
  dropped_edges: [
    {
      from: "file:src/index.ts",
      to: "file:src/unknown.ts",
      relationship: "import",
      reason: "missing valid source_evidence",
    },
  ],
};

describe("ArchitectureView Mermaid Workbench", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(tauriLib, "getApiEndpoints").mockResolvedValue([]);
    vi.spyOn(tauriLib, "getDatabaseTables").mockResolvedValue([]);
    vi.spyOn(tauriLib, "getPackageInventory").mockResolvedValue([]);
    vi.spyOn(tauriLib, "getDiagram").mockResolvedValue(mockArchDiagram);
  });

  it("renders system_flow by default with Layered Tiers, System Context, and Operational Flow", async () => {
    render(<ArchitectureView projectId={1} theme="dark" />);

    expect(screen.getByTestId("architecture-screen")).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.getByText("Layered Tiers")).toBeInTheDocument();
        expect(screen.getByText("System Context")).toBeInTheDocument();
        expect(screen.getByText("Operational Flow")).toBeInTheDocument();
      },
      { timeout: 25000 }
    );

    fireEvent.click(screen.getByText("Operational Flow"));
    await waitFor(() => {
      expect(screen.getByText("Operational Request Flow")).toBeInTheDocument();
    });
  }, 30000);

  it("switches to backed Mermaid diagram types and toggles TD / LR direction", async () => {
    const getDiagramSpy = vi.spyOn(tauriLib, "getDiagram");
    render(<ArchitectureView projectId={1} theme="dark" defaultDiagramType="architecture_overview" />);

    await waitFor(() => {
      expect(getDiagramSpy).toHaveBeenCalledWith("architecture_overview", 1, "TD");
      expect(screen.getByText("1 dropped")).toBeInTheDocument();
    });

    const select = screen.getByLabelText("Diagram Type");
    fireEvent.change(select, { target: { value: "class_diagram" } });
    await waitFor(() => {
      expect(getDiagramSpy).toHaveBeenCalledWith("class_diagram", 1, "TD");
    });

    fireEvent.click(screen.getByRole("button", { name: "LR" }));
    await waitFor(() => {
      expect(getDiagramSpy).toHaveBeenCalledWith("class_diagram", 1, "LR");
    });
  });

  it("filters provenance elements by confidence and selects node/edge for Inspector", async () => {
    const onSelect = vi.fn();
    const onNavigate = vi.fn();

    render(
      <ArchitectureView
        projectId={1}
        defaultDiagramType="architecture_overview"
        onSelectDiagramElement={onSelect}
        onNavigateToSource={onNavigate}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("mermaid-viewer")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText("Toggle provenance panel"));
    expect(screen.getByTestId("diagram-provenance-panel")).toBeInTheDocument();

    // Select node
    fireEvent.click(screen.getByRole("button", { name: "index.ts" }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "node",
        node: expect.objectContaining({ id: "file:src/index.ts" }),
      })
    );
    expect(screen.getByTestId("selected-diagram-bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open selected node source" }));
    expect(onNavigate).toHaveBeenCalledWith("src/index.ts", 1);
    fireEvent.click(screen.getByRole("button", { name: "Clear diagram selection" }));
    expect(screen.queryByTestId("selected-diagram-bar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "index.ts" }));

    // Jump to source
    const sourceButtons = screen.getAllByRole("button", { name: "Open node source location" });
    fireEvent.click(sourceButtons[0]);
    expect(onNavigate).toHaveBeenCalledWith("src/index.ts", 1);

    // Toggle filter panel and exclude inferred edges
    fireEvent.click(screen.getByLabelText("Toggle diagram filters"));
    const inferredCheckbox = screen.getByLabelText("inferred");
    fireEvent.click(inferredCheckbox);

    expect(screen.getByText("Edges (1)")).toBeInTheDocument();
  });
});
