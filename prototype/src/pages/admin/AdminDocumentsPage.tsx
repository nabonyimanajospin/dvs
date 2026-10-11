import React, { useState } from 'react';
import { Button, Card, Modal, PageHeader, SearchBar, StatusBadge, downloadTextFile } from '../../components/ui';
import { setLastLookup } from '../../data/lookupStore';
import { usePlatform, verifyLookup, type Credential } from '../../data/platformStore';

export default function AdminDocumentsPage({ navigate }: { navigate: (p: string) => void }) {
  const [search, setSearch] = useState('');
  const platform = usePlatform();
  const [selected, setSelected] = useState<Credential | null>(null);
  const filtered = platform.credentials.filter(item => `${item.id} ${item.holder} ${item.type}`.toLowerCase().includes(search.toLowerCase()));
  const exportCsv = () => downloadTextFile('ddvs-global-documents.csv', ['ID,Holder,Type,Status', ...filtered.map(c => `${c.id},${c.holder},${c.type},${c.status}`)].join('\n'), 'text/csv');

  return (
    <div>
      <PageHeader title="Global Documents" description="Platform-wide credential oversight across approved institutions."
        action={<Button variant="outline" icon="download" onClick={exportCsv}>Export CSV</Button>} />
      <div className="flex items-center justify-between gap-3 mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Search document ID, holder or type…" />
        <Button variant="outline" onClick={() => navigate('admin-disputes')}>View disputes</Button>
      </div>
      <Card className="overflow-hidden">
        <table>
          <thead><tr><th>Document ID</th><th>Holder</th><th>Institution</th><th>Type</th><th>Status</th><th /></tr></thead>
          <tbody>
            {filtered.map(item => (
              <tr key={item.id}>
                <td><code className="text-xs">{item.id}</code></td><td className="font-semibold">{item.holder}</td>
                <td className="text-xs text-[#6B7A8D]">Kigali Learning Institute</td><td>{item.type}</td><td><StatusBadge status={item.status} /></td>
                <td><Button size="sm" variant="outline" onClick={() => setSelected(item)}>Inspect</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {selected && (
        <Modal title="Document inspection" onClose={() => setSelected(null)}
          actions={<><Button variant="outline" onClick={() => setSelected(null)}>Close</Button><Button onClick={() => { const outcome = verifyLookup({ method: 'id', value: selected.id }); setLastLookup({ outcome, input: selected.id, method: 'id', at: new Date().toISOString() }); navigate('verify-result'); }}>Open public result</Button></>}>
          <div className="space-y-3 text-sm">
            <p><strong>ID:</strong> {selected.id}</p><p><strong>Holder:</strong> {selected.holder}</p>
            <p><strong>Submitted by:</strong> {selected.submittedBy}</p><p><strong>Department:</strong> {selected.department}</p>
            <StatusBadge status={selected.status} />
          </div>
        </Modal>
      )}
    </div>
  );
}
