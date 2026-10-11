import React, { useState } from 'react';
import { Alert, Button, Card, Modal, PageHeader, SearchBar, StatusBadge, Tabs } from '../../components/ui';
import { resolveDispute, usePlatform, type Dispute } from '../../data/platformStore';

const OUTCOMES: { id: NonNullable<Dispute['outcome']>; label: string; text: string }[] = [
  { id: 'dismissed', label: 'No action needed', text: 'The document is correct. It stays valid and the reporter is told.' },
  { id: 'reissued', label: 'Reissue a corrected copy', text: 'The document is replaced by a corrected one. The old one shows "Replaced" to verifiers.' },
  { id: 'revoked', label: 'Revoke the document', text: 'The document is no longer valid. Verifiers see "Revoked" with the reason.' },
];

const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

export default function AdminDisputesPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Dispute | null>(null);
  const [outcome, setOutcome] = useState<NonNullable<Dispute['outcome']>>('dismissed');
  const [resolution, setResolution] = useState('');
  const [notice, setNotice] = useState('');

  const open = platform.disputes.filter(item => item.status === 'open');
  const closed = platform.disputes.filter(item => item.status === 'resolved');
  const list = (tab === 'open' ? open : closed).filter(item => `${item.id} ${item.document} ${item.reporter} ${item.reason}`.toLowerCase().includes(search.toLowerCase()));
  const credential = (id: string) => platform.credentials.find(item => item.id === id);

  return (
    <div>
      <PageHeader title="Disputes" description="Reports about a credential, from verifiers or holders. Investigate, record an outcome, and the result reaches the document at once." />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}
      <Alert type="info" message="A document with an open dispute stays verifiable, with a warning, until an administrator records a resolution." />
      <div className="mt-4"><Tabs tabs={[{ id: 'open', label: `Open (${open.length})` }, { id: 'resolved', label: `Resolved (${closed.length})` }]} active={tab} onChange={value => setTab(value as typeof tab)} /></div>
      <div className="my-4"><SearchBar value={search} onChange={setSearch} placeholder="Search by case, document, reporter or reason…" /></div>

      <div className="space-y-3">
        {list.map(item => (
          <Card key={item.id} className="p-5">
            <div className="flex items-start gap-4 flex-wrap">
              <div className="flex-1 min-w-64">
                <div className="flex gap-2 items-center"><code className="text-xs">{item.id}</code><StatusBadge status={item.status === 'open' ? 'pending' : 'confirmed'} /></div>
                <p className="font-bold text-[#082F4D] mt-2">{item.reason}</p>
                <p className="text-sm text-[#6B7A8D]">Document <code>{item.document}</code> ({credential(item.document)?.holder ?? 'unknown holder'}) · reported by {item.reporter} · {day(item.opened)}</p>
                {item.status === 'resolved' && <p className="text-sm text-[#0C1B2A] mt-2"><strong>Outcome:</strong> {OUTCOMES.find(option => option.id === item.outcome)?.label}. {item.resolution}</p>}
              </div>
              {item.status === 'open' ? (
                <Button size="sm" onClick={() => { setSelected(item); setOutcome('dismissed'); setResolution(''); }}>Review case</Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => navigate('admin-documents')}>View document</Button>
              )}
            </div>
          </Card>
        ))}
        {list.length === 0 && <p className="text-center py-12 text-sm text-[#9BA8B5]">{tab === 'open' ? 'No open disputes. Anyone can report a problem from a verification result.' : 'No resolved disputes yet.'}</p>}
      </div>

      {selected && (
        <Modal title={`Resolve ${selected.id}`} size="lg" onClose={() => setSelected(null)}
          actions={<><Button variant="outline" onClick={() => setSelected(null)}>Cancel</Button><Button disabled={resolution.trim().length < 10} onClick={() => { resolveDispute(selected.id, outcome, resolution.trim(), 'System Admin'); setNotice(`${selected.id} was resolved. ${outcome === 'dismissed' ? 'The document is unchanged.' : outcome === 'revoked' ? 'The document now shows as Revoked to verifiers.' : 'A corrected copy was issued.'}`); setSelected(null); }}>Resolve dispute</Button></>}>
          <p className="text-sm text-[#6B7A8D] mb-3"><strong>{selected.reason}</strong><br />Document {selected.document}, reported by {selected.reporter}.</p>
          <p className="text-sm font-semibold text-[#082F4D] mb-2">What is the outcome?</p>
          <div className="space-y-2 mb-4">
            {OUTCOMES.map(option => (
              <label key={option.id} className={`flex gap-3 rounded-lg border p-3 cursor-pointer ${outcome === option.id ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7]'}`}>
                <input type="radio" name="outcome" checked={outcome === option.id} onChange={() => setOutcome(option.id)} className="mt-1" />
                <span><span className="block text-sm font-semibold text-[#082F4D]">{option.label}</span><span className="block text-xs text-[#6B7A8D]">{option.text}</span></span>
              </label>
            ))}
          </div>
          <label className="block text-sm font-semibold mb-1" htmlFor="resolution">Findings (at least 10 characters)</label>
          <textarea id="resolution" value={resolution} onChange={e => setResolution(e.target.value)} rows={4} placeholder="What was checked, with whom, and why this outcome." className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm resize-none" />
          <p className="text-xs text-[#9BA8B5] mt-1">This is added to the platform audit trail.</p>
        </Modal>
      )}
    </div>
  );
}
