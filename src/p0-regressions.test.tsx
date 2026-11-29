import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MarkdownRenderer } from "@/components/docs/MarkdownRenderer";
import { MermaidViewer } from "@/components/docs/MermaidViewer";
import { SearchInput } from "@/components/ui/Input";
import { FindingsView } from "@/components/findings/FindingsView";
import { DocumentationView } from "@/components/docs/DocumentationView";
import { ApiView } from "@/components/api/ApiView";
import { downloadFile, serializeToSvg } from "@/diagram/export/image";
import type { GeneratedDocument } from "@/types/ipc";

describe("P0 Regression Tests", () => {
  it("blocks dangerous javascript: and data: links while preserving safe links in MarkdownRenderer", () => {
    render(
      <MarkdownRenderer
        theme="light"
        content="[xss](javascript:alert(1)) [data](data:text/html,hi) [safe](https://example.com) [local](src/main.ts)"
      />
    );

    expect(screen.getByText("xss").closest("a")).toBeNull();
    expect(screen.getByText("data").closest("a")).toBeNull();

    const safeLink = screen.getByText("safe").closest("a");
    expect(safeLink).toHaveAttribute("href", "https://example.com");

    const localLink = screen.getByText("local").closest("a");
    expect(localLink).toHaveAttribute("href", "src/main.ts");
  });

  it("renders cyclic Mermaid graphs asynchronously without hanging", async () => {
    render(
      <MermaidViewer
        theme="dark"
        code={`graph TD\nA[Alpha] --> B[Beta]\nB --> A\nA --> C[Repo]\nD[Worker] --> B`}
      />
    );

    await waitFor(
      () => {
        const errEl = screen.queryByTestId("mermaid-render-error");
        if (errEl) {
          throw new Error(`Mermaid failed to render in jsdom: ${errEl.textContent}`);
        }
        const host = screen.getByTestId("mermaid-svg-host");
        expect(host.querySelector("svg")).not.toBeNull();
      },
      { timeout: 25000 }
    );
  }, 30000);

  it("keeps suffix visible when SearchInput is empty and enables Clear button when non-empty", () => {
    const onClear = vi.fn();
    const { rerender } = render(
      <SearchInput value="" onChange={() => { }} onClear={onClear} suffix={<span>/</span>} />
    );
    expect(screen.getByText("/")).toBeInTheDocument();

    rerender(
      <SearchInput value="query" onChange={() => { }} onClear={onClear} suffix={<span>/</span>} />
    );
    expect(screen.queryByText("/")).not.toBeInTheDocument();
    const clearBtn = screen.getByRole("button", { name: "Clear text" });
    fireEvent.click(clearBtn);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("clears FindingsView search input when clicking Clear button", () => {
    render(
      <FindingsView
        projectId={1}
        initialFindings={[
          {
            id: 1,
            category: "complexity",
            title: "AlphaFinding",
            description: "Desc 1",
            severity: "medium",
            confidence: "static",
            file_path: "src/a.ts",
            start_line: 1,
            end_line: 2,
            source_evidence_id: 1,
            metadata_json: "{}",
          },
          {
            id: 2,
            category: "security",
            title: "BetaFinding",
            description: "Desc 2",
            severity: "high",
            confidence: "confirmed",
            file_path: "src/b.ts",
            start_line: 3,
            end_line: 4,
            source_evidence_id: 2,
            metadata_json: "{}",
          },
        ]}
      />
    );

    const input = screen.getByPlaceholderText(/Search findings/i);
    fireEvent.change(input, { target: { value: "Alpha" } });
    expect(screen.queryByText("BetaFinding")).not.toBeInTheDocument();

    const clearBtn = screen.getByRole("button", { name: "Clear text" });
    fireEvent.click(clearBtn);
    expect(screen.getByText("BetaFinding")).toBeInTheDocument();
  });

  it("parses Windows caller paths cleanly without splitting on drive letter colons in ApiView", () => {
    const navigate = vi.fn();
    render(
      <ApiView
        projectId={1}
        onNavigateToFileLine={navigate}
        initialEndpoints={[
          {
            id: 1,
            framework: "Express",
            method: "GET",
            route: "/api/users",
            controller_name: "listUsers",
            file_path: "src/users.ts",
            start_line: 12,
            end_line: 18,
            snippet: "app.get('/api/users', listUsers)",
            confidence: "static",
            source_evidence_id: 55,
            caller_files: ["C:\\repo\\src\\client.ts:42"],
          },
        ]}
      />
    );

    fireEvent.click(screen.getByText("/api/users"));
    expect(navigate).not.toHaveBeenCalled();

    const callerBtn = screen.getByRole("button", { name: /C:\\repo\\src\\client\.ts/i });
    fireEvent.click(callerBtn);
    expect(navigate).toHaveBeenCalledWith("C:\\repo\\src\\client.ts", 42);
  });

  it("syncs requestedDocType prop changes in DocumentationView", () => {
    const mockDoc: GeneratedDocument = {
      doc_type: "hld",
      title: "High-Level Design: Demo",
      sections: [
        {
          section_key: "ctx",
          title: "Context",
          sort_order: 1,
          content: "Demo context",
          content_hash: "abc",
          evidence_keys: [],
          state: "generated",
        },
      ],
    };

    const { rerender } = render(
      <DocumentationView projectId={1} requestedDocType="project_overview" initialDocument={mockDoc} />
    );

    const hldItem = screen.getByText("High-Level Design").closest("button");
    expect(hldItem?.className).not.toContain("bg-elevated");

    rerender(
      <DocumentationView projectId={1} requestedDocType="hld" initialDocument={mockDoc} />
    );
    expect(hldItem?.className).toContain("bg-elevated");
  });

  it("serializes Mermaid SVG cleanly while skipping lucide icons and decodes base64 PNG data URLs in downloadFile", async () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <div>
        <svg class="lucide lucide-zoom-in"></svg>
        <svg data-mermaid-svg="true" id="graph-canvas"><path d="M0 0 L10 10" /></svg>
      </div>
    `;

    const svgOutput = serializeToSvg(container, { theme: "dark" });
    expect(svgOutput).toContain('id="graph-canvas"');
    expect(svgOutput).not.toContain("lucide-zoom-in");

    let capturedBlob: Blob | null = null;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => { });
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      capturedBlob = b as Blob;
      return "blob:mock";
    });
    URL.revokeObjectURL = vi.fn();
    try {
      downloadFile("data:image/png;base64,iVBORw0KGgo=", "diagram.png", "image/png");
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(capturedBlob).toBeInstanceOf(Blob);
      expect(capturedBlob!.type).toBe("image/png");
      const bytes = await new Promise<Uint8Array>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(capturedBlob!);
      });
      expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
