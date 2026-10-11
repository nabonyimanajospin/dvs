import React, { useState } from 'react';
import { Alert, Button, Card, MetricCard, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { activeKey, credentialFileHash, credentialLines, rotateSigningKey, usePlatform } from '../../data/platformStore';

const when = (value: string | null) => (value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export default function SigningKeysPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [rotateOpen, setRotateOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [check, setCheck] = useState<{ id: string; ok: boolean; text: string } | null>(null);

  const key = activeKey(platform);
  const signed = platform.credentials.filter(item => item.signature);
  const selected = signed.find(item => item.id === selectedId) ?? signed[0] ?? null;
  const days = Math.floor((Date.now() - new Date(key.createdAt).getTime()) / 86_400_000);
  const issues = signed.filter(item => item.recordTampered).length;
  const history = platform.events.filter(event => event.category === 'security' || event.action.includes('signed')).slice(-10).reverse();

  const verifySelected = () => {
    if (!selected) return;
    const fingerprintOk = selected.hash === credentialFileHash(selected);
    const ok = !selected.recordTampered && fingerprintOk;
    setCheck({ id: selected.id, ok, text: ok ? 'Signature valid and the document fingerprint matches the signed record.' : 'The stored record no longer matches its signature. Treat this credential as untrusted and investigate.' });
  };

  return (
    <div>
      <PageHeader title="Digital Signing & Keys" description="Every credential is signed with the institution's private key. Anyone can check the signature with the public key, so a change after issuing is always caught." />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}
      {issues > 0 && <div className="mb-4"><Alert type="error" message={`${issues} credential${issues === 1 ? '' : 's'} no longer match their signature. Open Integrity checks to review.`} /></div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Active key" value={key.id} sub={`${key.algorithm}, created ${days} days ago`} icon="key" color="green" />
        <MetricCard label="Signed credentials" value={String(signed.length)} sub={issues ? `${issues} mismatch` : 'No mismatches'} icon="document-check" color={issues ? 'red' : 'blue'} />
        <MetricCard label="Retired keys" value={String(platform.keys.filter(item => item.state === 'retired').length)} sub="Kept to verify older credentials" icon="clock" />
        <MetricCard label="Signature checks" value={String(platform.verifications.length)} sub="Public verifications recorded" icon="shield" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-bold text-[#082F4D]">Institution signing key</h3>
              <p className="text-xs text-[#6B7A8D] mt-1 break-all font-mono">Public key fingerprint: {key.fingerprint}</p>
            </div>
            <StatusBadge status="active" />
          </div>
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-[#6B7A8D]">Algorithm</span><strong>Ed25519 (EdDSA)</strong></div>
            <div className="flex justify-between"><span className="text-[#6B7A8D]">Document digest</span><strong>SHA-256</strong></div>
            <div className="flex justify-between"><span className="text-[#6B7A8D]">Created</span><strong>{when(key.createdAt)}</strong></div>
            <div className="flex justify-between"><span className="text-[#6B7A8D]">Private key</span><strong>Encrypted in the secure vault; never shown</strong></div>
          </div>
          <Button variant="outline" className="mt-4" onClick={() => setRotateOpen(true)}>Rotate signing key</Button>

          <h4 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mt-6 mb-2">All keys</h4>
          <div className="space-y-2">
            {[...platform.keys].reverse().map(item => (
              <div key={item.id} className="flex items-center justify-between rounded-lg border border-[#D7DEE7] px-3 py-2 text-sm">
                <div><p className="font-semibold text-[#082F4D]">{item.id}</p><p className="text-xs text-[#9BA8B5]">Created {when(item.createdAt)}{item.retiredAt ? ` · retired ${when(item.retiredAt)}` : ''}</p></div>
                <StatusBadge status={item.state === 'active' ? 'active' : 'expired'} />
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="font-bold text-[#082F4D]">Signature association</h3>
          <p className="text-sm text-[#6B7A8D] mt-1 mb-3">Choose a credential to see which key signed it and check the signature now.</p>
          <select value={selected?.id ?? ''} onChange={event => { setSelectedId(event.target.value); setCheck(null); }} aria-label="Credential" className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
            {signed.map(item => <option key={item.id} value={item.id}>{item.id} · {item.holder}</option>)}
          </select>
          {selected?.signature && (
            <>
              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-[#6B7A8D]">Signature</span><code>{selected.signature.id}</code></div>
                <div className="flex justify-between"><span className="text-[#6B7A8D]">Signed with</span><strong>{selected.signature.keyId}</strong></div>
                <div className="flex justify-between"><span className="text-[#6B7A8D]">Signed on</span><strong>{when(selected.signature.signedAt)}</strong></div>
                <div className="flex justify-between gap-4"><span className="text-[#6B7A8D] shrink-0">Fingerprint</span><code className="text-[10px] break-all text-right">{selected.hash.slice(0, 32)}…</code></div>
              </div>
              <div className="mt-4 rounded-lg border border-[#D7DEE7] bg-[#F4F6F8] p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-1">Signed document preview</p>
                {credentialLines(selected).filter(Boolean).map(line => <p key={line} className="text-xs text-[#0C1B2A] font-mono">{line}</p>)}
              </div>
              <Button className="mt-4 w-full" onClick={verifySelected}>Verify this signature now</Button>
              {check && check.id === selected.id && <div className="mt-3"><Alert type={check.ok ? 'success' : 'error'} message={check.text} /></div>}
            </>
          )}
        </Card>
      </div>

      <Card className="mt-5 p-5">
        <h3 className="font-bold text-[#082F4D]">Integrity protection</h3>
        <p className="text-sm text-[#6B7A8D] mt-1 mb-3">These protections are always on for every credential and cannot be switched off by staff.</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          {['Every credential is hashed and signed at approval', 'Signed records cannot be edited: changes need a reissue', 'Old keys stay available so older credentials keep verifying'].map(text => (
            <div key={text} className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-green-800">{text}</div>
          ))}
        </div>
        <Button variant="outline" className="mt-4" onClick={() => navigate('inst-validation')}>Run integrity checks</Button>
      </Card>

      <Card className="mt-5 overflow-hidden">
        <div className="p-4 border-b border-[#D7DEE7]"><h3 className="font-bold text-[#082F4D]">Signing and key activity</h3></div>
        <table>
          <thead><tr><th>When</th><th>Event</th><th>Target</th><th>By</th></tr></thead>
          <tbody>{history.map(event => <tr key={event.id}><td className="text-xs whitespace-nowrap">{when(event.at)}</td><td>{event.action}</td><td><code className="text-xs">{event.target}</code></td><td className="text-xs text-[#6B7A8D]">{event.actor}</td></tr>)}</tbody>
        </table>
      </Card>

      {rotateOpen && (
        <Modal title="Rotate signing key" onClose={() => setRotateOpen(false)}
          actions={<><Button variant="outline" onClick={() => setRotateOpen(false)}>Cancel</Button><Button onClick={() => { const created = rotateSigningKey(); setRotateOpen(false); setNotice(`New key ${created.id} is active. The old key was retired and still verifies existing credentials.`); }}>Confirm rotation</Button></>}>
          <Alert type="warning" message="New credentials will be signed with the new key. Credentials already issued keep working because the old public key is kept for verification." />
        </Modal>
      )}
    </div>
  );
}
