import React, { useState } from 'react';
import { PageHeader, SearchBar, Button, Icon, StatusBadge, Card, Breadcrumbs, Input, Modal, Alert } from '../../components/ui';
import { usePlatform } from '../../data/platformStore';
import { PERSON_NAME_PATTERN, STUDENT_NUMBER_PATTERN, importRegisterCsv, removeStudent, updateStudent, upsertStudent, useRegister } from '../../data/registerStore';

type Holder = ReturnType<typeof useRegister>[number];

function HolderDetail({ holder, onBack, navigate }: { holder: Holder; onBack: () => void; navigate: (p: string) => void }) {
  const platform = usePlatform();
  const holderCredentials = platform.credentials.filter(c => c.holderId === holder.id || c.studentId === holder.studentId);
  return (
    <div>
      <Breadcrumbs items={[{ label: 'Holders', onClick: onBack }, { label: holder.name }]} />
      <div className="flex items-start justify-between mb-6 flex-wrap gap-3">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF8FF] border border-[#C0DEFF] flex items-center justify-center text-[#0A5FA3] font-bold text-lg">
            {holder.name.split(' ').map(n => n[0]).join('')}
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#082F4D]">{holder.name}</h1>
            <p className="text-sm text-[#6B7A8D]">{holder.studentId} · {holder.program}</p>
          </div>
        </div>
        <Button onClick={() => navigate('inst-upload')} icon="upload" size="sm">Issue credential</Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-1 space-y-4">
          <Card className="p-4">
            <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">Profile</h3>
            <div className="space-y-2.5">
              {[
                { label: 'Student ID', value: holder.studentId },
                { label: 'Email', value: holder.email || 'No email yet' },
                { label: 'Programme', value: holder.program },
                { label: 'Department', value: holder.department },
                { label: 'Credentials issued', value: String(holder.credentials) },
                { label: 'Last activity', value: holder.lastActivity },
              ].map(f => (
                <div key={f.label}>
                  <p className="text-[10px] text-[#9BA8B5] uppercase tracking-wider">{f.label}</p>
                  <p className="text-sm font-medium text-[#0C1B2A]">{f.value}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="lg:col-span-2">
          <Card>
            <div className="px-5 py-4 border-b border-[#D7DEE7] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#082F4D]">Academic Records</h3>
              <span className="text-xs text-[#6B7A8D]">{holderCredentials.length} credential{holderCredentials.length !== 1 ? 's' : ''}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Year</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {holderCredentials.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-[#9BA8B5] py-8">No credentials yet</td></tr>
                ) : holderCredentials.map(c => (
                  <tr key={c.id}>
                    <td><code className="text-xs font-mono bg-[#F4F6F8] px-1 rounded">{c.id}</code></td>
                    <td className="text-sm">{c.type}</td>
                    <td className="text-sm text-right font-mono">{c.issueYear}</td>
                    <td><StatusBadge status={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function HoldersPage({ navigate }: { navigate: (p: string) => void }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Holder | null>(null);
  const holders = useRegister();
  const [importNote, setImportNote] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newHolder, setNewHolder] = useState({ name: '', studentId: '', email: '', program: '', department: '' });
  const platform = usePlatform();
  const [editing, setEditing] = useState<Holder | null>(null);
  const [editForm, setEditForm] = useState({ name: '', studentId: '', email: '', program: '', department: '' });
  const [removing, setRemoving] = useState<Holder | null>(null);
  const [editError, setEditError] = useState('');
  const [note, setNote] = useState('');
  const emailOk = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  const addNumberTaken = holders.some(item => item.studentId.toLowerCase() === newHolder.studentId.trim().toLowerCase());
  const addValid = PERSON_NAME_PATTERN.test(newHolder.name.trim()) && STUDENT_NUMBER_PATTERN.test(newHolder.studentId.trim()) && emailOk(newHolder.email) && !addNumberTaken;
  const editValid = PERSON_NAME_PATTERN.test(editForm.name.trim()) && STUDENT_NUMBER_PATTERN.test(editForm.studentId.trim()) && emailOk(editForm.email);
  const issuedTo = (holder: Holder) => platform.credentials.filter(item => item.studentId === holder.studentId).length;

  if (selected) return <HolderDetail holder={selected} onBack={() => setSelected(null)} navigate={navigate} />;

  const filtered = holders.filter(h =>
    h.name.toLowerCase().includes(search.toLowerCase()) ||
    h.studentId.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title="Student register"
        description={`${holders.length} registered holders. Certificates can be paired only with people already on this list.`}
        action={<div className="flex gap-2">
          <Button variant="outline" icon="download" onClick={() => {
            const blob = new Blob(['studentId,name,program,department,email\nKLI-STU-2024-0201,Chantal Ingabire,Information Systems,Faculty of Technology,chantal.ingabire@example.test\n'], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'student-register-template.csv';
            link.click();
            URL.revokeObjectURL(url);
          }}>CSV template</Button>
          <Button variant="outline" icon="upload" onClick={() => document.getElementById('register-csv')?.click()}>Import CSV</Button>
          <Button icon="plus" onClick={() => setShowAdd(true)}>Add student</Button>
        </div>}
      />
      <input id="register-csv" type="file" accept=".csv,text/csv" className="hidden" onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const result = importRegisterCsv(await file.text());
        setImportNote(`Register updated from ${file.name}: ${result.added} added, ${result.updated} updated, ${result.skipped} skipped.`);
      }} />
      {importNote && <div className="mb-4"><Alert type="success" message={importNote} onClose={() => setImportNote('')} /></div>}
      {note && <div className="mb-4"><Alert type="success" message={note} onClose={() => setNote('')} /></div>}
      <div className="flex items-center gap-3 mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or student ID…" />
      </div>
      <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden">
        <table>
          <thead>
            <tr>
              <th>Holder</th>
              <th>Student ID</th>
              <th>Programme</th>
              <th>Department</th>
              <th className="text-right">Credentials</th>
              <th>Last Activity</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map(h => (
              <tr key={h.id} className="cursor-pointer" onClick={() => setSelected(h)}>
                <td>
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center text-xs font-bold shrink-0">
                      {h.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <span>
                      <span className="block font-semibold text-sm">{h.name}</span>
                      <span className="block text-[11px] text-[#6B7A8D]">{h.email}</span>
                    </span>
                  </div>
                </td>
                <td><code className="text-xs font-mono text-[#6B7A8D]">{h.studentId}</code></td>
                <td className="text-sm text-[#6B7A8D]">{h.program}</td>
                <td className="text-xs text-[#9BA8B5]">{h.department}</td>
                <td className="text-right font-mono text-sm">{h.credentials}</td>
                <td className="text-xs text-[#9BA8B5]">{h.lastActivity}</td>
                <td className="whitespace-nowrap" onClick={e => e.stopPropagation()}>
                  <button onClick={() => setSelected(h)} className="text-[#0A5FA3] hover:underline text-xs font-semibold mr-3">View</button>
                  <button onClick={() => { setEditing(h); setEditForm({ name: h.name, studentId: h.studentId, email: h.email, program: h.program, department: h.department }); setEditError(''); }} className="text-[#0A5FA3] hover:underline text-xs font-semibold mr-3">Edit</button>
                  <button onClick={() => setRemoving(h)} className="text-red-600 hover:underline text-xs font-semibold">Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="py-12 text-center">
            <Icon name="users" size={32} className="text-[#D7DEE7] mx-auto mb-2" />
            <p className="text-sm text-[#6B7A8D]">No holders found.</p>
          </div>
        )}
      </div>
      {editing && (
        <Modal title="Edit student" onClose={() => setEditing(null)}
          actions={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={!editValid} onClick={() => {
            const result = updateStudent(editing.id, editForm);
            if (result === 'number-taken') { setEditError('Another student already has this student ID.'); return; }
            setNote(`${editForm.name.trim()} was updated. Documents already issued keep the details they were issued with.`);
            setEditing(null);
          }}>Save changes</Button></>}>
          <div className="space-y-4">
            <Input label="Full name" value={editForm.name} onChange={name => setEditForm(f => ({ ...f, name }))} required />
            <Input label="Student ID" value={editForm.studentId} onChange={studentId => setEditForm(f => ({ ...f, studentId }))} required />
            <Input label="Email" type="email" value={editForm.email} onChange={email => setEditForm(f => ({ ...f, email }))} required />
            <Input label="Programme" value={editForm.program} onChange={program => setEditForm(f => ({ ...f, program }))} />
            <Input label="Department" value={editForm.department} onChange={department => setEditForm(f => ({ ...f, department }))} />
            {editForm.name && !PERSON_NAME_PATTERN.test(editForm.name.trim()) && <p className="text-xs text-red-600">Names use letters, spaces, dots, apostrophes and hyphens only.</p>}
            {editForm.studentId && !STUDENT_NUMBER_PATTERN.test(editForm.studentId.trim()) && <p className="text-xs text-red-600">The student ID may use letters, digits, spaces, dots, slashes and hyphens.</p>}
            {editForm.email && !emailOk(editForm.email) && <p className="text-xs text-red-600">Enter a valid email address.</p>}
            {editError && <p role="alert" className="text-xs text-red-600">{editError}</p>}
          </div>
        </Modal>
      )}

      {removing && (
        issuedTo(removing) > 0 ? (
          <Modal title="This student cannot be removed" onClose={() => setRemoving(null)} actions={<Button onClick={() => setRemoving(null)}>Understood</Button>}>
            <Alert type="warning" message={`${removing.name} has ${issuedTo(removing)} issued document${issuedTo(removing) === 1 ? '' : 's'}. A student with documents stays on the register so those documents keep their holder.`} />
            <p className="text-sm text-[#6B7A8D] mt-3">Revoke or reissue their documents first if there was a mistake, or edit their details instead.</p>
          </Modal>
        ) : (
          <Modal title="Remove student" onClose={() => setRemoving(null)}
            actions={<><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeStudent(removing.id); setNote(`${removing.name} was removed from the register.`); setRemoving(null); }}>Remove</Button></>}>
            <p className="text-sm text-[#6B7A8D]">Remove <strong>{removing.name}</strong> ({removing.studentId}) from the register? They have no issued documents, so nothing else is affected. Certificates can no longer be matched to them.</p>
          </Modal>
        )
      )}

      {showAdd && (
        <Modal title="Add holder" onClose={() => setShowAdd(false)}
          actions={<><Button variant="outline" onClick={() => setShowAdd(false)}>Cancel</Button><Button disabled={!addValid} onClick={() => {
            upsertStudent({
              name: newHolder.name,
              studentId: newHolder.studentId,
              email: newHolder.email,
              program: newHolder.program,
              department: newHolder.department,
            });
            setNewHolder({ name: '', studentId: '', email: '', program: '', department: '' });
            setShowAdd(false);
          }}>Add holder</Button></>}>
          <div className="space-y-4">
            <Input label="Full name" value={newHolder.name} onChange={name => setNewHolder(h => ({ ...h, name }))} required />
            <Input label="Student ID" value={newHolder.studentId} onChange={studentId => setNewHolder(h => ({ ...h, studentId }))} required />
            <Input label="Email" type="email" value={newHolder.email} onChange={email => setNewHolder(h => ({ ...h, email }))} required />
            {newHolder.name && !PERSON_NAME_PATTERN.test(newHolder.name.trim()) && <p className="text-xs text-red-600">Names use letters, spaces, dots, apostrophes and hyphens only.</p>}
            {newHolder.studentId && !STUDENT_NUMBER_PATTERN.test(newHolder.studentId.trim()) && <p className="text-xs text-red-600">The student ID may use letters, digits, spaces, dots, slashes and hyphens.</p>}
            {addNumberTaken && <p className="text-xs text-red-600">This student ID is already on the register.</p>}
            {newHolder.email && !emailOk(newHolder.email) && <p className="text-xs text-red-600">Enter a valid email address.</p>}
            <Input label="Programme" value={newHolder.program} onChange={program => setNewHolder(h => ({ ...h, program }))} />
            <Input label="Department" value={newHolder.department} onChange={department => setNewHolder(h => ({ ...h, department }))} />
          </div>
        </Modal>
      )}
    </div>
  );
}
