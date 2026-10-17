/**
 * Why a document in a batch was not registered, in words a registrar can act on.
 * The server's messages are accurate but written for logs; this keeps their facts (and any existing ID) and says what to do.
 */
export type ExplainedFailure = {
  title: string;
  advice: string;
  /** The ID of the document that is already registered, when the message names one. */
  existingId: string | null;
};

const ID = /\b([A-Z0-9]{2,12}(?:-[A-Z0-9]{2,40}){2,})\b/;

export function explainFailure(message: string): ExplainedFailure {
  const text = (message || "").trim();
  const existingId = ID.exec(text)?.[1] ?? null;
  const lower = text.toLowerCase();

  if (lower.includes("exact pdf file has already been registered") || lower.startsWith("this file is identical to")) {
    return {
      title: "This exact file is already registered",
      advice: "The same PDF cannot be registered twice. Leave it out, or open the existing document.",
      existingId,
    };
  }
  if (lower.startsWith("already registered") || lower.includes("already exists")) {
    return {
      title: "This person already has this document",
      advice: "They already have a document of the same type, department and year. Choose a different type, or leave this one out.",
      existingId,
    };
  }
  if (lower.includes("already has this type")) {
    return {
      title: "This person already has this type in the batch",
      advice: "Choose a different document type for one of them, or leave one out.",
      existingId: null,
    };
  }
  if (lower.includes("not on the register")) {
    return { title: "This person is not on the student register", advice: "Add them to the register first, then register this document.", existingId: null };
  }
  if (lower.includes("monthly document limit") || lower.includes("plan has") || lower.includes("trial has")) {
    return { title: "The document limit was reached", advice: "Upgrade the plan, or register fewer documents. Nothing beyond the limit was issued.", existingId: null };
  }
  if (lower.includes("validity end date")) {
    return { title: "The validity date is not valid", advice: "Go back to the Preview step and choose a date in the future.", existingId: null };
  }
  if (lower.includes("blank")) {
    return { title: "This PDF is blank", advice: "A blank sheet cannot be issued. Upload the real certificate.", existingId: null };
  }
  return { title: text || "This document could not be registered", advice: "Fix the cause, or leave this document out and register the rest.", existingId };
}

/** The headline for the result screen: it must never celebrate when nothing was registered. */
export function resultHeadline(registered: number, failed: number): { text: string; tone: "good" | "warn" | "bad" } {
  if (registered === 0) return { text: failed > 0 ? "Nothing was registered" : "No documents were registered", tone: "bad" };
  if (failed > 0) return { text: `${registered} document${registered === 1 ? "" : "s"} registered, ${failed} need${failed === 1 ? "s" : ""} attention`, tone: "warn" };
  return { text: `${registered} document${registered === 1 ? "" : "s"} registered & stamped`, tone: "good" };
}
