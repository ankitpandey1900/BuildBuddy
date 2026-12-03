import { describe, expect, it } from "vitest";
import { isZoomLevel, stepZoom } from "./zoom";

describe("stepZoom", () => {
  it("moves one step and clamps at both ends", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.75, -1)).toBe(0.75);
  });

  it("snaps an off-list value to the neighbouring step", () => {
    expect(stepZoom(1.05, 1)).toBe(1.1);
    expect(stepZoom(1.05, -1)).toBe(1);
  });

  it("accepts only listed levels from storage", () => {
    expect(isZoomLevel(1.25)).toBe(true);
    expect(isZoomLevel(1.3)).toBe(false);
    expect(isZoomLevel("1")).toBe(false);
  });
});
