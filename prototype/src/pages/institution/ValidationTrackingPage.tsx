import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, MetricCard, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { usePresenterMode } from '../../data/presenter';
import {
  credentialFileHash, restoreFromBackup, revokeCredential, runValidation, simulateRecordTampering, usePlatform, type ValidationReport,
} from '../../data/platformStore';

const when = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function ValidationTrackingPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const presenter = usePresenterMode();
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [demoId, setDemoId] = useState('');
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);

  const suspicious = useMemo(() => platform.credentials.filter(item => item.status === 'verified' && (item.recordTampered || item.hash !== credentialFileHash(item))), [platform.credentials]);
  const valid = platform.credentials.filter(item => item.status === 'verified').length - suspicious.length;
  const blocked = platform.credentials.filter(item => item.status === 'revoked' || item.status === 'superseded').length;
  const lastRun = platform.events.filter(event => event.action.startsWith('Integrity validation')).slice(-1)[0];
  const tamperVerifications = platform.verifications.filter(record => record.result === 'tampered').slice(0, 6);
  const candidates = platform.credentials.filter(item => item.status === 'verified' && !item.recordTampered);

  const start = () => {
    setReport(null);
    setProgress(0);
    let value = 0;
    timer.current = window.setInterval(() => {
      value += 12 + Math.round(Math.random() * 10);
      if (value >= 100) {
        if (timer.current) window.clearInterval(timer.current);
        setProgress(null);
        setReport(runValidation('Dr. Jean-Paul Habimana'));
      } else {
        setProgress(value);
      }
    }, 140);
  };

  return (
    <div>
      <PageHeader
        title="Integrity & Tamper Detection"
        description="Checks every issued credential against its signature and file fingerprint. Anything that no longer matches is flagged here and shows as Tampered to verifiers."
        action={<Button onClick={start} disabled={progress !== null}>{progress !== null ? 'Validating…' : 'Run bulk validation'}</Button>}
      />

      {progress !== null && (
        <Card className="p-4 mb-4">
          <p className="text-sm font-semibold text-[#082F4D] mb-2">Checking {platform.credentials.length} credentials: signatures, fingerprints, key status…</p>
          <div className="h-2 rounded-full bg-[#EEF2F7]"><div className="h-2 rounded-full bg-[#0A5FA3] transition-all" style={{ width: `${Math.min(progress, 100)}%` }} /></div>
        </Card>
      )}
      {report && (
        <div className="mb-4">
          <Alert
            type={report.findings.length ? 'error' : 'success'}
            message={report.findings.length
              ? `${report.checked} credentials checked: ${report.valid} valid, ${report.findings.length} suspicious (details below), ${report.revoked} revoked or replaced, ${report.pending} not yet issued.`
              : `${report.checked} credentials checked: ${report.valid} valid, ${report.revoked} revoked or replaced, ${report.pending} not yet issued. No inconsistencies found.`}
            onClose={() => setReport(null)}
          />
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Valid" value={String(valid)} sub="Signature and fingerprint match" icon="check-circle" color="green" />
        <MetricCard label="Suspicious" value={String(suspicious.length)} sub="Needs investigation" icon="alert" color={suspicious.length ? 'red' : 'amber'} />
        <MetricCard label="Revoked / replaced" value={String(blocked)} sub="Blocked from verification" icon="x-circle" color="gray" />
        <MetricCard label="Last validation" value={lastRun ? when(lastRun.at) : 'Never'} sub={lastRun ? lastRun.actor : 'Run one now'} icon="refresh" />
      </div>

      {suspicious.length > 0 && (
        <Card className="mb-5 overflow-hidden border-red-200">
          <div className="p-4 border-b border-red-200 bg-red-50"><h3 className="font-bold text-red-800">Tamper alerts ({suspicious.length})</h3><p className="text-xs text-red-700">These records changed after they were signed. Verifiers who check them see “Tampered”.</p></div>
          <table>
            <thead><tr><th>Credential</th><th>Holder</th><th>Problem</th><th className="text-right">Action</th></tr></thead>
            <tbody>
              {suspicious.map(item => (
                <tr key={item.id}>
                  <td><code className="text-xs">{item.id}</code></td>
                  <td>{item.holder}</td>
                  <td className="text-xs text-red-700">{item.recordTampered ? 'Stored record edited after signing (grade now reads "' + item.grade + '")' : 'File fingerprint differs from the record'}</td>
                  <td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => { restoreFromBackup(item.id); }}>Restore from signed backup</Button>{' '}
                    <Button size="sm" variant="danger" onClick={() => { setReasonFor(item.id); setReason(''); }}>Revoke</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h3 className="font-bold text-[#082F4D]">What is checked</h3>
          <ul className="mt-3 space-y-2 text-sm text-[#6B7A8D]">
            {['The Ed25519 signature matches the stored record', 'The SHA-256 fingerprint of the stamped file is unchanged', 'The signing key is known and was valid when used', 'The credential is not revoked, replaced or expired', 'The audit trail for the credential is unbroken'].map(text => (
              <li key={text} className="flex gap-2"><span className="text-green-600">✓</span>{text}</li>
            ))}
          </ul>
          <p className="text-xs text-[#9BA8B5] mt-3">Validation also runs automatically every night. Uploading a file on the public Verify page runs the same checks for one document.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('verify')}>Open public verification</Button>
        </Card>

        {presenter && <Card className="p-5 border-dashed border-amber-300 bg-amber-50/40">
          <h3 className="font-bold text-[#082F4D]">Presenter tool: alter a record</h3>
          <p className="text-sm text-[#6B7A8D] mt-1">Show how tampering is caught. This edits a stored record behind the system's back, as someone with database access might. Then run validation, or verify that credential publicly.</p>
          <select value={demoId} onChange={event => setDemoId(event.target.value)} aria-label="Credential to alter" className="mt-3 w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
            <option value="">Choose a credential…</option>
            {candidates.slice(0, 12).map(item => <option key={item.id} value={item.id}>{item.id} · {item.holder}</option>)}
          </select>
          <Button className="mt-3" variant="danger" disabled={!demoId} onClick={() => { simulateRecordTampering(demoId); setDemoId(''); }}>Alter this record</Button>
        </Card>}
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="p-4 border-b border-[#D7DEE7]"><h3 className="font-bold text-[#082F4D]">Recent tamper results from public checks</h3></div>
        {tamperVerifications.length === 0 ? <p className="p-6 text-sm text-[#9BA8B5]">No tampered files have been presented to verifiers.</p> : (
          <table>
            <thead><tr><th>When</th><th>Document</th><th>Method</th><th>Result</th></tr></thead>
            <tbody>{tamperVerifications.map(record => <tr key={record.id}><td className="text-xs whitespace-nowrap">{when(record.at)}</td><td><code className="text-xs">{record.credentialId ?? record.input}</code></td><td className="text-xs uppercase">{record.method}</td><td><StatusBadge status="tampered" /></td></tr>)}</tbody>
          </table>
        )}
      </Card>

      {reasonFor && (
        <Modal title="Revoke credential" onClose={() => setReasonFor(null)}
          actions={<><Button variant="outline" onClick={() => setReasonFor(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 5} onClick={() => { revokeCredential(reasonFor, reason.trim()); setReasonFor(null); }}>Confirm revocation</Button></>}>
          <textarea value={reason} onChange={event => setReason(event.target.value)} rows={3} placeholder="Why is this credential being revoked? (at least 5 characters)" className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg resize-none" />
        </Modal>
      )}
    </div>
  );
}
