import { test, expect } from "@playwright/test";

test.describe("Architecture Screen E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__TAURI_INTERNALS__ = {
        invoke: async (cmd: string, args: any) => {
          if (cmd === "get_projects" || cmd === "get_recent_projects") {
            return [
              {
                id: 1,
                name: "arch-react-express",
                root_path: "/fixtures/arch-react-express",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                settings_json: "{}",
              },
            ];
          }
          if (
            cmd === "get_active_project" ||
            cmd === "select_and_open_project" ||
            cmd === "open_project_by_path"
          ) {
            return {
              id: 1,
              name: "arch-react-express",
              root_path: "/fixtures/arch-react-express",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              settings_json: "{}",
            };
          }
          if (cmd === "get_files") {
            return [
              {
                id: 1,
                project_id: 1,
                file_name: "index.ts",
                relative_path: "src/index.ts",
                extension: "ts",
                language_id: 1,
                size_bytes: 240,
                line_count: 25,
                function_count: 2,
                class_count: 0,
                import_count: 1,
                content_hash: "h1",
                status: "parsed",
                updated_at: new Date().toISOString(),
              },
            ];
          }
          if (cmd === "start_scan") {
            return 1;
          }
          if (cmd === "get_overview_data") {
            return {
              project_name: "arch-react-express",
              root_path: "/fixtures/arch-react-express",
              metrics: {
                total_files: 10,
                total_modules: 2,
                total_symbols: 15,
                total_functions: 10,
                total_classes: 5,
                total_entry_points: 1,
                total_dependencies: 2,
                unsupported_files_count: 0,
                partial_files_count: 0,
              },
              languages: [{ language: "TypeScript", file_count: 8, percentage: 80.0 }],
              frameworks: [],
              entry_points: [],
              modules: [],
              completion: {
                status: "completed",
                duration_ms: 100,
                files_scanned: 10,
                files_parsed: 10,
              },
            };
          }
          if (cmd === "get_diagram") {
            const dtype = args?.diagramType || "architecture_overview";
            const dir = args?.direction || "TD";
            return {
              diagram_type: dtype,
              title: `${dtype} Diagram`,
              direction: dir,
              code: `flowchart ${dir}\n  n_index["index.ts"] -->|"imports"| n_app["App.tsx"]`,
              nodes: [
                {
                  id: "file:src/index.ts",
                  mermaid_id: "n_index",
                  label: "index.ts",
                  kind: "file",
                  source_ref: { file_path: "src/index.ts", start_line: 1, end_line: 25 },
                },
                {
                  id: "file:src/App.tsx",
                  mermaid_id: "n_app",
                  label: "App.tsx",
                  kind: "component",
                  source_ref: { file_path: "src/App.tsx", start_line: 5, end_line: 50 },
                },
              ],
              edges: [
                {
                  id: "edge:1",
                  from: "file:src/index.ts",
                  to: "file:src/App.tsx",
                  relationship: "import",
                  confidence: "static",
                  evidence_id: 101,
                  evidence_key: "src/index.ts:1-1:import_stmt",
                  label: "imports",
                },
              ],
              dropped_edges: [],
            };
          }
          if (cmd === "get_api_endpoints" || cmd === "get_database_tables" || cmd === "get_package_inventory") {
            return [];
          }
          return null;
        },
        event: { listen: async () => () => {} },
      };
    });
  });

  test("loads architecture view and displays toolbar and Mermaid canvas", async ({ page }) => {
    await page.goto("/");
    const openBtn = page.getByRole("button", { name: "Open Project" });
    if ((await openBtn.count()) > 0) {
      await openBtn.first().click();
    }
    const archTab = page.locator("button, a").filter({ hasText: /^Architecture$/ });
    await expect(archTab.first()).toBeVisible();
    await archTab.first().click();

    await expect(page.locator('[data-testid="architecture-screen"]')).toBeVisible();

    const typeSelect = page.locator('select[aria-label="Diagram Type"]');
    await expect(typeSelect).toBeVisible();

    await typeSelect.selectOption("architecture_overview");
    await expect(typeSelect).toHaveValue("architecture_overview");

    const filterBtn = page.locator('button[aria-label="Toggle diagram filters"]');
    await expect(filterBtn).toBeVisible();
    await filterBtn.click();

    await expect(page.getByText("Confidence Levels")).toBeVisible();

    const closeFilterBtn = page.locator('button[aria-label="Close filter panel"]');
    await closeFilterBtn.click();
    await expect(page.getByText("Confidence Levels")).not.toBeVisible();
  });

  test("allows switching diagram types and direction", async ({ page }) => {
    await page.goto("/");
    const openBtn = page.getByRole("button", { name: "Open Project" });
    if ((await openBtn.count()) > 0) {
      await openBtn.first().click();
    }
    const archTab = page.locator("button, a").filter({ hasText: /^Architecture$/ });
    await expect(archTab.first()).toBeVisible();
    await archTab.first().click();

    const typeSelect = page.locator('select[aria-label="Diagram Type"]');
    await typeSelect.selectOption("module_dependency");
    await expect(typeSelect).toHaveValue("module_dependency");

    await typeSelect.selectOption("class_diagram");
    await expect(typeSelect).toHaveValue("class_diagram");

    await page.getByRole("button", { name: "LR" }).click();
    await expect(page.locator('[data-testid="mermaid-viewer"]')).toBeVisible();
  });
});
