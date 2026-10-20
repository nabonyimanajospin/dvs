"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { rejectPendingDocument } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type RejectDocumentDialogProps = {
  /** The document being rejected or withdrawn, or null when the dialog is closed. */
  publicDocumentId: string | null;
  /** An admin rejects a submission; a registrar withdraws their own. */
  mode: "reject" | "withdraw";
  onClose: () => void;
  /** Called after the server has removed the submission, so the page can reload its list. */
  onDone: () => void;
};

export default function RejectDocumentDialog({ publicDocumentId, mode, onClose, onDone }: RejectDocumentDialogProps) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const rejecting = mode === "reject";

  useEffect(() => {
    if (publicDocumentId === null) setReason("");
  }, [publicDocumentId]);

  function close() {
    if (!saving) onClose();
  }

  async function submit() {
    if (!publicDocumentId || reason.trim().length < 3) return;
    setSaving(true);
    try {
      await rejectPendingDocument(publicDocumentId, reason);
      showToast(
        rejecting ? "Submission rejected. The registrar has been told why." : "Submission withdrawn.",
        "success",
      );
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not complete this action.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={publicDocumentId !== null}
      onClose={close}
      busy={saving}
      title={rejecting ? "Reject this submission" : "Withdraw this submission"}
      description={
        rejecting
          ? "It will be removed without being stamped or signed, and the registrar is told your reason."
          : "It will be removed without being stamped or signed. You can submit a corrected one afterwards."
      }
      footer={
        <>
          <button className="btn btn-outline" type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-danger"
            type="button"
            disabled={saving || reason.trim().length < 3}
            onClick={() => void submit()}
          >
            {saving ? "Working..." : rejecting ? "Reject submission" : "Withdraw submission"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p>
          Document <span className="font-mono font-semibold text-slate-900">{publicDocumentId}</span>
        </p>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">Reason</span>
          <textarea
            className="input"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={saving}
            autoFocus
          />
        </label>
      </div>
    </Modal>
  );
}
