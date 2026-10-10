import { describe, expect, it } from "vitest";
import { initialPinnedState } from "../hooks/useCollapsibleSidebar";

describe("initialPinnedState", () => {
  it("starts expanded for a new visitor on a wide screen", () => {
    expect(initialPinnedState(null, true)).toBe(true);
  });

  it("starts collapsed for a new visitor on a small screen", () => {
    expect(initialPinnedState(null, false)).toBe(false);
  });

  it("always respects a saved choice, whatever the screen", () => {
    expect(initialPinnedState("0", true)).toBe(false);
    expect(initialPinnedState("1", false)).toBe(true);
  });

  it("ignores a saved value it does not understand", () => {
    expect(initialPinnedState("maybe", true)).toBe(true);
    expect(initialPinnedState("maybe", false)).toBe(false);
  });
});
