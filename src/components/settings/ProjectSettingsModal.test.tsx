import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProjectSettingsModal } from "./ProjectSettingsModal";
import type { Project } from "@/types/ipc";

const mockProject: Project = {
  id: 1,
  name: "sample-app",
  root_path: "/workspace/sample-app",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  settings_json: JSON.stringify({
    ignore_patterns: ["legacy/", "*.generated.ts"],
    complexity_threshold: 12,
    dismissed_findings: [
      {
        key: "complexity::src/foo.ts::10::High complexity: foo",
        title: "High complexity: foo",
        category: "complexity",
        file_path: "src/foo.ts",
        reason: "Dismissed during triage",
        dismissed_at: "2026-01-02T00:00:00Z",
      },
    ],
  }),
};

describe("ProjectSettingsModal", () => {
  it("hydrates settings, restores dismissed findings, and saves updated JSON", async () => {
    const onSaveSettings = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ProjectSettingsModal
        isOpen={true}
        project={mockProject}
        onClose={onClose}
        onSaveSettings={onSaveSettings}
      />,
    );

    const ignoreArea = screen.getByLabelText("Custom Ignore Patterns") as HTMLTextAreaElement;
    expect(ignoreArea.value).toBe("legacy/\n*.generated.ts");

    const thresholdInput = screen.getByLabelText(
      /Complexity Hotspot Threshold/i,
    ) as HTMLInputElement;
    expect(thresholdInput.value).toBe("12");

    expect(screen.getByText("High complexity: foo")).toBeInTheDocument();

    fireEvent.change(ignoreArea, { target: { value: "dist/\nlegacy/" } });
    fireEvent.change(thresholdInput, { target: { value: "8" } });
    fireEvent.click(screen.getByText("Restore"));

    expect(screen.queryByText("High complexity: foo")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onSaveSettings).toHaveBeenCalledTimes(1));
    const saved = JSON.parse(onSaveSettings.mock.calls[0][0]);
    expect(saved.ignore_patterns).toEqual(["dist/", "legacy/"]);
    expect(saved.complexity_threshold).toBe(8);
    expect(saved.dismissed_findings).toEqual([]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports Save & Re-scan callback", async () => {
    const onSaveSettings = vi.fn().mockResolvedValue(undefined);
    const onSaveAndRescan = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ProjectSettingsModal
        isOpen={true}
        project={{ ...mockProject, settings_json: "{}" }}
        onClose={onClose}
        onSaveSettings={onSaveSettings}
        onSaveAndRescan={onSaveAndRescan}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save & Re-scan" }));

    await waitFor(() => expect(onSaveAndRescan).toHaveBeenCalledTimes(1));
    expect(onSaveSettings).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
