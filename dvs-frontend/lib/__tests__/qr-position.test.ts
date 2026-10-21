import { describe, expect, it } from "vitest";
import { parseQrPosition } from "../../components/dashboard/QrPositionPicker";

describe("parseQrPosition", () => {
  it("accepts the four corners the backend understands", () => {
    for (const corner of ["top_left", "top_right", "bottom_left", "bottom_right"]) {
      expect(parseQrPosition(corner)).toBe(corner);
    }
  });

  it("rejects anything else", () => {
    for (const bad of ["center", "", "TOP_LEFT", null, undefined, 3]) {
      expect(parseQrPosition(bad)).toBeNull();
    }
  });
});
