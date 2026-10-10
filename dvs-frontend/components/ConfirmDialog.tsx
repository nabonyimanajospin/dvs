"use client";

import { useEffect, useId, useRef } from "react";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  busy?: boolean;
  reasonLabel?: string;
  reason?: string;
  onReasonChange?: (value: string) => void;
};

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
  danger = false,
  busy = false,
  reasonLabel,
  reason = "",
  onReasonChange,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl bg-transparent p-0 backdrop:bg-black/40"
      aria-busy={busy}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      onClick={(event) => { if (!busy && event.target === event.currentTarget) onCancel(); }}
    >
      <div
        className="card w-full max-w-sm space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId} className="text-lg font-bold text-slate-900">{title}</h3>
        <p id={messageId} className="text-sm text-slate-600 leading-relaxed">{message}</p>
        {onReasonChange ? (
          <label className="block space-y-1 text-sm text-slate-700">
            <span>{reasonLabel || "Reason"}</span>
            <textarea
              className="input w-full"
              rows={3}
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              required
              disabled={busy}
            />
          </label>
        ) : null}
        <div className="flex justify-end gap-3">
          <button className="btn btn-outline" type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className={`btn ${danger ? "bg-red-600 text-white hover:bg-red-700 border-red-600" : "btn-primary"}`}
            type="button"
            onClick={onConfirm}
            disabled={busy || (onReasonChange ? reason.trim().length === 0 : false)}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
