import React, { useState } from 'react';
import { PageHeader, StatusBadge, Icon, Button, Alert, Modal } from '../../components/ui';
import { approveCredential, rejectCredential, usePlatform } from '../../data/platformStore';

export default function PendingApprovalsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [decided, setDecided] = useState<Record<string, 'approved' | 'rejected'>>({});
  const pending = platform.credentials.filter(c => c.status === 'pending' || decided[c.id]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = pending.find(c => c.id === selectedId) ?? pending[0] ?? null;
  const setSelected = (cred: { id: string }) => setSelectedId(cred.id);
  const [approveModal, setApproveModal] = useState(false);
  const [rejectModal, setRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const approved = Object.keys(decided).filter(id => decided[id] === 'approved');
  const rejected = Object.keys(decided).filter(id => decided[id] === 'rejected');
  const [checklist, setChecklist] = useState({ holder: false, type: false, dept: false, pdf: false });

  const allChecked = Object.values(checklist).every(Boolean);
  const canApprove = allChecked && selected && !approved.includes(selected.id);

  const handleApprove = () => {
    if (selected) {
      approveCredential(selected.id);
      setDecided(map => ({ ...map, [selected.id]: 'approved' }));
      setChecklist({ holder: false, type: false, dept: false, pdf: false });
    }
    setApproveModal(false);
  };
  const handleReject = () => {
    if (selected) {
      rejectCredential(selected.id, rejectReason.trim());
      setDecided(map => ({ ...map, [selected.id]: 'rejected' }));
    }
    setRejectModal(false);
    setRejectReason('');
  };

  return (
    <div>
      <PageHeader
        title="Pending Approvals"
        description={`${pending.filter(c => !decided[c.id]).length} submission${pending.filter(c => !decided[c.id]).length !== 1 ? 's' : ''} awaiting review`}
      />

      {pending.length === 0 ? (
        <div className="text-center py-20">
          <Icon name="check-circle" size={40} className="text-green-200 mx-auto mb-3" />
          <p className="text-base font-semibold text-[#082F4D]">All caught up</p>
          <p className="text-sm text-[#6B7A8D]">No pending approvals at this time.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Queue */}
          <div className="space-y-2">
            {pending.map(cred => (
              <button
                key={cred.id}
                onClick={() => setSelected(cred)}
                className={`w-full text-left p-4 rounded-xl border transition-all
                  ${selected?.id === cred.id ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7] bg-white hover:border-[#0A5FA3]/40'}`}
              >
                <div className="flex items-start justify-between mb-1.5">
                  <p className="text-sm font-bold text-[#082F4D]">{cred.holder}</p>
                  {approved.includes(cred.id)
                    ? <span className="text-xs font-bold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded flex items-center gap-1"><Icon name="check-circle" size={11} />Approved</span>
                    : rejected.includes(cred.id)
                      ? <StatusBadge status="rejected" />
                    : <StatusBadge status="pending" />
                  }
                </div>
                <p className="text-xs text-[#6B7A8D]">{cred.type} · {cred.department}</p>
                <p className="text-xs text-[#9BA8B5] mt-1">Submitted by {cred.submittedBy}</p>
                <code className="text-[10px] text-[#9BA8B5] font-mono">{cred.id}</code>
              </button>
            ))}
          </div>

          {/* Preview */}
          {selected && (
            <div className="bg-white border border-[#D7DEE7] rounded-xl p-5 space-y-4 h-fit">
              <div>
                <p className="text-xs text-[#9BA8B5] mb-1">Reviewing</p>
                <h3 className="text-base font-bold text-[#082F4D]">{selected.type}</h3>
                <p className="text-sm text-[#6B7A8D]">{selected.holder} · {selected.program}</p>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {[
                  { label: 'Document ID', value: selected.id },
                  { label: 'Department', value: selected.department },
                  { label: 'Issue Year', value: String(selected.issueYear) },
                  { label: 'Submitted by', value: selected.submittedBy },
                ].map(f => (
                  <div key={f.label}>
                    <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">{f.label}</p>
                    <p className="text-sm font-medium text-[#0C1B2A]">{f.value}</p>
                  </div>
                ))}
              </div>

              {/* Approval checklist */}
              {!approved.includes(selected.id) && !rejected.includes(selected.id) && (
                <>
                  <div className="border-t border-[#D7DEE7] pt-4">
                    <h4 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Approval checklist</h4>
                    <div className="space-y-2.5">
                      {[
                        { key: 'holder', label: 'Holder identity has been verified against institution records' },
                        { key: 'type', label: 'Credential type and programme are correct' },
                        { key: 'dept', label: 'Department and issue year are accurate' },
                        { key: 'pdf', label: 'PDF document has been reviewed and is authentic' },
                      ].map(item => (
                        <label key={item.key} className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checklist[item.key as keyof typeof checklist]}
                            onChange={e => setChecklist(c => ({ ...c, [item.key]: e.target.checked }))}
                            className="mt-0.5"
                          />
                          <span className="text-sm text-[#0C1B2A]">{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <Alert type="info" message="You cannot approve a submission you made yourself. Maker-checker separation is enforced." />

                  <div className="flex gap-2">
                    <Button
                      onClick={() => setApproveModal(true)}
                      disabled={!canApprove}
                      icon="check-circle"
                      className="flex-1"
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => setRejectModal(true)}
                      className="flex-1"
                    >
                      Reject
                    </Button>
                  </div>
                </>
              )}

              {approved.includes(selected.id) && (
                <Alert type="success" message="This credential has been approved and is now active and publicly verifiable." />
              )}
              {rejected.includes(selected.id) && (
                <Alert type="warning" message="This submission was rejected and the registrar has been notified." />
              )}
            </div>
          )}
        </div>
      )}

      {/* Approve modal */}
      {approveModal && (
        <Modal
          title="Confirm approval"
          onClose={() => setApproveModal(false)}
          actions={
            <>
              <Button variant="outline" onClick={() => setApproveModal(false)}>Cancel</Button>
              <Button onClick={handleApprove} icon="check-circle">Approve credential</Button>
            </>
          }
        >
          <p className="text-sm text-[#6B7A8D]">
            Approving <strong>{selected?.id}</strong> will make it active and publicly verifiable immediately. The cryptographic signature will be applied. This action is logged.
          </p>
        </Modal>
      )}

      {/* Reject modal */}
      {rejectModal && (
        <Modal
          title="Reject submission"
          onClose={() => setRejectModal(false)}
          actions={
            <>
              <Button variant="outline" onClick={() => setRejectModal(false)}>Cancel</Button>
              <Button variant="danger" disabled={!rejectReason.trim()} onClick={handleReject}>Reject submission</Button>
            </>
          }
        >
          <Alert type="warning" message="Rejecting this submission will notify the submitter. The credential will not be issued." />
          <div className="mt-4">
            <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Rejection reason <span className="text-red-500">*</span></label>
            <textarea
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Clearly state the reason for rejection…"
              className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 resize-none"
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
