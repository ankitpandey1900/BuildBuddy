import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FindingsView } from "./FindingsView";

describe("FindingsView", () => {
  it("shows finding confidence and source provenance", () => {
    const { container } = render(
      <FindingsView
        projectId={1}
        initialFindings={[
          {
            id: 1,
            category: "complexity",
            title: "High complexity: calculate",
            description: "calculate has cyclomatic complexity 12.",
            severity: "medium",
            confidence: "static",
            file_path: "src/calc.ts",
            start_line: 12,
            end_line: 24,
            source_evidence_id: 8,
            metadata_json: "{}",
          },
        ]}
      />,
    );
    expect(screen.getByText("High complexity: calculate")).toBeInTheDocument();
    expect(screen.getByText("static")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/calc.ts:12" })).toBeInTheDocument();
    const article = container.querySelector("article");
    expect(article?.className).not.toContain("border-l-4");
    expect(screen.getByText("Import cycles")).toBeInTheDocument();
    expect(screen.getByText("Unused exports, unreachable code and unused files")).toBeInTheDocument();
  });

  it("supports dismissing and restoring findings via project settings and toggles visibility", async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(undefined);
    const sampleFinding = {
      id: 7,
      category: "complexity",
      title: "High complexity: parse",
      description: "parse has cyclomatic complexity 14.",
      severity: "high" as const,
      confidence: "static" as const,
      file_path: "src/parse.ts",
      start_line: 20,
      end_line: 40,
      source_evidence_id: 12,
      metadata_json: "{}",
    };

    const { rerender } = render(
      <FindingsView
        projectId={1}
        projectSettingsJson="{}"
        onUpdateProjectSettings={onUpdateSettings}
        initialFindings={[sampleFinding]}
      />,
    );

    fireEvent.click(screen.getByTestId("dismiss-finding-7"));
    await waitFor(() => expect(onUpdateSettings).toHaveBeenCalledTimes(1));

    const updatedJson = onUpdateSettings.mock.calls[0][0];
    rerender(
      <FindingsView
        projectId={1}
        projectSettingsJson={updatedJson}
        onUpdateProjectSettings={onUpdateSettings}
        initialFindings={[sampleFinding]}
      />,
    );

    expect(screen.queryByText("High complexity: parse")).not.toBeInTheDocument();
    expect(screen.getByTestId("toggle-dismissed-findings")).toHaveTextContent("Show dismissed (1)");

    fireEvent.click(screen.getByTestId("toggle-dismissed-findings"));
    expect(screen.getByText("High complexity: parse")).toBeInTheDocument();
    expect(screen.getByTestId("restore-finding-7")).toBeInTheDocument();
  });

  it("renders CSV export button enabled when findings are visible", () => {
    render(
      <FindingsView
        projectId={1}
        initialFindings={[
          {
            id: 2,
            category: "dead_code",
            title: "Unused export: legacyHelper",
            description: "Unused runtime export.",
            severity: "low",
            confidence: "static",
            file_path: "src/legacy.ts",
            start_line: 4,
            end_line: 4,
            source_evidence_id: 9,
            metadata_json: "{}",
          },
        ]}
      />,
    );

    expect(screen.getByTestId("export-findings-csv")).not.toBeDisabled();
  });

  it("collapses remediation notes by default, expands on click, and filters unused dependencies", () => {
    render(
      <FindingsView
        projectId={1}
        initialFindings={[
          {
            id: 11,
            category: "complexity",
            title: "High complexity: parseGraph",
            description: "parseGraph has cyclomatic complexity 18.",
            severity: "high",
            confidence: "static",
            file_path: "src/graph.ts",
            start_line: 10,
            end_line: 80,
            source_evidence_id: 21,
            metadata_json: "{}",
          },
          {
            id: 12,
            category: "unused_dependency",
            title: "Potentially unused dependency",
            description: "lodash (package.json)",
            severity: "low",
            confidence: "inferred",
            file_path: "package.json",
            start_line: 14,
            end_line: 14,
            source_evidence_id: 22,
            metadata_json: "{}",
          },
        ]}
      />,
    );

    expect(screen.queryByText(/Recommended remediation:/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("remediation-toggle-11"));
    expect(screen.getByText(/Decompose this function into smaller/i)).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("category-filter-select"), {
      target: { value: "unused_dependency" },
    });
    expect(screen.getByText("lodash (package.json)")).toBeInTheDocument();
    expect(screen.queryByText("High complexity: parseGraph")).not.toBeInTheDocument();
  });
});
