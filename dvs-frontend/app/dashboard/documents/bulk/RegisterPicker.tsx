"use client";

import { useEffect, useState } from "react";
import NewPersonForm, { NO_DEFAULTS, type PersonDefaults } from "@/components/dashboard/NewPersonForm";
import { listStudentPage, type StudentListItem } from "@/lib/services/students";

type RegisterPickerProps = {
  disabled: boolean;
  onPick: (studentId: string) => void;
};

/** Finds anyone on the student register, or adds them, for a document of a saved batch. */
export default function RegisterPicker({ disabled, onPick }: RegisterPickerProps) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<StudentListItem[]>([]);
  const [searched, setSearched] = useState("");
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [defaults, setDefaults] = useState<PersonDefaults>(NO_DEFAULTS);
  const search = query.trim();

  useEffect(() => {
    if (search.length < 2) return;
    let cancelled = false;
    const wait = setTimeout(() => {
      listStudentPage({ search, limit: 20 })
        .then((page) => { if (!cancelled) { setPeople(page.items); setSearched(search); setFailed(false); } })
        .catch(() => { if (!cancelled) setFailed(true); });
    }, 280);
    return () => { cancelled = true; clearTimeout(wait); };
  }, [search]);

  if (adding) {
    return (
      <NewPersonForm
        initialName={/\d/.test(search) ? "" : search}
        defaults={defaults}
        onReady={(person, next) => { setDefaults(next); setAdding(false); setQuery(""); onPick(person.id); }}
        onCancel={() => setAdding(false)}
      />
    );
  }

  const ready = search.length >= 2 && searched === search;
  return (
    <div className="space-y-2">
      <input
        className="input"
        aria-label="Search the student register"
        placeholder="Search the student register: name, number or email"
        value={query}
        disabled={disabled}
        onChange={(event) => setQuery(event.target.value)}
      />
      {failed && <p role="alert" className="text-sm text-red-700">The register could not be searched. Please try again.</p>}
      {ready && people.length === 0 && <p className="text-sm text-slate-600">Nobody on the register matches this search.</p>}
      {ready && people.length > 0 && (
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {people.map((person) => (
            <li key={person.id}>
              <button type="button" disabled={disabled} className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { setQuery(""); onPick(person.id); }}>
                <span className="font-semibold text-slate-900">{person.full_name}</span>
                <span className="block text-xs text-slate-500">
                  {person.student_number}{person.department || person.program ? ` · ${person.department || person.program}` : ""}{person.has_email === false ? " · no email yet" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-outline min-h-11 w-full text-sm" disabled={disabled} onClick={() => setAdding(true)}>Not on the register? Add a new person</button>
    </div>
  );
}
