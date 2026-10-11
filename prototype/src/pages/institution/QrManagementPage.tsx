import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, CredentialQr, MetricCard, Modal, PageHeader, SearchBar, StatusBadge, downloadTextFile } from '../../components/ui';
import { setLastLookup } from '../../data/lookupStore';
import { generateMissingQrCodes, regenerateQr, usePlatform, verifyLookup } from '../../data/platformStore';

const when = (value: string | null) => (value ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export default function QrManagementPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [regenerate, setRegenerate] = useState(false);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'retired' | 'revoked'>('all');
  const [copied, setCopied] = useState(false);

  const withQr = useMemo(() => platform.credentials.filter(item => item.qr.generatedAt || item.status === 'verified'), [platform.credentials]);
  const rows = withQr.filter(item => (filter === 'all' || item.qr.status === filter) && (`${item.id} ${item.holder}`.toLowerCase().includes(search.toLowerCase())));
  const selected = platform.credentials.find(item => item.id === selectedId) ?? rows[0] ?? null;
  const eligible = platform.credentials.filter(item => item.status === 'verified' && item.qr.status !== 'active').length;
  const counts = {
    active: withQr.filter(item => item.qr.status === 'active').length,
    retired: withQr.filter(item => item.qr.status === 'retired').length,
    revoked: withQr.filter(item => item.qr.status === 'revoked').length,
  };
  const scans = selected ? platform.verifications.filter(record => record.credentialId === selected.id && record.method === 'qr').length : 0;
  const history = selected ? platform.events.filter(event => event.target === selected.id && (event.action.includes('QR') || event.category === 'verification')).slice(-8).reverse() : [];
  const link = selected ? `${window.location.origin}/verify/${selected.id}` : '';

  return (
    <div>
      <PageHeader
        title="Unique QR Codes"
        description="Every issued credential has its own QR code, linked to one verification reference. Generate, preview, download, regenerate and follow each code."
        action={<Button variant="outline" onClick={() => { const made = generateMissingQrCodes(); setNotice(made ? `${made} QR code${made === 1 ? '' : 's'} generated for credentials that had none.` : 'Nothing to generate: every eligible credential already has an active QR code.'); }}>Generate for all eligible ({eligible})</Button>}
      />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <MetricCard label="Active codes" value={String(counts.active)} sub="Resolve to a live result" icon="qr" color="green" />
        <MetricCard label="Retired" value={String(counts.retired)} sub="Replaced by a newer code" icon="refresh" />
        <MetricCard label="Revoked" value={String(counts.revoked)} sub="Show a revoked result" icon="x-circle" color="red" />
        <MetricCard label="Scans (all time)" value={String(platform.verifications.filter(record => record.method === 'qr').length)} sub="Public QR verifications" icon="eye" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="overflow-hidden lg:col-span-2">
          <div className="p-3 border-b border-[#D7DEE7] flex flex-wrap gap-2 items-center">
            <div className="flex-1 min-w-48"><SearchBar value={search} onChange={setSearch} placeholder="Search by ID or holder…" /></div>
            {(['all', 'active', 'retired', 'revoked'] as const).map(value => (
              <button key={value} onClick={() => setFilter(value)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${filter === value ? 'bg-[#0A5FA3] text-white' : 'bg-white border border-[#D7DEE7] text-[#6B7A8D]'}`}>{value}</button>
            ))}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            <table>
              <thead><tr><th>Document</th><th>Holder</th><th>Code</th><th>Version</th><th /></tr></thead>
              <tbody>
                {rows.map(item => (
                  <tr key={item.id} className={selected?.id === item.id ? 'bg-[#EEF8FF]' : ''}>
                    <td><code className="text-xs">{item.id}</code></td>
                    <td>{item.holder}</td>
                    <td><StatusBadge status={item.qr.status === 'retired' ? 'expired' : item.qr.status === 'revoked' ? 'revoked' : 'active'} /></td>
                    <td className="text-xs text-[#6B7A8D]">v{item.qr.version}</td>
                    <td><Button size="sm" variant="outline" onClick={() => setSelectedId(item.id)}>Manage</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="p-8 text-center text-sm text-[#9BA8B5]">No QR codes match.</p>}
          </div>
        </Card>

        {selected && (
          <Card className="p-5 h-fit">
            <div className="flex justify-center"><CredentialQr value={selected.id} size={160} /></div>
            <h3 className="font-bold text-[#082F4D] mt-4 break-all">{selected.id}</h3>
            <p className="text-sm text-[#6B7A8D]">{selected.holder} · {selected.type}</p>
            <div className="mt-3 flex items-center gap-2"><StatusBadge status={selected.qr.status === 'retired' ? 'expired' : selected.qr.status === 'revoked' ? 'revoked' : 'active'} /><span className="text-xs text-[#6B7A8D]">version {selected.qr.version} · {scans} scan{scans === 1 ? '' : 's'}</span></div>
            <div className="mt-4 rounded-lg bg-[#F4F6F8] p-3 text-xs space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D]">Linked to</p>
              <p className="font-semibold text-[#082F4D]">{selected.holder} · {selected.studentId}</p>
              <p className="break-all text-[#0A5FA3]">{link}</p>
              <p className="text-[#9BA8B5]">Generated {when(selected.qr.generatedAt)}</p>
            </div>
            <div className="grid grid-cols-1 gap-2 mt-4">
              <Button disabled={selected.qr.status !== 'active'} icon="download" onClick={() => downloadTextFile(`${selected.id}-qr-reference.txt`, `DDVS QR verification reference\nDocument: ${selected.id}\nHolder: ${selected.holder}\nVersion: ${selected.qr.version}\nVerify: ${link}\n`)}>Download QR reference</Button>
              <Button variant="outline" icon="clipboard" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Link copied' : 'Copy verification link'}</Button>
              <Button disabled={selected.qr.status !== 'active'} variant="outline" onClick={() => setRegenerate(true)}>Regenerate QR</Button>
              <Button variant="outline" onClick={() => { const outcome = verifyLookup({ method: 'qr', value: selected.id }); setLastLookup({ outcome, input: selected.id, method: 'qr', at: new Date().toISOString() }); navigate('verify-result'); }}>Scan it now (see the public result)</Button>
            </div>
          </Card>
        )}
      </div>

      {selected && (
        <Card className="mt-5 p-5">
          <h3 className="font-bold text-[#082F4D] mb-3">QR history for {selected.id}</h3>
          <div className="space-y-2 text-sm text-[#6B7A8D]">
            {history.length === 0 && <p>No activity recorded yet.</p>}
            {history.map(event => <p key={event.id}>{when(event.at)}: {event.action} <span className="text-[#9BA8B5]">({event.actor})</span></p>)}
          </div>
        </Card>
      )}

      {regenerate && selected && (
        <Modal title="Regenerate QR code" onClose={() => setRegenerate(false)}
          actions={<><Button variant="outline" onClick={() => setRegenerate(false)}>Cancel</Button><Button onClick={() => { regenerateQr(selected.id); setRegenerate(false); setNotice(`A new QR code (version ${selected.qr.version + 1}) was created for ${selected.id}. The old one was retired.`); }}>Regenerate</Button></>}>
          <Alert type="warning" message="The previous QR reference is retired. The credential ID, signature and audit history stay the same. Printed copies with the old code keep working until you retire them." />
        </Modal>
      )}
    </div>
  );
}
