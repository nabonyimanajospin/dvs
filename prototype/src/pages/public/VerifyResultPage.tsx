import React, { useState } from 'react';
import { Button, Icon, Card, Modal, sharePrototype } from '../../components/ui';
import { getLastLookup } from '../../data/lookupStore';
import { maskName, reportDispute, usePlatform, type Credential, type VerificationResult } from '../../data/platformStore';

type ResultKey = VerificationResult;

const RESULT_CONFIG: Record<ResultKey, { icon: string; color: string; bg: string; border: string; headerBg: string; label: string; headline: string; desc: string }> = {
  valid: {
    icon: 'check-circle', color: 'text-green-600', bg: 'bg-green-50', border: 'border-green-200', headerBg: 'bg-green-600',
    label: 'Verified', headline: 'This document is authentic.',
    desc: "The credential exists in the DDVS registry, the issuer's cryptographic signature is valid, and the document has not been revoked or modified.",
  },
  pending: {
    icon: 'clock', color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200', headerBg: 'bg-amber-500',
    label: 'Pending Approval', headline: 'This document has not yet been approved.',
    desc: 'The credential was submitted but is still awaiting review by an authorised institution administrator. It cannot be considered valid until approved.',
  },
  revoked: {
    icon: 'x-circle', color: 'text-red-600', bg: 'bg-red-50', border: 'border-red-200', headerBg: 'bg-red-600',
    label: 'Revoked', headline: 'This document has been revoked.',
    desc: 'The issuing institution has revoked this credential. It is no longer valid. Contact the issuing institution for more information.',
  },
  superseded: {
    icon: 'refresh', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', headerBg: 'bg-blue-700',
    label: 'Replaced', headline: 'This document was replaced by a corrected one.',
    desc: 'The institution issued a newer version of this credential. Ask the holder for the current document.',
  },
  expired: {
    icon: 'clock', color: 'text-gray-500', bg: 'bg-gray-50', border: 'border-gray-200', headerBg: 'bg-gray-500',
    label: 'Expired', headline: 'This document has expired.',
    desc: 'This credential was valid but its validity period has ended. Contact the issuing institution if you believe this is in error.',
  },
  tampered: {
    icon: 'alert', color: 'text-red-700', bg: 'bg-red-50', border: 'border-red-300', headerBg: 'bg-red-700',
    label: 'Tampered', headline: 'This document appears to have been altered.',
    desc: 'It does not match what the institution signed. It may have been modified after issuance and cannot be trusted.',
  },
  not_found: {
    icon: 'x-circle', color: 'text-gray-500', bg: 'bg-gray-50', border: 'border-gray-300', headerBg: 'bg-gray-600',
    label: 'Not Found', headline: 'No matching document was found.',
    desc: 'The ID or file does not match any record in the DDVS registry. Check the ID for typos. If you believe this is an error, contact the issuing institution.',
  },
};

const fmt = (value: string | null) => (value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not yet issued');

export default function VerifyResultPage({ navigate }: { navigate: (p: string) => void }) {
  const last = getLastLookup();
  const platform = usePlatform();
  const [reporting, setReporting] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportName, setReportName] = useState('');
  const [reported, setReported] = useState('');
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockEmail, setUnlockEmail] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  if (!last) {
    return (
      <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center px-4">
        <Card className="p-8 max-w-md text-center">
          <Icon name="shield-check" size={32} className="text-[#0A5FA3] mx-auto mb-3" />
          <h1 className="text-lg font-bold text-[#082F4D]">Nothing to show yet</h1>
          <p className="text-sm text-[#6B7A8D] mt-1 mb-4">Check a document first: type its ID, upload the file, or scan its QR code.</p>
          <Button onClick={() => navigate('verify')}>Verify a document</Button>
        </Card>
      </div>
    );
  }

  const { outcome } = last;
  const cfg = RESULT_CONFIG[outcome.result];
  const cred: Credential | null = outcome.credential;
  const openDispute = cred ? platform.disputes.find(item => item.document === cred.id && item.status === 'open') : undefined;
  const showsDetails = cred && ['valid', 'pending', 'revoked', 'superseded', 'expired'].includes(outcome.result);
  const isValid = outcome.result === 'valid';

  const handleCopy = () => {
    navigator.clipboard?.writeText(`${window.location.origin}/verify/${cred?.id ?? last.input}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8]">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <Card className={`overflow-hidden border-2 ${cfg.border} shadow-lg`}>
          <div className={`${cfg.headerBg} text-white px-6 py-4 flex items-center gap-3`}>
            <Icon name={cfg.icon} size={24} />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider opacity-80">Verification Result</p>
              <p className="text-lg font-bold">{cfg.label}</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-xs opacity-70">{last.method === 'pdf' ? 'File checked' : 'Document ID'}</p>
              <p className="text-sm font-mono font-bold break-all">{cred?.id ?? last.input}</p>
            </div>
          </div>

          <div className="p-6">
            <div className={`${cfg.bg} ${cfg.border} border rounded-xl p-4 mb-5`}>
              <p className={`font-bold text-base ${cfg.color} mb-1`}>{cfg.headline}</p>
              <p className="text-sm text-[#6B7A8D] leading-relaxed">{cfg.desc}</p>
              <p className="text-xs text-[#6B7A8D] mt-2"><strong>Why:</strong> {outcome.reason}</p>
            </div>

            {openDispute && (
              <div className="mb-5 p-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-800">A report about this document is being investigated by the platform. The result above stays valid until it is resolved.</div>
            )}

            {showsDetails && cred && (
              <div className="space-y-3 mb-5">
                <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider">Document Details</h3>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                  {[
                    { label: 'Holder (privacy protected)', value: maskName(cred.holder) },
                    { label: 'Credential Type', value: cred.type },
                    { label: 'Issuing Institution', value: 'Kigali Learning Institute (KLI)' },
                    { label: 'Programme', value: cred.program },
                    { label: 'Issue Date', value: fmt(cred.issueDate) },
                    { label: 'Document ID', value: cred.id },
                  ].map(f => (
                    <div key={f.label}>
                      <p className="text-xs text-[#9BA8B5] font-medium mb-0.5">{f.label}</p>
                      <p className="text-sm font-semibold text-[#0C1B2A]">{f.value || '—'}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {outcome.result === 'revoked' && cred?.revokedReason && (
              <div className="mb-5 p-3 bg-red-50 border border-red-200 rounded-lg">
                <p className="text-xs font-bold text-red-700 mb-1">Revocation reason</p>
                <p className="text-sm text-red-600">{cred.revokedReason}</p>
              </div>
            )}

            {outcome.result === 'superseded' && cred?.replacedBy && (
              <div className="mb-5 p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800">
                The current version is <code className="font-mono font-bold">{cred.replacedBy}</code>.{' '}
                <button className="underline font-semibold" onClick={() => { navigate('verify'); }}>Verify it</button>
              </div>
            )}

            {(isValid || outcome.result === 'tampered') && (
              <div className="border-t border-[#D7DEE7] pt-4 mb-5">
                <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Integrity &amp; Signature</h3>
                <div className="space-y-2">
                  {[
                    { label: 'Cryptographic signature', ok: isValid || last.method !== 'pdf', good: 'Valid (Ed25519)', bad: 'Does not match the signed record' },
                    { label: 'File fingerprint', ok: isValid, good: 'Matches the original', bad: 'Different from the original' },
                    { label: 'Issuer', ok: true, good: 'Kigali Learning Institute, approved', bad: '' },
                    { label: 'Record status', ok: isValid, good: 'Active, not revoked', bad: 'Not trustworthy' },
                  ].map(item => (
                    <div key={item.label} className="flex items-center justify-between text-sm">
                      <span className="text-[#6B7A8D]">{item.label}</span>
                      <span className={`flex items-center gap-1 font-medium ${item.ok ? 'text-green-600' : 'text-red-600'}`}>
                        <Icon name={item.ok ? 'check-circle' : 'x-circle'} size={13} />
                        {item.ok ? item.good : item.bad}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isValid && (
              <div className="border border-dashed border-[#D7DEE7] rounded-xl p-4 mb-5">
                <div className="flex items-start gap-3">
                  <Icon name="lock" size={16} className="text-[#9BA8B5] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#0C1B2A]">Additional information</p>
                    <p className="text-xs text-[#6B7A8D] mt-0.5">Full name, grade and private fields are restricted. The holder decides who sees them: verify with an email code to ask for access.</p>
                    <button onClick={() => setShowUnlockModal(true)} className="text-xs text-[#0A5FA3] font-semibold mt-1.5 hover:underline">Request access with email verification →</button>
                  </div>
                </div>
              </div>
            )}

            <p className="text-xs text-[#9BA8B5] mb-5">Checked at {new Date(last.at).toLocaleString('en-GB', { timeZone: 'Africa/Kigali' })} (CAT). This check was recorded in the institution's verification history.</p>

            <div className="flex flex-wrap gap-2">
              {isValid && (
                <>
                  <Button variant="primary" size="sm" icon="printer" onClick={() => window.print()}>Print result</Button>
                  <Button variant="outline" size="sm" icon="share" onClick={async () => { await sharePrototype('DDVS verification result', `Verified credential ${cred?.id}.`); setShared(true); setTimeout(() => setShared(false), 1800); }}>{shared ? 'Shared' : 'Share'}</Button>
                  <Button variant="outline" size="sm" icon={copied ? 'check-circle' : 'clipboard'} onClick={handleCopy}>{copied ? 'Copied!' : 'Copy link'}</Button>
                </>
              )}
              {cred && <Button variant="outline" size="sm" onClick={() => setReporting(true)}>Report a problem</Button>}
              <Button variant="ghost" size="sm" onClick={() => navigate('verify')}>Verify another →</Button>
            </div>
          </div>
        </Card>

        <div className="text-center mt-4">
          <button onClick={() => navigate('home')} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3]">← Back to DDVS home</button>
        </div>
      </div>

      {reported && <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-[#082F4D] text-white text-sm px-4 py-2 shadow-lg">{reported}</div>}
      {reporting && cred && (
        <Modal title="Report a problem with this document" onClose={() => setReporting(false)}
          actions={<><Button variant="outline" onClick={() => setReporting(false)}>Cancel</Button><Button disabled={reportText.trim().length < 10 || reportName.trim().length < 2} onClick={() => { const created = reportDispute({ document: cred.id, reporter: reportName.trim(), reason: reportText.trim() }); setReporting(false); setReportText(''); setReported(`Thank you. Report ${created.id} was sent to the platform team.`); setTimeout(() => setReported(''), 5000); }}>Send report</Button></>}>
          <p className="text-sm text-[#6B7A8D] mb-3">Tell us what looks wrong with <code>{cred.id}</code>. The platform team investigates and records the outcome.</p>
          <label className="block text-sm font-semibold mb-1" htmlFor="rep-name">Your name or organisation</label>
          <input id="rep-name" value={reportName} onChange={event => setReportName(event.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm mb-3" />
          <label className="block text-sm font-semibold mb-1" htmlFor="rep-text">What is wrong? (at least 10 characters)</label>
          <textarea id="rep-text" value={reportText} onChange={event => setReportText(event.target.value)} rows={4} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm resize-none" />
        </Modal>
      )}

      {showUnlockModal && (
        <Modal
          title="Verify your identity"
          onClose={() => { setShowUnlockModal(false); setCodeSent(false); }}
          actions={
            <>
              <Button variant="outline" onClick={() => { setShowUnlockModal(false); setCodeSent(false); }}>Close</Button>
              <Button onClick={() => setCodeSent(true)} disabled={!/^\S+@\S+\.\S+$/.test(unlockEmail)} icon="mail">Send verification code</Button>
            </>
          }
        >
          <p className="text-sm text-[#6B7A8D] mb-4">Enter your email address. If the holder has allowed it, a code is sent and you can see the restricted details.</p>
          <input
            value={unlockEmail}
            onChange={e => setUnlockEmail(e.target.value)}
            placeholder="you@company.example"
            className="w-full px-3 py-2.5 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 focus:border-[#0A5FA3]"
          />
          {codeSent && <p className="text-xs text-green-700 mt-2">A six-digit code was sent to {unlockEmail}. It expires in 10 minutes. Access still depends on the holder's permission.</p>}
        </Modal>
      )}
    </div>
  );
}
