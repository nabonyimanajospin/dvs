import { describe, expect, it } from "vitest";
import { initialPinnedState } from "../hooks/useCollapsibleSidebar";

describe("initialPinnedState", () => {
  it("starts as the narrow rail for a new visitor, whatever the screen", () => {
    expect(initialPinnedState(null)).toBe(false);
  });

  it("stays pinned open only when the person chose to keep it open", () => {
    expect(initialPinnedState("1")).toBe(true);
    expect(initialPinnedState("0")).toBe(false);
  });

  it("ignores a saved value it does not understand", () => {
    expect(initialPinnedState("maybe")).toBe(false);
  });
});
