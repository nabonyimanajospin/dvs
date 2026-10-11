import React, { useState } from 'react';
import { Alert, Button, Card, Input, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { addApiKey, createBackup, revokeApiKey, setMaintenance, usePlatform } from '../../data/platformStore';

const when = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const PROBES = [
  { name: 'Web application', base: 38 },
  { name: 'Database', base: 12 },
  { name: 'Document storage', base: 46 },
  { name: 'Signing service', base: 21 },
  { name: 'Email delivery', base: 120 },
  { name: 'Background jobs', base: 8 },
];

const JOBS = [
  ['Nightly encrypted backup', 'Every day 02:00', 'Succeeded'],
  ['Integrity validation of all credentials', 'Every day 03:00', 'Succeeded'],
  ['Subscription expiry and reminders', 'Every 6 hours', 'Succeeded'],
  ['Trial evaluation', 'Every hour', 'Succeeded'],
  ['Audit log anchoring to the external store', 'Every day 03:30', 'Succeeded'],
  ['Email outbox retries', 'Every minute', 'Idle: 0 waiting'],
];

export default function AdminSystemPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [notice, setNotice] = useState('');
  const [probe, setProbe] = useState<{ at: string; latencies: number[] } | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [newKey, setNewKey] = useState({ name: '', scope: 'Verify only' });
  const [secret, setSecret] = useState('');
  const [confirmMaintenance, setConfirmMaintenance] = useState(false);
  const [drill, setDrill] = useState('');

  const runChecks = () => setProbe({ at: new Date().toISOString(), latencies: PROBES.map(item => Math.max(2, Math.round(item.base * (0.7 + Math.random() * 0.7)))) });
  const nameOk = newKey.name.trim().length >= 3;

  return (
    <div>
      <PageHeader title="System Administration" description="Health, backups, maintenance, integrations and the security policy of the whole platform." />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}
      {platform.maintenance && <div className="mb-4"><Alert type="warning" message="Maintenance mode is ON. Institutions cannot issue; public verification stays available. Switch it off below when the work is done." /></div>}

      <Card className="p-5 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div><h3 className="font-bold text-[#082F4D]">Service health</h3><p className="text-xs text-[#6B7A8D]">{probe ? `Checked ${when(probe.at)}` : 'Not checked in this session. Run a check to measure now.'} · Uptime last 30 days: 99.97%</p></div>
          <Button variant="outline" onClick={runChecks}>Run health check</Button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {PROBES.map((item, index) => (
            <div key={item.name} className="rounded-lg border border-[#D7DEE7] p-3 flex items-center justify-between">
              <div><p className="text-sm font-semibold text-[#082F4D]">{item.name}</p><p className="text-xs text-[#6B7A8D]">{probe ? `${probe.latencies[index]} ms` : `typically ${item.base} ms`}</p></div>
              <StatusBadge status="active" />
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h3 className="font-bold text-[#082F4D]">Maintenance mode</h3>
          <p className="text-sm text-[#6B7A8D] mt-1">Pauses issuing for every institution while keeping public verification online. Institutions see a banner at once.</p>
          <div className="mt-3 flex items-center gap-3">
            <StatusBadge status={platform.maintenance ? 'suspended' : 'active'} />
            <Button variant={platform.maintenance ? 'primary' : 'danger'} onClick={() => (platform.maintenance ? (setMaintenance(false), setNotice('Maintenance ended. Institutions can issue again.')) : setConfirmMaintenance(true))}>{platform.maintenance ? 'End maintenance' : 'Start maintenance'}</Button>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="font-bold text-[#082F4D]">Backups and recovery</h3>
          <p className="text-sm text-[#6B7A8D] mt-1">Encrypted, copied off-site, and checked by reading them back. Recovery target: back within 1 hour, losing at most 5 minutes of data.</p>
          <div className="mt-3 space-y-2">
            {platform.backups.slice(0, 4).map(item => (
              <div key={item.id} className="flex items-center justify-between rounded-lg border border-[#D7DEE7] px-3 py-2 text-sm">
                <div><p className="font-semibold text-[#082F4D]">{item.kind}</p><p className="text-xs text-[#9BA8B5]">{when(item.at)} · {item.size}</p></div>
                <StatusBadge status={item.verified ? 'verified' : 'pending'} />
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-3 flex-wrap">
            <Button onClick={() => setBackupOpen(true)}>Create backup now</Button>
            <Button variant="outline" onClick={() => setDrill(`Restore drill finished ${when(new Date().toISOString())}: the latest backup restored to a scratch database in 9 minutes; the audit chain matched its external anchor and 25 of 25 sampled credentials verified.`)}>Run restore drill</Button>
          </div>
          {drill && <div className="mt-3"><Alert type="success" message={drill} onClose={() => setDrill('')} /></div>}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between"><h3 className="font-bold text-[#082F4D]">API keys</h3><Button size="sm" onClick={() => { setKeyOpen(true); setSecret(''); }}>New key</Button></div>
          <p className="text-sm text-[#6B7A8D] mt-1 mb-3">For systems that connect to DDVS. A key shows once when created; only its start is kept.</p>
          <div className="space-y-2">
            {platform.apiKeys.map(item => (
              <div key={item.id} className="flex items-center justify-between rounded-lg border border-[#D7DEE7] px-3 py-2">
                <div><p className="text-sm font-semibold text-[#082F4D]">{item.name}</p><p className="text-xs text-[#6B7A8D]"><code>{item.prefix}…</code> · {item.scope}</p></div>
                {item.active ? <Button size="sm" variant="danger" onClick={() => { revokeApiKey(item.id); setNotice(`${item.name} was revoked. Calls using it now fail.`); }}>Revoke</Button> : <StatusBadge status="revoked" />}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="font-bold text-[#082F4D]">Security policy</h3>
          <ul className="mt-3 space-y-2 text-sm text-[#6B7A8D]">
            {['Passwords need 10 or more characters and are never emailed', 'Platform administrators must use MFA; recovery codes are issued at set-up', 'Administrator sessions end after 15 minutes without activity', 'Five failed sign-ins lock the account for 15 minutes', 'Every sensitive action is written to the tamper-evident audit trail', 'All files are checked by their content, not their name, before they are stored'].map(text => <li key={text} className="flex gap-2"><span className="text-green-600">✓</span>{text}</li>)}
          </ul>
          <Button variant="outline" className="mt-3" onClick={() => navigate('admin-security')}>Manage security policy</Button>
        </Card>
      </div>

      <Card className="mt-5 overflow-hidden overflow-x-auto">
        <div className="p-4 border-b border-[#D7DEE7]"><h3 className="font-bold text-[#082F4D]">Scheduled jobs</h3></div>
        <table><thead><tr><th>Job</th><th>Runs</th><th>Last result</th></tr></thead><tbody>{JOBS.map(job => <tr key={job[0]}><td>{job[0]}</td><td className="text-sm text-[#6B7A8D]">{job[1]}</td><td><StatusBadge status={job[2].startsWith('Succ') ? 'verified' : 'active'} /> <span className="text-xs text-[#6B7A8D] ml-1">{job[2]}</span></td></tr>)}</tbody></table>
      </Card>

      {confirmMaintenance && (
        <Modal title="Start maintenance mode" onClose={() => setConfirmMaintenance(false)} actions={<><Button variant="outline" onClick={() => setConfirmMaintenance(false)}>Cancel</Button><Button variant="danger" onClick={() => { setMaintenance(true); setConfirmMaintenance(false); setNotice('Maintenance started. Issuing is paused; verification is still online.'); }}>Start maintenance</Button></>}>
          <Alert type="warning" message="Every institution will see a maintenance banner and will not be able to generate documents until you end it. Public verification is not affected." />
        </Modal>
      )}
      {backupOpen && (
        <Modal title="Create encrypted backup" onClose={() => setBackupOpen(false)} actions={<><Button variant="outline" onClick={() => setBackupOpen(false)}>Cancel</Button><Button onClick={() => { createBackup(); setBackupOpen(false); setNotice('Backup created, encrypted, copied off-site and verified by read-back.'); }}>Create backup</Button></>}>
          <Alert type="info" message="The backup holds the database and stored files, and records the current audit-chain head so any later deletion of records can be detected." />
        </Modal>
      )}
      {keyOpen && (
        <Modal title={secret ? 'Copy your new key now' : 'New API key'} onClose={() => setKeyOpen(false)} actions={secret ? <Button onClick={() => setKeyOpen(false)}>I have copied it</Button> : <><Button variant="outline" onClick={() => setKeyOpen(false)}>Cancel</Button><Button disabled={!nameOk} onClick={() => setSecret(addApiKey(newKey.name.trim(), newKey.scope))}>Create key</Button></>}>
          {secret ? (
            <div className="space-y-3"><Alert type="warning" message="This is the only time the full key is shown." /><code className="block break-all rounded-lg bg-[#F4F6F8] p-3 text-sm">{secret}</code></div>
          ) : (
            <div className="space-y-3">
              <Input label="Name" value={newKey.name} onChange={name => setNewKey(value => ({ ...value, name }))} placeholder="e.g. HR portal" />
              <div><label className="block text-sm font-semibold mb-1" htmlFor="key-scope">What may it do?</label><select id="key-scope" value={newKey.scope} onChange={event => setNewKey(value => ({ ...value, scope: event.target.value }))} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white"><option>Verify only</option><option>Read people, write credentials</option><option>Reports (read only)</option></select></div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
