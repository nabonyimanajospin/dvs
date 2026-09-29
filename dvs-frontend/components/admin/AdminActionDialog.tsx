"use client";

import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";

export default function AdminActionDialog({
  title, description, children, busy, error, confirmLabel, danger = false, onCancel, onSubmit,
}: {
  title: string;
  description: string;
  children: ReactNode;
  busy: boolean;
  error?: string;
  confirmLabel: string;
  danger?: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) onSubmit();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
    >
      <form onSubmit={submit} className="space-y-4 p-6" aria-busy={busy}>
        <h3 id={titleId} className="text-lg font-bold text-slate-900">{title}</h3>
        <p id={descriptionId} className="text-sm text-slate-600">{description}</p>
        <fieldset disabled={busy} className="space-y-4">
          {children}
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="submit" disabled={busy} className={`btn ${danger ? "bg-red-700 text-white hover:bg-red-800" : "btn-primary"}`}>
            {busy ? "Saving..." : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
