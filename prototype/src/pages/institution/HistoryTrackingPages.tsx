import React, { useMemo, useState } from 'react';
import { Button, Card, PageHeader, StatusBadge, downloadTextFile } from '../../components/ui';
import { usePlatform, type EventCategory } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const csv = (value: string) => `"${String(value).replace(/"/g, '""')}"`;

export function CredentialHistoryPage() {
  const platform = usePlatform();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | EventCategory>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const rows = useMemo(() => platform.events
    .filter(event => (event.category === 'issuance' || event.category === 'verification' || event.category === 'security') && event.target.includes('-CRT-'))
    .filter(event => category === 'all' || event.category === category)
    .filter(event => (!from || event.at.slice(0, 10) >= from) && (!to || event.at.slice(0, 10) <= to))
    .filter(event => {
      const credential = platform.credentials.find(item => item.id === event.target);
      return `${event.target} ${event.action} ${event.actor} ${credential?.holder ?? ''}`.toLowerCase().includes(query.toLowerCase());
    })
    .slice()
    .reverse(), [platform.events, platform.credentials, query, category, from, to]);

  const shown = rows.slice(0, 60);
  const open = openId ? platform.credentials.find(item => item.id === openId) : null;
  const openEvents = open ? platform.events.filter(event => event.target === open.id) : [];

  return (
    <div>
      <PageHeader
        title="Credential History"
        description="Every issue, approval, verification and revocation stays attached to the credential. Search, filter by date, or open one credential to see its full life."
        action={<Button variant="outline" icon="download" onClick={() => downloadTextFile('credential-history.csv', ['When,Credential,Holder,Event,By', ...rows.map(event => [stamp(event.at), event.target, platform.credentials.find(item => item.id === event.target)?.holder ?? '', event.action, event.actor].map(csv).join(','))].join('\n'), 'text/csv')}>Export CSV</Button>}
      />
      <div className="flex flex-wrap gap-3 mb-4">
        <input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search" placeholder="Search holder, credential or event" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm min-w-64 bg-white" />
        <select value={category} onChange={event => setCategory(event.target.value as typeof category)} aria-label="Event type" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All events</option>
          <option value="issuance">Issuing and approvals</option>
          <option value="verification">Verifications</option>
          <option value="security">Security and integrity</option>
        </select>
        <input type="date" value={from} onChange={event => setFrom(event.target.value)} aria-label="From date" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white" />
        <input type="date" value={to} onChange={event => setTo(event.target.value)} aria-label="To date" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="overflow-hidden lg:col-span-2">
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table>
              <thead><tr><th>When</th><th>Credential</th><th>Holder</th><th>Event</th><th>By</th></tr></thead>
              <tbody>
                {shown.map(event => (
                  <tr key={event.id} className="cursor-pointer" onClick={() => setOpenId(event.target)}>
                    <td className="text-xs whitespace-nowrap">{stamp(event.at)}</td>
                    <td><code className="text-xs">{event.target}</code></td>
                    <td className="text-sm">{platform.credentials.find(item => item.id === event.target)?.holder ?? '—'}</td>
                    <td className="text-sm">{event.action}</td>
                    <td className="text-xs text-[#6B7A8D]">{event.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="p-8 text-center text-sm text-[#9BA8B5]">Nothing matches these filters.</p>}
          </div>
          <p className="p-3 text-xs text-[#9BA8B5] border-t border-[#D7DEE7]">Showing {shown.length} of {rows.length} events. Click a row to open that credential's timeline.</p>
        </Card>
        <Card className="p-5 h-fit">
          {open ? (
            <>
              <h3 className="font-bold text-[#082F4D] break-all">{open.id}</h3>
              <p className="text-sm text-[#6B7A8D] mb-3">{open.holder} · {open.type}</p>
              <StatusBadge status={open.status} />
              <div className="mt-4 space-y-4">
                {openEvents.slice(-12).reverse().map((event, index, list) => (
                  <div key={event.id} className="flex gap-3">
                    <div className="flex flex-col items-center"><span className="w-3 h-3 rounded-full bg-[#0A5FA3]" />{index < list.length - 1 && <span className="w-px h-8 bg-[#D7DEE7]" />}</div>
                    <div><p className="text-sm font-semibold text-[#082F4D]">{event.action}</p><p className="text-xs text-[#6B7A8D]">{stamp(event.at)} · {event.actor}</p></div>
                  </div>
                ))}
              </div>
            </>
          ) : <p className="text-sm text-[#9BA8B5]">Select an event to see the full timeline of that credential.</p>}
        </Card>
      </div>
    </div>
  );
}

export function TrackingPage() {
  const platform = usePlatform();
  const [filter, setFilter] = useState<'all' | 'pending' | 'issued' | 'verified' | 'revoked'>('all');
  const [query, setQuery] = useState('');

  const verifiedIds = useMemo(() => {
    const counts = new Map<string, { count: number; last: string }>();
    platform.verifications.forEach(record => {
      if (!record.credentialId || record.result === 'not_found') return;
      const entry = counts.get(record.credentialId);
      counts.set(record.credentialId, { count: (entry?.count ?? 0) + 1, last: entry && entry.last > record.at ? entry.last : record.at });
    });
    return counts;
  }, [platform.verifications]);

  const stageOf = (status: string, id: string) => {
    if (status === 'pending' || status === 'rejected') return 'pending';
    if (status === 'revoked' || status === 'superseded' || status === 'expired') return 'revoked';
    return verifiedIds.has(id) ? 'verified' : 'issued';
  };

  const counts = { pending: 0, issued: 0, verified: 0, revoked: 0 };
  platform.credentials.forEach(item => { counts[stageOf(item.status, item.id) as keyof typeof counts] += 1; });
  const rows = platform.credentials.filter(item => (filter === 'all' || stageOf(item.status, item.id) === filter) && `${item.id} ${item.holder} ${item.type}`.toLowerCase().includes(query.toLowerCase()));

  const stages = ['Submitted', 'Approved and signed', 'QR active', 'Verified by someone'];
  const reached = (status: string, id: string) => {
    const stage = stageOf(status, id);
    return stage === 'pending' ? 1 : stage === 'issued' ? 3 : stage === 'verified' ? 4 : 3;
  };

  return (
    <div>
      <PageHeader title="Tracking" description="Follow every credential from submission to its first public verification, and see which ones were revoked, replaced or are still waiting." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {([['pending', 'Awaiting approval', 'Submitted, not yet public'], ['issued', 'Issued, never checked', 'Signed, QR active'], ['verified', 'Verified by others', 'Checked at least once'], ['revoked', 'Revoked / replaced', 'No longer valid']] as const).map(([key, label, sub]) => (
          <button key={key} onClick={() => setFilter(filter === key ? 'all' : key)} className={`text-left rounded-xl border p-4 bg-white transition ${filter === key ? 'border-[#0A5FA3] ring-2 ring-[#0A5FA3]/20' : 'border-[#D7DEE7] hover:border-[#0A5FA3]/40'}`}>
            <p className="text-xs text-[#6B7A8D]">{label}</p>
            <p className="text-2xl font-bold text-[#082F4D]">{counts[key]}</p>
            <p className="text-xs text-[#9BA8B5]">{sub}</p>
          </button>
        ))}
      </div>
      <div className="mb-4"><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search" placeholder="Search credential, holder or type" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm min-w-72 bg-white" /></div>
      <Card className="overflow-hidden overflow-x-auto">
        <table>
          <thead><tr><th>Credential</th><th>Holder</th><th>Progress</th><th>Status</th><th>Checked</th><th>Last check</th></tr></thead>
          <tbody>
            {rows.slice(0, 40).map(item => {
              const step = reached(item.status, item.id);
              const seen = verifiedIds.get(item.id);
              return (
                <tr key={item.id}>
                  <td><code className="text-xs">{item.id}</code><p className="text-xs text-[#6B7A8D]">{item.type}</p></td>
                  <td className="text-sm font-semibold">{item.holder}</td>
                  <td>
                    <div className="flex items-center gap-1" aria-label={`${step} of 4 steps`}>
                      {stages.map((name, index) => <span key={name} title={name} className={`h-2 w-8 rounded-full ${index < step ? (item.status === 'revoked' || item.status === 'superseded' ? 'bg-red-400' : 'bg-[#0A5FA3]') : 'bg-[#E3E8EF]'}`} />)}
                    </div>
                    <p className="text-[10px] text-[#9BA8B5] mt-1">{item.status === 'revoked' ? 'Revoked' : item.status === 'superseded' ? `Replaced by ${item.replacedBy}` : stages[Math.max(0, step - 1)]}</p>
                  </td>
                  <td><StatusBadge status={item.status} /></td>
                  <td className="text-sm">{seen ? `${seen.count} time${seen.count === 1 ? '' : 's'}` : '—'}</td>
                  <td className="text-xs text-[#6B7A8D] whitespace-nowrap">{seen ? stamp(seen.last) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-sm text-[#9BA8B5]">No credentials in this stage.</p>}
      </Card>
    </div>
  );
}
