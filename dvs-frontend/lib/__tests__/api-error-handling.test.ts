import { describe, expect, it } from "vitest";
import { errorToUserMessage, httpStatusUserMessage, toUserFacingError } from "../user-facing-errors";

describe("API Error Handling Unit Tests", () => {
  it("converts technical localhost URL errors into user-friendly message", () => {
    const err = new Error("Unable to reach http://127.0.0.1:8000/api/v1");
    const msg = errorToUserMessage(err, "verify");
    expect(msg).toContain("could not load this verification");
  });

  it("handles technical localhost/IP error messages cleanly", () => {
    const msg = toUserFacingError("Unable to reach http://127.0.0.1:8000/api/v1", "general");
    expect(msg).toContain("could not connect to DDVS right now");
  });

  it("maps HTTP status codes to plain-language user messages", () => {
    expect(httpStatusUserMessage(429)).toContain("Too many attempts");
    expect(httpStatusUserMessage(500)).toContain("temporarily unavailable");
    expect(httpStatusUserMessage(404)).toContain("could not be found");
  });

  it("safely handles null or undefined without throwing exceptions", () => {
    expect(() => errorToUserMessage(null)).not.toThrow();
    expect(() => errorToUserMessage(undefined)).not.toThrow();
    expect(errorToUserMessage(null, "general")).toBeDefined();
  });
});
