import { getCsrfToken, resolveApiBase } from "@/lib/api";

export type DownloadKind = "print" | "zip";
export type DownloadOutcome = { included: number; missing: number };

/** What to tell the person after a download. A missing document is always an error, never a quiet success. */
export function describeDownload(outcome: DownloadOutcome, kind: DownloadKind): { text: string; ok: boolean } {
  if (outcome.missing > 0) {
    const what = `${outcome.missing} document${outcome.missing === 1 ? " was" : "s were"} NOT included`;
    const where =
      kind === "zip"
        ? "Open NOT-INCLUDED.txt inside the ZIP to see which."
        : "Download the ZIP as well to see which ones (it lists them in NOT-INCLUDED.txt).";
    return { ok: false, text: `${what}, so this set is not complete. ${where}` };
  }
  const count = `${outcome.included} document${outcome.included === 1 ? "" : "s"}`;
  return {
    ok: true,
    text:
      kind === "print"
        ? outcome.included === 1
          ? "The official PDF was downloaded. It is the issued file: you can send it to the holder or print it."
          : `Your printing PDF with ${count} is ready. Print it from your PDF viewer; give holders their own official files.`
        : `Your ZIP with ${count} was downloaded.`,
  };
}

function fileNameFrom(res: Response, fallback: string): string {
  const header = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match ? match[1] : fallback;
}

async function saveAsFile(res: Response, fallbackName: string): Promise<DownloadOutcome> {
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error(problem?.error?.message || problem?.detail || "The download could not be prepared.");
  }
  const outcome: DownloadOutcome = {
    included: Number(res.headers.get("x-included-count") ?? 0),
    missing: Number(res.headers.get("x-missing-count") ?? 0),
  };
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameFrom(res, fallbackName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return outcome;
}

export async function downloadBatchDocuments(batchId: string, kind: DownloadKind): Promise<DownloadOutcome> {
  const route = kind === "print" ? "download-print" : "download-zip";
  const res = await fetch(`${resolveApiBase()}/batches/${encodeURIComponent(batchId)}/${route}`, {
    credentials: "include",
    cache: "no-store",
  });
  return saveAsFile(res, kind === "print" ? "documents-to-print.pdf" : "documents.zip");
}

export async function downloadChosenDocuments(documentIds: string[], kind: DownloadKind): Promise<DownloadOutcome> {
  const route = kind === "print" ? "download-print-pdf" : "download-stamped-zip";
  // The server rejects any POST that does not carry the security token that matches the cookie.
  const csrf = getCsrfToken(`/documents/bulk/${route}`);
  const res = await fetch(`${resolveApiBase()}/documents/bulk/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    credentials: "include",
    body: JSON.stringify({ public_document_ids: documentIds }),
  });
  return saveAsFile(res, kind === "print" ? "documents-to-print.pdf" : "documents.zip");
}
