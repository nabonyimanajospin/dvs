"use client";

import { useState } from "react";
import type { CertificateStudent } from "@/lib/services/documents";
import { addStudentEmail } from "@/lib/services/students";
import { showToast } from "@/lib/toast";

type MissingEmailsProps = {
  /** People in this batch without an email and without a PIN chosen for them. */
  people: CertificateStudent[];
  onEmail: (studentNumber: string, email: string) => void;
  onPin: (studentNumbers: string[]) => void;
};

/** Everyone who could not open their document yet, put right here instead of failing at the last step. */
export default function MissingEmails({ people, onEmail, onPin }: MissingEmailsProps) {
  if (people.length === 0) return null;
  return (
    <section aria-label="People without an email" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p>
        <strong>{people.length === 1 ? "1 person has no email." : `${people.length} people have no email.`}</strong>{" "}
        Each person needs an email or a PIN to open their document. Add the email here, or let DDVS create a 6-digit PIN that you will see once, after registering.
      </p>
      <button type="button" className="btn btn-primary min-h-11 text-sm" onClick={() => onPin(people.map((person) => person.student_number))}>
        {people.length === 1 ? "Create a PIN" : `Create a PIN for all ${people.length}`}
      </button>
      <ul className="max-h-80 space-y-2 overflow-y-auto">
        {people.map((person) => <Row key={person.student_number} person={person} onEmail={onEmail} onPin={onPin} />)}
      </ul>
    </section>
  );
}

function Row({ person, onEmail, onPin }: { person: CertificateStudent } & Pick<MissingEmailsProps, "onEmail" | "onPin">) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const saved = await addStudentEmail(person.id, email.trim());
      showToast(`The email of ${person.full_name} is saved on the student register.`, "success");
      onEmail(person.student_number, saved.email);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The email could not be saved.", "error");
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-white p-3 sm:flex-row sm:items-center">
      <span className="min-w-0 flex-1 break-words">
        <span className="font-semibold text-slate-900">{person.full_name}</span>
        <span className="block text-xs text-slate-500">{person.student_number}</span>
      </span>
      <form className="flex flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <input
          className="input min-w-0 flex-1"
          type="email"
          required
          aria-label={`Email of ${person.full_name}`}
          placeholder="name@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="btn btn-outline min-h-11 shrink-0 text-sm" disabled={busy || !email.trim()}>{busy ? "Saving…" : "Save email"}</button>
      </form>
      <button type="button" className="btn btn-outline min-h-11 shrink-0 text-sm" onClick={() => onPin([person.student_number])}>PIN instead</button>
    </li>
  );
}
