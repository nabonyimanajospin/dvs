import React, { useState } from 'react';
import { PageHeader, Button, Input, Card, Alert, Icon } from '../../components/ui';

export default function SettingsPage({ navigate }: { navigate: (p: string) => void }) {
  const [logo, setLogo] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const initialForm = {
    name: 'Kigali Learning Institute',
    code: 'KLI',
    email: 'admin@kli.example.test',
    phone: '+250 788 000 001',
    website: 'www.kli.example.test',
    address: 'KG 7 Ave, Kigali, Rwanda',
    publicPdf: true,
    holderLabel: 'Student',
  };
  const [form, setForm] = useState(initialForm);
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [passwordUpdated, setPasswordUpdated] = useState(false);

  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings & Logo" description="Manage your institution's profile, logo and preferences." />

      {saved && <Alert type="success" message="Settings saved successfully." />}
      {passwordUpdated && <Alert type="success" message="Password updated." onClose={() => setPasswordUpdated(false)} />}

      {/* Logo */}
      <Card className="p-5 mb-5">
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">Institution logo</h3>
        <div className="flex items-center gap-5">
          <div
            className={`w-20 h-20 rounded-xl border-2 border-dashed flex items-center justify-center shrink-0 transition-all cursor-pointer
              ${logo ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7] bg-[#F4F6F8] hover:border-[#0A5FA3]/50'}`}
            onClick={() => setLogo('logo-kli.png')}
          >
            {logo ? (
              <div className="text-center">
                <Icon name="building" size={24} className="text-[#0A5FA3] mx-auto" />
                <p className="text-[10px] text-[#0A5FA3] mt-1">KLI</p>
              </div>
            ) : (
              <div className="text-center">
                <Icon name="upload" size={22} className="text-[#9BA8B5] mx-auto" />
                <p className="text-[10px] text-[#9BA8B5] mt-1">Upload</p>
              </div>
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-[#082F4D] mb-1">{logo ? 'Logo uploaded' : 'No logo yet'}</p>
            <p className="text-xs text-[#6B7A8D] mb-3">Your logo appears on issued credentials and the public institution listing. PNG or SVG recommended. Min 200×200 px.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setLogo('logo-kli.png')} icon="upload">
                {logo ? 'Replace logo' : 'Upload logo'}
              </Button>
              {logo && (
                <Button size="sm" variant="ghost" onClick={() => setLogo(null)}>Remove</Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Profile */}
      <Card className="p-5 mb-5">
        <h3 className="text-sm font-bold text-[#082F4D] mb-4">Institution profile</h3>
        <div className="space-y-4">
          <Input label="Institution name" value={form.name} onChange={set('name')} required />
          <Input label="Institution code / abbreviation" value={form.code} onChange={set('code')} hint="Appears in all document IDs. Contact support to change." />
          <Input label="Official email" type="email" value={form.email} onChange={set('email')} required />
          <Input label="Phone number" value={form.phone} onChange={set('phone')} />
          <Input label="Website" value={form.website} onChange={set('website')} />
          <Input label="Physical address" value={form.address} onChange={set('address')} />
        </div>
        <Alert type="info" message="Changes to your institution name and contact details may require re-verification. The platform will be notified automatically." />
      </Card>

      {/* Preferences */}
      <Card className="p-5 mb-5">
        <h3 className="text-sm font-bold text-[#082F4D] mb-4">Credential preferences</h3>
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-[#0C1B2A] block mb-1.5">Holder label</label>
            <select value={form.holderLabel} onChange={e => setForm(f => ({ ...f, holderLabel: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30">
              <option>Student</option>
              <option>Participant</option>
              <option>Member</option>
              <option>Trainee</option>
              <option>Candidate</option>
            </select>
            <p className="text-xs text-[#6B7A8D] mt-1">This label appears in credential forms and holder references throughout your workspace.</p>
          </div>

          <div className="flex items-start gap-3 p-3 border border-[#D7DEE7] rounded-lg">
            <button
              onClick={() => setForm(f => ({ ...f, publicPdf: !f.publicPdf }))}
              className={`w-10 h-6 rounded-full transition-colors shrink-0 mt-0.5 relative ${form.publicPdf ? 'bg-[#0A5FA3]' : 'bg-[#D7DEE7]'}`}
            >
              <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${form.publicPdf ? 'left-5' : 'left-1'}`} />
            </button>
            <div>
              <p className="text-sm font-semibold text-[#0C1B2A]">Allow public PDF download</p>
              <p className="text-xs text-[#6B7A8D] mt-0.5">When enabled, verified credential PDFs can be downloaded from the public verification result page.</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Change password */}
      <Card className="p-5 mb-5">
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">Change password</h3>
        <div className="space-y-3">
          <Input label="Current password" type="password" value={passwords.current} onChange={current => setPasswords(p => ({ ...p, current }))} />
          <Input label="New password" type="password" value={passwords.next} onChange={next => setPasswords(p => ({ ...p, next }))} hint="Minimum 10 characters, uppercase, lowercase, numbers and symbols." />
          <Input label="Confirm new password" type="password" value={passwords.confirm} onChange={confirm => setPasswords(p => ({ ...p, confirm }))} />
          <Button variant="outline" size="sm" disabled={!passwords.current || passwords.next.length < 10 || passwords.next !== passwords.confirm} onClick={() => { setPasswords({ current: '', next: '', confirm: '' }); setPasswordUpdated(true); }}>Update password</Button>
        </div>
      </Card>

      <div className="flex gap-3">
        <Button onClick={handleSave}>Save settings</Button>
        <Button variant="outline" onClick={() => { setForm(initialForm); setLogo(null); }}>Cancel</Button>
      </div>
    </div>
  );
}
