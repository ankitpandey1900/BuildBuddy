import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ApiView } from "./ApiView";

describe("ApiView", () => {
  it("shows only evidence-backed endpoint rows and navigates to their declaration", () => {
    const navigate = vi.fn();
    render(<ApiView projectId={1} onNavigateToFileLine={navigate} initialEndpoints={[{
      id: 1, framework: "Express", method: "GET", route: "/api/health", controller_name: "healthHandler",
      file_path: "src/server.ts", start_line: 6, end_line: 6, snippet: "app.get('/api/health', healthHandler)", confidence: "static", source_evidence_id: 44,
    }]} />);
    expect(screen.getByText("/api/health")).toBeInTheDocument();
    expect(screen.getByText("src/server.ts:6")).toBeInTheDocument();
    expect(screen.getByText("static")).toBeInTheDocument();
    fireEvent.click(screen.getByText("/api/health"));
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle("Open file at declaration"));
    expect(navigate).toHaveBeenCalledWith("src/server.ts", 6);
  });

  it("supports closing the endpoint detail drawer and uses neutral workbench styling", () => {
    render(<ApiView projectId={1} initialEndpoints={[{
      id: 1, framework: "Express", method: "GET", route: "/api/health", controller_name: "healthHandler",
      file_path: "src/server.ts", start_line: 6, end_line: 6, snippet: "app.get('/api/health', healthHandler)", confidence: "static", source_evidence_id: 44,
    }]} />);
    fireEvent.click(screen.getByText("/api/health"));
    const drawer = screen.getByTestId("api-detail-drawer");
    expect(drawer).toBeInTheDocument();
    expect(drawer.className).not.toContain("emerald-500");
    fireEvent.click(screen.getByTestId("close-api-drawer"));
    expect(screen.queryByTestId("api-detail-drawer")).not.toBeInTheDocument();
  });

  it("sorts endpoints when clicking sortable column headers", () => {
    const { container } = render(
      <ApiView
        projectId={1}
        initialEndpoints={[
          {
            id: 1, framework: "Express", method: "GET", route: "/api/zeta", controller_name: null,
            file_path: "src/b.ts", start_line: 1, end_line: 1, snippet: "", confidence: "static", source_evidence_id: 1,
          },
          {
            id: 2, framework: "Express", method: "POST", route: "/api/alpha", controller_name: null,
            file_path: "src/a.ts", start_line: 1, end_line: 1, snippet: "", confidence: "static", source_evidence_id: 2,
          },
        ]}
      />
    );
    const firstRouteBefore = container.querySelectorAll("tbody tr")[0]?.textContent;
    expect(firstRouteBefore).toContain("/api/alpha");
    fireEvent.click(screen.getByText("Route"));
    const firstRouteAfter = container.querySelectorAll("tbody tr")[0]?.textContent;
    expect(firstRouteAfter).toContain("/api/zeta");
  });

  it("renders distinct semantic badge colors for HTTP methods", () => {
    render(
      <ApiView
        projectId={1}
        initialEndpoints={[
          { id: 1, framework: "Express", method: "GET", route: "/a", controller_name: null, file_path: "a.ts", start_line: 1, end_line: 1, snippet: "", confidence: "static", source_evidence_id: 1 },
          { id: 2, framework: "Express", method: "POST", route: "/b", controller_name: null, file_path: "a.ts", start_line: 2, end_line: 2, snippet: "", confidence: "static", source_evidence_id: 2 },
          { id: 3, framework: "Express", method: "PUT", route: "/c", controller_name: null, file_path: "a.ts", start_line: 3, end_line: 3, snippet: "", confidence: "static", source_evidence_id: 3 },
          { id: 4, framework: "Express", method: "DELETE", route: "/d", controller_name: null, file_path: "a.ts", start_line: 4, end_line: 4, snippet: "", confidence: "static", source_evidence_id: 4 },
        ]}
      />
    );
    const rows = document.querySelectorAll("tbody tr");
    expect(rows[0]?.querySelector("span")?.className).toContain("text-status-success-text");
    expect(rows[1]?.querySelector("span")?.className).toContain("text-accent-text");
    expect(rows[2]?.querySelector("span")?.className).toContain("text-status-warning-text");
    expect(rows[3]?.querySelector("span")?.className).toContain("text-status-danger-text");
  });

  it("navigates to database view when clicking a mapped database model pill", () => {
    const onNavigateToDb = vi.fn();
    render(
      <ApiView
        projectId={1}
        onNavigateToDatabase={onNavigateToDb}
        initialEndpoints={[
          {
            id: 10,
            framework: "Express",
            method: "POST",
            route: "/api/orders",
            controller_name: "createOrder",
            file_path: "src/routes/orders.ts",
            start_line: 12,
            end_line: 24,
            snippet: "app.post('/api/orders', createOrder)",
            confidence: "confirmed",
            source_evidence_id: 91,
            affected_models: ["Order", "Customer"],
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByText("Order"));
    expect(onNavigateToDb).toHaveBeenCalledWith("Order");
  });

  it("states the next action when no endpoint is stored", () => {
    render(<ApiView projectId={1} initialEndpoints={[]} />);
    expect(screen.getByText("No API endpoints detected")).toBeInTheDocument();
    expect(screen.getByText(/Run analysis on an Express, Next\.js, FastAPI, or Flask project/)).toBeInTheDocument();
  });
});
