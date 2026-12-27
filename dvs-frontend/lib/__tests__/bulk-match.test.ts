import { describe, expect, it } from "vitest";
import type { CertificateProposal, CertificateStudent } from "../services/documents";
import {
  afterRegistration,
  alreadyRegistered,
  assignInOrder,
  blankFiles,
  buildAssignments,
  giveToPeople,
  identicalCopies,
  inGroup,
  isReady,
  itemsFromProposals,
  keepFirst,
  leaveOut,
  leaveOutPending,
  peopleWithoutAccess,
  putBack,
  rematchPending,
  setPerson,
  setType,
  sharedWith,
  survivorOf,
  typeTaken,
  unreadableFiles,
  useInstead,
} from "../bulk-match";

function proposal(filename: string, decision: string, studentNumber: string | null = null): CertificateProposal {
  return {
    filename,
    sha256: filename,
    extracted_name: null,
    extracted_student_number: null,
    document_type: "CRT",
    document_type_label: "Certificate",
    decision,
    confidence: 0,
    student_number: studentNumber,
    student_name: null,
    student_email: null,
    reason: "",
    alternatives: [],
  };
}

const people: CertificateStudent[] = ["A1", "B2", "C3"].map((number) => ({
  id: `id-${number}`,
  student_number: number,
  full_name: `Person ${number}`,
  email: null,
  department: null,
}));

describe("itemsFromProposals", () => {
  it("pairs only certain matches and holds copies and unknowns", () => {
    const items = itemsFromProposals([
      proposal("a.pdf", "matched", "A1"),
      proposal("b.pdf", "duplicate-file"),
      proposal("c.pdf", "unmatched"),
      proposal("d.pdf", "blank"),
    ]);
    expect(items.map((item) => item.status)).toEqual(["kept", "left-out", "pending", "pending"]);
    expect(items[0].studentNumber).toBe("A1");
  });
});

describe("pairing rules", () => {
  const base = () => itemsFromProposals([proposal("a.pdf", "matched", "A1"), proposal("b.pdf", "unmatched")]);

  it("never gives one person the same type twice", () => {
    expect(typeTaken(base(), "b.pdf", "A1", "CRT")).toBe(true);
    const unchanged = setPerson(base(), "b.pdf", "A1", "CRT");
    expect(unchanged[1].status).toBe("pending");
    expect(setPerson(base(), "b.pdf", "A1", "DEG")[1].status).toBe("kept");
  });

  it("refuses a type change that would collide", () => {
    const items = setPerson(base(), "b.pdf", "A1", "DEG");
    expect(setType(items, "b.pdf", "CRT")[1].documentType).toBe("DEG");
  });

  it("lets a file be left out and brought back", () => {
    const out = leaveOut(base(), "a.pdf");
    expect(isReady(out[0])).toBe(false);
    expect(inGroup(out[0], "out")).toBe(true);
    const back = putBack(out, "a.pdf");
    expect(back[0].status).toBe("kept");
    expect(back[0].studentNumber).toBe("A1");
  });

  it("brings an unmatched file back as a choice, not a guess", () => {
    const out = leaveOut(base(), "b.pdf");
    expect(putBack(out, "b.pdf")[1].status).toBe("pending");
  });

  it("leaves out only the undecided ones", () => {
    const out = leaveOutPending(base());
    expect(out.map((item) => item.status)).toEqual(["kept", "left-out"]);
  });

  it("lets a file win over another file for the same person and type", () => {
    const items = useInstead(base(), "b.pdf", "A1", "CRT");
    expect(items[0].status).toBe("left-out");
    expect(items[1].studentNumber).toBe("A1");
  });
});

describe("giveToPeople", () => {
  it("turns one file into one row per person and marks it shared", () => {
    const items = giveToPeople(itemsFromProposals([proposal("g.pdf", "blank")]), "g.pdf", ["A1", "B2"], "CRT");
    expect(items).toHaveLength(2);
    expect(items.every((item) => isReady(item) && item.shared && item.filename === "g.pdf")).toBe(true);
    expect(new Set(items.map((item) => item.key)).size).toBe(2);
  });

  it("skips people who already have the type and keeps the row if nobody is left", () => {
    const start = itemsFromProposals([proposal("a.pdf", "matched", "A1"), proposal("g.pdf", "blank")]);
    const items = giveToPeople(start, "g.pdf", ["A1", "B2"], "CRT");
    expect(items.map((item) => item.studentNumber)).toEqual(["A1", "B2"]);
    expect(giveToPeople(start, "g.pdf", ["A1"], "CRT")).toBe(start);
  });

  it("is not marked shared when it goes to one person", () => {
    const items = giveToPeople(itemsFromProposals([proposal("g.pdf", "blank")]), "g.pdf", ["A1"], "CRT");
    expect(items[0].shared).toBe(false);
  });
});

describe("assignInOrder", () => {
  it("pairs only unnamed files, in register order, skipping people who have the type", () => {
    const items = itemsFromProposals([
      proposal("a.pdf", "matched", "A1"),
      proposal("x.pdf", "blank"),
      proposal("y.pdf", "blank"),
      proposal("z.pdf", "unmatched"),
    ]);
    const result = assignInOrder(items, people);
    expect(result.map((item) => item.studentNumber)).toEqual(["A1", "B2", "C3", null]);
    expect(result[3].status).toBe("pending");
  });
});

describe("buildAssignments", () => {
  it("sends only ready rows, with the corner and the shared flag", () => {
    const items = giveToPeople(
      itemsFromProposals([proposal("g.pdf", "blank"), proposal("u.pdf", "unmatched")]),
      "g.pdf",
      ["A1", "B2"],
      "CRT",
    );
    expect(buildAssignments(items, "top_left")).toEqual([
      { filename: "g.pdf", student_number: "A1", document_type: "CRT", qr_position: "top_left", shared: true, expires_at: null },
      { filename: "g.pdf", student_number: "B2", document_type: "CRT", qr_position: "top_left", shared: true, expires_at: null },
    ]);
  });
});

describe("identical copies, blank files and shared files", () => {
  const start = () =>
    itemsFromProposals([
      proposal("one.pdf", "matched", "A1"),
      proposal("copy.pdf", "duplicate-file"),
      proposal("empty.pdf", "empty-file"),
      proposal("g.pdf", "blank"),
    ]);

  it("sets identical copies aside without deleting them, and they can be brought back", () => {
    const items = start();
    expect(identicalCopies(items).map((item) => item.filename)).toEqual(["copy.pdf"]);
    expect(items[1].status).toBe("left-out");
    expect(putBack(items, "copy.pdf")[1].status).toBe("pending");
  });

  it("never lets a blank PDF back in", () => {
    const items = start();
    expect(blankFiles(items).map((item) => item.filename)).toEqual(["empty.pdf"]);
    expect(items[2].status).toBe("left-out");
    expect(putBack(items, "empty.pdf")).toBe(items);
  });

  it("counts and filters the people one shared file goes to", () => {
    const items = giveToPeople(start(), "g.pdf", ["A1", "B2", "C3"], "DEG");
    expect(sharedWith(items, "g.pdf")).toBe(3);
    expect(items.filter((item) => inGroup(item, "shared"))).toHaveLength(3);
    expect(sharedWith(items, "one.pdf")).toBe(0);
  });
});

describe("unreadable files and the file a copy was set aside for", () => {
  it("sets an unreadable file aside, names it, and never lets it back in", () => {
    const items = itemsFromProposals([proposal("ok.pdf", "matched", "A1"), proposal("locked.pdf", "unreadable")]);
    expect(unreadableFiles(items).map((item) => item.filename)).toEqual(["locked.pdf"]);
    expect(items[1].status).toBe("left-out");
    expect(putBack(items, "locked.pdf")).toBe(items);
  });

  it("finds the file that stays when copies are removed", () => {
    const first = { ...proposal("one.pdf", "blank"), sha256: "same" };
    const copy = { ...proposal("two.pdf", "duplicate-file"), sha256: "same" };
    const other = { ...proposal("other.pdf", "blank"), sha256: "different" };
    const items = itemsFromProposals([first, copy, other]);
    expect(survivorOf(items, items[1])?.filename).toBe("one.pdf");
    expect(survivorOf(items, items[2])).toBeNull();
  });
});

describe("keepFirst", () => {
  it("keeps the first N ready documents and leaves out the rest, which can be put back", () => {
    const items = itemsFromProposals([
      proposal("a.pdf", "matched", "A1"),
      proposal("b.pdf", "matched", "B2"),
      proposal("c.pdf", "unmatched"),
      proposal("d.pdf", "matched", "C3"),
    ]);
    const kept = keepFirst(items, 2);
    expect(kept.map((item) => item.status)).toEqual(["kept", "kept", "pending", "left-out"]);
    expect(putBack(kept, "d.pdf")[3].status).toBe("kept");
    expect(keepFirst(items, 10).filter(isReady)).toHaveLength(3);
  });
});

describe("files that are already registered", () => {
  it("are set aside, named, and never let back in", () => {
    const registered = { ...proposal("old.pdf", "already-registered"), existing_document_id: "AUCA-CRT-2026-ABC" };
    const items = itemsFromProposals([proposal("new.pdf", "matched", "A1"), registered]);
    expect(items[1].status).toBe("left-out");
    expect(alreadyRegistered(items).map((item) => item.proposal.existing_document_id)).toEqual(["AUCA-CRT-2026-ABC"]);
    expect(putBack(items, "old.pdf")).toBe(items);
  });
});

describe("people who could not open their document", () => {
  const items = itemsFromProposals([proposal("a.pdf", "matched", "A1"), proposal("b.pdf", "matched", "B2"), proposal("c.pdf", "blank")]);
  const register = people.map((person) => (person.student_number === "A1" ? { ...person, email: "a@example.com" } : person));

  it("names only people in the batch without an email or a PIN", () => {
    expect(peopleWithoutAccess(items, register, []).map((person) => person.student_number)).toEqual(["B2"]);
    expect(peopleWithoutAccess(items, register, ["B2"])).toEqual([]);
    expect(peopleWithoutAccess(leaveOut(items, "b.pdf"), register, [])).toEqual([]);
  });

  it("asks the server for a PIN only for the people chosen", () => {
    expect(buildAssignments(items, "top_left", null, ["B2"]).map((row) => row.create_pin)).toEqual([undefined, true]);
  });
});

describe("rematchPending", () => {
  it("fills only the files that still wait, and never gives one person the same type twice", () => {
    let items = itemsFromProposals([proposal("a.pdf", "blank"), proposal("b.pdf", "unmatched"), proposal("c.pdf", "unmatched"), proposal("d.pdf", "blank")]);
    items = leaveOut(setPerson(items, "a.pdf", "A1", "CRT"), "d.pdf");
    const next = rematchPending(items, [
      proposal("a.pdf", "matched", "C3"), proposal("b.pdf", "matched", "B2"), proposal("c.pdf", "matched", "A1"), proposal("d.pdf", "matched", "C3"),
    ]);
    expect(next.map((item) => [item.status, item.studentNumber])).toEqual([["kept", "A1"], ["kept", "B2"], ["pending", null], ["left-out", null]]);
  });
});

describe("afterRegistration", () => {
  it("never sends an issued document again and puts a failed one back with its reason", () => {
    const items = itemsFromProposals([proposal("a.pdf", "matched", "A1"), proposal("b.pdf", "matched", "B2"), proposal("c.pdf", "duplicate-file")]);
    const row = { holder_name: "Person A1", document_type: "CRT", department: "", issue_year: 2026, grade_class: null, qr_public_url: null, status: "active" };
    const next = afterRegistration(items, ["a.pdf", "b.pdf"], {
      registered: [{ ...row, row: 1, public_document_id: "X-CRT-2026-1" }],
      failed: [{ row: 2, error: "This PDF is blank." }],
    });
    expect(next.map((item) => item.status)).toEqual(["left-out", "pending", "left-out"]);
    expect(next[0].proposal.existing_document_id).toBe("X-CRT-2026-1");
    expect(putBack(next, "a.pdf")).toBe(next);
    expect(next[1].proposal.reason).toContain("blank");
    expect(buildAssignments(next, "top_left")).toEqual([]);
  });
});
