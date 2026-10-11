import React, { useState } from 'react';
import { Button, Icon, StatusBadge, Card, CredentialQr } from '../../components/ui';
import { DEMO_CREDENTIALS } from '../../data/mockData';
import { getHolderEmail, useIssuedDocuments } from '../../data/issuedStore';
import { findStudentByEmail } from '../../data/registerStore';

type HolderDoc = {
  id: string;
  holder: string;
  type: string;
  program: string;
  department: string;
  issueYear: number;
  issueDate: string | null;
  status: string;
  grade: string | null;
};

export default function HolderDocumentsPage({ navigate }: { navigate: (p: string) => void }) {
  const email = getHolderEmail();
  const holder = email ? findStudentByEmail(email) : null;
  const issued = useIssuedDocuments();
  const holderCredentials: HolderDoc[] = [
    ...issued
      .filter(document => document.email === email)
      .map(document => ({
        id: document.id,
        holder: document.holder,
        type: document.type,
        program: document.program,
        department: document.department,
        issueYear: document.issueYear,
        issueDate: document.issueDate,
        status: document.status,
        grade: document.grade,
      })),
    ...DEMO_CREDENTIALS
      .filter(credential => holder && credential.holderId === holder.id && credential.status !== 'revoked')
      .map(credential => ({
        id: credential.id,
        holder: credential.holder,
        type: credential.type,
        program: credential.program,
        department: credential.department,
        issueYear: credential.issueYear,
        issueDate: credential.issueDate,
        status: credential.status,
        grade: credential.grade,
      })),
  ];
  const [selected, setSelected] = useState<HolderDoc | null>(null);

  if (selected) {
    return (
      <div>
        <button onClick={() => setSelected(null)} className="flex items-center gap-1.5 text-sm text-[#6B7A8D] hover:text-[#0A5FA3] mb-6">
          <Icon name="arrow_left" size={15} />
          My Documents
        </button>

        <div className="bg-white border border-[#D7DEE7] rounded-2xl overflow-hidden shadow-sm">
          <div className={`px-6 py-5 ${selected.status === 'verified' ? 'bg-green-600' : 'bg-amber-500'} text-white`}>
            <div className="flex items-center gap-3">
              <Icon name={selected.status === 'verified' ? 'check-circle' : 'clock'} size={24} />
              <div>
                <p className="text-xs font-semibold opacity-80 uppercase tracking-wider">{selected.type}</p>
                <p className="text-lg font-bold">{selected.status === 'verified' ? 'Issued & Verified' : 'Pending Approval'}</p>
              </div>
              <div className="ml-auto text-right">
                <p className="text-xs opacity-70">Document ID</p>
                <p className="text-sm font-mono font-bold">{selected.id}</p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {[
                { label: 'Your Name', value: selected.holder },
                { label: 'Credential Type', value: selected.type },
                { label: 'Institution', value: 'Kigali Learning Institute' },
                { label: 'Programme', value: selected.program },
                { label: 'Department', value: selected.department },
                { label: 'Issue Year', value: String(selected.issueYear) },
                { label: 'Grade / Result', value: selected.grade || '—' },
                { label: 'Issue Date', value: selected.issueDate || 'Pending' },
              ].map(f => (
                <div key={f.label}>
                  <p className="text-xs text-[#9BA8B5] font-medium mb-0.5">{f.label}</p>
                  <p className="text-sm font-semibold text-[#0C1B2A]">{f.value}</p>
                </div>
              ))}
            </div>

            {selected.status === 'pending' && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
                <p className="font-semibold mb-0.5">Awaiting approval</p>
                <p className="text-xs">This document is still under review by your institution. It will become verifiable once approved.</p>
              </div>
            )}

            {selected.status === 'verified' && (
              <div className="border border-green-200 rounded-xl p-4 bg-green-50">
                <p className="text-xs font-bold text-green-800 uppercase tracking-wider mb-2">Verification status</p>
                <div className="flex items-center gap-2 text-sm text-green-700">
                  <Icon name="check-circle" size={14} />
                  This document is authentic and publicly verifiable
                </div>
              </div>
            )}
            {selected.status === 'verified' && (
              <div className="flex items-center gap-4 border border-[#D7DEE7] rounded-xl p-4">
                <CredentialQr value={selected.id} size={88} />
                <div>
                  <p className="text-sm font-semibold text-[#082F4D]">Credential QR code</p>
                  <p className="text-xs text-[#6B7A8D]">Unique verification reference linked to {selected.id}.</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              {selected.status === 'verified' && (
                <>
                  <Button onClick={() => navigate('verify-result')} icon="shield-check">Verify publicly</Button>
                  <Button variant="outline" icon="download" onClick={() => window.print()}>Download / print PDF</Button>
                </>
              )}
              <Button variant="ghost" onClick={() => setSelected(null)}>← Back to documents</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#082F4D]">My Documents</h1>
        <p className="text-sm text-[#6B7A8D] mt-0.5">{email ? `Signed in as ${email}. A certificate appears here as soon as it is registered to this email.` : 'Sign in with the email on the student register.'}</p>
      </div>

      <div className="space-y-3">
        {holderCredentials.map(cred => (
          <Card
            key={cred.id}
            hover
            onClick={() => setSelected(cred)}
            className="p-5"
          >
            <div className="flex items-start gap-4">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0
                ${cred.status === 'verified' ? 'bg-green-50 text-green-600' : 'bg-amber-50 text-amber-600'}`}>
                <Icon name={cred.status === 'verified' ? 'document-check' : 'clock'} size={22} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <p className="font-bold text-[#082F4D] text-sm">{cred.type}</p>
                  <StatusBadge status={cred.status} />
                </div>
                <p className="text-xs text-[#6B7A8D]">{cred.program} · {cred.department}</p>
                <p className="text-xs text-[#9BA8B5] mt-0.5">Issued by Kigali Learning Institute · {cred.issueYear}</p>
                <code className="text-[10px] font-mono text-[#9BA8B5]">{cred.id}</code>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                {cred.grade && <span className="text-xs font-semibold text-[#0A5FA3] bg-[#EEF8FF] px-2 py-0.5 rounded">{cred.grade}</span>}
                <Button size="sm" variant="outline" onClick={() => setSelected(cred)}>View →</Button>
              </div>
            </div>
          </Card>
        ))}

        {holderCredentials.length === 0 && (
          <div className="text-center py-16">
            <Icon name="document" size={40} className="text-[#D7DEE7] mx-auto mb-3" />
            <p className="font-semibold text-[#082F4D]">{email ? 'No documents yet' : 'Sign in to see your documents'}</p>
            <p className="text-sm text-[#6B7A8D] mt-1">{email ? 'Your institution has not issued any credentials to this email yet.' : 'Use the email address already stored on the student register.'}</p>
            {!email && <Button className="mt-4" onClick={() => navigate('holder-login')}>Sign in</Button>}
          </div>
        )}
      </div>

      <div className="mt-8 p-4 border border-dashed border-[#D7DEE7] rounded-xl text-center">
        <Icon name="shield" size={20} className="text-[#9BA8B5] mx-auto mb-2" />
        <p className="text-xs text-[#9BA8B5]">Only your own documents are visible. DDVS cannot share your credentials without your consent.</p>
      </div>
    </div>
  );
}
