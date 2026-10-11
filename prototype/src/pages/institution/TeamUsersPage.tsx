import React, { useState } from 'react';
import { PageHeader, Button, StatusBadge, Icon, Card, Alert, Modal, Tabs, downloadTextFile } from '../../components/ui';
import { endSession, inviteUser, removeUser, setUserActive, updateUser, usePlatform, type TeamUser } from '../../data/platformStore';

const ROLE_DESC: Record<string, string> = {
  Administrator: 'Full access: approvals, settings, billing, signing keys and team management.',
  Registrar: 'Prepares and submits credentials for approval. Cannot approve, change billing or settings.',
  Auditor: 'Read-only access to credentials, verifications and the audit trail.',
};

const PERMISSIONS: [string, string, string, string][] = [
  ['Issue one document', 'Yes', 'Submits for approval', 'No'],
  ['Bulk issuing (upload, match, generate)', 'Yes', 'Submits for approval', 'No'],
  ['Approve or reject a credential', 'Yes', 'No', 'No'],
  ['Revoke or reissue a credential', 'Yes', 'No', 'No'],
  ['Student register', 'Yes', 'Add and edit', 'View'],
  ['QR codes and signing keys', 'Yes', 'View', 'View'],
  ['Integrity checks', 'Yes', 'No', 'Run and view'],
  ['Reports and exports', 'Yes', 'Own work only', 'Yes'],
  ['Audit trail', 'Yes', 'No', 'View'],
  ['Plan, billing and team', 'Yes', 'No', 'No'],
];

const when = (value: string) => (value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not yet');

export default function TeamUsersPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const team = platform.users.filter(user => user.institution === 'KLI');
  const [tab, setTab] = useState('team');
  const [addModal, setAddModal] = useState(false);
  const [resetModal, setResetModal] = useState<TeamUser | null>(null);
  const [editModal, setEditModal] = useState<TeamUser | null>(null);
  const [editForm, setEditForm] = useState({ name: '', email: '', role: 'Registrar' as TeamUser['role'] });
  const [removeModal, setRemoveModal] = useState<TeamUser | null>(null);
  const [filter, setFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | TeamUser['role']>('all');
  const [form, setForm] = useState({ name: '', email: '', role: 'Registrar' as TeamUser['role'] });
  const [notice, setNotice] = useState('');
  const emailTaken = platform.users.some(user => user.email.toLowerCase() === form.email.trim().toLowerCase());
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const nameValid = /^[\p{L}][\p{L} .'-]{1,80}$/u.test(form.name.trim());
  const teamSessions = platform.sessions.filter(session => team.some(user => user.id === session.userId));
  const people = team.filter(user => `${user.name} ${user.email}`.toLowerCase().includes(filter.toLowerCase()) && (roleFilter === 'all' || user.role === roleFilter));
  const editEmailTaken = !!editModal && platform.users.some(user => user.id !== editModal.id && user.email.toLowerCase() === editForm.email.trim().toLowerCase());
  const editNameValid = /^[\p{L}][\p{L} .'-]{1,80}$/u.test(editForm.name.trim());
  const editEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.email.trim());
  const access = platform.events.filter(event => event.category === 'access').slice().reverse();

  return (
    <div>
      <PageHeader
        title="Team, roles and access"
        description="Who can sign in, what each role may do, where people are signed in now, and the history of sign-ins."
        action={<Button onClick={() => setAddModal(true)} icon="plus">Add team member</Button>}
      />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}
      <Tabs tabs={[{ id: 'team', label: `Team (${team.length})` }, { id: 'roles', label: 'Roles and permissions' }, { id: 'sessions', label: `Active sessions (${teamSessions.length})` }, { id: 'history', label: 'Access history' }]} active={tab} onChange={setTab} />

      {tab === 'team' && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <input value={filter} onChange={event => setFilter(event.target.value)} aria-label="Search the team" placeholder="Search by name or email" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm min-w-64 bg-white" />
            <select value={roleFilter} onChange={event => setRoleFilter(event.target.value as typeof roleFilter)} aria-label="Filter by role" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
              <option value="all">All roles</option><option>Administrator</option><option>Registrar</option><option>Auditor</option>
            </select>
            <span className="text-xs text-[#9BA8B5]">{people.length} of {team.length}</span>
          </div>
          <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden overflow-x-auto">
            <table>
              <thead><tr><th>Team member</th><th>Role</th><th>Last sign-in</th><th>MFA</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {people.map(user => (
                  <tr key={user.id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center text-xs font-bold shrink-0">{user.name.split(' ').map(part => part[0]).slice(0, 2).join('')}</div>
                        <div><p className="text-sm font-semibold text-[#0C1B2A]">{user.name}</p><p className="text-xs text-[#9BA8B5]">{user.email}</p></div>
                      </div>
                    </td>
                    <td><span className={`text-xs font-semibold px-2 py-0.5 rounded border ${user.role === 'Administrator' ? 'text-[#0A5FA3] bg-[#EEF8FF] border-blue-200' : user.role === 'Registrar' ? 'text-green-700 bg-green-50 border-green-200' : 'text-gray-600 bg-gray-100 border-gray-200'}`}>{user.role}</span></td>
                    <td className="text-xs text-[#6B7A8D] whitespace-nowrap">{when(user.lastLogin)}</td>
                    <td>{user.mfa ? <span className="flex items-center gap-1 text-xs text-green-600"><Icon name="shield-check" size={13} />Enabled</span> : <span className="text-xs text-amber-600">Not set</span>}</td>
                    <td><StatusBadge status={user.active ? 'active' : 'suspended'} /></td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        <Button size="sm" variant="outline" onClick={() => { setEditModal(user); setEditForm({ name: user.name, email: user.email, role: user.role }); }}>Edit</Button>
                        <Button size="sm" variant="outline" onClick={() => setResetModal(user)}>Reset password</Button>
                        <Button size="sm" variant="ghost" disabled={user.id === 'usr-1'} onClick={() => { setUserActive(user.id, !user.active); setNotice(user.active ? `${user.name} was deactivated and any open sessions ended at once.` : `${user.name} can sign in again.`); }}>{user.active ? 'Deactivate' : 'Reactivate'}</Button>
                        <Button size="sm" variant="danger" disabled={user.id === 'usr-1'} onClick={() => setRemoveModal(user)}>Remove</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {people.length === 0 && <p className="mt-4 text-center text-sm text-[#9BA8B5]">Nobody matches your search.</p>}
          <div className="mt-4"><Alert type="info" message="The institution owner cannot be demoted, deactivated or removed here. Ask the platform administrator to transfer ownership." /></div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['Administrator', 'Registrar', 'Auditor'] as const).map(role => (
              <Card key={role} className="p-4"><p className="text-sm font-bold text-[#082F4D] mb-1">{role}</p><p className="text-xs text-[#6B7A8D]">{ROLE_DESC[role]}</p><p className="text-[11px] text-[#9BA8B5] mt-2">{team.filter(user => user.role === role && user.active).length} active</p></Card>
            ))}
          </div>
          <Card className="overflow-hidden overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#D7DEE7]"><h3 className="text-sm font-bold text-[#082F4D]">Permission matrix</h3></div>
            <table>
              <thead><tr><th>Action</th><th>Administrator</th><th>Registrar</th><th>Auditor</th></tr></thead>
              <tbody>{PERMISSIONS.map(row => <tr key={row[0]}>{row.map((cell, index) => <td key={`${row[0]}-${index}`} className={`text-sm ${index > 0 && cell === 'No' ? 'text-[#9BA8B5]' : ''}`}>{cell}</td>)}</tr>)}</tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'sessions' && (
        <Card className="mt-4 overflow-hidden overflow-x-auto">
          <table>
            <thead><tr><th>Person</th><th>Device</th><th>Place</th><th>Signed in</th><th /></tr></thead>
            <tbody>
              {teamSessions.map(session => {
                const user = platform.users.find(item => item.id === session.userId);
                return (
                  <tr key={session.id}>
                    <td className="text-sm font-semibold">{user?.name}{session.current && <span className="ml-2 text-[10px] font-bold text-green-700 bg-green-50 border border-green-200 rounded px-1.5">This session</span>}</td>
                    <td className="text-sm">{session.device}</td>
                    <td className="text-sm text-[#6B7A8D]">{session.place}</td>
                    <td className="text-xs text-[#6B7A8D]">{when(session.startedAt)}</td>
                    <td className="text-right">{!session.current && <Button size="sm" variant="danger" onClick={() => { endSession(session.id); setNotice(`${user?.name} was signed out of ${session.device}.`); }}>Sign out</Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {teamSessions.length === 0 && <p className="p-8 text-center text-sm text-[#9BA8B5]">Nobody else is signed in.</p>}
        </Card>
      )}

      {tab === 'history' && (
        <Card className="mt-4 overflow-hidden overflow-x-auto">
          <div className="p-3 border-b border-[#D7DEE7] flex justify-between items-center">
            <p className="text-sm text-[#6B7A8D]">Sign-ins, failed attempts, role changes, invitations and deactivations.</p>
            <Button size="sm" variant="outline" icon="download" onClick={() => downloadTextFile('access-history.csv', ['When,Person,Action,Detail', ...access.map(event => [event.at, event.actor, event.action, event.detail].map(value => `"${value}"`).join(','))].join('\n'), 'text/csv')}>Export</Button>
          </div>
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Event</th><th>Target</th><th>Detail</th></tr></thead>
            <tbody>{access.map(event => <tr key={event.id}><td className="text-xs whitespace-nowrap">{when(event.at)}</td><td>{event.actor}</td><td>{event.action}</td><td className="text-xs">{event.target}</td><td className="text-xs text-[#6B7A8D]">{event.detail}</td></tr>)}</tbody>
          </table>
        </Card>
      )}

      {addModal && (
        <Modal title="Add team member" onClose={() => setAddModal(false)}
          actions={<><Button variant="outline" onClick={() => setAddModal(false)}>Cancel</Button><Button disabled={!nameValid || !emailValid || emailTaken} onClick={() => { inviteUser(form); setNotice(`An invitation was sent to ${form.email}. They set their own password from the link.`); setAddModal(false); setForm({ name: '', email: '', role: 'Registrar' }); }}>Send invitation</Button></>}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="tm-name">Full name <span className="text-red-500">*</span></label>
              <input id="tm-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {form.name && !nameValid && <p className="text-xs text-red-600 mt-1">Use letters, spaces, dots, apostrophes and hyphens only.</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="tm-email">Email address <span className="text-red-500">*</span></label>
              <input id="tm-email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {form.email && !emailValid && <p className="text-xs text-red-600 mt-1">Enter a valid email address.</p>}
              {emailTaken && <p className="text-xs text-red-600 mt-1">This person is already on the team.</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="tm-role">Role</label>
              <select id="tm-role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as TeamUser['role'] }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
                <option>Administrator</option><option>Registrar</option><option>Auditor</option>
              </select>
              <p className="text-xs text-[#6B7A8D] mt-1">{ROLE_DESC[form.role]}</p>
            </div>
            <Alert type="info" message="No password is emailed. The person receives a one-time link to choose their own and set up MFA." />
          </div>
        </Modal>
      )}

      {editModal && (
        <Modal title="Edit team member" onClose={() => setEditModal(null)}
          actions={<><Button variant="outline" onClick={() => setEditModal(null)}>Cancel</Button><Button disabled={!editNameValid || !editEmailValid || editEmailTaken} onClick={() => { updateUser(editModal.id, { name: editForm.name.trim(), email: editForm.email.trim().toLowerCase(), role: editModal.id === 'usr-1' ? 'Administrator' : editForm.role }); setNotice(`${editForm.name.trim()} was updated. A new role takes effect on their next request.`); setEditModal(null); }}>Save changes</Button></>}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="ed-name">Full name</label>
              <input id="ed-name" value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {!editNameValid && <p className="text-xs text-red-600 mt-1">Use letters, spaces, dots, apostrophes and hyphens only.</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="ed-email">Email address</label>
              <input id="ed-email" type="email" value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {!editEmailValid && <p className="text-xs text-red-600 mt-1">Enter a valid email address.</p>}
              {editEmailTaken && <p className="text-xs text-red-600 mt-1">Another team member already uses this email.</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="ed-role">Role</label>
              <select id="ed-role" disabled={editModal.id === 'usr-1'} value={editForm.role} onChange={e => setEditForm(f => ({ ...f, role: e.target.value as TeamUser['role'] }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white disabled:opacity-60">
                <option>Administrator</option><option>Registrar</option><option>Auditor</option>
              </select>
              <p className="text-xs text-[#6B7A8D] mt-1">{ROLE_DESC[editForm.role]}</p>
            </div>
          </div>
        </Modal>
      )}

      {removeModal && (
        <Modal title="Remove team member" onClose={() => setRemoveModal(null)}
          actions={<><Button variant="outline" onClick={() => setRemoveModal(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeUser(removeModal.id); setNotice(`${removeModal.name} was removed from the team and signed out everywhere.`); setRemoveModal(null); }}>Remove {removeModal.name.split(' ')[0]}</Button></>}>
          <Alert type="warning" message={`${removeModal.name} (${removeModal.email}) will lose access at once and every open session ends.`} />
          <p className="text-sm text-[#6B7A8D] mt-3">What they did stays in the audit trail and on the credentials they handled. If you only want to pause access for a while, use Deactivate instead, because that can be undone.</p>
        </Modal>
      )}

      {resetModal && (
        <Modal title="Reset password" onClose={() => setResetModal(null)}
          actions={<><Button variant="outline" onClick={() => setResetModal(null)}>Cancel</Button><Button onClick={() => { setNotice(`A password reset link was sent to ${resetModal.email}. Their sessions ended.`); setResetModal(null); }}>Send reset link</Button></>}>
          <p className="text-sm text-[#6B7A8D]">A reset link goes to <strong>{resetModal.email}</strong>. Their current sessions end immediately and they must choose a new password.</p>
        </Modal>
      )}
      <div className="mt-6"><button onClick={() => navigate('inst-audit')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">See every action in the audit trail →</button></div>
    </div>
  );
}
