"use client";

import { useMemo, useState } from "react";
import type { CertificateStudent } from "@/lib/services/documents";
import { DOCUMENT_TYPES } from "@/lib/bulk-match";
import NewPersonForm, { type PersonDefaults } from "@/components/dashboard/NewPersonForm";
import type { Student } from "@/lib/services/students";
import BulkDialog from "./BulkDialog";

type ShareDialogProps = {
  fileName: string;
  students: CertificateStudent[];
  initialType: string;
  isTaken: (studentNumber: string, documentType: string) => boolean;
  personDefaults: PersonDefaults;
  onAddPerson: (person: Student, defaults: PersonDefaults) => void;
  onClose: () => void;
  onConfirm: (studentNumbers: string[], documentType: string) => void;
};

/** One file, many people: every person ticked gets their own document, ID, signature and QR code. */
export default function ShareDialog({ fileName, students, initialType, isTaken, personDefaults, onAddPerson, onClose, onConfirm }: ShareDialogProps) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [department, setDepartment] = useState("all");
  const [type, setType] = useState(initialType);
  const [chosen, setChosen] = useState<string[]>([]);

  const departments = useMemo(
    () => [...new Set(students.map((student) => student.department).filter((value): value is string => Boolean(value)))].sort(),
    [students],
  );
  const needle = query.trim().toLowerCase();
  const shown = students.filter(
    (student) =>
      (department === "all" || student.department === department) &&
      `${student.full_name} ${student.student_number} ${student.email ?? ""}`.toLowerCase().includes(needle),
  );
  const selectable = shown.filter((student) => !isTaken(student.student_number, type));
  const allShownChosen = selectable.length > 0 && selectable.every((student) => chosen.includes(student.student_number));

  function toggleAll() {
    const numbers = selectable.map((student) => student.student_number);
    setChosen((current) => (allShownChosen ? current.filter((number) => !numbers.includes(number)) : [...new Set([...current, ...numbers])]));
  }

  return (
    <BulkDialog
      wide
      title="Give this document to several people"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={chosen.length === 0} onClick={() => onConfirm(chosen, type)}>
            {chosen.length === 0 ? "Create documents" : `Create ${chosen.length} ${chosen.length === 1 ? "document" : "documents"}`}
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        <strong className="text-slate-900">{fileName}</strong> will be issued once for each person you tick. Every person gets their own ID, signature and QR code.
      </p>
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className="input" aria-label="Search people" placeholder="Search name, student ID or email" value={query} onChange={(event) => setQuery(event.target.value)} />
        <select className="input bg-white" aria-label="Department" value={department} onChange={(event) => setDepartment(event.target.value)}>
          <option value="all">Every department</option>
          {departments.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <select className="input bg-white" aria-label="Document type" value={type} onChange={(event) => { setType(event.target.value); setChosen([]); }}>
          {DOCUMENT_TYPES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
        </select>
      </div>
      <div className="mb-2 flex items-center justify-between text-sm">
        <label className="flex items-center gap-2 font-semibold text-slate-800">
          <input type="checkbox" className="h-4 w-4" checked={allShownChosen} onChange={toggleAll} />
          {department === "all" && !needle ? "Everyone on the register" : `Everyone shown (${selectable.length})`}
        </label>
        <span className="text-xs text-slate-500">{chosen.length} selected</span>
      </div>
      <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
        {shown.map((student) => {
          const taken = isTaken(student.student_number, type);
          return (
            <label key={student.student_number} className={`flex items-center gap-3 px-3 py-2 text-sm ${taken ? "opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
              <input
                type="checkbox"
                className="h-4 w-4"
                disabled={taken}
                checked={chosen.includes(student.student_number)}
                onChange={() => setChosen((current) => (current.includes(student.student_number) ? current.filter((number) => number !== student.student_number) : [...current, student.student_number]))}
              />
              <span className="min-w-0 flex-1">
                <span className="font-semibold text-slate-900">{student.full_name}</span>
                <span className="block truncate text-xs text-slate-500">{student.student_number}{student.department ? ` · ${student.department}` : ""}</span>
              </span>
              {taken && <span className="text-[11px] text-slate-400">already has this type in the batch</span>}
            </label>
          );
        })}
        {shown.length === 0 && <p className="p-6 text-center text-sm text-slate-400">Nobody matches.</p>}
      </div>
      <div className="mt-3">
        {adding ? (
          <NewPersonForm
            initialName={/\d/.test(query) ? "" : query.trim()}
            defaults={personDefaults}
            onReady={(person, defaults) => {
              onAddPerson(person, defaults);
              if (!isTaken(person.student_number, type)) setChosen((current) => [...new Set([...current, person.student_number])]);
              setQuery("");
              setDepartment("all");
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <button type="button" className="btn btn-outline min-h-11 text-sm" onClick={() => setAdding(true)}>Somebody is missing? Add a new person</button>
        )}
      </div>
    </BulkDialog>
  );
}
