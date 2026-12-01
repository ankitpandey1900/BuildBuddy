import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Project } from "@/types/ipc";

const recent: Project = {
  id: 7,
  name: "shop",
  root_path: "C:/work/shop",
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
  settings_json: "{}",
};

const tauri = vi.hoisted(() => ({
  getRecentProjects: vi.fn(),
  openProjectByPath: vi.fn(),
  startScan: vi.fn(),
  cancelScan: vi.fn(),
  removeProject: vi.fn(),
  getFiles: vi.fn(),
  onScanProgress: vi.fn(),
  onScanComplete: vi.fn(),
  onProjectChanged: vi.fn(),
  watchProject: vi.fn(),
  unwatchProject: vi.fn(),
}));

vi.mock("@/lib/tauri", () => ({
  ...tauri,
  readFileContent: vi.fn(),
  selectAndOpenProject: vi.fn(),
  setProjectSettings: vi.fn(),
}));

import { useProjectState } from "./projectStore";

describe("useProjectState last-project reopen", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    tauri.getRecentProjects.mockResolvedValue([recent]);
    tauri.openProjectByPath.mockResolvedValue(recent);
    tauri.startScan.mockResolvedValue(1);
    tauri.cancelScan.mockResolvedValue(undefined);
    tauri.removeProject.mockResolvedValue(undefined);
    tauri.getFiles.mockResolvedValue([]);
    tauri.onScanProgress.mockResolvedValue(() => {});
    tauri.onScanComplete.mockResolvedValue(() => {});
    tauri.onProjectChanged.mockResolvedValue(() => {});
    tauri.watchProject.mockResolvedValue(undefined);
    tauri.unwatchProject.mockResolvedValue(undefined);
  });

  it("reopens the project that was open at last exit", async () => {
    localStorage.setItem("buildbuddy-last-project", recent.root_path);
    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(result.current.currentProject?.id).toBe(7));
    expect(tauri.openProjectByPath).toHaveBeenCalledTimes(1);
    expect(tauri.startScan).toHaveBeenCalledWith(7);
  });

  it("stays on the welcome screen when the saved project is no longer recent", async () => {
    localStorage.setItem("buildbuddy-last-project", "C:/gone");
    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(result.current.recentProjects).toHaveLength(1));
    expect(tauri.openProjectByPath).not.toHaveBeenCalled();
    expect(result.current.currentProject).toBeNull();
  });

  it("forgets the project after a failed reopen and after closing", async () => {
    localStorage.setItem("buildbuddy-last-project", recent.root_path);
    tauri.openProjectByPath.mockRejectedValueOnce(new Error("Directory does not exist"));
    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(tauri.openProjectByPath).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem("buildbuddy-last-project")).toBeNull());

    await act(() => result.current.reopenProject(recent.root_path));
    expect(localStorage.getItem("buildbuddy-last-project")).toBe(recent.root_path);

    act(() => result.current.closeProject());
    expect(result.current.currentProject).toBeNull();
    expect(localStorage.getItem("buildbuddy-last-project")).toBeNull();
  });

  it("cancels active scans when closing a project", async () => {
    localStorage.setItem("buildbuddy-last-project", recent.root_path);
    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(result.current.currentProject?.id).toBe(7));

    act(() => result.current.closeProject());

    expect(tauri.cancelScan).toHaveBeenCalledTimes(1);
    expect(result.current.currentProject).toBeNull();
  });

  it("removes a recent project or surfaces remove error on failure", async () => {
    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(result.current.recentProjects).toHaveLength(1));

    tauri.removeProject.mockRejectedValueOnce(new Error("database is locked"));
    await act(async () => {
      await result.current.removeRecentProject(7);
    });
    expect(result.current.recentError).toBe("database is locked");
    expect(result.current.recentProjects).toHaveLength(1);

    await act(async () => {
      await result.current.removeRecentProject(7);
    });
    expect(tauri.removeProject).toHaveBeenCalledWith(7);
    expect(result.current.recentError).toBeNull();
    expect(result.current.recentProjects).toHaveLength(0);
  });

  it("skips starting a background scan when closed mid-reopen", async () => {
    let resolveFiles!: (rows: never[]) => void;
    tauri.getFiles.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFiles = resolve;
        }),
    );

    const { result } = renderHook(() => useProjectState());
    await waitFor(() => expect(result.current.recentProjects).toHaveLength(1));

    let reopenPromise!: Promise<void>;
    act(() => {
      reopenPromise = result.current.reopenProject(recent.root_path);
    });
    await waitFor(() => expect(tauri.getFiles).toHaveBeenCalledWith(7, undefined, undefined, undefined));

    act(() => result.current.closeProject());
    resolveFiles([]);
    await act(async () => {
      await reopenPromise;
    });

    expect(tauri.startScan).not.toHaveBeenCalled();
  });
});

describe("useProjectState auto re-scan", () => {
  type Handler<T> = (payload: T) => void;
  let changed: Handler<{ project_id: number }>;
  let complete: Handler<{ project_id: number; analysis_run_id: number; total_files: number; duration_ms: number; status: string }>;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    tauri.getRecentProjects.mockResolvedValue([recent]);
    tauri.openProjectByPath.mockResolvedValue(recent);
    tauri.startScan.mockResolvedValue(1);
    tauri.cancelScan.mockResolvedValue(undefined);
    tauri.removeProject.mockResolvedValue(undefined);
    tauri.getFiles.mockResolvedValue([]);
    tauri.onScanProgress.mockResolvedValue(() => {});
    tauri.onScanComplete.mockImplementation(async (cb) => {
      complete = cb;
      return () => {};
    });
    tauri.onProjectChanged.mockImplementation(async (cb) => {
      changed = cb;
      return () => {};
    });
    tauri.watchProject.mockResolvedValue(undefined);
    tauri.unwatchProject.mockResolvedValue(undefined);
  });

  async function openProject(settings = "{}") {
    tauri.openProjectByPath.mockResolvedValue({ ...recent, settings_json: settings });
    const hook = renderHook(() => useProjectState());
    await waitFor(() => expect(changed).toBeDefined());
    await act(() => hook.result.current.reopenProject(recent.root_path));
    return hook;
  }

  const done = (status: string) => ({ project_id: 7, analysis_run_id: 2, total_files: 3, duration_ms: 10, status });

  it("watches the folder and queues one extra scan for edits made mid-scan", async () => {
    await openProject();
    await waitFor(() => expect(tauri.watchProject).toHaveBeenCalledWith(7));
    expect(tauri.startScan).toHaveBeenCalledTimes(1); // initial scan, still running

    act(() => changed({ project_id: 7 }));
    act(() => changed({ project_id: 7 }));
    expect(tauri.startScan).toHaveBeenCalledTimes(1);

    await act(async () => complete(done("completed")));
    expect(tauri.startScan).toHaveBeenCalledTimes(2);

    await act(async () => complete(done("completed")));
    act(() => changed({ project_id: 7 }));
    expect(tauri.startScan).toHaveBeenCalledTimes(3);
  });

  it("does not watch when auto re-scan is turned off", async () => {
    await openProject('{"auto_rescan":false}');
    await waitFor(() => expect(tauri.unwatchProject).toHaveBeenCalled());
    expect(tauri.watchProject).not.toHaveBeenCalled();
  });

  it("drops a queued scan when the user cancels", async () => {
    await openProject();
    act(() => changed({ project_id: 7 }));
    await act(async () => complete(done("cancelled")));
    expect(tauri.startScan).toHaveBeenCalledTimes(1);
  });
});
