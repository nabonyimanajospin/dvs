import { describe, expect, it } from "vitest";
import {
  STAMP_SHARE,
  describePosition,
  formatCustomPosition,
  padOffset,
  parseCustomPosition,
  placeFromPad,
  placeOfCorner,
} from "../qr-placement";

describe("custom stamp position", () => {
  it("round-trips and clamps to the page", () => {
    expect(formatCustomPosition({ x: 0.5, y: 0.25 })).toBe("custom:0.5000,0.2500");
    expect(formatCustomPosition({ x: -3, y: 9 })).toBe("custom:0.0000,1.0000");
    expect(parseCustomPosition("custom:0.5000,0.2500")).toEqual({ x: 0.5, y: 0.25 });
  });

  it("rejects anything the backend would reject", () => {
    for (const bad of ["custom:2,0", "custom:a,b", "custom:0.5", "top_left", "", null, undefined, "custom:0.12345,0"]) {
      expect(parseCustomPosition(bad)).toBeNull();
    }
  });

  it("starts from the corner that was chosen", () => {
    expect(placeOfCorner("top_left")).toEqual({ x: 0, y: 0 });
    expect(placeOfCorner("top_right")).toEqual({ x: 1, y: 0 });
    expect(placeOfCorner("bottom_left")).toEqual({ x: 0, y: 1 });
    expect(placeOfCorner("bottom_right")).toEqual({ x: 1, y: 1 });
  });

  it("keeps the stamp inside the page on the pad, at every extreme", () => {
    for (const place of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 0 }]) {
      const { left, top } = padOffset(place);
      expect(left).toBeGreaterThan(0);
      expect(top).toBeGreaterThan(0);
      expect(left + STAMP_SHARE.width).toBeLessThan(1);
      expect(top + STAMP_SHARE.height).toBeLessThan(1);
    }
  });

  it("maps a pointer on the pad back to the place, and clamps outside it", () => {
    const place = { x: 0.3, y: 0.7 };
    const { left, top } = padOffset(place);
    const back = placeFromPad(left + STAMP_SHARE.width / 2, top + STAMP_SHARE.height / 2);
    expect(back.x).toBeCloseTo(place.x, 6);
    expect(back.y).toBeCloseTo(place.y, 6);
    expect(placeFromPad(-1, 5)).toEqual({ x: 0, y: 1 });
  });

  it("describes both corners and hand placement in plain words", () => {
    expect(describePosition("top_left")).toBe("Top left");
    expect(describePosition("custom:0.5000,0.2500")).toBe("Placed by hand (50% across, 25% down)");
  });
});
