"use client";

import { useId } from "react";
import Modal from "@/components/ui/Modal";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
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
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  danger = false,
  busy = false,
  reasonLabel,
  reason = "",
  onReasonChange,
}: ConfirmDialogProps) {
  const reasonId = useId();
  return (
    <Modal
      open={open}
      title={title}
      description={message}
      onClose={onCancel}
      busy={busy}
      size="sm"
      footer={
        <>
          <button className="btn btn-outline" type="button" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            type="button"
            onClick={onConfirm}
            disabled={busy || (onReasonChange ? reason.trim().length === 0 : false)}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      {onReasonChange ? (
        <div className="space-y-1">
          <label htmlFor={reasonId} className="block text-sm font-medium text-slate-700">
            {reasonLabel || "Reason"}
          </label>
          <textarea
            id={reasonId}
            className="input w-full"
            rows={3}
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
            required
            disabled={busy}
          />
        </div>
      ) : null}
    </Modal>
  );
}
