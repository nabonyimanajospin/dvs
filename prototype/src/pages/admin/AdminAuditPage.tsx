import React, { useMemo, useState } from 'react';
import { PageHeader, SearchBar, Button, Icon, Card, Alert, downloadTextFile } from '../../components/ui';
import { usePresenterMode } from '../../data/presenter';
import { simulateAuditTampering, usePlatform, verifyAuditChain, type EventCategory } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const CATEGORY_LABEL: Record<EventCategory, string> = { issuance: 'Issuing', verification: 'Verification', security: 'Security', access: 'Access', admin: 'Administration', system: 'System' };
const PAGE = 25;

export default function AdminAuditPage({ navigate, scope = 'institution' }: { navigate: (p: string) => void; scope?: 'institution' | 'platform' }) {
  const platform = usePlatform();
  const presenter = usePresenterMode();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | EventCategory>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [check, setCheck] = useState<{ ok: boolean; brokenAt: number | null; at: string } | null>(null);

  const scoped = useMemo(() => platform.events.filter(event => scope === 'platform' || event.institution === 'KLI'), [platform.events, scope]);
  const filtered = useMemo(() => scoped.filter(event => {
    const text = `${event.actor} ${event.action} ${event.target} ${event.detail}`.toLowerCase();
    return text.includes(search.toLowerCase()) && (category === 'all' || event.category === category) && (!from || event.at.slice(0, 10) >= from) && (!to || event.at.slice(0, 10) <= to);
  }).slice().reverse(), [scoped, search, category, from, to]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages);
  const rows = filtered.slice((current - 1) * PAGE, current * PAGE);
  const indexOfEvent = (id: string) => platform.events.findIndex(event => event.id === id);

  const exportCsv = () => downloadTextFile(
    'ddvs-audit-trail.csv',
    ['Sequence,Time,Actor,Role,Action,Target,Detail,Record fingerprint', ...filtered.map(event => [event.id, event.at, event.actor, event.role, event.action, event.target, event.detail, event.hash].map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))].join('\n'),
    'text/csv',
  );

  return (
    <div>
      <PageHeader
        title={scope === 'platform' ? 'Platform audit trail' : 'Audit trail'}
        description={scope === 'platform' ? 'Every action across all institutions and the platform: who did what, to which record, and when.' : 'Who did what, on which credential, and when. Entries cannot be edited or deleted.'}
        action={<Button variant="outline" icon="download" onClick={exportCsv}>Export CSV</Button>}
      />

      <Card className="p-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Icon name="shield" size={20} className={check && !check.ok ? 'text-red-600' : 'text-green-600'} />
            <div>
              <p className="text-sm font-bold text-[#082F4D]">Tamper-evident log</p>
              <p className="text-xs text-[#6B7A8D]">Each entry carries a fingerprint that includes the one before it. Changing or removing any entry breaks every later link, and the check below finds it.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => { const result = verifyAuditChain(); setCheck({ ...result, at: new Date().toISOString() }); }}>Check integrity now</Button>
            {presenter && <Button size="sm" variant="ghost" onClick={() => { simulateAuditTampering(); setCheck(null); }}>Presenter: edit one entry</Button>}
          </div>
        </div>
        {check && (
          <div className="mt-3">
            {check.ok
              ? <Alert type="success" message={`All ${platform.events.length} entries are intact. Checked ${stamp(check.at)}.`} />
              : <Alert type="error" message={`Entry ${check.brokenAt !== null ? platform.events[check.brokenAt].id : ''} does not match its fingerprint. The trail was changed after it was written. Entries from that point on cannot be trusted until investigated.`} />}
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="min-w-64 flex-1"><SearchBar value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Search actor, action or target…" /></div>
        <select value={category} onChange={event => { setCategory(event.target.value as typeof category); setPage(1); }} aria-label="Category" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All categories</option>
          {(Object.keys(CATEGORY_LABEL) as EventCategory[]).map(key => <option key={key} value={key}>{CATEGORY_LABEL[key]}</option>)}
        </select>
        <input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(1); }} aria-label="From date" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white" />
        <input type="date" value={to} onChange={event => { setTo(event.target.value); setPage(1); }} aria-label="To date" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white" />
      </div>

      <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden overflow-x-auto">
        <table>
          <thead><tr><th>#</th><th>Time</th><th>Actor</th><th>Action</th><th>Target</th>{scope === 'platform' && <th>Institution</th>}<th>Fingerprint</th></tr></thead>
          <tbody>
            {rows.map(event => {
              const broken = check && !check.ok && check.brokenAt !== null && indexOfEvent(event.id) === check.brokenAt;
              return (
                <tr key={event.id} className={broken ? 'bg-red-50' : ''}>
                  <td className="text-xs font-mono text-[#9BA8B5]">{event.id.replace('evt-', '')}</td>
                  <td className="text-xs whitespace-nowrap text-[#6B7A8D]">{stamp(event.at)}</td>
                  <td><p className="text-sm font-medium">{event.actor}</p><p className="text-[10px] text-[#9BA8B5]">{event.role}</p></td>
                  <td><p className="text-sm">{event.action}</p>{event.detail && <p className="text-[11px] text-[#9BA8B5]">{event.detail}</p>}</td>
                  <td><code className="text-xs font-mono bg-[#F4F6F8] px-1.5 rounded text-[#0A5FA3] break-all">{event.target}</code></td>
                  {scope === 'platform' && <td className="text-xs text-[#6B7A8D]">{event.institution}</td>}
                  <td className="text-[10px] font-mono text-[#9BA8B5]">{event.hash}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && <div className="py-12 text-center text-sm text-[#9BA8B5]">No entries match your search.</div>}
      </div>

      <div className="flex items-center justify-between mt-3">
        <p className="text-xs text-[#9BA8B5]">{filtered.length} entries · page {current} of {pages}</p>
        <div className="flex gap-1">
          <button disabled={current === 1} onClick={() => setPage(current - 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5]">Previous</button>
          <button disabled={current === pages} onClick={() => setPage(current + 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5]">Next</button>
        </div>
      </div>
      <div className="mt-4"><button onClick={() => navigate(scope === 'platform' ? 'admin-system' : 'inst-history')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">{scope === 'platform' ? 'Open system administration →' : 'See credential history →'}</button></div>
    </div>
  );
}
