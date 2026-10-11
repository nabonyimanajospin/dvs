import React, { useState } from 'react';
import { Alert, Button, Card, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { endSession, issueRecoveryCodes, setSecurity, usePlatform } from '../../data/platformStore';

const when = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function AdminSecurityPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [notice, setNotice] = useState('');
  const [confirmMfaOff, setConfirmMfaOff] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [confirmCodes, setConfirmCodes] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);

  const admins = platform.users.filter(user => user.institution === 'Platform');
  const adminSessions = platform.sessions.filter(session => admins.some(user => user.id === session.userId));
  const others = adminSessions.filter(session => !session.current);
  const withoutMfa = admins.filter(user => !user.mfa && user.active);
  const { mfaRequired, recoveryCodesIssuedAt, sessionMinutes } = platform.security;

  return (
    <div className="max-w-4xl">
      <PageHeader title="Security & MFA" description="How platform administrators sign in, where they are signed in now, and how access is recovered if a device is lost." />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}

      <Card className="p-5 mb-5">
        <div className="flex items-start gap-4 flex-wrap">
          <div className="flex-1 min-w-64">
            <div className="flex items-center gap-2"><h3 className="font-bold text-[#082F4D]">Require multi-factor authentication</h3><StatusBadge status={mfaRequired ? 'active' : 'suspended'} /></div>
            <p className="text-sm text-[#6B7A8D] mt-1">Every platform administrator must enter an authenticator code at sign-in.</p>
            {withoutMfa.length > 0 && <p className="text-xs text-amber-700 mt-2">{withoutMfa.map(user => user.name).join(', ')} {withoutMfa.length === 1 ? 'has' : 'have'} not set it up yet and will be asked at next sign-in.</p>}
          </div>
          <Button variant={mfaRequired ? 'danger' : 'primary'} onClick={() => (mfaRequired ? setConfirmMfaOff(true) : (setSecurity({ mfaRequired: true }, 'System Admin'), setNotice('MFA is required again for every platform administrator.')))}>{mfaRequired ? 'Turn off the requirement' : 'Require MFA'}</Button>
        </div>
      </Card>

      <Card className="p-5 mb-5">
        <h3 className="font-bold text-[#082F4D]">Recovery codes</h3>
        <p className="text-sm text-[#6B7A8D] mt-1">If an administrator loses their phone, a one-time recovery code lets them in so they can set up a new device. The codes are shown once and kept by the administrator in a safe place.</p>
        <p className="text-xs text-[#6B7A8D] mt-2">{recoveryCodesIssuedAt ? `Last issued ${when(recoveryCodesIssuedAt)}. Issuing new codes cancels the old ones.` : 'No codes have been issued yet.'}</p>
        <Button variant="outline" className="mt-3" onClick={() => setConfirmCodes(true)}>{recoveryCodesIssuedAt ? 'Issue new codes' : 'Issue recovery codes'}</Button>
        <p className="text-xs text-[#9BA8B5] mt-3">If both the device and the codes are lost, the written break-glass procedure applies: two named people, with the identity check recorded in the audit trail.</p>
      </Card>

      <Card className="p-5 mb-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h3 className="font-bold text-[#082F4D]">Platform administrator sessions</h3>
          <label className="flex items-center gap-2 text-xs text-[#6B7A8D]" htmlFor="idle">Sign out after
            <select id="idle" value={sessionMinutes} onChange={event => { setSecurity({ sessionMinutes: Number(event.target.value) }, 'System Admin'); setNotice(`Administrators are now signed out after ${event.target.value} minutes without activity.`); }} className="border border-[#D7DEE7] rounded-lg px-2 py-1 bg-white text-sm">
              {[10, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
            </select>
          </label>
        </div>
        <div className="space-y-2">
          {adminSessions.map(session => {
            const user = admins.find(item => item.id === session.userId);
            return (
              <div key={session.id} className="flex items-center justify-between gap-4 p-3 bg-[#F4F6F8] rounded-lg">
                <div><p className="text-sm font-semibold">{user?.name} · {session.device}</p><p className="text-xs text-[#6B7A8D]">{session.place} · since {when(session.startedAt)}{session.current ? ' · this session' : ''}</p></div>
                {session.current ? <StatusBadge status="active" /> : <Button size="sm" variant="danger" onClick={() => { endSession(session.id, 'System Admin'); setNotice(`${user?.name} was signed out of ${session.device}.`); }}>Sign out</Button>}
              </div>
            );
          })}
          {adminSessions.length === 0 && <p className="text-sm text-[#9BA8B5]">No administrator sessions.</p>}
        </div>
        <Button variant="outline" className="mt-4" disabled={others.length === 0} onClick={() => setConfirmAll(true)}>Sign out all other sessions ({others.length})</Button>
      </Card>

      <Card className="p-5">
        <h3 className="font-bold text-[#082F4D] mb-1">Security activity</h3>
        <p className="text-sm text-[#6B7A8D] mb-4">Sign-ins, failed attempts, policy changes and key events are in the audit trail.</p>
        <Button variant="outline" onClick={() => navigate('admin-audit')}>Open the audit trail</Button>
      </Card>

      {confirmMfaOff && (
        <Modal title="Turn off the MFA requirement" onClose={() => setConfirmMfaOff(false)}
          actions={<><Button variant="outline" onClick={() => setConfirmMfaOff(false)}>Keep it on</Button><Button variant="danger" onClick={() => { setSecurity({ mfaRequired: false }, 'System Admin'); setConfirmMfaOff(false); setNotice('The MFA requirement was turned off. This is recorded in the audit trail.'); }}>Turn it off</Button></>}>
          <Alert type="warning" message="Without MFA a stolen password is enough to sign in as a platform administrator. Only turn this off for a short, recorded reason." />
        </Modal>
      )}
      {confirmCodes && (
        <Modal title={codes ? 'Copy these codes now' : 'Issue recovery codes'} onClose={() => { setConfirmCodes(false); setCodes(null); }}
          actions={codes ? <Button onClick={() => { setConfirmCodes(false); setCodes(null); }}>I have saved them</Button> : <><Button variant="outline" onClick={() => setConfirmCodes(false)}>Cancel</Button><Button onClick={() => setCodes(issueRecoveryCodes('System Admin'))}>Issue ten codes</Button></>}>
          {codes ? (
            <div><Alert type="warning" message="This is the only time they are shown. Each works once." /><div className="grid grid-cols-2 gap-2 mt-3">{codes.map(code => <code key={code} className="rounded-lg bg-[#F4F6F8] px-3 py-2 text-sm text-center">{code}</code>)}</div></div>
          ) : <Alert type="info" message="Ten new one-time codes will be created. Any codes issued before stop working." />}
        </Modal>
      )}
      {confirmAll && (
        <Modal title="Sign out other sessions" onClose={() => setConfirmAll(false)}
          actions={<><Button variant="outline" onClick={() => setConfirmAll(false)}>Cancel</Button><Button variant="danger" onClick={() => { others.forEach(session => endSession(session.id, 'System Admin')); setConfirmAll(false); setNotice(`${others.length} other session${others.length === 1 ? '' : 's'} ended.`); }}>Sign them out</Button></>}>
          <Alert type="warning" message="Every other platform-administrator session must sign in again." />
        </Modal>
      )}
    </div>
  );
}
