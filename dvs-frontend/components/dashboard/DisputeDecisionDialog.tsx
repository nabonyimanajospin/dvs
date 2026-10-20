"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { decideDispute } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type DisputeDecisionDialogProps = {
  /** The disputed document, or null when the dialog is closed. */
  publicDocumentId: string | null;
  onClose: () => void;
  /** Called after the server recorded the decision, so the page can reload its list. */
  onDone: () => void;
};

/** An institution admin decides a holder's dispute of a revocation. */
export default function DisputeDecisionDialog({ publicDocumentId, onClose, onDone }: DisputeDecisionDialogProps) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<"reinstate" | "uphold" | null>(null);

  useEffect(() => {
    if (publicDocumentId === null) setNote("");
  }, [publicDocumentId]);

  function close() {
    if (!saving) onClose();
  }

  async function decide(decision: "reinstate" | "uphold") {
    if (!publicDocumentId) return;
    setSaving(decision);
    try {
      await decideDispute(publicDocumentId, decision, note);
      showToast(
        decision === "reinstate" ? "Document reinstated. The holder has been told." : "Revocation upheld. The holder has been told.",
        "success",
      );
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not record your decision.", "error");
    } finally {
      setSaving(null);
    }
  }

  return (
    <Modal
      open={publicDocumentId !== null}
      onClose={close}
      busy={saving !== null}
      title="Decide this dispute"
      description="The holder says the revocation is wrong. Reinstating makes the document valid again; upholding keeps it revoked. The holder is emailed either way."
      footer={
        <>
          <button className="btn btn-outline" type="button" disabled={saving !== null} onClick={close}>
            Cancel
          </button>
          <button className="btn btn-outline" type="button" disabled={saving !== null} onClick={() => void decide("uphold")}>
            {saving === "uphold" ? "Saving..." : "Uphold revocation"}
          </button>
          <button className="btn btn-primary" type="button" disabled={saving !== null} onClick={() => void decide("reinstate")}>
            {saving === "reinstate" ? "Saving..." : "Reinstate document"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p>
          Document <span className="font-mono font-semibold text-slate-900">{publicDocumentId}</span>
        </p>
        <label className="block">
          <span className="mb-1 block font-medium text-slate-700">Note for the holder (optional)</span>
          <textarea
            className="input"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={saving !== null}
          />
        </label>
      </div>
    </Modal>
  );
}
