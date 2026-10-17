import { describe, expect, it } from "vitest";
import { explainFailure, resultHeadline } from "../bulk-failures";

describe("explainFailure", () => {
  it("turns the server's duplicate message into advice and keeps the existing ID", () => {
    const explained = explainFailure("Already registered - existing ID: AUCA-CRT-2026-B10E34CEDFBA");
    expect(explained.title).toBe("This person already has this document");
    expect(explained.existingId).toBe("AUCA-CRT-2026-B10E34CEDFBA");
    expect(explained.advice).toMatch(/type, department and year/);
  });

  it("recognises an exact file that is already registered", () => {
    const explained = explainFailure("This exact PDF file has already been registered. Document ID: KLI-CRT-2026-0001");
    expect(explained.title).toBe("This exact file is already registered");
    expect(explained.existingId).toBe("KLI-CRT-2026-0001");
  });

  it("explains the other common causes in plain words", () => {
    expect(explainFailure("Student X-1 is not on the register. A certificate cannot create a person.").title).toMatch(/not on the student register/);
    expect(explainFailure("Aline already has this type of certificate in this batch.").title).toMatch(/already has this type in the batch/);
    expect(explainFailure("The validity end date is not valid. It must be in the future.").title).toMatch(/validity date/);
    expect(explainFailure("Monthly document limit reached (150). Upgrade your plan or wait until next month.").title).toMatch(/limit/);
  });

  it("falls back to the server's own words when it does not know the cause", () => {
    const explained = explainFailure("Something unusual happened");
    expect(explained.title).toBe("Something unusual happened");
    expect(explained.existingId).toBeNull();
  });
});

describe("resultHeadline", () => {
  it("never celebrates when nothing was registered", () => {
    expect(resultHeadline(0, 1)).toEqual({ text: "Nothing was registered", tone: "bad" });
    expect(resultHeadline(0, 0).tone).toBe("bad");
  });
  it("says how many need attention when some were registered", () => {
    expect(resultHeadline(3, 1)).toEqual({ text: "3 documents registered, 1 needs attention", tone: "warn" });
  });
  it("celebrates only a clean result", () => {
    expect(resultHeadline(2, 0)).toEqual({ text: "2 documents registered & stamped", tone: "good" });
  });
});
