import React, { useState } from 'react';
import { Button, Icon, Card, Alert, Modal } from '../../components/ui';
import { FREE_TRIAL, usePlans } from '../../data/planStore';

type BillingState = 'trial' | 'pending' | 'rejected' | 'paid' | 'expired-trial' | 'paused';

export default function BillingPage({ navigate }: { navigate: (p: string) => void }) {
  const [billingState, setBillingState] = useState<BillingState>('trial');
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const PLANS = usePlans().filter(plan => plan.selectable);
  const interval = 'monthly';
  const [paymentStep, setPaymentStep] = useState<'choose' | 'instructions' | 'reference' | 'submitted'>('choose');
  const [reference, setReference] = useState('');
  const [payerName, setPayerName] = useState('Dr. Jean-Paul Habimana');
  const [note, setNote] = useState('');
  const [rejectReason] = useState('Reference number could not be verified with the mobile money provider. Please double-check and resubmit.');

  const chosen = PLANS.find(p => p.name === selectedPlan);
  const amount = chosen ? chosen.monthlyRWF : 0;

  return (
    <div>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#082F4D]">Plan & Billing</h1>
          <p className="text-sm text-[#6B7A8D]">Manage your access plan and payment history for Kigali Learning Institute.</p>
        </div>
        {/* Demo switcher */}
        <div className="flex flex-wrap gap-1">
          {(['trial','paused','expired-trial','pending','rejected','paid'] as BillingState[]).map(s => (
            <button key={s} onClick={() => { setBillingState(s); setPaymentStep('choose'); setSelectedPlan(null); }}
              className={`px-2 py-1 text-xs rounded font-semibold ${billingState === s ? 'bg-[#082F4D] text-white' : 'bg-[#F4F6F8] border border-[#D7DEE7] text-[#6B7A8D]'}`}>
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Current status */}
      <Card className="p-5 mb-5">
        <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Current access status</h3>
        {billingState === 'trial' && (
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center"><Icon name="clock" size={20} className="text-amber-600" /></div>
            <div>
              <p className="font-bold text-[#082F4D]">Trial access — active</p>
              <p className="text-sm text-[#6B7A8D]">89 of 150 documents used · 93 of 90 days left. The trial ends at 90 days or 150 documents, whichever comes first.</p>
              <div className="mt-2 w-64 h-1.5 bg-amber-100 rounded-full"><div className="h-full bg-amber-500 rounded-full" style={{ width: '59%' }} /></div>
            </div>
          </div>
        )}
        {billingState === 'paused' && (
          <Alert type="warning" message="Your trial has been paused by the platform. New issuance is blocked. Verification of already-issued credentials remains available. Contact support for more information." />
        )}
        {billingState === 'expired-trial' && (
          <Alert type="error" message="Your trial has ended (90 days or 150 documents, whichever came first). We have emailed your institution. New credential issuance is no longer available. Verification of previously issued documents remains active. Upgrade to a paid plan to restore issuance." />
        )}
        {billingState === 'pending' && (
          <Alert type="info" message="Payment claim submitted and awaiting verification by the DDVS team. Issuance access will be restored once payment is confirmed. This typically takes 1–2 business days." />
        )}
        {billingState === 'rejected' && (
          <>
            <Alert type="error" message="Your payment claim was rejected." />
            <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              <p className="font-semibold mb-1">Rejection reason:</p>
              <p>{rejectReason}</p>
            </div>
          </>
        )}
        {billingState === 'paid' && (
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-50 flex items-center justify-center"><Icon name="check-circle" size={20} className="text-green-600" /></div>
            <div>
              <p className="font-bold text-[#082F4D]">Growth plan — active</p>
              <p className="text-sm text-[#6B7A8D]">Monthly subscription · Active 1 Oct 2026 – 30 Oct 2026 · ends by itself, reminders at 14, 5, 2 and 1 days</p>
              <p className="text-xs text-[#9BA8B5] mt-0.5">Payment confirmed: 30,000 RWF · Ref: BNK-KLI-20260901</p>
            </div>
          </div>
        )}
      </Card>

      {/* 2. Plan comparison */}
      {(billingState === 'trial' || billingState === 'expired-trial' || billingState === 'paused' || billingState === 'rejected') && paymentStep === 'choose' && (
        <div className="mb-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#082F4D]">Choose a plan <span className="font-normal text-[#6B7A8D]">(after the {FREE_TRIAL.days}-day / {FREE_TRIAL.documents}-document trial)</span></h3>
            <span className="text-xs font-semibold text-[#6B7A8D]">Billed monthly · 30 days from the day we confirm your payment</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {PLANS.map(plan => {
              const price = plan.monthlyRWF;
              const isSelected = selectedPlan === plan.name;
              return (
                <button
                  key={plan.name}
                  onClick={() => setSelectedPlan(plan.name)}
                  className={`text-left p-4 rounded-xl border-2 transition-all
                    ${isSelected ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7] bg-white hover:border-[#0A5FA3]/40'}`}
                >
                  <p className="font-bold text-[#082F4D] mb-1">{plan.name}</p>
                  <p className="text-xl font-black text-[#0A5FA3]">{price.toLocaleString()} <span className="text-sm font-semibold text-[#6B7A8D]">RWF / month</span></p>
                  <p className="text-xs text-[#6B7A8D] mt-1">{plan.docsPerMonth.toLocaleString()} documents / month (hard limit)</p>
                  <p className="text-[11px] text-[#9BA8B5]">Up to {plan.users} team users</p>
                  {isSelected && <div className="mt-2 flex items-center gap-1 text-xs text-[#0A5FA3] font-semibold"><Icon name="check-circle" size={12} />Selected</div>}
                </button>
              );
            })}
          </div>
          {selectedPlan && (
            <div className="mt-4 flex justify-end">
              <Button onClick={() => setPaymentStep('instructions')} icon="arrow_right">
                Continue to payment — {amount.toLocaleString()} RWF
              </Button>
            </div>
          )}
        </div>
      )}

      {/* 3. Payment instructions */}
      {paymentStep === 'instructions' && (
        <Card className="p-5 mb-5">
          <h3 className="text-sm font-bold text-[#082F4D] mb-3">Payment instructions — {selectedPlan} plan ({interval})</h3>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4">
            <p className="text-sm font-bold text-amber-800 mb-1">Payment destination</p>
            <p className="text-xs text-amber-700">Payment instructions are issued by the platform administrator after a claim is reviewed.</p>
          </div>
          <div className="space-y-2 text-sm mb-4">
            {[
              { label: 'Plan', value: `${selectedPlan} (${interval})` },
              { label: 'Amount', value: `${amount.toLocaleString()} RWF` },
              { label: 'Payment method', value: 'Mobile money / Bank transfer (manually verified)' },
              { label: 'Note', value: 'Reference your institution code (KLI) in the payment description' },
            ].map(f => (
              <div key={f.label} className="flex gap-3">
                <span className="text-[#9BA8B5] w-28 shrink-0">{f.label}</span>
                <span className="font-medium text-[#0C1B2A]">{f.value}</span>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setPaymentStep('choose')}>← Back</Button>
            <Button onClick={() => setPaymentStep('reference')} icon="arrow_right">I've made the payment</Button>
          </div>
        </Card>
      )}

      {/* 4. Reference form */}
      {paymentStep === 'reference' && (
        <Card className="p-5 mb-5">
          <h3 className="text-sm font-bold text-[#082F4D] mb-3">Report your payment</h3>
          <p className="text-sm text-[#6B7A8D] mb-4">Submit your transaction reference so the DDVS team can verify your payment. Do not submit the same reference twice.</p>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Transaction reference <span className="text-red-500">*</span></label>
              <input value={reference} onChange={e => setReference(e.target.value)} placeholder="e.g. MOM-KLI-20261001" className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Payer name <span className="text-red-500">*</span></label>
              <input value={payerName} onChange={e => setPayerName(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Optional note</label>
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Any additional context for the platform team…" className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 resize-none" />
            </div>
            <Alert type="warning" message="Submitting the same reference more than once will not add another period. Only one period is granted per confirmed reference." />
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setPaymentStep('instructions')}>← Back</Button>
              <Button disabled={!reference.trim() || !payerName.trim()} onClick={() => { setBillingState('pending'); setPaymentStep('submitted'); }}>
                Submit payment notice
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* 5. Submitted */}
      {paymentStep === 'submitted' && billingState === 'pending' && (
        <Alert type="info" message={`Payment notice submitted. Your reference (${reference}) is awaiting verification by the DDVS team. You will receive a notification once confirmed.`} />
      )}

      {/* Billing history */}
      <Card className="mt-5">
        <div className="px-5 py-4 border-b border-[#D7DEE7]">
          <h3 className="text-sm font-bold text-[#082F4D]">Billing history</h3>
        </div>
        {billingState === 'paid' ? (
          <table>
            <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Reference</th><th>Status</th></tr></thead>
            <tbody>
              <tr>
                <td className="text-sm">1 Sep 2026</td>
                <td className="text-sm">Growth (Monthly)</td>
                <td className="text-sm text-right font-mono">30,000 RWF</td>
                <td><code className="text-xs font-mono text-[#6B7A8D]">BNK-KLI-20260901</code></td>
                <td><span className="text-xs font-semibold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded flex items-center gap-1 w-fit"><Icon name="check-circle" size={11} />Confirmed</span></td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div className="py-8 text-center text-[#9BA8B5] text-sm">No billing history yet.</div>
        )}
      </Card>

      <div className="mt-4 text-center">
        <button className="text-sm text-[#0A5FA3] hover:underline" onClick={() => navigate('inst-support')}>
          Questions about billing? Contact support →
        </button>
      </div>
    </div>
  );
}
