import { describe, expect, it } from "vitest";
import { readStudentDocumentsPage } from "../services/student_portal";

const doc = (id: string) => ({ public_document_id: id }) as never;

describe("reading the student's documents", () => {
  it("understands the page the server sends (this crashed the whole portal when it expected a bare list)", () => {
    const page = readStudentDocumentsPage({
      documents: [doc("A"), doc("B")],
      pagination: { total: 120, limit: 100, offset: 0, has_more: true },
    });
    expect(page.documents).toHaveLength(2);
    expect(page.hasMore).toBe(true);
  });

  it("still understands a plain list", () => {
    expect(readStudentDocumentsPage([doc("A")])).toEqual({ documents: [doc("A")], hasMore: false });
  });

  it("shows an empty list, not a crash, for anything unexpected", () => {
    for (const odd of [null, undefined, {}, { documents: null }, "oops", 42]) {
      expect(readStudentDocumentsPage(odd)).toEqual({ documents: [], hasMore: false });
    }
  });

  it("says when there is another page", () => {
    expect(readStudentDocumentsPage({ documents: [doc("A")], pagination: { total: 1, limit: 100, offset: 0, has_more: false } }).hasMore).toBe(false);
  });
});
