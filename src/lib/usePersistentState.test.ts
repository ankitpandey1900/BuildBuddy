import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { projectPrefKey, usePersistentState } from "./usePersistentState";
import { isViewType } from "@/types/ipc";

describe("usePersistentState", () => {
  it("keeps a separate value per project and reloads on switch", () => {
    const { result, rerender } = renderHook(({ id }) => usePersistentState(projectPrefKey(id, "filter"), "all"), {
      initialProps: { id: 1 as number | null },
    });

    act(() => result.current[1]("high"));
    expect(result.current[0]).toBe("high");

    rerender({ id: 2 });
    expect(result.current[0]).toBe("all");
    act(() => result.current[1]("low"));

    rerender({ id: 1 });
    expect(result.current[0]).toBe("high");
    expect(localStorage.getItem("buildbuddy:project:2:filter")).toBe('"low"');
  });

  it("does not store anything without a project", () => {
    const { result } = renderHook(() => usePersistentState(projectPrefKey(null, "filter"), "all"));
    act(() => result.current[1]("high"));
    expect(result.current[0]).toBe("high");
    expect(localStorage.length).toBe(0);
  });

  it("falls back when the saved value is corrupt or no longer valid", () => {
    localStorage.setItem("buildbuddy:project:3:view", '"removed-screen"');
    localStorage.setItem("buildbuddy:project:3:flag", "{not json");
    const view = renderHook(() => usePersistentState(projectPrefKey(3, "view"), "overview", isViewType));
    const flag = renderHook(() => usePersistentState(projectPrefKey(3, "flag"), false));
    expect(view.result.current[0]).toBe("overview");
    expect(flag.result.current[0]).toBe(false);
  });
});
