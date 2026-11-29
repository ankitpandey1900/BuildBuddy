import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Toaster, resetToasts, toast } from "./Toast";

describe("Toaster", () => {
  afterEach(() => {
    act(() => resetToasts());
    vi.useRealTimers();
  });

  it("shows an error with its detail and runs the action once", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    render(<Toaster />);

    act(() => {
      toast.error("Could not start the analysis", new Error("database is locked"), {
        label: "Retry",
        onClick: retry,
      });
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not start the analysis");
    expect(screen.getByText("database is locked")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Retry"));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears info messages on their own but keeps errors", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Toaster />);

    act(() => {
      toast.info("Analysis cancelled.");
      toast.error("Analysis failed.");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.queryByText("Analysis cancelled.")).not.toBeInTheDocument();
    expect(screen.getByText("Analysis failed.")).toBeInTheDocument();
  });
});
