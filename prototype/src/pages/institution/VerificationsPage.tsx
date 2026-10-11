import React, { useMemo, useState } from 'react';
import { Button, Card, MetricCard, PageHeader, SearchBar, StatusBadge, downloadTextFile } from '../../components/ui';
import { usePlatform, type VerificationResult } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const label: Record<VerificationResult, string> = { valid: 'verified', pending: 'pending', revoked: 'revoked', expired: 'expired', tampered: 'tampered', superseded: 'superseded', not_found: 'not found' };

export default function VerificationsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<'all' | VerificationResult>('all');
  const [method, setMethod] = useState<'all' | 'id' | 'pdf' | 'qr'>('all');

  const rows = useMemo(() => platform.verifications.filter(record => {
    const holder = platform.credentials.find(item => item.id === record.credentialId)?.holder ?? '';
    const text = `${record.input} ${record.credentialId ?? ''} ${holder} ${record.verifier}`.toLowerCase();
    return text.includes(search.toLowerCase()) && (result === 'all' || record.result === result) && (method === 'all' || record.method === method);
  }), [platform.verifications, platform.credentials, search, result, method]);

  const total = platform.verifications.length;
  const count = (value: VerificationResult) => platform.verifications.filter(record => record.result === value).length;
  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      return { key, label: date.toLocaleString('en-GB', { month: 'short' }), value: platform.verifications.filter(record => record.at.startsWith(key)).length };
    });
  }, [platform.verifications]);
  const top = Math.max(1, ...months.map(month => month.value));

  return (
    <div>
      <PageHeader
        title="Verifications"
        description="Every public check made against your credentials, by ID, uploaded file or QR scan. Verifiers never see more than the masked result."
        action={<Button variant="outline" icon="download" onClick={() => downloadTextFile('verifications.csv', ['Time,Document,Result,Method,Checked by', ...rows.map(record => [stamp(record.at), record.credentialId ?? record.input, label[record.result], record.method, record.verifier].map(value => `"${value}"`).join(','))].join('\n'), 'text/csv')}>Export CSV</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Total checks" value={total} sub="All time" icon="shield-check" color="blue" />
        <MetricCard label="Verified" value={count('valid')} sub="Authentic credentials" icon="check-circle" color="green" />
        <MetricCard label="Revoked shown" value={count('revoked')} sub="Revoked results" icon="x-circle" color="red" />
        <MetricCard label="Tampered / not found" value={count('tampered') + count('not_found')} sub="Suspicious attempts" icon="alert" color="amber" onClick={() => navigate('inst-validation')} />
      </div>

      <Card className="p-5 mb-5">
        <h3 className="text-sm font-bold text-[#082F4D] mb-4">Verification trend, last 6 months</h3>
        <div className="flex items-end gap-2 h-28">
          {months.map(month => (
            <div key={month.key} className="flex-1 flex flex-col items-center gap-1">
              <span className="text-xs text-[#9BA8B5]">{month.value}</span>
              <div className="w-full rounded-t-md bg-[#0A5FA3]" style={{ height: `${Math.max(3, (month.value / top) * 80)}px` }} />
              <span className="text-xs text-[#9BA8B5]">{month.label}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap gap-3 mb-4 items-center">
        <div className="min-w-64 flex-1"><SearchBar value={search} onChange={setSearch} placeholder="Search by document, holder or who checked…" /></div>
        <select value={result} onChange={event => setResult(event.target.value as typeof result)} aria-label="Result" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All results</option>
          {(['valid', 'revoked', 'tampered', 'not_found', 'pending', 'superseded'] as VerificationResult[]).map(value => <option key={value} value={value}>{label[value]}</option>)}
        </select>
        <select value={method} onChange={event => setMethod(event.target.value as typeof method)} aria-label="Method" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All methods</option><option value="id">Typed ID</option><option value="pdf">Uploaded file</option><option value="qr">QR scan</option>
        </select>
      </div>

      <Card className="overflow-hidden overflow-x-auto">
        <table>
          <thead><tr><th>Time</th><th>Document</th><th>Holder</th><th>Result</th><th>Method</th><th>Checked by</th></tr></thead>
          <tbody>
            {rows.slice(0, 50).map(record => {
              const credential = platform.credentials.find(item => item.id === record.credentialId);
              return (
                <tr key={record.id}>
                  <td className="text-xs whitespace-nowrap">{stamp(record.at)}</td>
                  <td><code className="text-xs">{record.credentialId ?? record.input}</code></td>
                  <td className="text-sm">{credential?.holder ?? '—'}</td>
                  <td><StatusBadge status={label[record.result]} /></td>
                  <td className="text-xs uppercase">{record.method}</td>
                  <td className="text-xs text-[#6B7A8D]">{record.verifier}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-sm text-[#9BA8B5]">No checks match these filters.</p>}
        <p className="p-3 text-xs text-[#9BA8B5] border-t border-[#D7DEE7]">Showing {Math.min(rows.length, 50)} of {rows.length}.</p>
      </Card>
    </div>
  );
}
