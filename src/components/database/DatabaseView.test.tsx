import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DatabaseView } from "./DatabaseView";
import * as tauri from "@/lib/tauri";

describe("DatabaseView", () => {
  it("renders only persisted explicit schemas and navigates to their declaration", async () => {
    vi.spyOn(tauri, "getDatabaseTables").mockResolvedValue([{ name: "users", file_path: "schema.sql", start_line: 1, end_line: 4, confidence: "static", source_evidence_id: 1, fields: [{ name: "id", declared_type: "INTEGER", is_primary_key: true, is_foreign_key: false, line: 2, source_evidence_id: 2 }] }]);
    const navigate = vi.fn(); render(<DatabaseView projectId={1} onNavigateToFileLine={navigate} />);
    expect(await screen.findByText("users")).toBeInTheDocument();
    expect(screen.getByText("PK")).toBeInTheDocument();
    fireEvent.click(screen.getByText("users")); expect(navigate).toHaveBeenCalledWith("schema.sql", 1);
  });

  it("filters tables and columns by search query and PK / FK toggle", async () => {
    vi.spyOn(tauri, "getDatabaseTables").mockResolvedValue([
      {
        name: "orders",
        file_path: "prisma/schema.prisma",
        start_line: 10,
        end_line: 20,
        confidence: "static",
        source_evidence_id: 2,
        fields: [
          { name: "id", declared_type: "Int", is_primary_key: true, is_foreign_key: false, line: 11, source_evidence_id: 3 },
          { name: "note", declared_type: "String", is_primary_key: false, is_foreign_key: false, line: 12, source_evidence_id: 4 },
        ],
      },
    ]);
    render(<DatabaseView projectId={1} />);
    expect(await screen.findByText("orders")).toBeInTheDocument();
    expect(screen.getByText("note")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /PK \/ FK only/i }));
    expect(screen.getByText("id")).toBeInTheDocument();
    expect(screen.queryByText("note")).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Search tables/i), { target: { value: "nonexistent" } });
    expect(screen.getByText("No schemas match current filters")).toBeInTheDocument();
  });
});
