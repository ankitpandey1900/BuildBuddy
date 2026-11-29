import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GettingStarted } from "./GettingStarted";

describe("GettingStarted", () => {
  it("links to the next screens and stays hidden once closed", () => {
    const navigate = vi.fn();
    const { unmount } = render(<GettingStarted onNavigateToView={navigate} />);

    fireEvent.click(screen.getByText("Open Security"));
    expect(navigate).toHaveBeenCalledWith("security");

    fireEvent.click(screen.getByLabelText("Hide getting started guide"));
    expect(screen.queryByLabelText("Getting started")).not.toBeInTheDocument();
    unmount();

    render(<GettingStarted onNavigateToView={navigate} />);
    expect(screen.queryByLabelText("Getting started")).not.toBeInTheDocument();
  });
});
