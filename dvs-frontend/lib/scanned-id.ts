/**
 * What a scanned QR code is allowed to do: give us a document ID, nothing more.
 *
 * The camera can be pointed at any code, including one a stranger printed. So the scanned text is
 * never opened as a link. We only take a document ID out of it (from a DDVS verify link, or the ID
 * on its own), check that it looks like an ID, and open our own verify page for it.
 */
const DOCUMENT_ID = /^[A-Za-z0-9][A-Za-z0-9._\-/]{2,79}$/;

function safeDecode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export function documentIdFromScan(scanned: string): string | null {
  const text = (scanned ?? "").trim();
  if (!text || text.length > 400) return null;

  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    const at = parts.findIndex((part) => part.toLowerCase() === "verify");
    if (at === -1 || at === parts.length - 1) return null;
    const decoded = parts.slice(at + 1).map(safeDecode);
    if (decoded.some((part) => part === null)) return null;
    const id = decoded.join("/");
    return DOCUMENT_ID.test(id) && !id.includes("..") ? id : null;
  }

  // Not a link: accept it only if it is shaped like a document ID by itself.
  return DOCUMENT_ID.test(text) && !text.includes("..") && !text.includes("//") ? text : null;
}
