import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UpdatePrompt, type AvailableUpdate } from "./UpdatePrompt";

const update = (overrides: Partial<AvailableUpdate> = {}): AvailableUpdate => ({
  version: "1.1.0",
  currentVersion: "1.0.2",
  body: "- Faster scans\n- Offline dependency check",
  downloadAndInstall: vi.fn(async (onEvent) => {
    onEvent?.({ event: "Started", data: { contentLength: 100 } });
    onEvent?.({ event: "Progress", data: { chunkLength: 100 } });
    onEvent?.({ event: "Finished" });
  }),
  ...overrides,
});

describe("UpdatePrompt", () => {
  it("stays hidden when the app is up to date", async () => {
    const check = vi.fn(async () => null);
    render(<UpdatePrompt checkForUpdate={check} delayMs={0} />);
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers the new version, installs it and restarts", async () => {
    const found = update();
    const relaunch = vi.fn(async () => {});
    render(<UpdatePrompt checkForUpdate={async () => found} relaunch={relaunch} delayMs={0} />);

    expect(await screen.findByText("BuildBuddy 1.1.0 is available")).toBeInTheDocument();
    expect(screen.getByText("You have 1.0.2.")).toBeInTheDocument();
    expect(screen.getByText("Offline dependency check")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    });
    expect(found.downloadAndInstall).toHaveBeenCalled();
    expect(relaunch).toHaveBeenCalled();
  });

  it("shows the error and lets the user retry when the download fails", async () => {
    const found = update({ downloadAndInstall: vi.fn(async () => Promise.reject(new Error("signature mismatch"))) });
    render(<UpdatePrompt checkForUpdate={async () => found} relaunch={vi.fn()} delayMs={0} />);
    await screen.findByText("BuildBuddy 1.1.0 is available");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    });
    expect(screen.getByText("Update failed: signature mismatch")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install and restart" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
