"use client";

import { useState } from "react";
import TextField from "@/components/form/TextField";
import { STUDENT_LEVELS, missingForNewStudent } from "@/lib/student-levels";
import { getStudent, peopleNamed, registerStudent, type Student, type StudentListItem } from "@/lib/services/students";

export type PersonDefaults = { program: string; level: string; department: string };
export const NO_DEFAULTS: PersonDefaults = { program: "", level: "", department: "" };

type NewPersonFormProps = {
  /** What the document says, so nobody types it again. */
  initialName: string;
  initialNumber?: string;
  /** The course and level of the last person added: a class usually shares them. */
  defaults?: PersonDefaults;
  onReady: (person: Student, defaults: PersonDefaults) => void;
  onCancel: () => void;
};

/** Puts one person on the student register without leaving the page, and offers anyone already there with the same name. */
export default function NewPersonForm({ initialName, initialNumber = "", defaults = NO_DEFAULTS, onReady, onCancel }: NewPersonFormProps) {
  const [person, setPerson] = useState({ full_name: initialName, student_number: initialNumber, email: "", ...defaults });
  const [same, setSame] = useState<StudentListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const kept = { program: person.program.trim(), level: person.level, department: person.department.trim() };

  function change(values: Partial<typeof person>) {
    if (values.full_name !== undefined) setSame(null);
    setProblem(null);
    setPerson((current) => ({ ...current, ...values }));
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "This person could not be added.");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const missing = missingForNewStudent(person);
    if (missing) {
      setProblem(missing);
      return;
    }
    void run(async () => {
      if (same === null) {
        const found = await peopleNamed(person.full_name);
        if (found.length > 0) {
          setSame(found);
          return;
        }
      }
      const created = await registerStudent({
        full_name: person.full_name.trim(),
        student_number: person.student_number.trim() || undefined,
        email: person.email.trim(),
        program: kept.program,
        level: kept.level,
        department: kept.department || undefined,
      });
      onReady(created, kept);
    });
  }

  return (
    <div
      role="group"
      aria-label="Add a new person"
      className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/50 p-4"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          if (!busy) add();
        }
      }}
    >
      <p className="text-sm font-semibold text-slate-900">Add a new person</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label="Full name *" value={person.full_name} maxLength={200} onChange={(full_name) => change({ full_name })} />
        <TextField label="Email *" type="email" value={person.email} maxLength={200} onChange={(email) => change({ email })} />
        <TextField label="Program / Course *" value={person.program} maxLength={200} onChange={(program) => change({ program })} />
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Level *</span>
          <select className="input bg-white" value={person.level} onChange={(event) => change({ level: event.target.value })}>
            <option value="">Select level</option>
            {STUDENT_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <TextField label="Student number" value={person.student_number} maxLength={80} placeholder="Leave empty for an automatic number" onChange={(student_number) => change({ student_number })} />
        <TextField label="Department" value={person.department} maxLength={120} onChange={(department) => change({ department })} />
      </div>
      <p className="text-xs text-slate-600">
        The email lets this person open their documents. If they have none, use Register One by One and choose “Issue without profile” with a PIN.
      </p>
      {same && same.length > 0 && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Somebody with this name is already on the register. Is it the same person?</p>
          {same.map((student) => (
            <button
              key={student.id}
              type="button"
              disabled={busy}
              className="btn btn-outline min-h-11 w-full justify-start bg-white text-left text-sm"
              onClick={() => void run(async () => onReady(await getStudent(student.id), kept))}
            >
              Yes, use {student.full_name} · {student.student_number}
            </button>
          ))}
        </div>
      )}
      {problem && <p role="alert" className="text-sm font-medium text-red-700">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary min-h-11 text-sm" disabled={busy} onClick={add}>
          {busy ? "Please wait…" : same && same.length > 0 ? "No, add a different person" : "Add and use this person"}
        </button>
        <button type="button" className="btn btn-outline min-h-11 text-sm" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
