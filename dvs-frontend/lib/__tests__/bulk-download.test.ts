import { afterEach, describe, expect, it, vi } from "vitest";
import { describeDownload, downloadChosenDocuments } from "../bulk-download";

describe("describeDownload", () => {
  it("is a plain success when everything was included", () => {
    expect(describeDownload({ included: 12, missing: 0 }, "print")).toEqual({
      ok: true,
      text: "Your printing PDF with 12 documents is ready. Print it from your PDF viewer; give holders their own official files.",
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

describe("downloadChosenDocuments", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the security token with the request, as the server requires for every POST", async () => {
    const seen: { headers: Record<string, string> }[] = [];
    vi.stubGlobal("document", { cookie: "theme=light; csrf_token=abc%20123" });
    vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string> }) => {
      seen.push(init);
      return { ok: false, json: async () => ({ error: { message: "stop here" } }) };
    });
    await expect(downloadChosenDocuments(["DOC-1", "DOC-2"], "print")).rejects.toThrow("stop here");
    await expect(downloadChosenDocuments(["DOC-1"], "zip")).rejects.toThrow("stop here");
    expect(seen).toHaveLength(2);
    for (const request of seen) expect(request.headers["X-CSRF-Token"]).toBe("abc 123");
  });
});
