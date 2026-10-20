"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Modal from "@/components/ui/Modal";
import { documentPageHref, decideRevokeRequest, listRevokeRequests, type RevokeRequest } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type Decision = { request: RevokeRequest; choice: "approve" | "decline" };

/**
 * Revocation requests from registrars, for an institution admin. Each stays valid and verifiable until an admin
 * decides here; approving revokes the credential, declining closes the request and leaves it untouched.
 */
export default function RevokeRequestsPanel() {
  const [requests, setRequests] = useState<RevokeRequest[] | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setRequests(await listRevokeRequests());
    } catch (err) {
      setRequests([]);
      showToast(err instanceof Error ? err.message : "Could not load revocation requests.", "error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function close() {
    if (saving) return;
    setDecision(null);
    setNote("");
  }

  async function submit() {
    if (!decision) return;
    setSaving(true);
    try {
      await decideRevokeRequest(decision.request.public_document_id, decision.choice, note);
      showToast(
        decision.choice === "approve" ? "Revocation approved. The document is now revoked." : "Request declined. The document stays valid.",
        "success",
      );
      setDecision(null);
      setNote("");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not record your decision.", "error");
    } finally {
      setSaving(false);
    }
  }

  // Nothing waiting means nothing to show: this panel only appears when it has work for the admin.
  if (!requests || requests.length === 0) return null;

  const approving = decision?.choice === "approve";

  return (
    <section className="mt-6 rounded-lg border border-amber-300 bg-amber-50/50 p-4 sm:p-5" aria-labelledby="revoke-requests-heading">
      <h2 id="revoke-requests-heading" className="text-base font-semibold text-slate-900">
        Revocation requests <span className="font-normal text-slate-500">({requests.length})</span>
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        A registrar asked for these documents to be revoked. Each one stays valid and verifiable until you decide.
      </p>

      <table className="table-stack mt-4 min-w-full text-left text-sm">
        <thead>
          <tr>
            <th scope="col">Document</th>
            <th scope="col">Holder</th>
            <th scope="col">Reason given</th>
            <th scope="col">Requested by</th>
            <th scope="col">When</th>
            <th scope="col">Decision</th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.public_document_id}>
              <td data-label="Document" className="font-mono text-xs">
                <Link href={documentPageHref(request.public_document_id)} className="break-all text-brand-700 underline decoration-dotted underline-offset-2 hover:text-brand-900">
                  {request.public_document_id}
                </Link>
              </td>
              <td data-label="Holder" className="font-medium text-slate-800">{request.holder_name}</td>
              <td data-label="Reason given" className="max-w-xs text-slate-700">{request.reason}</td>
              <td data-label="Requested by" className="break-all text-slate-600">{request.requested_by_email ?? "—"}</td>
              <td data-label="When" className="whitespace-nowrap text-slate-500">
                {new Date(request.requested_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </td>
              <td data-label="">
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-danger text-xs" type="button" onClick={() => setDecision({ request, choice: "approve" })}>
                    Approve revocation
                  </button>
                  <button className="btn btn-outline text-xs" type="button" onClick={() => setDecision({ request, choice: "decline" })}>
                    Decline
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Modal
        open={decision !== null}
        onClose={close}
        busy={saving}
        title={approving ? "Approve this revocation?" : "Decline this request?"}
        description={
          approving
            ? "The document will show as Revoked to anyone who checks it, with the reason below. This cannot be undone."
            : "The document stays valid. The registrar is told you declined."
        }
        footer={
          <>
            <button className="btn btn-outline" type="button" disabled={saving} onClick={close}>
              Cancel
            </button>
            <button className={`btn ${approving ? "btn-danger" : "btn-primary"}`} type="button" disabled={saving} onClick={() => void submit()}>
              {saving ? "Saving..." : approving ? "Yes, revoke it" : "Decline request"}
            </button>
          </>
        }
      >
        {decision && (
          <div className="space-y-3">
            <dl className="space-y-1">
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-slate-500">Document</dt>
                <dd className="break-all font-mono text-xs font-semibold text-slate-900">{decision.request.public_document_id}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-slate-500">Holder</dt>
                <dd className="text-slate-900">{decision.request.holder_name}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-20 shrink-0 text-slate-500">Reason</dt>
                <dd className="text-slate-900">{decision.request.reason}</dd>
              </div>
            </dl>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Note for the registrar (optional)</span>
              <textarea className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={saving} />
            </label>
          </div>
        )}
      </Modal>
    </section>
  );
}
