import React, { useState } from 'react';
import { Button, Input, Select, Icon, Alert, Stepper, Card } from '../../components/ui';
import { DEMO_HOLDERS } from '../../data/mockData';
import { issueCredentials, usePlatform } from '../../data/platformStore';

const STEPS = ['Select Holder', 'Credential Details', 'Upload & Review'];
const CRED_TYPES = ['Academic Transcript', 'Degree Certificate', 'Certificate of Completion', 'Short Course Certificate', 'Professional Qualification'].map(v => ({ value: v, label: v }));
const DEPARTMENTS = ['Faculty of Technology', 'Faculty of Business', 'Continuing Education', 'Faculty of Sciences', 'School of Law'].map(v => ({ value: v, label: v }));

export default function UploadPage({ navigate, role = 'Admin' }: { navigate: (p: string) => void; role?: string }) {
  const [step, setStep] = useState(0);
  const platform = usePlatform();
  const [success, setSuccess] = useState(false);
  const [createdId, setCreatedId] = useState('');
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState({
    holderId: '', holderSearch: '', credType: '', department: '', program: '', issueYear: String(new Date().getFullYear()),
    grade: '', evidenceType: 'Original document', expiry: '', file: '', uploading: false, uploadDone: false,
  });

  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const selectedHolder = DEMO_HOLDERS.find(h => h.id === form.holderId);
  const isRegistrar = role === 'Registrar';

  const filteredHolders = DEMO_HOLDERS.filter(h =>
    h.name.toLowerCase().includes(form.holderSearch.toLowerCase()) ||
    h.studentId.toLowerCase().includes(form.holderSearch.toLowerCase())
  );

  const handleUpload = () => {
    setForm(f => ({ ...f, uploading: true }));
    setTimeout(() => setForm(f => ({ ...f, uploading: false, uploadDone: true, file: 'KLI_CRT_2026_Aline_Mukamana.pdf' })), 1800);
  };

  const handleSubmit = () => {
    if (!selectedHolder) return;
    try {
      const [created] = issueCredentials([{
        holderId: selectedHolder.id,
        holder: selectedHolder.name,
        email: selectedHolder.email,
        studentId: selectedHolder.studentId,
        type: form.credType || 'Certificate of Completion',
        program: form.program || selectedHolder.program,
        department: form.department || selectedHolder.department,
        grade: form.grade || null,
      }], isRegistrar ? 'Eric Niyonzima' : 'Dr. Jean-Paul Habimana', { pending: isRegistrar });
      setCreatedId(created.id);
      setProblem('');
      setSuccess(true);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The credential could not be issued.');
    }
  };

  if (success) {
    return (
      <div className="max-w-lg mx-auto pt-8">
        <Card className="p-8 text-center">
          <div className={`w-16 h-16 rounded-full ${isRegistrar ? 'bg-amber-100' : 'bg-green-100'} flex items-center justify-center mx-auto mb-4`}>
            <Icon name={isRegistrar ? 'clock' : 'check-circle'} size={32} className={isRegistrar ? 'text-amber-600' : 'text-green-600'} />
          </div>
          <h2 className="text-xl font-bold text-[#082F4D] mb-2">
            {isRegistrar ? 'Submission sent for approval' : 'Credential issued successfully'}
          </h2>
          <p className="text-xs text-[#6B7A8D] mb-3">Document ID <code className="font-mono font-bold text-[#0A5FA3]">{createdId}</code></p>
          <p className="text-sm text-[#6B7A8D] mb-2">
            {isRegistrar
              ? 'As a Registrar, your submission is now in the Pending Approvals queue. An authorized administrator must review and approve it before the credential becomes active and publicly verifiable.'
              : 'The credential has been issued, cryptographically signed, and is now publicly verifiable. A unique QR code has been generated.'
            }
          </p>
          <div className="my-4 p-3 bg-[#F4F6F8] rounded-lg text-left">
            <p className="text-xs text-[#9BA8B5] mb-1">Document reference</p>
            <code className="text-sm font-mono font-bold text-[#082F4D]">KLI-CRT-2026-001206</code>
          </div>
          <div className="flex flex-col gap-2">
            <Button onClick={() => navigate('inst-credentials')} className="w-full">View all credentials</Button>
            {isRegistrar && <Button variant="outline" onClick={() => navigate('inst-pending')} className="w-full">View pending approvals</Button>}
            <Button variant="ghost" onClick={() => { setSuccess(false); setStep(0); setForm(f => ({ ...f, holderId: '', file: '', uploadDone: false })); }} className="w-full">
              Upload another credential
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-[#082F4D]">Issue one document</h1>
          <p className="text-sm text-[#6B7A8D] mt-0.5">
            Use this for a single credential. For a whole class, use bulk issuance.{' '}
            <button type="button" onClick={() => navigate('inst-bulk')} className="font-semibold text-[#0A5FA3] underline">Open bulk issuance</button>
          </p>
          <p className="text-sm text-[#6B7A8D] mt-0.5">
            {isRegistrar
              ? 'As a Registrar, your submission will wait for administrator approval before becoming active.'
              : 'Authorized to issue directly. The credential will be active and verifiable immediately after submission.'
            }
          </p>
        </div>
      </div>

      {isRegistrar && (
        <Alert type="info" message="Registrar workflow: your submission enters the Pending Approvals queue. You cannot approve your own submissions." />
      )}

      <div className="mt-5 mb-6">
        <Stepper steps={STEPS} current={step} />
      </div>

      <Card className="p-6">
        {/* Step 0: Select holder */}
        {step === 0 && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-[#082F4D]">Select or add a holder</h2>
            <Input
              label="Search holders"
              value={form.holderSearch}
              onChange={set('holderSearch')}
              placeholder="Search by name or student ID…"
              icon="search"
            />
            <div className="border border-[#D7DEE7] rounded-xl overflow-hidden">
              {filteredHolders.map(h => (
                <button
                  key={h.id}
                  onClick={() => setForm(f => ({ ...f, holderId: h.id }))}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left border-b border-[#F4F6F8] last:border-0 transition-colors
                    ${form.holderId === h.id ? 'bg-[#EEF8FF] border-l-2 border-l-[#0A5FA3]' : 'hover:bg-[#F4F6F8]'}`}
                >
                  <div className="w-9 h-9 rounded-full bg-[#EEF8FF] flex items-center justify-center text-[#0A5FA3] text-xs font-bold shrink-0">
                    {h.name.split(' ').map(n => n[0]).join('')}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-[#0C1B2A]">{h.name}</p>
                    <p className="text-xs text-[#6B7A8D]">{h.studentId} · {h.program}</p>
                  </div>
                  {form.holderId === h.id && <Icon name="check-circle" size={16} className="text-[#0A5FA3]" />}
                </button>
              ))}
            </div>
            <button onClick={() => navigate('inst-holders')} className="flex items-center gap-1.5 text-sm text-[#0A5FA3] font-semibold hover:underline">
              <Icon name="plus" size={15} />
              Add a new holder
            </button>
          </div>
        )}

        {/* Step 1: Credential details */}
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-[#082F4D]">Credential details</h2>
            {selectedHolder && (
              <div className="flex items-center gap-3 p-3 bg-[#EEF8FF] border border-[#C0DEFF] rounded-lg">
                <div className="w-8 h-8 rounded-full bg-[#0A5FA3] text-white flex items-center justify-center text-xs font-bold">
                  {selectedHolder.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#082F4D]">{selectedHolder.name}</p>
                  <p className="text-xs text-[#6B7A8D]">{selectedHolder.studentId}</p>
                </div>
              </div>
            )}
            <Select label="Credential type" value={form.credType} onChange={set('credType')} options={[{ value: '', label: 'Select type…' }, ...CRED_TYPES]} required />
            <Select label="Department" value={form.department} onChange={set('department')} options={[{ value: '', label: 'Select department…' }, ...DEPARTMENTS]} required />
            <Input label="Programme / Course name" value={form.program} onChange={set('program')} placeholder="e.g. Business Information Technology" required />
            <div className="grid grid-cols-2 gap-4">
              <Input label="Issue year" value={form.issueYear} onChange={set('issueYear')} placeholder="2026" required />
              <Input label="Grade / Result" value={form.grade} onChange={set('grade')} placeholder="e.g. Distinction" />
            </div>
            <Select label="Evidence type" value={form.evidenceType} onChange={set('evidenceType')} options={['Original document', 'Certified copy', 'Generated from template'].map(v => ({ value: v, label: v }))} />
            <Input label="Expiry date (optional)" type="date" value={form.expiry} onChange={set('expiry')} hint="Leave blank for non-expiring credentials" />
          </div>
        )}

        {/* Step 2: Upload & review */}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-[#082F4D]">Upload PDF & review</h2>

            {/* Summary */}
            <div className="bg-[#F4F6F8] rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Submission summary</h3>
              {[
                { label: 'Holder', value: selectedHolder?.name },
                { label: 'Student ID', value: selectedHolder?.studentId },
                { label: 'Type', value: form.credType },
                { label: 'Department', value: form.department },
                { label: 'Programme', value: form.program },
                { label: 'Issue Year', value: form.issueYear },
                { label: 'Grade', value: form.grade || 'Not specified' },
              ].map(f => (
                <div key={f.label} className="flex justify-between text-sm">
                  <span className="text-[#6B7A8D]">{f.label}</span>
                  <span className="font-medium text-[#0C1B2A]">{f.value}</span>
                </div>
              ))}
            </div>

            {/* File upload */}
            {!form.uploadDone ? (
              <div
                onClick={handleUpload}
                className="border-2 border-dashed border-[#D7DEE7] rounded-xl p-8 text-center cursor-pointer hover:border-[#0A5FA3]/50 hover:bg-[#F4F6F8] transition-all"
              >
                {form.uploading ? (
                  <div className="flex flex-col items-center gap-2">
                    <div className="w-8 h-8 border-3 border-[#0A5FA3] border-t-transparent rounded-full animate-spin" />
                    <p className="text-sm text-[#6B7A8D]">Uploading and securing…</p>
                  </div>
                ) : (
                  <>
                    <Icon name="upload" size={28} className="text-[#9BA8B5] mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#0C1B2A]">Drop PDF here or click to choose</p>
                    <p className="text-xs text-[#9BA8B5] mt-1">PDF only · Max 20 MB · A cryptographic hash will be computed on upload</p>
                  </>
                )}
              </div>
            ) : (
              <div className="border border-green-300 rounded-xl p-4 bg-green-50 flex items-center gap-3">
                <Icon name="document-check" size={22} className="text-green-600 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-green-800">{form.file}</p>
                  <p className="text-xs text-green-600">Uploaded · Hash computed · QR placement preview ready</p>
                </div>
                <button onClick={() => setForm(f => ({ ...f, file: '', uploadDone: false }))} className="text-green-600 hover:text-red-600">
                  <Icon name="x" size={15} />
                </button>
              </div>
            )}

            {isRegistrar && (
              <Alert type="warning" message="As a Registrar, submitting will place this credential in the Pending Approvals queue. An authorized administrator must approve it." />
            )}
          </div>
        )}

        {problem && <div className="mt-4"><Alert type="error" message={problem} /></div>}
        {platform.maintenance && <div className="mt-4"><Alert type="warning" message="Maintenance mode is on: issuing is paused until the platform administrator ends it." /></div>}

        {/* Navigation */}
        <div className="flex items-center justify-between mt-6 pt-4 border-t border-[#D7DEE7]">
          <Button variant="outline" onClick={() => step === 0 ? navigate('inst-credentials') : setStep(s => s - 1)}>
            {step === 0 ? 'Cancel' : '← Back'}
          </Button>
          <Button
            onClick={() => step < 2 ? setStep(s => s + 1) : handleSubmit()}
            disabled={
              (step === 0 && !form.holderId) ||
              (step === 1 && (!form.credType || !form.department || !form.program)) ||
              (step === 2 && !form.uploadDone)
            }
          >
            {step < 2 ? 'Continue →' : isRegistrar ? 'Submit for Approval' : 'Issue Credential'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
