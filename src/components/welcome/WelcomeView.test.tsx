import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { WelcomeView } from "./WelcomeView";
import type { Project } from "@/types/ipc";

const mockRecentProjects: Project[] = [
  {
    id: 1,
    name: "Tallymate",
    root_path: "/projects/Tallymate",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    settings_json: "{}",
  },
  {
    id: 2,
    name: "ByteMap",
    root_path: "/projects/ByteMap",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    settings_json: "{}",
  },
];

describe("WelcomeView Component", () => {
  it("renders app name, purpose sentence, and offline note", () => {
    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        recentProjects={[]}
      />
    );

    expect(screen.getByText("BuildBuddy")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Understand what you've built. Know how it works. Take control of your codebase."
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Analysis runs locally on this device/i)).toBeInTheDocument();
  });

  it("triggers onOpenFolder when clicking Open Project Folder button", () => {
    const handleOpenFolder = vi.fn();
    render(
      <WelcomeView
        onOpenFolder={handleOpenFolder}
        onReopenProject={vi.fn()}
        recentProjects={[]}
      />
    );

    const openBtn = screen.getByTestId("welcome-open-btn");
    fireEvent.click(openBtn);
    expect(handleOpenFolder).toHaveBeenCalledTimes(1);
  });

  it("renders recent projects and triggers onReopenProject when clicked", () => {
    const handleReopen = vi.fn();
    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={handleReopen}
        recentProjects={mockRecentProjects}
      />
    );

    expect(screen.getByText("Recent Projects")).toBeInTheDocument();
    expect(screen.getByText("Tallymate")).toBeInTheDocument();
    expect(screen.getByText("/projects/Tallymate")).toBeInTheDocument();
    expect(screen.getByText("ByteMap")).toBeInTheDocument();

    const tallymateItem = screen.getByText("Tallymate").closest("button")!;
    fireEvent.click(tallymateItem);
    expect(handleReopen).toHaveBeenCalledWith("/projects/Tallymate");
  });

  it("handles drag-over and drop events on the dropzone", () => {
    const handleOpenFolder = vi.fn();
    const handleReopen = vi.fn();
    render(
      <WelcomeView
        onOpenFolder={handleOpenFolder}
        onReopenProject={handleReopen}
        recentProjects={[]}
      />
    );

    const dropzone = screen.getByTestId("welcome-dropzone");

    // Drag over activates highlighted state
    fireEvent.dragOver(dropzone);

    // Drop folder with path
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [{ path: "/workspace/my-app" }],
      },
    });

    expect(handleReopen).toHaveBeenCalledWith("/workspace/my-app");
  });

  it("renders remove button and triggers onRemoveProject when clicked", () => {
    const handleRemove = vi.fn();
    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        onRemoveProject={handleRemove}
        recentProjects={mockRecentProjects}
      />
    );

    const removeBtn = screen.getByTestId("remove-project-1");
    expect(removeBtn).toBeInTheDocument();
    fireEvent.click(removeBtn);
    expect(handleRemove).toHaveBeenCalledWith(1);
  });

  it("does not render sample fixture shortcuts", () => {
    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        recentProjects={[]}
      />
    );

    expect(screen.queryByText(/Try a sample/i)).not.toBeInTheDocument();
  });

  it("filters recent projects when searching", () => {
    const manyProjects: Project[] = [
      ...mockRecentProjects,
      {
        id: 3,
        name: "InventoryService",
        root_path: "/projects/InventoryService",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        settings_json: "{}",
      },
    ];

    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        recentProjects={manyProjects}
      />
    );

    expect(screen.getByText("Tallymate")).toBeInTheDocument();
    expect(screen.getByText("ByteMap")).toBeInTheDocument();
    expect(screen.getByText("InventoryService")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Filter projects...");
    fireEvent.change(searchInput, { target: { value: "Inventory" } });

    expect(screen.getByText("InventoryService")).toBeInTheDocument();
    expect(screen.queryByText("Tallymate")).not.toBeInTheDocument();
    expect(screen.queryByText("ByteMap")).not.toBeInTheDocument();
  });

  it("displays removeError alert when removing a recent project fails", () => {
    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        onRemoveProject={vi.fn()}
        removeError="SQLITE_BUSY: database is locked"
        recentProjects={mockRecentProjects}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("SQLITE_BUSY: database is locked");
  });

  it("disables overlapping removals while a delete request is pending", async () => {
    let resolveDelete!: () => void;
    const handleRemove = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(
      <WelcomeView
        onOpenFolder={vi.fn()}
        onReopenProject={vi.fn()}
        onRemoveProject={handleRemove}
        recentProjects={mockRecentProjects}
      />,
    );

    const btn1 = screen.getByTestId("remove-project-1");
    const btn2 = screen.getByTestId("remove-project-2");
    fireEvent.click(btn1);

    expect(btn1).toBeDisabled();
    expect(btn2).toBeDisabled();
    expect(btn1).toHaveTextContent("...");

    resolveDelete();
    await waitFor(() => expect(btn1).not.toBeDisabled());
    expect(btn2).not.toBeDisabled();
  });
});
