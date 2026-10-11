import React, { useState } from 'react';
import { Button, Input, Icon, Card, Alert } from '../../components/ui';
import { addInstitution } from '../../data/platformStore';

const STEPS = ['Institution Details', 'Contact & Location', 'Account Setup', 'Review & Submit'];

export default function RegisterInstitutionPage({ navigate }: { navigate: (p: string) => void }) {
  const [step, setStep] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [form, setForm] = useState({
    name: '', code: '', type: 'TVET Institution', regNumber: '', accreditationBody: 'Rwanda TVET Board (RTB)', accreditationFile: '', email: '', phone: '', website: '', address: '',
    applicantName: '', applicantRole: '', password: '', confirmPassword: '',
  });

  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center px-4">
        <Card className="max-w-md w-full p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <Icon name="check-circle" size={32} className="text-green-600" />
          </div>
          <h1 className="text-xl font-bold text-[#082F4D] mb-2">Application Submitted</h1>
          <p className="text-sm text-[#6B7A8D] mb-6 leading-relaxed">
            Your registration application for <strong>{form.name || 'your institution'}</strong> has been received and is awaiting review by the DDVS platform team.
            <br /><br />
            You will receive a confirmation at <strong>{form.email || 'your email'}</strong> once the review is complete. This typically takes 3–5 business days.
            <br /><br />
            <strong>Important:</strong> Issuance access will only be granted after your application is approved. The review is not automatic.
          </p>
          <div className="space-y-2">
            <Button onClick={() => navigate('home')} className="w-full">Return to home</Button>
            <Button variant="outline" onClick={() => { setSubmitted(false); setStep(0); }} className="w-full">Submit another application</Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F8]">
      <div className="max-w-2xl mx-auto px-4 py-10">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-[#082F4D] mb-2">Register Your Institution</h1>
          <p className="text-sm text-[#6B7A8D]">Apply to issue trusted digital credentials on DDVS. Your application will be reviewed before access is granted.</p>
        </div>

        {/* Stepper */}
        <div className="mb-6 flex items-center gap-0">
          {STEPS.map((s, i) => (
            <React.Fragment key={i}>
              <div className="flex items-center gap-1.5">
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0
                  ${i < step ? 'bg-[#0A5FA3] text-white' : i === step ? 'bg-[#0A5FA3] text-white ring-4 ring-[#0A5FA3]/20' : 'bg-white border border-[#D7DEE7] text-[#9BA8B5]'}`}>
                  {i < step ? <Icon name="check" size={12} /> : i + 1}
                </div>
                <span className={`text-xs font-medium hidden sm:block ${i === step ? 'text-[#0A5FA3]' : 'text-[#9BA8B5]'}`}>{s}</span>
              </div>
              {i < STEPS.length - 1 && <div className={`flex-1 h-0.5 mx-2 ${i < step ? 'bg-[#0A5FA3]' : 'bg-[#D7DEE7]'}`} />}
            </React.Fragment>
          ))}
        </div>

        <Card className="p-6">
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[#082F4D]">Institution Details</h2>
              <Input label="Institution Name" value={form.name} onChange={set('name')} placeholder="e.g. Kigali Learning Institute" required />
              <Input label="Institution Code / Abbreviation" value={form.code} onChange={set('code')} placeholder="e.g. KLI" hint="A short unique identifier (3–6 characters)" required />
              <div>
                <label className="block text-sm font-semibold text-[#0C1B2A] mb-1">Institution Type</label>
                <select value={form.type} onChange={e => set('type')(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm">
                  <option>TVET Institution</option><option>University</option><option>Training Centre</option><option>Professional Body</option><option>Secondary School</option>
                </select>
              </div>
              <Input label="Official Registration Number" value={form.regNumber} onChange={set('regNumber')} placeholder="e.g. RTB-EDU-2024-0041" required />
              <Input label="Accreditation / Regulatory Body" value={form.accreditationBody} onChange={set('accreditationBody')} required />
              <button onClick={() => set('accreditationFile')('RTB_accreditation_evidence.pdf')} className={`w-full p-4 border-2 border-dashed rounded-xl text-sm text-center ${form.accreditationFile ? 'border-green-300 bg-green-50 text-green-700' : 'border-[#D7DEE7] text-[#6B7A8D] hover:border-[#0A5FA3]'}`}>
                <Icon name={form.accreditationFile ? 'check-circle' : 'upload'} size={18} className="mx-auto mb-1" />
                {form.accreditationFile || 'Upload accreditation evidence'}
              </button>
              <Alert type="info" message="Your registration number will be independently verified as part of the review process." />
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[#082F4D]">Contact & Location</h2>
              <Input label="Official Email Address" type="email" value={form.email} onChange={set('email')} placeholder="admin@yourinstitution.rw" required />
              <Input label="Phone Number" value={form.phone} onChange={set('phone')} placeholder="+250 788 000 000" required />
              <Input label="Website" value={form.website} onChange={set('website')} placeholder="https://www.yourinstitution.rw" />
              <Input label="Physical Address" value={form.address} onChange={set('address')} placeholder="Street, District, Rwanda" required />
              <Input label="Applicant Full Name" value={form.applicantName} onChange={set('applicantName')} placeholder="Your full name" required />
              <Input label="Applicant Role / Title" value={form.applicantRole} onChange={set('applicantRole')} placeholder="e.g. Registrar, IT Director" required />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[#082F4D]">Account Setup</h2>
              <p className="text-sm text-[#6B7A8D]">Create login credentials for the institution administrator account. This account will be activated after your application is approved.</p>
              <Input label="Password" type="password" value={form.password} onChange={set('password')}
                hint="Minimum 10 characters. Include uppercase, lowercase, numbers and symbols." required />
              <Input label="Confirm Password" type="password" value={form.confirmPassword} onChange={set('confirmPassword')} required />
              {form.password && form.confirmPassword && form.password !== form.confirmPassword && (
                <Alert type="error" message="Passwords do not match." />
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[#082F4D]">Review & Submit</h2>
              <Alert type="warning" message="Review your details carefully. Once submitted, changes must be requested through the support process." />
              {[
                { label: 'Institution Name', value: form.name },
                { label: 'Code', value: form.code },
                { label: 'Institution Type', value: form.type },
                { label: 'Registration Number', value: form.regNumber },
                { label: 'Accreditation', value: `${form.accreditationBody} · ${form.accreditationFile || 'No file uploaded'}` },
                { label: 'Email', value: form.email },
                { label: 'Phone', value: form.phone },
                { label: 'Applicant', value: `${form.applicantName} — ${form.applicantRole}` },
              ].map(f => (
                <div key={f.label} className="flex justify-between items-center py-2 border-b border-[#F4F6F8]">
                  <span className="text-xs font-semibold text-[#6B7A8D] uppercase tracking-wider">{f.label}</span>
                  <span className="text-sm font-medium text-[#0C1B2A]">{f.value || <span className="text-red-400 italic">Not provided</span>}</span>
                </div>
              ))}
              <div className="p-3 border border-[#D7DEE7] rounded-lg bg-[#F4F6F8]">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" className="mt-0.5" />
                  <span className="text-xs text-[#6B7A8D]">
                    I confirm that the information provided is accurate and that I am authorized to submit this application on behalf of the institution. I understand that providing false information may result in permanent rejection.
                  </span>
                </label>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between mt-6 pt-4 border-t border-[#D7DEE7]">
            <Button variant="outline" onClick={() => step === 0 ? navigate('home') : setStep(s => s - 1)}>
              {step === 0 ? 'Cancel' : '← Back'}
            </Button>
            <Button onClick={() => { if (step < 3) { setStep(s => s + 1); return; } addInstitution({ name: form.name || 'Unnamed institution', code: (form.code || 'NEW').toUpperCase(), email: form.email, contact: form.applicantName || 'Applicant', type: form.type, registrationNumber: form.regNumber, accreditationBody: form.accreditationBody, accreditationFile: form.accreditationFile || undefined, website: form.website, phone: form.phone }); setSubmitted(true); }}>
              {step < 3 ? 'Continue →' : 'Submit Application'}
            </Button>
          </div>
        </Card>

        <p className="text-center text-xs text-[#9BA8B5] mt-4">
          Already have an account? <button onClick={() => navigate('institution-login')} className="text-[#0A5FA3] hover:underline">Sign in</button>
        </p>
      </div>
    </div>
  );
}
