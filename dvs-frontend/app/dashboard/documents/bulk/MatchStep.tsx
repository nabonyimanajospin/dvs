"use client";

import { useState } from "react";
import Link from "next/link";
import type { CertificateStudent } from "@/lib/services/documents";
import {
  DOCUMENT_TYPES,
  alreadyRegistered,
  assignInOrder,
  blankFiles,
  giveToPeople,
  identicalCopies,
  inGroup,
  isReady,
  leaveOut,
  leaveOutPending,
  problemTitle,
  putBack,
  setPerson,
  setType,
  sharedWith,
  survivorOf,
  unreadableFiles,
  typeLabel,
  typeTaken,
  useInstead,
  type MatchFilter,
  type MatchItem,
} from "@/lib/bulk-match";
import NewPersonForm, { type PersonDefaults } from "@/components/dashboard/NewPersonForm";
import type { Student } from "@/lib/services/students";
import { showToast } from "@/lib/toast";
import MissingEmails from "./MissingEmails";
import BulkDialog from "./BulkDialog";
import ShareDialog from "./ShareDialog";
import PdfFrame from "@/components/pdf/PdfFrame";
import { useObjectUrl } from "./useObjectUrl";

const PICK_LIST_LIMIT = 100;

export type OpenMode = "review" | "edit";

type MatchStepProps = {
  items: MatchItem[];
  onChange: (next: MatchItem[]) => void;
  students: CertificateStudent[];
  filesByName: Map<string, File>;
  uploadedCount: number;
  reviewed: string[];
  onReview: (key: string) => void;
  onUnreview: (keys: string[] | "all") => void;
  openKey: string | null;
  openMode: OpenMode;
  onOpen: (key: string | null, mode: OpenMode) => void;
  onContinue: () => void;
  onReset: () => void;
  loading: boolean;
  onMatchAgain: () => void;
  personDefaults: PersonDefaults;
  onAddPerson: (person: Student, defaults: PersonDefaults) => void;
  /** People getting a document who have no email and no PIN chosen yet. */
  withoutAccess: CertificateStudent[];
  pinFor: string[];
  onEmail: (studentNumber: string, email: string) => void;
  onPin: (studentNumbers: string[]) => void;
  onNoPin: (studentNumber: string) => void;
};

/** How this person will open the document. */
function accessText(person: CertificateStudent, pinFor: string[]) {
  return person.email || (pinFor.includes(person.student_number) ? "a PIN will be created" : "no email yet");
}

function studentFor(students: CertificateStudent[], studentNumber: string | null) {
  return studentNumber ? students.find((student) => student.student_number === studentNumber) ?? null : null;
}

function statusChip(item: MatchItem, people: number, noAccess: boolean) {
  if (noAccess) return { label: "Needs an email or PIN", style: "bg-amber-50 text-amber-800" };
  if (isReady(item) && item.shared) return { label: `Ready · for ${people} people`, style: "bg-brand-50 text-brand-800" };
  if (isReady(item)) return { label: "Ready", style: "bg-emerald-50 text-emerald-800" };
  if (item.proposal.decision === "empty-file") return { label: "Blank PDF", style: "bg-red-50 text-red-800" };
  if (item.proposal.decision === "unreadable") return { label: "Can't be opened", style: "bg-red-50 text-red-800" };
  if (item.proposal.decision === "already-registered") return { label: "Already registered", style: "bg-amber-50 text-amber-900" };
  if (item.status === "left-out") {
    return { label: item.proposal.decision === "duplicate-file" ? "Copy removed" : "Left out", style: "bg-slate-100 text-slate-600" };
  }
  return { label: "Needs a choice", style: "bg-amber-50 text-amber-800" };
}

export default function MatchStep(props: MatchStepProps) {
  const { items, onChange, students, filesByName, uploadedCount, reviewed, onReview, onUnreview, openKey, openMode, onOpen, pinFor, withoutAccess } = props;
  const [filter, setFilter] = useState<MatchFilter>("all");
  const [shareKey, setShareKey] = useState<string | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const [leaveAllOpen, setLeaveAllOpen] = useState(false);

  const pending = items.filter((item) => item.status === "pending");
  const ready = items.filter(isReady);
  const leftOut = items.filter((item) => item.status === "left-out");
  const blanksWaiting = pending.filter((item) => item.proposal.decision === "blank");
  const sharedRows = items.filter((item) => item.shared);
  const copies = identicalCopies(items);
  const emptyFiles = blankFiles(items);
  const unreadable = unreadableFiles(items);
  const registeredBefore = alreadyRegistered(items);
  const firstCopy = copies[0];
  const copiesFor = firstCopy ? survivorOf(items, firstCopy) : null;
  const visible = items.filter((item) => inGroup(item, filter));
  const taken = (key: string) => (studentNumber: string, documentType: string) => typeTaken(items, key, studentNumber, documentType);

  function apply(next: MatchItem[], changedKey?: string) {
    onChange(next);
    if (changedKey) onUnreview([changedKey]);
  }

  function nextPendingAfter(key: string): string | null {
    return pending.find((item) => item.key !== key)?.key ?? null;
  }

  const sharing = shareKey ? items.find((item) => item.key === shareKey) : undefined;
  const lone = uploadedCount === 1 && items.length === 1 && !items[0].shared ? items[0] : null;
  const lonePerson = lone ? studentFor(students, lone.studentNumber) : null;

  return (
    <section className="space-y-4">
      {lone && lone.status !== "left-out" && (
        <div className="rounded-lg border border-brand-200 bg-brand-50 p-4">
          <p className="text-sm font-semibold text-slate-900">
            You uploaded one file. Is it for one person, or for many?
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {lonePerson
              ? `It looks like ${lonePerson.full_name} (${lonePerson.student_number}).`
              : "It could not be matched to one person with certainty."}{" "}
            Choose “Many people” for a general certificate, and each person will get their own ID and QR code.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline text-sm" onClick={() => onOpen(lone.key, "edit")}>
              {lonePerson ? "Just this person" : "One person"}
            </button>
            <button type="button" className="btn btn-primary text-sm" onClick={() => setShareKey(lone.key)}>Many people</button>
          </div>
        </div>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-3 !py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {([
            ["all", `All ${items.length}`],
            ["attention", `Needs a choice ${pending.length}`],
            ["ready", `Ready ${ready.length}`],
            ...(sharedRows.length > 0 ? [["shared", `For many ${sharedRows.length}`] as [MatchFilter, string]] : []),
            ["out", `Left out ${leftOut.length}`],
          ] as [MatchFilter, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filter === id ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {blanksWaiting.length > 0 && (
            <button type="button" className="btn btn-outline text-sm" onClick={() => setOrderOpen(true)}>Assign unnamed files in list order</button>
          )}
          {pending.length > 0 && (
            <button type="button" className="btn btn-outline text-sm" onClick={() => setLeaveAllOpen(true)}>Leave out the {pending.length} unmatched</button>
          )}
          <button type="button" className="btn btn-primary text-sm" disabled={pending.length > 0 || ready.length === 0 || withoutAccess.length > 0} onClick={props.onContinue}>
            Add QR codes →
          </button>
        </div>
      </div>

      {pending.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <strong>{pending.length} document{pending.length === 1 ? "" : "s"} could not be matched with certainty.</strong>{" "}
          For each one, choose the person, add them if they are new, or leave the file out. If one document is meant for many people
          (for example a general certificate with no name), use “Same for many”. You can bring a left-out file back with “Put back”.{" "}
          Many new people? <Link href="/dashboard/students" target="_blank" className="font-semibold underline">Import them on the student register (new tab)</Link>, then{" "}
          <button type="button" className="font-semibold underline disabled:opacity-50" disabled={props.loading} onClick={props.onMatchAgain}>
            {props.loading ? "matching…" : "match the waiting files again"}
          </button>.
        </p>
      )}
      <MissingEmails people={withoutAccess} onEmail={props.onEmail} onPin={props.onPin} />
      {emptyFiles.length > 0 && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <strong>{emptyFiles.length} PDF{emptyFiles.length === 1 ? " is" : "s are"} blank</strong> (no text, image or drawing on any page) and cannot be issued:{" "}
          {emptyFiles.map((item) => item.filename).join(", ")}. A blank sheet would still verify as authentic once stamped, so DDVS refuses it. Upload the real certificate instead.
        </p>
      )}
      {registeredBefore.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>
            <strong>{registeredBefore.length} file{registeredBefore.length === 1 ? " is" : "s are"} already registered</strong> and cannot be registered twice.
            They are set aside so the rest of the batch can go ahead.
          </p>
          <ul className="mt-1 space-y-0.5">
            {registeredBefore.map((item) => (
              <li key={item.key} className="break-words">
                {item.filename}
                {item.proposal.existing_document_id && (
                  <>
                    {" → "}
                    <Link href={`/dashboard/documents/view?id=${encodeURIComponent(item.proposal.existing_document_id)}`} className="font-mono font-semibold underline">
                      {item.proposal.existing_document_id}
                    </Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {unreadable.length > 0 && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <strong>{unreadable.length} file{unreadable.length === 1 ? " could" : "s could"} not be opened</strong> (damaged or password-protected):{" "}
          {unreadable.map((item) => item.filename).join(", ")}. The rest of the batch is fine. Save a readable copy of each and upload it again.
        </p>
      )}
      {copies.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700">
          <p>
            <strong>{copies.length} file{copies.length === 1 ? " is an identical copy" : "s are identical copies"} of another file.</strong>{" "}
            Nothing was deleted: one file stays in the batch and the copies are set aside under “Left out”.
          </p>
          {copiesFor && !copiesFor.shared && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-900">Is {copiesFor.filename} meant for several people?</span>
              <button type="button" className="btn btn-primary text-xs" onClick={() => setShareKey(copiesFor.key)}>Yes, choose the people</button>
              <span className="text-xs text-slate-500">If not, leave it: the copies stay set aside. Use “Keep this copy” only when a copy is for a different person.</span>
            </div>
          )}
        </div>
      )}
      {pending.length === 0 && ready.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
          Nothing in this batch can be registered yet. A document is registered only after it is paired with a person.
        </p>
      )}

      <div className="card overflow-hidden !p-0">
        {visible.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing in this group.</p>}
        {visible.map((item) => {
          const person = studentFor(students, item.studentNumber);
          const open = openKey === item.key;
          const isReviewed = reviewed.includes(item.key) && isReady(item);
          const chip = statusChip(item, sharedWith(items, item.filename), isReady(item) && withoutAccess.some((one) => one.student_number === item.studentNumber));
          return (
            <div key={item.key} className="border-b border-slate-100 last:border-b-0">
              <div className={`flex flex-wrap items-center gap-3 px-4 py-3 ${open ? "bg-brand-50/50" : ""}`}>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${chip.style}`}>{chip.label}</span>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {person?.full_name || problemTitle(item.proposal.decision)}
                    {isReviewed && <span className="ml-2 text-xs font-semibold text-emerald-700">Reviewed</span>}
                    {item.shared && <span className="ml-2 text-xs font-semibold text-brand-700">One file for {sharedWith(items, item.filename)} people</span>}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {person ? `${person.student_number} · ${accessText(person, pinFor)} · ` : ""}
                    {typeLabel(item.documentType).split(" — ")[0]} · {item.filename}
                    {item.status === "left-out" && item.proposal.reason ? ` · ${item.proposal.reason}` : ""}
                  </p>
                </div>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0">
                  {item.status === "pending" && (
                    <>
                      <button type="button" className="btn btn-primary text-xs" onClick={() => onOpen(item.key, "edit")}>Choose person</button>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => setShareKey(item.key)}>Same for many</button>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => { apply(leaveOut(items, item.key), item.key); if (open) onOpen(null, "review"); }}>Leave out</button>
                    </>
                  )}
                  {item.status === "left-out" && item.proposal.decision !== "empty-file" && item.proposal.decision !== "unreadable" && item.proposal.decision !== "already-registered" && (
                    <>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => apply(putBack(items, item.key), item.key)}>
                        {item.proposal.decision === "duplicate-file" ? "Keep this copy" : "Put back"}
                      </button>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => setShareKey(item.key)}>Same for many</button>
                    </>
                  )}
                  {isReady(item) && (
                    <>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => onOpen(item.key, "review")}>Review</button>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => onOpen(item.key, "edit")}>Edit</button>
                      {!item.shared && <button type="button" className="btn btn-outline text-xs" onClick={() => setShareKey(item.key)}>Same for many</button>}
                      <button type="button" className="btn btn-outline text-xs" onClick={() => { apply(leaveOut(items, item.key), item.key); if (open) onOpen(null, "review"); }}>Leave out</button>
                    </>
                  )}
                </div>
              </div>
              {open && (
                <Decision
                  item={item}
                  mode={openMode}
                  reviewed={isReviewed}
                  students={students}
                  file={filesByName.get(item.filename.toLowerCase())}
                  taken={taken(item.key)}
                  onKeep={(studentNumber, documentType) => {
                    const wasPending = item.status === "pending";
                    apply(setPerson(items, item.key, studentNumber, documentType), item.key);
                    if (!wasPending) {
                      onOpen(item.key, "review");
                      return;
                    }
                    const next = nextPendingAfter(item.key);
                    onOpen(next ?? item.key, next ? "edit" : "review");
                  }}
                  onType={(documentType) => apply(setType(items, item.key, documentType), item.key)}
                  onLeaveOut={() => { apply(leaveOut(items, item.key), item.key); onOpen(null, "review"); }}
                  onUseInstead={() => {
                    if (item.proposal.student_number) {
                      apply(useInstead(items, item.key, item.proposal.student_number, item.documentType));
                      onUnreview("all");
                      onOpen(null, "review");
                    }
                  }}
                  onMarkReviewed={() => onReview(item.key)}
                  onStartEdit={() => onOpen(item.key, "edit")}
                  personDefaults={props.personDefaults}
                  onAddPerson={props.onAddPerson}
                  pinFor={pinFor}
                  onNoPin={props.onNoPin}
                />
              )}
            </div>
          );
        })}
      </div>

      <button type="button" className="text-sm font-medium text-slate-500 underline" onClick={props.onReset}>Upload different files</button>

      {sharing && (
        <ShareDialog
          fileName={sharing.filename}
          students={students}
          initialType={sharing.documentType}
          isTaken={taken(sharing.key)}
          personDefaults={props.personDefaults}
          onAddPerson={props.onAddPerson}
          onClose={() => setShareKey(null)}
          onConfirm={(numbers, documentType) => {
            apply(giveToPeople(items, sharing.key, numbers, documentType));
            onUnreview("all");
            setShareKey(null);
            onOpen(null, "review");
          }}
        />
      )}

      {leaveAllOpen && (
        <BulkDialog
          title="Leave out the unmatched documents"
          onClose={() => setLeaveAllOpen(false)}
          actions={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setLeaveAllOpen(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => { apply(leaveOutPending(items)); setLeaveAllOpen(false); onOpen(null, "review"); }}
              >
                Leave out {pending.length}
              </button>
            </>
          }
        >
          <p className="mb-3 text-sm text-slate-600">These files will not be registered in this batch. They stay in the list under “Left out”, and you can put any of them back.</p>
          <ul className="max-h-48 space-y-1 overflow-y-auto font-mono text-xs text-slate-800">
            {pending.map((item) => <li key={item.key}>{item.filename}</li>)}
          </ul>
        </BulkDialog>
      )}

      {orderOpen && (
        <BulkDialog
          title="Assign unnamed files in list order"
          onClose={() => setOrderOpen(false)}
          actions={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setOrderOpen(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => { apply(assignInOrder(items, students)); onUnreview("all"); setOrderOpen(false); onOpen(null, "review"); }}
              >
                Assign in this order
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            Each unnamed document is paired with the next person on the register who does not already have that type. This happens only because you confirm it here, and you can still change any of them afterwards.
          </p>
        </BulkDialog>
      )}
    </section>
  );
}

type DecisionProps = {
  item: MatchItem;
  mode: OpenMode;
  reviewed: boolean;
  students: CertificateStudent[];
  file: File | undefined;
  taken: (studentNumber: string, documentType: string) => boolean;
  onKeep: (studentNumber: string, documentType: string) => void;
  onType: (documentType: string) => void;
  onLeaveOut: () => void;
  onUseInstead: () => void;
  onMarkReviewed: () => void;
  onStartEdit: () => void;
  personDefaults: PersonDefaults;
  onAddPerson: (person: Student, defaults: PersonDefaults) => void;
  pinFor: string[];
  onNoPin: (studentNumber: string) => void;
};

function Decision({ item, mode, reviewed, students, file, taken, onKeep, onType, onLeaveOut, onUseInstead, onMarkReviewed, onStartEdit, personDefaults, onAddPerson, pinFor, onNoPin }: DecisionProps) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const url = useObjectUrl(file);
  const { proposal } = item;
  const person = studentFor(students, item.studentNumber);
  const isCopy = proposal.decision === "duplicate-file";

  const suggestedNumbers = new Set(proposal.alternatives.map((choice) => choice.student_number));
  const needle = query.trim().toLowerCase();
  const found = [...students]
    .filter((student) => !suggestedNumbers.has(student.student_number))
    .filter((student) => !needle || [student.full_name, student.student_number, student.email || "", student.department || ""].join(" ").toLowerCase().includes(needle))
    .sort((left, right) => left.full_name.localeCompare(right.full_name));
  const listed = found.slice(0, PICK_LIST_LIMIT);

  // The document names somebody who is not on the register: adding them is the likely answer, so it comes first.
  const newName = proposal.decision === "unmatched" && !person ? proposal.extracted_name : null;

  function takeNewPerson(added: Student, defaults: PersonDefaults) {
    onAddPerson(added, defaults);
    setAdding(false);
    if (taken(added.student_number, item.documentType)) {
      showToast(`${added.full_name} already has this type of document in this batch. Choose another type or person.`, "error");
      return;
    }
    onKeep(added.student_number, item.documentType);
  }

  const heading = person && mode === "review" ? person.full_name : person ? "Edit this document" : problemTitle(proposal.decision);

  return (
    <div className="grid grid-cols-1 gap-4 px-4 pb-4 lg:grid-cols-2">
      <PdfFrame title={item.filename} blob={file} url={url} height={520} className="min-w-0" />
      <div className="min-w-0 space-y-3">
        <p className="text-lg font-bold text-slate-900">{heading}</p>
        {mode === "review" ? (
          <>
            <p className="text-sm text-slate-600">{person ? `${person.student_number} · ${accessText(person, pinFor)}` : "Not paired yet"}</p>
            {person && !person.email && pinFor.includes(person.student_number) && (
              <button type="button" className="tap text-sm font-medium text-brand-700 underline" onClick={() => onNoPin(person.student_number)}>Add an email instead of a PIN</button>
            )}
            <p className="text-sm text-slate-700">{typeLabel(item.documentType)}</p>
            <p className="text-sm text-slate-600">
              The document says <strong className="text-slate-900">{proposal.extracted_name || "no name"}</strong>
            </p>
            <p className="text-xs text-slate-500">{person && proposal.student_number !== item.studentNumber ? "You chose this person." : proposal.reason}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`btn text-sm ${reviewed ? "btn-outline" : "btn-primary"}`} onClick={onMarkReviewed}>
                {reviewed ? "✓ Reviewed" : "Mark as reviewed"}
              </button>
              {!isCopy && <button type="button" className="btn btn-outline text-sm" onClick={onStartEdit}>Edit this document</button>}
            </div>
          </>
        ) : (
          <>
            {person && <p className="text-sm text-slate-600">Currently paired with {person.full_name} · {person.student_number}</p>}
            <p className="text-sm text-slate-600">{newName ? "If this person is new, add them. If the name is only spelled differently, choose the right person below." : proposal.reason}</p>
            <p className="text-sm text-slate-600">
              The document says <strong className="text-slate-900">{proposal.extracted_name || "no name"}</strong>
              {proposal.extracted_student_number ? ` · ${proposal.extracted_student_number}` : ""}
            </p>
            {!isCopy && (
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Document type</span>
                <select className="input mt-1 bg-white text-sm" value={item.documentType} onChange={(event) => onType(event.target.value)}>
                  {DOCUMENT_TYPES.map((type) => <option key={type.code} value={type.code}>{type.label}</option>)}
                </select>
              </label>
            )}
            {!isCopy && adding && (
              <NewPersonForm
                initialName={proposal.extracted_name || (/\d/.test(query) ? "" : query.trim())}
                initialNumber={proposal.decision === "unmatched" ? proposal.extracted_student_number ?? "" : ""}
                defaults={personDefaults}
                onReady={takeNewPerson}
                onCancel={() => setAdding(false)}
              />
            )}
            {!isCopy && !adding && (
              <div className="space-y-2">
                {newName && (
                  <button type="button" className="btn btn-primary min-h-11 w-full" onClick={() => setAdding(true)}>Add {newName} as a new person</button>
                )}
                {proposal.alternatives.map((choice) => {
                  const student = students.find((candidate) => candidate.student_number === choice.student_number) ?? {
                    id: "",
                    student_number: choice.student_number,
                    full_name: choice.full_name,
                    email: choice.email,
                    department: null,
                  };
                  return (
                    <PersonButton key={choice.student_number} student={student} selected={student.student_number === item.studentNumber} disabled={taken(student.student_number, item.documentType)} onClick={() => onKeep(student.student_number, item.documentType)} />
                  );
                })}
                <input className="input" placeholder="Search name, student ID or email" value={query} onChange={(event) => setQuery(event.target.value)} />
                {listed.length > 0 && (
                  <p className="text-xs font-semibold text-slate-600">
                    {needle ? `${found.length} on the register match` : `Everyone on the register (${found.length}). Pick the right person.`}
                  </p>
                )}
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {listed.map((student) => (
                    <PersonButton key={student.student_number} student={student} selected={student.student_number === item.studentNumber} disabled={taken(student.student_number, item.documentType)} onClick={() => onKeep(student.student_number, item.documentType)} />
                  ))}
                  {found.length > listed.length && (
                    <p className="text-xs text-slate-500">Showing the first {PICK_LIST_LIMIT}. Type a name, student ID or email to narrow it down.</p>
                  )}
                </div>
                {found.length === 0 && (
                  <p className="text-sm text-slate-600">
                    {students.length === 0 ? "Nobody is on the student register yet." : "Nobody on the register matches this search."}
                  </p>
                )}
                {!newName && (
                  <button type="button" className="btn btn-outline min-h-11 w-full text-sm" onClick={() => setAdding(true)}>Not on the register? Add a new person</button>
                )}
                {proposal.student_number && taken(proposal.student_number, item.documentType) && (
                  <button type="button" className="btn btn-primary w-full" onClick={onUseInstead}>Use this file instead</button>
                )}
              </div>
            )}
            {isCopy && <button type="button" className="btn btn-primary w-full" onClick={onLeaveOut}>Remove this copy</button>}
            {!isCopy && (
              <button type="button" className="text-sm font-semibold text-slate-500 underline" onClick={onLeaveOut}>Leave this file out</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function PersonButton({ student, selected, disabled, onClick }: { student: CertificateStudent; selected: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`w-full rounded-lg border px-4 py-3 text-left disabled:opacity-40 ${selected ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-brand-400 hover:bg-brand-50/40"}`}
    >
      <span className="block text-sm font-semibold text-slate-900">{student.full_name}</span>
      <span className="mt-0.5 block text-xs text-slate-500">
        {student.student_number} · {student.email || "No email yet: you can add one, or create a PIN, after choosing"}
      </span>
    </button>
  );
}

