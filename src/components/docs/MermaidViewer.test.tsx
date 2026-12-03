import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MermaidViewer } from "./MermaidViewer";

describe("MermaidViewer Component (Official Mermaid)", () => {
  const sampleFlowchart = `flowchart TD
    subgraph Layer1["1. Presentation Layer"]
      User["Client Browser"]
    end
    subgraph Layer2["2. Application Engine"]
      Shell["Interactive Shell"] -->|"REST"| Handlers["API Handlers"]
    end
    User -->|"HTTPS"| Shell`;

  it("renders flowchart SVG via official mermaid library", async () => {
    render(<MermaidViewer code={sampleFlowchart} title="Test Layered Diagram" />);

    expect(screen.getByText("Test Layered Diagram")).toBeInTheDocument();

    await waitFor(
      () => {
        const errEl = screen.queryByTestId("mermaid-render-error");
        if (errEl) {
          throw new Error(`Mermaid failed to render in jsdom: ${errEl.textContent}`);
        }
        const host = screen.getByTestId("mermaid-svg-host");
        const svg = host.querySelector('svg[data-mermaid-svg="true"]');
        expect(svg).not.toBeNull();
        expect(host.textContent).toContain("Client Browser");
        expect(host.textContent).toContain("API Handlers");
      },
      { timeout: 25000 }
    );
  }, 30000);

  it("renders classDiagram and erDiagram syntaxes via official mermaid library", async () => {
    const classCode = `classDiagram
      direction LR
      class Server {
        -port: number
        +start()
      }
      BaseServer <|-- Server`;

    const { rerender } = render(<MermaidViewer code={classCode} title="UML Classes" />);

    await waitFor(
      () => {
        const errEl = screen.queryByTestId("mermaid-render-error");
        if (errEl) {
          throw new Error(`Mermaid classDiagram failed: ${errEl.textContent}`);
        }
        const host = screen.getByTestId("mermaid-svg-host");
        expect(host.querySelector('svg[data-mermaid-svg="true"]')).not.toBeNull();
        expect(host.textContent).toContain("Server");
      },
      { timeout: 15000 }
    );

    const erCode = `erDiagram
      table_users["users"] {
        INT id PK
      }
      table_orders["orders"] {
        INTEGER user_id FK
      }
      table_orders }o--|| table_users : "FK (user_id)"`;

    rerender(<MermaidViewer code={erCode} title="Database ER" />);

    await waitFor(
      () => {
        const errEl = screen.queryByTestId("mermaid-render-error");
        if (errEl) {
          throw new Error(`Mermaid ER failed to render: ${errEl.textContent}`);
        }
        const host = screen.getByTestId("mermaid-svg-host");
        expect(host.querySelector('svg[data-mermaid-svg="true"]')).not.toBeNull();
        expect(host.textContent).toContain("users");
        expect(host.textContent).toContain("orders");
      },
      { timeout: 15000 }
    );
  }, 35000);

  it("toggles between Diagram and Source view, copies syntax, and updates zoom controls", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    const code = "flowchart TD\nA[Start] --> B[End]";
    render(<MermaidViewer code={code} title="Interactive Diagram" />);

    fireEvent.click(screen.getByTitle("Copy Mermaid Syntax"));
    expect(writeTextMock).toHaveBeenCalledWith(code);

    fireEvent.click(screen.getByTitle("Mermaid Source"));
    expect(screen.getByTestId("mermaid-source-code")).toHaveTextContent("A[Start] --> B[End]");

    fireEvent.click(screen.getByTitle("Rendered Diagram"));

    const zoomInBtn = screen.getByTitle("Zoom In");
    const zoomOutBtn = screen.getByTitle("Zoom Out");
    const resetBtn = screen.getByTitle("Reset Zoom & Pan");

    expect(screen.getByText("100%")).toBeInTheDocument();
    fireEvent.click(zoomInBtn);
    expect(screen.getByText("125%")).toBeInTheDocument();
    fireEvent.click(zoomOutBtn);
    expect(screen.getByText("100%")).toBeInTheDocument();

    const zoomSlider = screen.getByLabelText("Zoom Level");
    fireEvent.change(zoomSlider, { target: { value: "8" } });
    expect(screen.getByText("800%")).toBeInTheDocument();

    fireEvent.click(resetBtn);
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("supports trackpad pinch-to-zoom and wheel zoom without stealing inline scroll when disabled", () => {
    const code = "flowchart TD\nA[Start] --> B[End]";
    const { rerender } = render(<MermaidViewer code={code} title="Wheel Test" />);

    const viewport = screen.getByTestId("mermaid-viewport");

    // Inline docs mode (enableWheelZoom=false): bare wheel does not zoom or preventDefault
    const bareWheel = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    act(() => {
      viewport.dispatchEvent(bareWheel);
    });
    expect(bareWheel.defaultPrevented).toBe(false);
    expect(screen.getByText("100%")).toBeInTheDocument();

    // Trackpad pinch (ctrlKey=true) zooms cleanly and prevents browser zoom
    const pinchIn = new WheelEvent("wheel", {
      deltaY: -20,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      viewport.dispatchEvent(pinchIn);
    });
    expect(pinchIn.defaultPrevented).toBe(true);
    expect(screen.getByText("127%")).toBeInTheDocument();

    // Workbench mode (enableWheelZoom=true): two-finger vertical wheel zooms directly
    rerender(<MermaidViewer code={code} title="Wheel Test" enableWheelZoom />);
    const resetBtn = screen.getByTitle("Reset Zoom & Pan");
    fireEvent.click(resetBtn);
    expect(screen.getByText("100%")).toBeInTheDocument();

    const scrollZoomIn = new WheelEvent("wheel", {
      deltaY: -80,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      viewport.dispatchEvent(scrollZoomIn);
    });
    expect(scrollZoomIn.defaultPrevented).toBe(true);
    expect(screen.getByText("127%")).toBeInTheDocument();
  });

  it("renders studio HUD telemetry without extra card header chrome and supports high-contrast light mode", async () => {
    render(
      <MermaidViewer
        code={"flowchart TD\nA[\"Alpha\"] --> B[\"Beta\"]"}
        title="Studio Diagram"
        theme="light"
        chrome="studio"
        telemetryText="12 nodes · 18 edges"
      />
    );

    expect(screen.getByText("Studio Diagram")).toBeInTheDocument();
    expect(screen.getByText("12 nodes · 18 edges")).toBeInTheDocument();
    expect(screen.getByLabelText("Zoom Level")).toHaveAttribute("max", "8");

    await waitFor(
      () => {
        const host = screen.getByTestId("mermaid-svg-host");
        const svg = host.querySelector('svg[data-mermaid-svg="true"]');
        expect(svg).not.toBeNull();
        expect(svg?.innerHTML).toContain("#0F172A");
        expect(svg?.innerHTML).toContain("#1E293B");
      },
      { timeout: 15000 }
    );
  });

  it("shows Simplified badge when Mermaid code contains a simplification comment", () => {
    render(
      <MermaidViewer
        code={"flowchart TD\n    %% Simplified: showing 80 of 200 nodes and 120 of 400 edges\n    A[\"Hub\"] --> B[\"Target\"]"}
        title="Large Repo"
      />
    );

    const badge = screen.getByText("Simplified");
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveAttribute(
      "title",
      "Simplified: showing 80 of 200 nodes and 120 of 400 edges"
    );
  });

  it("shows readable error fallback on invalid Mermaid syntax", async () => {
    render(<MermaidViewer code={"not valid %%% mermaid ??? syntax"} title="Broken" />);

    await waitFor(
      () => {
        expect(screen.getByText("This diagram could not be drawn")).toBeInTheDocument();
      },
      { timeout: 15000 }
    );
  }, 20000);
});
