import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CodeIntelligenceView } from "./CodeIntelligenceView";
import type { SymbolRecord } from "@/types/ipc";

const mockSymbols: SymbolRecord[] = [
  {
    id: 1,
    project_id: 1,
    file_id: 10,
    file_path: "src/core/parser.ts",
    stable_id: "sym_ts_1",
    name: "parseFile",
    qualified_name: "src/core/parser.parseFile",
    kind: "function",
    parent_name: null,
    signature: "export function parseFile(path: string): Promise<ParseResult>",
    return_type: "Promise<ParseResult>",
    visibility: "public",
    is_exported: true,
    is_async: true,
    docstring: "Parses source file and extracts symbols.",
    start_line: 45,
    end_line: 90,
    start_column: 1,
    end_column: 62,
    confidence: "confirmed",
    complexity: 6,
    has_error_handling: true,
    has_side_effects: true,
    callers: ["main", "startScan"],
    callees: ["readFile", "tokenize"],
  },
  {
    id: 2,
    project_id: 1,
    file_id: 11,
    file_path: "src/core/model.py",
    stable_id: "sym_py_2",
    name: "AstNode",
    qualified_name: "src.core.model.AstNode",
    kind: "class",
    parent_name: null,
    signature: "class AstNode(BaseNode):",
    return_type: null,
    visibility: "public",
    is_exported: false,
    is_async: false,
    docstring: "Represents an abstract syntax tree node.",
    start_line: 12,
    end_line: 60,
    start_column: 1,
    end_column: 25,
    confidence: "confirmed",
    complexity: 1,
    has_error_handling: false,
    has_side_effects: false,
    callers: [],
    callees: [],
  },
  {
    id: 3,
    project_id: 1,
    file_id: 12,
    file_path: "src/utils/helpers.ts",
    stable_id: "sym_ts_3",
    name: "calculateComplexity",
    qualified_name: "src/utils/helpers.calculateComplexity",
    kind: "function",
    parent_name: null,
    signature: "function calculateComplexity(branches: number, loops: number): number",
    return_type: "number",
    visibility: null,
    is_exported: false,
    is_async: false,
    docstring: "Computes cyclomatic complexity via McCabe formula.",
    start_line: 10,
    end_line: 25,
    start_column: 1,
    end_column: 60,
    confidence: "confirmed",
    complexity: 2,
    has_error_handling: false,
    has_side_effects: false,
    callers: ["parseFile"],
    callees: [],
  },
  {
    id: 4,
    project_id: 1,
    file_id: 13,
    file_path: "src/net/client.py",
    stable_id: "sym_py_4",
    name: "fetchRemoteData",
    qualified_name: "src.net.client.fetchRemoteData",
    kind: "function",
    parent_name: null,
    signature: "def fetchRemoteData(url: str) -> dict:",
    return_type: "dict",
    visibility: "public",
    is_exported: true,
    is_async: false,
    docstring: null,
    start_line: 15,
    end_line: 40,
    start_column: 1,
    end_column: 38,
    confidence: "confirmed",
    complexity: 12,
    has_error_handling: true,
    has_side_effects: true,
    callers: ["syncRunner"],
    callees: ["requests.get"],
  },
];

describe("CodeIntelligenceView Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const openFilters = () => fireEvent.click(screen.getByRole("button", { name: "Filter" }));

  it("renders table headers, row data, and result count", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    // Assert headers
    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Kind")).toBeInTheDocument();
    expect(screen.getByText("File")).toBeInTheDocument();
    expect(screen.getByText("Line")).toBeInTheDocument();
    expect(screen.getByText("Complexity")).toBeInTheDocument();
    expect(screen.getByText("Callers")).toBeInTheDocument();
    expect(screen.getByText("Callees")).toBeInTheDocument();
    expect(screen.getByText("Flags")).toBeInTheDocument();

    // Assert rows
    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("AstNode")).toBeInTheDocument();
    expect(screen.getByText("calculateComplexity")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();

    // Assert result count
    expect(screen.getByTestId("result-count")).toHaveTextContent("4 symbols");
  });

  it("filters symbols by language dropdown", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    openFilters();

    const langSelect = screen.getByTestId("filter-language");

    // Filter to Python
    fireEvent.change(langSelect, { target: { value: "python" } });

    expect(screen.getByText("AstNode")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
    expect(screen.queryByText("calculateComplexity")).not.toBeInTheDocument();
    expect(screen.getByTestId("result-count")).toHaveTextContent("2 symbols");

    // Filter to TypeScript
    fireEvent.change(langSelect, { target: { value: "typescript" } });
    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("calculateComplexity")).toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
    expect(screen.queryByText("fetchRemoteData")).not.toBeInTheDocument();
  });

  it("filters symbols by kind dropdown", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    openFilters();

    const kindSelect = screen.getByTestId("filter-kind");

    // Filter to Class
    fireEvent.change(kindSelect, { target: { value: "class" } });
    expect(screen.getByText("AstNode")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
    expect(screen.getByTestId("result-count")).toHaveTextContent("1 symbol");
  });

  it("filters symbols by path prefix", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    openFilters();

    const pathInput = screen.getByTestId("filter-path-prefix");

    fireEvent.change(pathInput, { target: { value: "src/utils" } });
    expect(screen.getByText("calculateComplexity")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
  });

  it("filters symbols by min complexity", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    openFilters();

    const complexitySelect = screen.getByTestId("filter-min-complexity");

    // Min CC >= 5 (should keep parseFile: 6, fetchRemoteData: 12)
    fireEvent.change(complexitySelect, { target: { value: "5" } });
    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
    expect(screen.queryByText("calculateComplexity")).not.toBeInTheDocument();

    // Min CC >= 10 (only fetchRemoteData: 12)
    fireEvent.change(complexitySelect, { target: { value: "10" } });
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
  });

  it("filters symbols by flags (exported, error handling, side effects)", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    openFilters();

    const exportedCheckbox = screen.getByTestId("filter-exported");
    const errorCheckbox = screen.getByTestId("filter-error-handling");
    const sideEffectsCheckbox = screen.getByTestId("filter-side-effects");

    // Only exported
    fireEvent.click(exportedCheckbox);
    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
    expect(screen.queryByText("calculateComplexity")).not.toBeInTheDocument();

    // Uncheck exported
    fireEvent.click(exportedCheckbox);

    // Only error handling
    fireEvent.click(errorCheckbox);
    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();

    // Side effects checkbox
    fireEvent.click(sideEffectsCheckbox);
    expect(screen.getByText("parseFile")).toBeInTheDocument();
  });

  it("filters symbols by text search query", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    const searchInput = screen.getByTestId("symbol-search-input");
    fireEvent.change(searchInput, { target: { value: "mccabe" } }); // in calculateComplexity docstring

    expect(screen.getByText("calculateComplexity")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
  });

  it("renders empty state when no symbols match filters", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    const searchInput = screen.getByTestId("symbol-search-input");
    fireEvent.change(searchInput, { target: { value: "nonexistent_query_xyz" } });

    expect(screen.getByTestId("empty-state")).toBeInTheDocument();
    expect(screen.getByText("No symbols match the current filters")).toBeInTheDocument();
  });

  it("handles keyboard navigation: Up/Down arrow moves selection, Enter opens file in Explorer", () => {
    const onSelectSymbol = vi.fn();
    const onNavigateToFileLine = vi.fn();

    render(
      <CodeIntelligenceView
        initialSymbols={mockSymbols}
        onSelectSymbol={onSelectSymbol}
        onNavigateToFileLine={onNavigateToFileLine}
      />
    );

    const root = screen.getByTestId("code-intelligence-view");

    // Table is sorted alphabetically by name:
    // [0] AstNode (mockSymbols[1])
    // [1] calculateComplexity (mockSymbols[2])
    // [2] fetchRemoteData (mockSymbols[3])
    // [3] parseFile (mockSymbols[0])

    // Press Down arrow -> moves to index 1 (calculateComplexity)
    fireEvent.keyDown(root, { key: "ArrowDown" });
    expect(onSelectSymbol).toHaveBeenCalledWith(mockSymbols[2]);

    // Press Enter -> opens Explorer at calculateComplexity's file and start_line
    fireEvent.keyDown(root, { key: "Enter" });
    expect(onNavigateToFileLine).toHaveBeenCalledWith(
      mockSymbols[2].file_path,
      mockSymbols[2].start_line
    );

    // Press Up arrow -> moves back to index 0 (AstNode)
    fireEvent.keyDown(root, { key: "ArrowUp" });
    expect(onSelectSymbol).toHaveBeenCalledWith(mockSymbols[1]);
  });

  it("focuses search input when '/' key is pressed", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    const searchInput = screen.getByTestId("symbol-search-input");
    const focusSpy = vi.spyOn(searchInput, "focus");

    fireEvent.keyDown(window, { key: "/" });
    expect(focusSpy).toHaveBeenCalled();
  });

  it("renders 20,000 synthetic rows and keeps DOM row count small via virtualizer", () => {
    // Generate 20,000 synthetic symbols
    const count = 20000;
    const syntheticSymbols: SymbolRecord[] = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      project_id: 1,
      file_id: (i % 100) + 1,
      file_path: `src/synthetic/module_${i % 50}.ts`,
      stable_id: `sym_synth_${i}`,
      name: `fn_synthetic_${i}`,
      qualified_name: `src.synthetic.fn_synthetic_${i}`,
      kind: "function",
      parent_name: null,
      signature: `function fn_synthetic_${i}(): void`,
      return_type: "void",
      visibility: "public",
      is_exported: i % 2 === 0,
      is_async: i % 3 === 0,
      docstring: null,
      start_line: (i * 10) + 1,
      end_line: (i * 10) + 8,
      start_column: 1,
      end_column: 30,
      confidence: "confirmed",
      complexity: (i % 15) + 1,
      has_error_handling: i % 4 === 0,
      has_side_effects: i % 5 === 0,
      callers: [`caller_${i}`],
      callees: [`callee_${i}`],
    }));

    const { container } = render(
      <CodeIntelligenceView initialSymbols={syntheticSymbols} />
    );

    // Verify result count reports all 20,000 symbols
    expect(screen.getByTestId("result-count")).toHaveTextContent("20,000 symbols");

    // Verify DOM row count in tbody
    const renderedRows = container.querySelectorAll("tbody tr");

    // The virtualizer MUST keep the DOM row count small (not 20,000)
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(100);
  });

  it("keeps filters in a toolbar popover and selects a row with a soft pill", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    expect(screen.getByRole("button", { name: "Filter" })).toBeInTheDocument();
    openFilters();
    expect(screen.getByTestId("filter-language")).toBeInTheDocument();

    fireEvent.click(screen.getByText("parseFile"));
    const row = screen.getByText("parseFile").closest("tr");
    expect(row?.className).toContain("bg-accent-subtle");
    expect(row?.className).not.toContain("border-accent");
  });

  it("renders top Architectural Intelligence KPI cards with accurate metrics", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    // 4 KPI cards: Inventory, Hotspots, Hubs, Exports
    expect(screen.getByTestId("kpi-card-total")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-hotspots")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-hubs")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-exports")).toBeInTheDocument();

    // In mockSymbols: 4 total, 3 functions (parseFile, calculateComplexity, fetchRemoteData), 1 class (AstNode)
    expect(screen.getByTestId("kpi-card-total")).toHaveTextContent("4");
    expect(screen.getByTestId("kpi-card-total")).toHaveTextContent("3 functions • 1 class • 0 types");

    // Hotspots with complexity >= 10: fetchRemoteData (12)
    expect(screen.getByTestId("kpi-card-hotspots")).toHaveTextContent("1");

    // Exports: parseFile (true), fetchRemoteData (true) -> 2
    expect(screen.getByTestId("kpi-card-exports")).toHaveTextContent("2");
  });

  it("filters immediately via instant perspective pills (Hotspots, Functions, Classes)", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    // Click Hotspots (CC ≥ 10) pill
    const hotspotsBtn = screen.getByRole("button", { name: /Hotspots/i });
    fireEvent.click(hotspotsBtn);

    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("parseFile")).not.toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
    expect(screen.queryByText("calculateComplexity")).not.toBeInTheDocument();
    expect(screen.getByTestId("result-count")).toHaveTextContent("1 symbol");

    // Click Functions pill
    const functionsBtn = screen.getByRole("button", { name: /^Functions/i });
    fireEvent.click(functionsBtn);

    expect(screen.getByText("parseFile")).toBeInTheDocument();
    expect(screen.getByText("calculateComplexity")).toBeInTheDocument();
    expect(screen.getByText("fetchRemoteData")).toBeInTheDocument();
    expect(screen.queryByText("AstNode")).not.toBeInTheDocument();
    expect(screen.getByTestId("result-count")).toHaveTextContent("3 symbols");

    // Click All pill to reset
    const allBtn = screen.getByRole("button", { name: "All" });
    fireEvent.click(allBtn);
    expect(screen.getByTestId("result-count")).toHaveTextContent("4 symbols");
  });

  it("renders the Selected Symbol Dossier with signature, complexity, and jump-to-code", () => {
    const onNavigateToFileLine = vi.fn();
    render(
      <CodeIntelligenceView
        initialSymbols={mockSymbols}
        onNavigateToFileLine={onNavigateToFileLine}
      />
    );

    // Click parseFile row
    fireEvent.click(screen.getByText("parseFile"));

    // Symbol dossier should be visible
    expect(screen.getByTestId("symbol-detail-drawer")).toBeInTheDocument();
    expect(screen.getByText("Symbol Dossier")).toBeInTheDocument();
    expect(screen.getByText("CC 6")).toBeInTheDocument();
    expect(screen.getByText(/Parses source file and extracts symbols/i)).toBeInTheDocument();

    // Callers rendered
    expect(screen.getByText("@main")).toBeInTheDocument();
    expect(screen.getByText("@startScan")).toBeInTheDocument();

    // Jump to Code button
    const jumpBtn = screen.getByTestId("dossier-jump-btn");
    fireEvent.click(jumpBtn);
    expect(onNavigateToFileLine).toHaveBeenCalledWith("src/core/parser.ts", 45);

    // Close preview drawer
    const closeBtn = screen.getByTestId("close-detail-drawer");
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId("symbol-detail-drawer")).not.toBeInTheDocument();
  });

  it("aligns header and virtualized body columns on a shared grid and keeps flags single-line", () => {
    render(<CodeIntelligenceView initialSymbols={mockSymbols} />);

    const table = screen.getByTestId("symbols-table-container").querySelector("table");
    expect(table).toBeTruthy();

    const headerRow = table?.querySelector("thead tr") as HTMLElement | null;
    const firstBodyRow = screen.getByTestId("symbol-row-0") as HTMLElement;

    expect(headerRow).toBeTruthy();
    expect(headerRow?.style.display).toBe("grid");
    expect(firstBodyRow.style.display).toBe("grid");
    expect(headerRow?.style.gridTemplateColumns).toBeTruthy();
    expect(firstBodyRow.style.gridTemplateColumns).toBe(headerRow?.style.gridTemplateColumns);

    // Flags cell keeps multiple badges on one horizontal row without wrapping
    const flagsCell = firstBodyRow.querySelectorAll("td")[7];
    expect(flagsCell?.innerHTML).toContain("truncate");

    // Numeric headers & body cells align consistently on the right
    const lineHeader = table?.querySelectorAll("thead th")[3];
    const lineCell = firstBodyRow.querySelectorAll("td")[3];
    expect(lineHeader?.className).toContain("justify-end");
    expect(lineCell?.className).toContain("justify-end");
  });

  it("counts complex functions against the project threshold, not a fixed 10", () => {
    const { unmount } = render(<CodeIntelligenceView initialSymbols={mockSymbols} complexityThreshold={5} />);
    // parseFile (6) and fetchRemoteData (12) meet a threshold of 5.
    expect(screen.getByTestId("kpi-card-hotspots")).toHaveTextContent(/^Complex functions2Cyclomatic/);
    expect(screen.getByTestId("kpi-card-hotspots")).toHaveTextContent("Cyclomatic complexity of 5 or more");
    unmount();

    render(<CodeIntelligenceView initialSymbols={mockSymbols} complexityThreshold={15} />);
    expect(screen.getByTestId("kpi-card-hotspots")).toHaveTextContent(/^Complex functions0Cyclomatic/);
    // No symbol in the fixture has 3 or more callers.
    expect(screen.getByTestId("kpi-card-hubs")).toHaveTextContent(/^Call hubs0Called/);
  });
});
