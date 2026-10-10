import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSavedQrPosition, parseQrPosition } from "../../components/dashboard/QrPositionPicker";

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

describe("loadSavedQrPosition", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the saved corner when it is valid", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "top_right" } });
    expect(loadSavedQrPosition()).toBe("top_right");
  });

  it("ignores a saved value that is not a corner", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "somewhere" } });
    expect(loadSavedQrPosition()).toBeNull();
  });

  it("does not fail when the browser blocks storage", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(loadSavedQrPosition()).toBeNull();
  });
});
