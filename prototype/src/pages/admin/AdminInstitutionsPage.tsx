import React, { useState } from 'react';
import { PageHeader, SearchBar, Button, StatusBadge, Icon, Tabs, Card, Modal, Alert, Breadcrumbs, downloadTextFile } from '../../components/ui';
import { addInstitution, archiveInstitution, createApprovedInstitution, decideInstitution, updateInstitution, usePlatform, type InstitutionRecord } from '../../data/platformStore';
import { INSTITUTION_TYPES } from '../../data/institutionTypes';

type Institution = InstitutionRecord;

const CHECKS = [
  { key: 'regNumber', label: 'Registration number independently verified', note: 'RTB-EDU-2024-0041 confirmed with registry' },
  { key: 'phone', label: 'Phone contact independently verified', note: 'Reached Dr. Jean-Paul Habimana at +250 788 000 001' },
  { key: 'website', label: 'Public web presence confirmed', note: 'www.kli.example.test accessible and institutional' },
  { key: 'emailDomain', label: 'Official email domain verified', note: 'admin@kli.example.test matches registered domain' },
];

function InstitutionDetail({ inst, onBack, navigate, onDone }: { inst: Institution; onBack: () => void; navigate: (p: string) => void; onDone: (text: string) => void }) {
  const [checks, setChecks] = useState({ regNumber: false, phone: false, website: false, emailDomain: false });
  const [notes, setNotes] = useState('');
  const [actionModal, setActionModal] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [supportOpen, setSupportOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  const [edit, setEdit] = useState({ name: inst.name, code: inst.code, email: inst.email, contact: inst.contact, type: inst.type ?? INSTITUTION_TYPES[0], phone: inst.phone ?? '', website: inst.website ?? '' });
  const editValid = edit.name.trim().length >= 3 && /^[A-Z0-9]{2,10}$/.test(edit.code) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.email.trim()) && edit.contact.trim().length >= 2;
  const allChecked = Object.values(checks).every(Boolean);

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Institutions', onClick: onBack }, { label: inst.name }]} />
      {savedNote && <div className="mb-4"><Alert type="success" message={savedNote} onClose={() => setSavedNote('')} /></div>}
      <div className="flex items-start justify-between mb-5 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#082F4D]">{inst.name}</h1>
          <div className="flex items-center gap-2 mt-1">
            <StatusBadge status={inst.status} />
            <span className="text-sm text-[#6B7A8D]">Code: {inst.code}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {inst.status === 'approved' && (
            <Button variant="danger" size="sm" onClick={() => setActionModal('suspend')}>Suspend</Button>
          )}
          {inst.status === 'suspended' && (
            <Button variant="secondary" size="sm" onClick={() => setActionModal('reactivate')}>Reactivate</Button>
          )}
          {(inst.status === 'approved' || inst.status === 'suspended') && (
            <Button variant="outline" size="sm" onClick={() => setActionModal('archive')}>Archive</Button>
          )}
          {inst.status === 'archived' && (
            <Button variant="secondary" size="sm" onClick={() => { archiveInstitution(inst.id, false, 'System Admin'); onDone(`${inst.name} was restored.`); onBack(); }}>Restore</Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>Edit details</Button>
          {inst.status === 'pending' && (
            <>
              <Button size="sm" icon="check-circle" onClick={() => setActionModal('approve')} disabled={!allChecked}>Approve</Button>
              <Button variant="outline" size="sm" onClick={() => setActionModal('more-info')}>Request More Info</Button>
              <Button variant="danger" size="sm" onClick={() => setActionModal('reject')}>Reject</Button>
            </>
          )}
          <Button variant="outline" size="sm" icon="support" onClick={() => setSupportOpen(true)}>Support view</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-1 space-y-4">
          <Card className="p-4">
            <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Profile</h3>
            <div className="space-y-2.5">
              {[
                { label: 'Email', value: inst.email },
                { label: 'Contact', value: inst.contact },
                { label: 'Applied', value: inst.appliedDate },
                { label: 'Plan', value: inst.plan || 'None (trial/pending)' },
                { label: 'Documents issued', value: String(inst.documentsIssued) },
                { label: 'Institution type', value: inst.type || '—' },
                { label: 'Registration number', value: inst.registrationNumber || '—' },
                { label: 'Accreditation body', value: inst.accreditationBody || '—' },
                { label: 'Accreditation document', value: inst.accreditationFile ? `${inst.accreditationFile} (attached)` : 'None attached' },
              ].map(f => (
                <div key={f.label}>
                  <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">{f.label}</p>
                  <p className="text-sm font-medium text-[#0C1B2A]">{f.value}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {inst.status === 'pending' && (
            <Card className="p-4">
              <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Approval checklist</h3>
              <div className="space-y-3">
                {CHECKS.map(item => (
                  <div key={item.key} className="flex items-start gap-3">
                    <button
                      onClick={() => setChecks(c => ({ ...c, [item.key]: !c[item.key as keyof typeof c] }))}
                      className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors
                        ${checks[item.key as keyof typeof checks] ? 'bg-[#0A5FA3] border-[#0A5FA3]' : 'border-[#D7DEE7]'}`}
                    >
                      {checks[item.key as keyof typeof checks] && <Icon name="check" size={11} className="text-white" />}
                    </button>
                    <div>
                      <p className="text-sm font-medium text-[#0C1B2A]">{item.label}</p>
                      <p className="text-xs text-[#9BA8B5]">{item.note}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4">
                <label className="block text-xs font-semibold text-[#082F4D] mb-1.5">Verification notes</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Add any notes about the verification process…"
                  className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 resize-none" />
              </div>
              {!allChecked && <Alert type="info" message="Complete all four verification checks before approving." />}
            </Card>
          )}

          <Card className="p-4">
            <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Users</h3>
            <table>
              <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Status</th></tr></thead>
              <tbody>
                <tr>
                  <td className="text-sm font-medium">Dr. Jean-Paul Habimana</td>
                  <td className="text-xs text-[#6B7A8D]">Admin</td>
                  <td className="text-xs text-[#9BA8B5]">admin@kli.example.test</td>
                  <td><StatusBadge status="active" /></td>
                </tr>
                <tr>
                  <td className="text-sm font-medium">Eric Niyonzima</td>
                  <td className="text-xs text-[#6B7A8D]">Registrar</td>
                  <td className="text-xs text-[#9BA8B5]">eric@kli.example.test</td>
                  <td><StatusBadge status="active" /></td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>
      </div>

      {/* Action modals */}
      {actionModal === 'approve' && (
        <Modal title="Approve institution" onClose={() => setActionModal(null)}
          actions={<><Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button><Button icon="check-circle" onClick={() => { decideInstitution(inst.id, 'approved', notes); setActionModal(null); onDone(`${inst.name} was approved. A signing key was created, the trial started, and the applicant can sign in now.`); onBack(); }}>Approve</Button></>}>
          <p className="text-sm text-[#6B7A8D]">Approving <strong>{inst.name}</strong> will grant them full access to the DDVS issuance platform. This action is logged and irreversible without a suspension action.</p>
        </Modal>
      )}
      {actionModal === 'reject' && (
        <Modal title="Reject application" onClose={() => setActionModal(null)}
          actions={<><Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 5} onClick={() => { decideInstitution(inst.id, 'rejected', reason.trim()); setActionModal(null); setReason(''); onDone(`${inst.name} was rejected. The applicant received the reason and may apply again.`); onBack(); }}>Reject application</Button></>}>
          <Alert type="error" message="Rejection is permanent. The applicant must reapply." />
          <div className="mt-3">
            <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Rejection reason <span className="text-red-500">*</span></label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400/30 resize-none" />
          </div>
        </Modal>
      )}
      {actionModal === 'suspend' && (
        <Modal title="Suspend institution" onClose={() => setActionModal(null)}
          actions={<><Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 5} onClick={() => { decideInstitution(inst.id, 'suspended', reason.trim()); setActionModal(null); setReason(''); onDone(`${inst.name} was suspended. Issuing is blocked now; its documents still verify.`); onBack(); }}>Suspend</Button></>}>
          <Alert type="warning" message="Suspending will block all issuance. Verification of already-issued credentials remains available. The institution's staff will be notified." />
          <div className="mt-3">
            <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Suspension reason <span className="text-red-500">*</span></label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 resize-none" />
          </div>
        </Modal>
      )}
      {actionModal === 'archive' && (
        <Modal title="Archive institution" onClose={() => setActionModal(null)}
          actions={<><Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button><Button variant="danger" onClick={() => { archiveInstitution(inst.id, true, 'System Admin'); setActionModal(null); onDone(`${inst.name} was archived. Its documents still verify; it can be restored at any time.`); onBack(); }}>Archive</Button></>}>
          <Alert type="warning" message="An archived institution can no longer issue or sign in. Everything it issued keeps verifying, and nothing is deleted." />
        </Modal>
      )}
      {editOpen && (
        <Modal title="Edit institution details" onClose={() => setEditOpen(false)}
          actions={<><Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button><Button disabled={!editValid} onClick={() => { updateInstitution(inst.id, { ...edit, code: edit.code.trim(), name: edit.name.trim(), email: edit.email.trim().toLowerCase(), contact: edit.contact.trim() }, 'System Admin'); setEditOpen(false); setSavedNote(`${edit.name.trim()} was updated. The change is recorded in the audit trail.`); }}>Save changes</Button></>}>
          <div className="space-y-3">
            {([['name', 'Institution name'], ['code', 'Code (capital letters and digits, 2 to 10)'], ['email', 'Official email'], ['contact', 'Main contact'], ['phone', 'Phone'], ['website', 'Website']] as const).map(([key, label]) => (
              <div key={key}>
                <label className="block text-sm font-semibold mb-1" htmlFor={`ei-${key}`}>{label}</label>
                <input id={`ei-${key}`} value={edit[key]} onChange={event => setEdit(current => ({ ...current, [key]: key === 'code' ? event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : event.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              </div>
            ))}
            <div>
              <label className="block text-sm font-semibold mb-1" htmlFor="ei-type">Type</label>
              <select id="ei-type" value={edit.type} onChange={event => setEdit(current => ({ ...current, type: event.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">{INSTITUTION_TYPES.map(type => <option key={type}>{type}</option>)}</select>
            </div>
            <p className="text-xs text-[#9BA8B5]">Changing the code does not change IDs already printed on documents.</p>
          </div>
        </Modal>
      )}
      {actionModal === 'reactivate' && (
        <Modal title="Reactivate institution" onClose={() => setActionModal(null)}
          actions={<><Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button><Button onClick={() => { decideInstitution(inst.id, 'reactivated'); setActionModal(null); onDone(`${inst.name} can issue again.`); onBack(); }}>Reactivate</Button></>}>
          <p className="text-sm text-[#6B7A8D]">Reactivating <strong>{inst.name}</strong> will restore their issuance access. Make sure the original suspension reason has been resolved.</p>
        </Modal>
      )}

      {/* Support view modal */}
      {supportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-xl mx-4 animate-fadeIn">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#D7DEE7] bg-[#082F4D] rounded-t-2xl">
              <div>
                <p className="text-xs font-bold text-white/60 uppercase tracking-wider">Platform Admin · Support View</p>
                <h2 className="text-base font-bold text-white">{inst.name} — Read-only snapshot</h2>
              </div>
              <button onClick={() => setSupportOpen(false)} className="text-white/60 hover:text-white p-1"><Icon name="x" size={18} /></button>
            </div>
            <div className="px-6 py-4">
              <Alert type="warning" message="This is a read-only support snapshot. You are viewing as Platform Administrator, not as institution staff. No writes can be made from this view." />
              <div className="mt-4 space-y-3 text-sm">
                {[
                  { label: 'Access status', value: inst.status === 'approved' ? 'Full access — trial active' : inst.status },
                  { label: 'Billing', value: 'Trial — 89/150 docs used' },
                  { label: 'Access blockers', value: 'None' },
                  { label: 'Recent credentials', value: `${inst.documentsIssued} issued` },
                  { label: 'Enabled sections', value: 'Credentials, Holders, Billing, Audit, Team' },
                ].map(f => (
                  <div key={f.label} className="flex justify-between">
                    <span className="text-[#9BA8B5]">{f.label}</span>
                    <span className="font-medium text-[#0C1B2A]">{f.value}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-4 border-t border-[#D7DEE7]">
              <Button onClick={() => setSupportOpen(false)} className="w-full">Close support view</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminInstitutionsPage({ navigate }: { navigate: (p: string) => void }) {
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Institution | null>(null);
  const platform = usePlatform();
  const institutions = platform.institutions;
  const [imported, setImported] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [newInst, setNewInst] = useState({ name: '', code: '', email: '', contact: '', type: INSTITUTION_TYPES[0] as string });
  const addValid = newInst.name.trim().length >= 3 && /^[A-Z0-9]{2,10}$/.test(newInst.code) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newInst.email.trim()) && newInst.contact.trim().length >= 2 && !institutions.some(item => item.code === newInst.code || item.name.toLowerCase() === newInst.name.trim().toLowerCase());

  if (selected) return <InstitutionDetail inst={institutions.find(item => item.id === selected.id) ?? selected} onBack={() => setSelected(null)} navigate={navigate} onDone={setImported} />;

  const filtered = institutions.filter(i =>
    i.status === tab &&
    i.name.toLowerCase().includes(search.toLowerCase())
  );

  const counts = {
    pending: institutions.filter(i => i.status === 'pending').length,
    approved: institutions.filter(i => i.status === 'approved').length,
    suspended: institutions.filter(i => i.status === 'suspended').length,
    archived: institutions.filter(i => i.status === 'archived').length,
  };

  return (
    <div>
      <PageHeader title="Institutions" description={`${institutions.length} institutions on the platform. Approve, suspend, export, or import a list.`} action={<div className="flex gap-2">
        <Button variant="outline" icon="download" onClick={() => downloadTextFile('ddvs-institutions.csv', ['Name,Code,Status,Contact,Email', ...institutions.map(i => [i.name, i.code, i.status, i.contact, i.email].join(','))].join('\n'), 'text/csv')}>Export</Button>
        <Button variant="outline" icon="upload" onClick={() => document.getElementById('institution-csv')?.click()}>Bulk import</Button>
        <Button icon="plus" onClick={() => setAddOpen(true)}>Add institution</Button>
      </div>} />
      <input id="institution-csv" type="file" accept=".csv,text/csv" className="hidden" onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const lines = (await file.text()).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const start = lines[0]?.toLowerCase().includes('name') ? 1 : 0;
        const added: Institution[] = [];
        lines.slice(start).forEach((line, index) => {
          const [name, code, status, contact, email] = line.split(',').map(cell => cell.trim());
          if (!name || !code) return;
          const allowed = status === 'approved' || status === 'suspended' || status === 'pending' ? status : 'pending';
          added.push({ id: `imp-${Date.now()}-${index}`, name, code, status: allowed, plan: null, documentsIssued: 0, appliedDate: 'Imported', email: email || '', contact: contact || 'Not supplied' });
        });
        added.forEach(item => addInstitution({ name: item.name, code: item.code, email: item.email, contact: item.contact }));
        setImported(`${added.length} institution${added.length === 1 ? '' : 's'} read from ${file.name} and placed in the review list.`);
        if (added.some(item => item.status === 'pending')) setTab('pending');
      }} />
      {addOpen && (
        <Modal title="Add an institution" onClose={() => setAddOpen(false)}
          actions={<><Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button><Button disabled={!addValid} onClick={() => { createApprovedInstitution({ ...newInst, name: newInst.name.trim(), email: newInst.email.trim().toLowerCase(), contact: newInst.contact.trim() }, 'System Admin'); setImported(`${newInst.name.trim()} was added and approved. Its administrator receives an invitation and its trial starts.`); setNewInst({ name: '', code: '', email: '', contact: '', type: INSTITUTION_TYPES[0] }); setAddOpen(false); setTab('approved'); }}>Add and approve</Button></>}>
          <div className="space-y-3">
            {([['name', 'Institution name'], ['code', 'Code (capital letters and digits, 2 to 10)'], ['email', 'Official email of its first administrator'], ['contact', 'Name of that administrator']] as const).map(([key, label]) => (
              <div key={key}>
                <label className="block text-sm font-semibold mb-1" htmlFor={`ni-${key}`}>{label}</label>
                <input id={`ni-${key}`} value={newInst[key]} onChange={event => setNewInst(current => ({ ...current, [key]: key === 'code' ? event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : event.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              </div>
            ))}
            <div>
              <label className="block text-sm font-semibold mb-1" htmlFor="ni-type">Type</label>
              <select id="ni-type" value={newInst.type} onChange={event => setNewInst(current => ({ ...current, type: event.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">{INSTITUTION_TYPES.map(type => <option key={type}>{type}</option>)}</select>
            </div>
            {institutions.some(item => item.code === newInst.code) && newInst.code && <p className="text-xs text-red-600">That code is already taken.</p>}
            <Alert type="info" message="Use this to onboard an institution directly. It skips the application and the evidence checklist, so use it for partners the platform already knows." />
          </div>
        </Modal>
      )}
      {imported && <div className="mb-4"><Alert type="success" message={imported} onClose={() => setImported('')} /></div>}
      <Tabs
        tabs={[
          { id: 'pending', label: 'Pending', count: counts.pending },
          { id: 'approved', label: 'Approved', count: counts.approved },
          { id: 'suspended', label: 'Suspended', count: counts.suspended },
          { id: 'archived', label: 'Archived', count: counts.archived },
        ]}
        active={tab}
        onChange={setTab}
      />
      <div className="mt-4 mb-3">
        <SearchBar value={search} onChange={setSearch} placeholder="Search institutions…" />
      </div>
      <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden">
        <table>
          <thead>
            <tr>
              <th>Institution</th>
              <th>Code</th>
              <th>Contact</th>
              <th>Applied</th>
              <th className="text-right">Docs Issued</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map(inst => (
              <tr key={inst.id} className="cursor-pointer" onClick={() => setSelected(inst)}>
                <td className="font-semibold text-sm">{inst.name}</td>
                <td><code className="text-xs font-mono bg-[#F4F6F8] px-1.5 rounded">{inst.code}</code></td>
                <td className="text-xs text-[#6B7A8D]">{inst.contact}</td>
                <td className="text-xs text-[#9BA8B5]">{inst.appliedDate}</td>
                <td className="text-right font-mono text-sm">{inst.documentsIssued.toLocaleString()}</td>
                <td><StatusBadge status={inst.status} /></td>
                <td>
                  <button onClick={e => { e.stopPropagation(); setSelected(inst); }} className="text-xs text-[#0A5FA3] font-semibold hover:underline">View →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="py-12 text-center">
            <Icon name="building" size={32} className="text-[#D7DEE7] mx-auto mb-2" />
            <p className="text-sm text-[#6B7A8D]">No {tab} institutions.</p>
          </div>
        )}
      </div>
    </div>
  );
}
