import React, { useState } from 'react';
import { PageHeader, Button, StatusBadge, Icon, Card, Alert, Modal } from '../../components/ui';
import { updatePlan, usePlans } from '../../data/planStore';
import { decidePayment, setInstitutionPlan, usePlatform, type PaymentClaim } from '../../data/platformStore';

type Payment = PaymentClaim;

function PlanEditor() {
  const plans = usePlans();
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [drafts, setDrafts] = React.useState<Record<string, { price: string; docs: string; users: string }>>({});
  const draftOf = (name: string) => drafts[name] ?? (() => {
    const plan = plans.find(item => item.name === name)!;
    return { price: String(plan.monthlyRWF), docs: String(plan.docsPerMonth), users: String(plan.users) };
  })();
  const change = (name: string, patch: Partial<{ price: string; docs: string; users: string }>) =>
    setDrafts(current => ({ ...current, [name]: { ...draftOf(name), ...patch } }));
  const save = (name: string) => {
    const draft = draftOf(name);
    const problem = updatePlan(name, { monthlyRWF: Number(draft.price), docsPerMonth: Number(draft.docs), users: Number(draft.users) });
    setMessage(problem ? { ok: false, text: problem } : { ok: true, text: `${name} saved. The new values are live now for every institution.` });
  };
  return (
    <Card className="p-5 mb-6">
      <h3 className="text-sm font-bold text-[#082F4D]">Plans and prices</h3>
      <p className="text-xs text-[#6B7A8D] mt-1 mb-3">Changes apply to everyone straight away. A higher plan can never cost less or allow fewer documents than the one below it.</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {plans.map(plan => {
          const draft = draftOf(plan.name);
          return (
            <div key={plan.name} className="border border-[#D7DEE7] rounded-xl p-3 space-y-2">
              <p className="font-bold text-[#082F4D]">{plan.name}</p>
              {([['price', 'Price per month (RWF)'], ['docs', 'Documents per month'], ['users', 'Team users']] as const).map(([key, label]) => (
                <label key={key} className="block text-xs font-medium text-[#6B7A8D]">{label}
                  <input type="number" min={1} value={draft[key]} onChange={event => change(plan.name, { [key]: event.target.value })} className="mt-1 w-full border border-[#D7DEE7] rounded-lg px-2 py-1.5 text-sm text-[#0C1B2A]" />
                </label>
              ))}
              <Button size="sm" onClick={() => save(plan.name)}>Save {plan.name}</Button>
            </div>
          );
        })}
      </div>
      {message && <div className="mt-3"><Alert type={message.ok ? 'success' : 'error'} message={message.text} /></div>}
    </Card>
  );
}

function ChangePlan() {
  const plans = usePlans();
  const platformState = usePlatform();
  const approved = platformState.institutions.filter(item => item.status === 'approved');
  const [institution, setInstitution] = React.useState('Kigali Learning Institute');
  const [plan, setPlan] = React.useState('Starter');
  const [free, setFree] = React.useState(true);
  const [reason, setReason] = React.useState('');
  const [done, setDone] = React.useState('');
  const apply = () => {
    if (free && !reason.trim()) { setDone('Say why this plan is free, so the record is clear later.'); return; }
    const target = approved.find(item => item.name === institution);
    if (target) setInstitutionPlan(target.id, plan, free, reason.trim(), 'System Admin');
    setDone(`${institution} is now on the ${plan} plan${free ? ` for free (${reason.trim()}), with no end date.` : ' for 30 days, as if it had paid.'} The institution sees it at once.`);
  };
  return (
    <Card className="p-5 mb-6">
      <h3 className="text-sm font-bold text-[#082F4D] mb-3">Change an institution&apos;s plan</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <select value={institution} onChange={event => setInstitution(event.target.value)} className="border border-[#D7DEE7] rounded-lg px-2 py-1.5 text-sm">
          {approved.map(item => <option key={item.id}>{item.name}</option>)}
        </select>
        <select value={plan} onChange={event => setPlan(event.target.value)} className="border border-[#D7DEE7] rounded-lg px-2 py-1.5 text-sm">
          {plans.map(item => <option key={item.name}>{item.name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-[#0C1B2A]"><input type="checkbox" checked={free} onChange={event => setFree(event.target.checked)} />Give it free (never expires)</label>
      </div>
      {free && <input value={reason} onChange={event => setReason(event.target.value)} placeholder="Reason (recorded), e.g. pilot partner" className="mt-3 w-full border border-[#D7DEE7] rounded-lg px-3 py-2 text-sm" />}
      <div className="mt-3 flex items-center gap-3"><Button size="sm" onClick={apply}>Change plan</Button>{done && <span className="text-xs text-[#6B7A8D]">{done}</span>}</div>
    </Card>
  );
}

export default function AdminPaymentsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const payments = platform.payments;
  const [confirmModal, setConfirmModal] = useState<Payment | null>(null);
  const [rejectModal, setRejectModal] = useState<Payment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [trial, setTrial] = useState({ days: 93, paused: false });

  const handleConfirm = () => {
    if (confirmModal) {
      decidePayment(confirmModal.id, 'confirmed', '', 'System Admin');
      setConfirmModal(null);
    }
  };

  const handleReject = () => {
    if (rejectModal) {
      decidePayment(rejectModal.id, 'rejected', rejectReason.trim(), 'System Admin');
      setRejectModal(null);
      setRejectReason('');
    }
  };

  return (
    <div>
      <PageHeader title="Payments & Trials" description="Review payment claims and manage institution trial periods" />

      <div className="mb-6">
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">Pending payment claims</h3>
        <div className="space-y-3">
          {payments.filter(p => p.status === 'pending').map(pmt => (
            <Card key={pmt.id} className="p-5">
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <p className="font-bold text-[#082F4D]">{pmt.institution}</p>
                  <p className="text-sm text-[#6B7A8D]">{pmt.plan} plan · {pmt.interval} · {pmt.amount.toLocaleString()} {pmt.currency}</p>
                  <div className="flex flex-wrap gap-4 mt-2">
                    <div>
                      <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">Reference</p>
                      <code className="text-sm font-mono font-bold text-[#082F4D]">{pmt.reference}</code>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">Payer</p>
                      <p className="text-sm font-medium">{pmt.payer}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">Submitted</p>
                      <p className="text-sm font-medium">{pmt.submittedDate}</p>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" icon="check-circle" onClick={() => setConfirmModal(pmt)}>Confirm Payment</Button>
                  <Button variant="danger" size="sm" onClick={() => setRejectModal(pmt)}>Reject</Button>
                </div>
              </div>
              <Alert type="info" message="Verify this reference with the payment provider before confirming. Confirming the same reference twice will not grant an additional period." />
            </Card>
          ))}
          {payments.filter(p => p.status === 'pending').length === 0 && (
            <div className="text-center py-8 text-[#9BA8B5] text-sm">No pending claims.</div>
          )}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">All payment history</h3>
        <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden">
          <table>
            <thead>
              <tr>
                <th>Institution</th>
                <th>Plan</th>
                <th className="text-right">Amount</th>
                <th>Reference</th>
                <th>Submitted</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.map(pmt => (
                <tr key={pmt.id}>
                  <td className="font-semibold text-sm">{pmt.institution}</td>
                  <td className="text-xs text-[#6B7A8D]">{pmt.plan} · {pmt.interval}</td>
                  <td className="text-right font-mono text-sm">{pmt.amount.toLocaleString()} {pmt.currency}</td>
                  <td><code className="text-xs font-mono text-[#6B7A8D]">{pmt.reference}</code></td>
                  <td className="text-xs text-[#9BA8B5]">{pmt.submittedDate}</td>
                  <td><StatusBadge status={pmt.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-6">
        <PlanEditor />
        <ChangePlan />
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">Trial management</h3>
        <Card className="p-4">
          <Alert type="info" message="Trial controls (pause, resume, extend) are available for eligible trial institutions. These controls do not apply to paid-plan institutions." />
          <div className="mt-4 space-y-3">
            {[
              { name: 'Kigali Learning Institute', trialDays: trial.days, docsUsed: 89, docsLimit: 150, status: trial.paused ? 'paused' : 'active' },
            ].map(t => (
              <div key={t.name} className="flex items-center gap-4 p-3 bg-[#F4F6F8] rounded-lg">
                <div className="flex-1">
                  <p className="text-sm font-semibold text-[#082F4D]">{t.name}</p>
                  <p className="text-xs text-[#6B7A8D]">{t.trialDays} days remaining · {t.docsUsed}/{t.docsLimit} documents used</p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setTrial(value => ({ ...value, paused: !value.paused }))}>{trial.paused ? 'Resume trial' : 'Pause trial'}</Button>
                  <Button size="sm" variant="outline" onClick={() => setTrial(value => ({ ...value, days: value.days + 30 }))}>Extend (+30 days)</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {confirmModal && (
        <Modal title="Confirm payment" onClose={() => setConfirmModal(null)}
          actions={<><Button variant="outline" onClick={() => setConfirmModal(null)}>Cancel</Button><Button icon="check-circle" onClick={handleConfirm}>Confirm payment</Button></>}>
          <p className="text-sm text-[#6B7A8D]">Confirming payment <code className="font-mono text-[#082F4D]">{confirmModal.reference}</code> will activate the <strong>{confirmModal.plan}</strong> plan ({confirmModal.interval}) for <strong>{confirmModal.institution}</strong>. This action is permanent and logged.</p>
          <Alert type="warning" message="Ensure you have independently verified this reference with the payment provider before confirming." />
        </Modal>
      )}

      {rejectModal && (
        <Modal title="Reject payment claim" onClose={() => setRejectModal(null)}
          actions={<><Button variant="outline" onClick={() => setRejectModal(null)}>Cancel</Button><Button variant="danger" disabled={!rejectReason.trim()} onClick={handleReject}>Reject claim</Button></>}>
          <Alert type="error" message="The institution will be notified of the rejection and shown the reason." />
          <div className="mt-3">
            <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Rejection reason <span className="text-red-500">*</span></label>
            <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} rows={3}
              className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400/30 resize-none" />
          </div>
        </Modal>
      )}
    </div>
  );
}
