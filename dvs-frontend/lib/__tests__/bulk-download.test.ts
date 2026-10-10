import { describe, expect, it } from "vitest";
import { describeDownload } from "../bulk-download";

describe("describeDownload", () => {
  it("is a plain success when everything was included", () => {
    expect(describeDownload({ included: 12, missing: 0 }, "print")).toEqual({
      ok: true,
      text: "Your PDF with 12 documents is ready. Open it and print it from your PDF viewer.",
    });
    expect(describeDownload({ included: 1, missing: 0 }, "zip").text).toBe("Your ZIP with 1 document was downloaded.");
  });

  it("is an error, never a quiet success, when anything was left out", () => {
    const zip = describeDownload({ included: 9, missing: 1 }, "zip");
    expect(zip.ok).toBe(false);
    expect(zip.text).toContain("1 document was NOT included");
    expect(zip.text).toContain("NOT-INCLUDED.txt inside the ZIP");

    const print = describeDownload({ included: 8, missing: 3 }, "print");
    expect(print.ok).toBe(false);
    expect(print.text).toContain("3 documents were NOT included");
    expect(print.text).toContain("Download the ZIP as well");
  });
});
