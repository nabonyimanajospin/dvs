import type { BulkResult, CertificateProposal, CertificateStudent } from "@/lib/services/documents";
import { explainFailure } from "@/lib/bulk-failures";

/**
 * The rules for pairing uploaded certificates with people, kept free of React so they can be tested.
 *
 * One row is one document that will be issued. A file normally makes one row; "same for many"
 * turns one file into several rows (one per person), each of which gets its own ID, signature and QR.
 */
export type MatchStatus = "pending" | "kept" | "left-out";

export type MatchItem = {
  key: string;
  filename: string;
  proposal: CertificateProposal;
  status: MatchStatus;
  studentNumber: string | null;
  documentType: string;
  /** True for the rows made by "same for many". */
  shared: boolean;
};

export type MatchFilter = "all" | "attention" | "ready" | "shared" | "out";

export function itemsFromProposals(proposals: CertificateProposal[]): MatchItem[] {
  return proposals.map((proposal) => {
    const base = {
      key: proposal.filename,
      filename: proposal.filename,
      proposal,
      documentType: proposal.document_type,
      shared: false,
    };
    if (proposal.decision === "matched" && proposal.student_number) {
      return { ...base, status: "kept" as const, studentNumber: proposal.student_number };
    }
    if (["duplicate-file", "empty-file", "unreadable", "already-registered"].includes(proposal.decision)) {
      return { ...base, status: "left-out" as const, studentNumber: null };
    }
    return { ...base, status: "pending" as const, studentNumber: null };
  });
}

export function isReady(item: MatchItem): boolean {
  return item.status === "kept" && Boolean(item.studentNumber);
}

export function inGroup(item: MatchItem, filter: MatchFilter): boolean {
  if (filter === "attention") return item.status === "pending";
  if (filter === "ready") return isReady(item);
  if (filter === "shared") return item.shared;
  if (filter === "out") return item.status === "left-out";
  return true;
}

/** Another row already gives this person this type of document. */
export function typeTaken(items: MatchItem[], keepKey: string, studentNumber: string, documentType: string): boolean {
  return items.some(
    (item) =>
      item.key !== keepKey && isReady(item) && item.studentNumber === studentNumber && item.documentType === documentType,
  );
}

function replace(items: MatchItem[], key: string, change: Partial<MatchItem>): MatchItem[] {
  return items.map((item) => (item.key === key ? { ...item, ...change } : item));
}

export function setPerson(items: MatchItem[], key: string, studentNumber: string, documentType: string): MatchItem[] {
  if (typeTaken(items, key, studentNumber, documentType)) return items;
  return replace(items, key, { status: "kept", studentNumber, documentType });
}

export function setType(items: MatchItem[], key: string, documentType: string): MatchItem[] {
  const target = items.find((item) => item.key === key);
  if (!target) return items;
  if (target.studentNumber && typeTaken(items, key, target.studentNumber, documentType)) return items;
  return replace(items, key, { documentType });
}

export function leaveOut(items: MatchItem[], key: string): MatchItem[] {
  return replace(items, key, { status: "left-out", studentNumber: null });
}

export function leaveOutPending(items: MatchItem[]): MatchItem[] {
  return items.map((item) => (item.status === "pending" ? { ...item, status: "left-out" as const, studentNumber: null } : item));
}

/** Bring a left-out file back. A certain match returns as paired; everything else asks for a choice again. */
export function putBack(items: MatchItem[], key: string): MatchItem[] {
  const target = items.find((item) => item.key === key);
  if (!target) return items;
  const { proposal } = target;
  // A blank or unreadable PDF can never be issued, so it cannot be brought back.
  if (["empty-file", "unreadable", "already-registered"].includes(proposal.decision)) return items;
  if (!target.shared && proposal.decision === "matched" && proposal.student_number) {
    if (typeTaken(items, key, proposal.student_number, target.documentType)) {
      return replace(items, key, { status: "pending", studentNumber: null });
    }
    return replace(items, key, { status: "kept", studentNumber: proposal.student_number });
  }
  return replace(items, key, { status: "pending", studentNumber: null });
}

/** This file wins over any other file that was paired with the same person and type. */
export function useInstead(items: MatchItem[], key: string, studentNumber: string, documentType: string): MatchItem[] {
  return items.map((item) => {
    if (item.key === key) return { ...item, status: "kept" as const, studentNumber, documentType };
    if (isReady(item) && item.studentNumber === studentNumber && item.documentType === documentType) {
      return { ...item, status: "left-out" as const, studentNumber: null };
    }
    return item;
  });
}

/** One file for many people: the row is replaced by one row per person who does not already have that type. */
export function giveToPeople(items: MatchItem[], key: string, studentNumbers: string[], documentType: string): MatchItem[] {
  const source = items.find((item) => item.key === key);
  if (!source) return items;
  const unique = [...new Set(studentNumbers)].filter((number) => !typeTaken(items, key, number, documentType));
  if (unique.length === 0) return items;
  const copies: MatchItem[] = unique.map((studentNumber) => ({
    ...source,
    key: `${source.filename}::${studentNumber}`,
    status: "kept",
    studentNumber,
    documentType,
    shared: unique.length > 1,
  }));
  return items.flatMap((item) => (item.key === key ? copies : [item]));
}

/** Unnamed files get the next registered people, in list order, who do not already have that type. */
export function assignInOrder(items: MatchItem[], students: CertificateStudent[]): MatchItem[] {
  const used = new Set(items.filter(isReady).map((item) => `${item.studentNumber}|${item.documentType}`));
  return items.map((item) => {
    if (item.status !== "pending" || item.proposal.decision !== "blank") return item;
    const person = students.find((candidate) => !used.has(`${candidate.student_number}|${item.documentType}`));
    if (!person) return item;
    used.add(`${person.student_number}|${item.documentType}`);
    return { ...item, status: "kept" as const, studentNumber: person.student_number };
  });
}

/** How many people one shared file is going to (1 when it is not shared). */
export function sharedWith(items: MatchItem[], filename: string): number {
  return items.filter((item) => item.shared && item.filename === filename && isReady(item)).length;
}

/** Files that were set aside because another uploaded file is byte-for-byte identical. */
export function identicalCopies(items: MatchItem[]): MatchItem[] {
  return items.filter((item) => item.proposal.decision === "duplicate-file" && item.status === "left-out");
}

/** The file an identical copy was set aside for (the one that stays in the batch), if it is still there. */
export function survivorOf(items: MatchItem[], copy: MatchItem): MatchItem | null {
  return (
    items.find(
      (item) => item.key !== copy.key && item.proposal.sha256 === copy.proposal.sha256 && item.proposal.decision !== "duplicate-file",
    ) ?? null
  );
}

/** Files whose exact bytes are already registered by this institution. */
export function alreadyRegistered(items: MatchItem[]): MatchItem[] {
  return items.filter((item) => item.proposal.decision === "already-registered");
}

/** Files that could not be opened (damaged or password-protected). */
export function unreadableFiles(items: MatchItem[]): MatchItem[] {
  return items.filter((item) => item.proposal.decision === "unreadable");
}

/** Files with nothing on any page. */
export function blankFiles(items: MatchItem[]): MatchItem[] {
  return items.filter((item) => item.proposal.decision === "empty-file");
}

/** Keep only the first ``count`` ready documents (in list order); the rest are left out, and can be put back. */
export function keepFirst(items: MatchItem[], count: number): MatchItem[] {
  let kept = 0;
  return items.map((item) => {
    if (!isReady(item)) return item;
    kept += 1;
    return kept <= count ? item : { ...item, status: "left-out" as const, studentNumber: null };
  });
}

/** People who are getting a document but could not open it: no email, and no PIN chosen for them. */
export function peopleWithoutAccess(items: MatchItem[], students: CertificateStudent[], pinFor: string[]): CertificateStudent[] {
  const chosen = new Set(items.filter(isReady).map((item) => item.studentNumber));
  return students.filter((student) => chosen.has(student.student_number) && !student.email && !pinFor.includes(student.student_number));
}

/** People were added to the register meanwhile: only the files still waiting are matched again, every choice made stays. */
export function rematchPending(items: MatchItem[], proposals: CertificateProposal[]): MatchItem[] {
  const fresh = new Map(itemsFromProposals(proposals).map((item) => [item.key, item]));
  let next = items;
  for (const item of items) {
    const found = item.status === "pending" && !item.shared ? fresh.get(item.key) : undefined;
    if (!found) continue;
    const taken = found.studentNumber !== null && typeTaken(next, item.key, found.studentNumber, item.documentType);
    next = replace(next, item.key, {
      proposal: found.proposal,
      status: taken ? "pending" : found.status,
      studentNumber: taken ? null : found.studentNumber,
    });
  }
  return next;
}

/** After a partly successful batch: what is issued is never sent again, and what failed waits for a choice with its reason. */
export function afterRegistration(items: MatchItem[], sentKeys: string[], result: Pick<BulkResult, "registered" | "failed">): MatchItem[] {
  const issued = new Map(result.registered.map((row) => [sentKeys[row.row - 1], row.public_document_id]));
  const failed = new Map(result.failed.map((row) => [sentKeys[row.row - 1], row.error]));
  return items.map((item) => {
    if (issued.has(item.key)) {
      const id = issued.get(item.key);
      return {
        ...item, status: "left-out" as const, studentNumber: null,
        proposal: { ...item.proposal, decision: "already-registered", existing_document_id: id, reason: `Registered as ${id}.` },
      };
    }
    if (failed.has(item.key)) {
      const why = explainFailure(failed.get(item.key) || "");
      return {
        ...item, status: "pending" as const, studentNumber: null,
        proposal: { ...item.proposal, decision: "failed", reason: `${why.title}. ${why.advice}` },
      };
    }
    return item;
  });
}

export type Assignment = {
  filename: string;
  student_number: string;
  document_type: string;
  qr_position: string;
  shared: boolean;
  expires_at: string | null;
  /** Only for somebody without an email. */
  create_pin?: boolean;
};

export function buildAssignments(items: MatchItem[], qrPosition: string, expiresAt: string | null = null, pinFor: string[] = []): Assignment[] {
  return items.filter(isReady).map((item) => ({
    filename: item.filename,
    student_number: item.studentNumber as string,
    document_type: item.documentType,
    qr_position: qrPosition,
    shared: item.shared,
    expires_at: expiresAt,
    ...(pinFor.includes(item.studentNumber as string) ? { create_pin: true } : {}),
  }));
}

export function sameFile(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export const DOCUMENT_TYPES = [
  { code: "DEG", label: "Degree (DEG) — Bachelor, Master, PhD" },
  { code: "CRT", label: "Certificate (CRT) — Completion, Achievement, Diploma" },
  { code: "TRN", label: "Academic Transcript (TRN) — Official Grade Record" },
  { code: "CRS", label: "Course certificate (CRS) — Short Course / Workshop" },
  { code: "LIC", label: "Professional Licence (LIC) — Board Accreditation" },
];

export function typeLabel(code: string): string {
  return DOCUMENT_TYPES.find((type) => type.code === code)?.label ?? code;
}

export function problemTitle(decision: string): string {
  if (decision === "blank") return "This document has no name";
  if (decision === "ambiguous") return "Choose the student ID";
  if (decision === "unmatched") return "This name is not on the register";
  if (decision === "already-has-certificate") return "This person already has this document type";
  if (decision === "duplicate-file") return "This file is a copy of another one";
  if (decision === "empty-file") return "This PDF is blank and cannot be issued";
  if (decision === "unreadable") return "This file could not be opened";
  if (decision === "already-registered") return "This file is already registered";
  if (decision === "failed") return "This document was not registered";
  if (decision === "review") return "The name is close. Choose the person.";
  return "Choose the person";
}
