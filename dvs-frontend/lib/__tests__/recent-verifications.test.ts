import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRecentVerifications, rememberVerification } from "../recent-verifications";

describe("Recent Verifications Manager Tests", () => {
  let store: Record<string, string> = {};

  beforeEach(() => {
    store = {};
    const mockStorage = {
      getItem: (key: string) => store[key] || null,
      setItem: (key: string, value: string) => {
        store[key] = String(value);
      },
      clear: () => {
        store = {};
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    };
    vi.stubGlobal("window", { localStorage: mockStorage });
    vi.stubGlobal("localStorage", mockStorage);
  });

  it("returns empty array when localStorage is empty", () => {
    expect(getRecentVerifications()).toEqual([]);
  });

  it("stores and retrieves a document ID", () => {
    rememberVerification("DTC-DIP-2026-000001");
    expect(getRecentVerifications()).toEqual(["DTC-DIP-2026-000001"]);
  });

  it("limits recent verifications list to max 3 items, dropping oldest", () => {
    const ids = ["ID-1", "ID-2", "ID-3", "ID-4"];
    ids.forEach((id) => rememberVerification(id));
    expect(getRecentVerifications()).toEqual(["ID-4", "ID-3", "ID-2"]);
  });

  it("moves duplicate entry to the front without adding duplicate", () => {
    rememberVerification("ID-A");
    rememberVerification("ID-B");
    rememberVerification("ID-A");
    expect(getRecentVerifications()).toEqual(["ID-A", "ID-B"]);
  });
});
