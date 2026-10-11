import React, { useState } from 'react';
import { PageHeader, Button, StatusBadge, Icon, Card, Alert, Modal, downloadTextFile } from '../../components/ui';
import { inviteUser, removeUser, setUserActive, updateUser, usePlatform, type TeamUser } from '../../data/platformStore';

const PAGE_SIZE = 10;
const PERMISSION_LIST = ['Issue', 'Approve', 'Revoke', 'Users', 'Reports', 'Audit'];
const NAME_OK = /^[\p{L}][\p{L} .'-]{1,80}$/u;
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const when = (value: string) => (value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never');

type Form = { name: string; email: string; role: TeamUser['role']; institution: string };

export default function AdminUsersPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const institutions = [...platform.institutions.filter(item => item.status === 'approved' || item.status === 'suspended').map(item => item.code), 'Platform'];
  const [search, setSearch] = useState('');
  const [institutionFilter, setInstitutionFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TeamUser | null>(null);
  const [removing, setRemoving] = useState<TeamUser | null>(null);
  const [resetting, setResetting] = useState<TeamUser | null>(null);
  const [form, setForm] = useState<Form>({ name: '', email: '', role: 'Registrar', institution: 'KLI' });
  const [permissions, setPermissions] = useState<Record<string, string[]>>({
    'Institution Admin': ['Issue', 'Approve', 'Revoke', 'Users', 'Reports'],
    Registrar: ['Issue', 'Reports'],
    Auditor: ['Reports', 'Audit'],
  });

  const filtered = platform.users.filter(user => {
    const needle = search.toLowerCase();
    return (!needle || `${user.name} ${user.email} ${user.institution}`.toLowerCase().includes(needle))
      && (institutionFilter === 'all' || user.institution === institutionFilter)
      && (roleFilter === 'all' || user.role === roleFilter)
      && (statusFilter === 'all' || (statusFilter === 'active' ? user.active : !user.active));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const emailTaken = (email: string, ignoreId?: string) => platform.users.some(user => user.id !== ignoreId && user.email.toLowerCase() === email.trim().toLowerCase());
  const formValid = NAME_OK.test(form.name.trim()) && EMAIL_OK.test(form.email.trim()) && !emailTaken(form.email, editing?.id);

  // An institution must always keep one active administrator; the platform must always keep one active platform administrator.
  const lastAdminOf = (user: TeamUser) => platform.users.filter(item => item.institution === user.institution && item.active && (item.role === 'Administrator' || item.role === 'Platform administrator')).length <= 1
    && user.active && (user.role === 'Administrator' || user.role === 'Platform administrator');

  const openCreate = () => { setForm({ name: '', email: '', role: 'Registrar', institution: 'KLI' }); setCreating(true); };
  const openEdit = (user: TeamUser) => { setForm({ name: user.name, email: user.email, role: user.role, institution: user.institution }); setEditing(user); };
  const roleOptions = (institution: string): TeamUser['role'][] => (institution === 'Platform' ? ['Platform administrator'] : ['Administrator', 'Registrar', 'Auditor']);

  return (
    <div>
      <PageHeader
        title="All Users"
        description={`${platform.users.length} users across the platform: institution staff and the people who run DDVS.`}
        action={<div className="flex gap-2">
          <Button variant="outline" icon="download" onClick={() => downloadTextFile('ddvs-users.csv', ['Name,Email,Institution,Role,Status,Last sign-in', ...filtered.map(user => [user.name, user.email, user.institution, user.role, user.active ? 'active' : 'disabled', user.lastLogin].map(value => `"${value}"`).join(','))].join('\n'), 'text/csv')}>Export CSV</Button>
          <Button icon="plus" onClick={openCreate}>Create user</Button>
        </div>}
      />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} aria-label="Search users" placeholder="Search by name, email or institution" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm min-w-72 bg-white" />
        <select value={institutionFilter} onChange={event => { setInstitutionFilter(event.target.value); setPage(1); }} aria-label="Institution" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All institutions</option>{institutions.map(code => <option key={code}>{code}</option>)}
        </select>
        <select value={roleFilter} onChange={event => { setRoleFilter(event.target.value); setPage(1); }} aria-label="Role" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All roles</option><option>Administrator</option><option>Registrar</option><option>Auditor</option><option>Platform administrator</option>
        </select>
        <select value={statusFilter} onChange={event => { setStatusFilter(event.target.value as typeof statusFilter); setPage(1); }} aria-label="Status" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">Any status</option><option value="active">Active</option><option value="disabled">Disabled</option>
        </select>
      </div>

      <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden overflow-x-auto">
        <table>
          <thead><tr><th>User</th><th>Role</th><th>Institution</th><th>Last sign-in</th><th>MFA</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {rows.map(user => (
              <tr key={user.id}>
                <td>
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center text-xs font-bold shrink-0">{user.name.split(' ').map(part => part[0]).slice(0, 2).join('')}</div>
                    <div><p className="text-sm font-semibold text-[#0C1B2A]">{user.name}</p><p className="text-xs text-[#9BA8B5]">{user.email}</p></div>
                  </div>
                </td>
                <td className="text-xs text-[#6B7A8D]">{user.role}</td>
                <td><code className="text-xs font-mono bg-[#F4F6F8] px-1.5 rounded">{user.institution}</code></td>
                <td className="text-xs text-[#9BA8B5] whitespace-nowrap">{when(user.lastLogin)}</td>
                <td>{user.mfa ? <span className="text-xs text-green-600">On</span> : <span className="text-xs text-amber-600">Off</span>}</td>
                <td><StatusBadge status={user.active ? 'active' : 'suspended'} /></td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => openEdit(user)}>Edit</Button>
                    <Button size="sm" variant="outline" onClick={() => setResetting(user)}>Reset password</Button>
                    <Button size="sm" variant="ghost" disabled={lastAdminOf(user)} onClick={() => { setUserActive(user.id, !user.active, 'System Admin'); setNotice(user.active ? `${user.name} was disabled and signed out everywhere.` : `${user.name} can sign in again.`); }}>{user.active ? 'Disable' : 'Enable'}</Button>
                    <Button size="sm" variant="danger" disabled={lastAdminOf(user)} onClick={() => setRemoving(user)}>Remove</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="py-12 text-center"><Icon name="users" size={32} className="text-[#D7DEE7] mx-auto mb-2" /><p className="text-sm text-[#6B7A8D]">No users match these filters.</p></div>
        )}
      </div>
      <div className="flex items-center justify-between mt-3">
        <p className="text-xs text-[#9BA8B5]">{filtered.length} user{filtered.length === 1 ? '' : 's'} · page {current} of {pages}. The last active administrator of an institution (or of the platform) cannot be disabled or removed.</p>
        <div className="flex gap-1">
          <button disabled={current === 1} onClick={() => setPage(current - 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5]">Previous</button>
          <button disabled={current === pages} onClick={() => setPage(current + 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5]">Next</button>
        </div>
      </div>

      <Card className="p-5 mt-6 overflow-x-auto">
        <h3 className="text-sm font-bold text-[#082F4D] mb-1">What each role may do</h3>
        <p className="text-xs text-[#6B7A8D] mb-4">Tick the actions available to each institution role. A change applies to every institution straight away.</p>
        <table>
          <thead><tr><th>Role</th>{PERMISSION_LIST.map(permission => <th key={permission}>{permission}</th>)}</tr></thead>
          <tbody>{Object.keys(permissions).map(role => (
            <tr key={role}><td className="font-semibold">{role}</td>
              {PERMISSION_LIST.map(permission => (
                <td key={permission}><input type="checkbox" aria-label={`${role} may ${permission}`} checked={permissions[role].includes(permission)} onChange={() => setPermissions(matrix => ({ ...matrix, [role]: matrix[role].includes(permission) ? matrix[role].filter(item => item !== permission) : [...matrix[role], permission] }))} /></td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </Card>

      {(creating || editing) && (
        <Modal title={editing ? 'Edit user account' : 'Create user'} onClose={() => { setCreating(false); setEditing(null); }}
          actions={<><Button variant="outline" onClick={() => { setCreating(false); setEditing(null); }}>Cancel</Button>
            <Button disabled={!formValid} onClick={() => {
              if (editing) {
                updateUser(editing.id, { name: form.name.trim(), email: form.email.trim().toLowerCase(), role: form.role, institution: form.institution }, 'System Admin');
                setNotice(`${form.name.trim()} was updated.`);
              } else {
                inviteUser({ name: form.name.trim(), email: form.email.trim().toLowerCase(), role: form.role, institution: form.institution }, 'System Admin');
                setNotice(`An invitation was sent to ${form.email.trim()}. They choose their own password from the link.`);
              }
              setCreating(false); setEditing(null);
            }}>{editing ? 'Save changes' : 'Send invitation'}</Button></>}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold mb-1" htmlFor="au-name">Full name <span className="text-red-500">*</span></label>
              <input id="au-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {form.name && !NAME_OK.test(form.name.trim()) && <p className="text-xs text-red-600 mt-1">Use letters, spaces, dots, apostrophes and hyphens only.</p>}
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1" htmlFor="au-email">Email address <span className="text-red-500">*</span></label>
              <input id="au-email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" />
              {form.email && !EMAIL_OK.test(form.email.trim()) && <p className="text-xs text-red-600 mt-1">Enter a valid email address.</p>}
              {form.email && emailTaken(form.email, editing?.id) && <p className="text-xs text-red-600 mt-1">Someone already uses this email.</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold mb-1" htmlFor="au-inst">Institution</label>
                <select id="au-inst" value={form.institution} onChange={e => setForm(f => ({ ...f, institution: e.target.value, role: roleOptions(e.target.value)[0] }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
                  {institutions.map(code => <option key={code}>{code}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold mb-1" htmlFor="au-role">Role</label>
                <select id="au-role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as TeamUser['role'] }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
                  {roleOptions(form.institution).map(role => <option key={role}>{role}</option>)}
                </select>
              </div>
            </div>
            {!editing && <Alert type="info" message="No password is emailed. The person receives a one-time link to choose their own and set up MFA." />}
          </div>
        </Modal>
      )}

      {removing && (
        <Modal title="Remove user" onClose={() => setRemoving(null)}
          actions={<><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeUser(removing.id, 'System Admin'); setNotice(`${removing.name} was removed and signed out everywhere.`); setRemoving(null); }}>Remove {removing.name.split(' ')[0]}</Button></>}>
          <Alert type="warning" message={`${removing.name} (${removing.email}, ${removing.institution}) loses access at once. What they did stays in the audit trail.`} />
          <p className="text-sm text-[#6B7A8D] mt-3">To pause access instead, use Disable, which can be undone.</p>
        </Modal>
      )}

      {resetting && (
        <Modal title="Reset password" onClose={() => setResetting(null)}
          actions={<><Button variant="outline" onClick={() => setResetting(null)}>Cancel</Button><Button onClick={() => { setNotice(`A reset link was sent to ${resetting.email}. Their sessions ended.`); setResetting(null); }}>Send reset link</Button></>}>
          <p className="text-sm text-[#6B7A8D] mb-3">A reset link goes to <strong>{resetting.name}</strong> ({resetting.email}).</p>
          <Alert type="warning" message="Their current sessions end immediately and they must choose a new password. No password is shown or emailed." />
        </Modal>
      )}
      <div className="mt-6"><button onClick={() => navigate('admin-audit')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">See every account change in the audit trail →</button></div>
    </div>
  );
}
