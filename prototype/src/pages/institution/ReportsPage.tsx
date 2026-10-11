import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Input, MetricCard, Modal, PageHeader, StatusBadge, Tabs, downloadTextFile } from '../../components/ui';
import { usePlatform } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

function tally<T>(items: T[], key: (item: T) => string) {
  const map = new Map<string, number>();
  items.forEach(item => map.set(key(item), (map.get(key(item)) ?? 0) + 1));
  return [...map.entries()].sort((left, right) => right[1] - left[1]);
}

export default function ReportsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [tab, setTab] = useState('summary');
  const [format, setFormat] = useState('CSV');
  const [from, setFrom] = useState(daysBack(180));
  const [to, setTo] = useState(todayIso());
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduled, setScheduled] = useState('');
  const [distribution, setDistribution] = useState('admin@kli.example.test');
  const [frequency, setFrequency] = useState('Monthly');
  const [generated, setGenerated] = useState<string[]>(['September 2026 verification report · CSV · 28 Sep 2026', 'Q3 issuance summary · PDF · 25 Sep 2026']);

  const inRange = (value: string | null) => !!value && value.slice(0, 10) >= from && value.slice(0, 10) <= to;
  const credentials = useMemo(() => platform.credentials.filter(item => inRange(item.issueDate) || (item.status === 'pending' && to >= todayIso())), [platform.credentials, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const verifications = useMemo(() => platform.verifications.filter(record => inRange(record.at)), [platform.verifications, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const audit = useMemo(() => platform.events.filter(event => inRange(event.at)), [platform.events, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const issued = credentials.filter(item => item.status !== 'pending' && item.status !== 'rejected');
  const byType = tally(issued, item => item.type);
  const byDepartment = tally(issued, item => item.department);
  const byResult = tally(verifications, record => record.result.replace('_', ' '));
  const byMethod = tally(verifications, record => ({ id: 'Typed ID', pdf: 'Uploaded file', qr: 'QR scan' }[record.method]));
  const validShare = verifications.length ? Math.round((verifications.filter(record => record.result === 'valid').length / verifications.length) * 100) : 0;
  const dateProblem = from > to;

  const exportReport = () => {
    if (dateProblem) return;
    if (format === 'PDF') { window.print(); setGenerated(list => [`${tab} report · PDF · ${new Date().toLocaleDateString('en-GB')}`, ...list]); return; }
    const extension = format === 'Excel' ? 'xls' : 'csv';
    const mime = format === 'Excel' ? 'application/vnd.ms-excel' : 'text/csv';
    let rows: string[] = [];
    if (tab === 'verification') rows = ['Time,Document,Method,Result,Verifier', ...verifications.map(record => [stamp(record.at), record.credentialId ?? record.input, record.method, record.result, record.verifier].map(cell).join(','))];
    else if (tab === 'audit') rows = ['Time,Actor,Role,Action,Target,Detail', ...audit.map(event => [stamp(event.at), event.actor, event.role, event.action, event.target, event.detail].map(cell).join(','))];
    else rows = ['Document ID,Holder,Student number,Type,Programme,Department,Issued,Status', ...credentials.map(item => [item.id, item.holder, item.studentId, item.type, item.program, item.department, item.issueDate?.slice(0, 10) ?? '', item.status].map(cell).join(','))];
    downloadTextFile(`ddvs-${tab === 'summary' ? 'issuance' : tab}-report.${extension}`, rows.join('\n'), mime);
    setGenerated(list => [`${tab === 'summary' ? 'issuance' : tab} report · ${format} · ${new Date().toLocaleDateString('en-GB')}`, ...list]);
  };

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Issuance, verification and audit reports for any period, ready to export. Everything here comes from the live register."
        action={<div className="flex gap-2"><Button variant="outline" onClick={() => setScheduleOpen(true)}>Schedule report</Button><Button icon="download" onClick={exportReport} disabled={dateProblem}>Export {format}</Button></div>}
      />
      {scheduled && <div className="mb-4"><Alert type="success" message={scheduled} onClose={() => setScheduled('')} /></div>}
      <Card className="p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div><label className="block text-xs font-semibold text-[#6B7A8D] mb-1" htmlFor="r-from">From</label><input id="r-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" /></div>
          <div><label className="block text-xs font-semibold text-[#6B7A8D] mb-1" htmlFor="r-to">To</label><input id="r-to" type="date" value={to} onChange={e => setTo(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm" /></div>
          <div><label className="block text-xs font-semibold text-[#6B7A8D] mb-1" htmlFor="r-format">Export format</label><select id="r-format" value={format} onChange={e => setFormat(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white"><option>CSV</option><option>Excel</option><option>PDF</option></select></div>
          <div className="flex items-end gap-2">
            {([['30 days', 30], ['90 days', 90], ['This year', 365]] as const).map(([label, days]) => <button key={label} onClick={() => { setFrom(daysBack(days)); setTo(todayIso()); }} className="px-2.5 py-2 text-xs font-semibold rounded-lg border border-[#D7DEE7] bg-white text-[#6B7A8D] hover:border-[#0A5FA3]/40">{label}</button>)}
          </div>
        </div>
        {dateProblem && <p className="text-xs text-red-600 mt-2">The start date is after the end date.</p>}
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Credentials issued" value={issued.length} sub="In this period" icon="document-check" />
        <MetricCard label="Verification checks" value={verifications.length} sub={`${validShare}% valid`} icon="shield-check" color="green" />
        <MetricCard label="Revoked or replaced" value={issued.filter(item => item.status === 'revoked' || item.status === 'superseded').length} sub="Traceable outcomes" icon="x-circle" color="red" />
        <MetricCard label="Audit events" value={audit.length} sub="Recorded actions" icon="clipboard" color="gray" />
      </div>

      <Tabs tabs={[{ id: 'summary', label: 'Management summary' }, { id: 'issuance', label: 'Issuance' }, { id: 'verification', label: 'Verification' }, { id: 'audit', label: 'Audit' }]} active={tab} onChange={setTab} />

      {tab === 'summary' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-4">
          {([['Issued by credential type', byType], ['Issued by department', byDepartment], ['Verification results', byResult], ['How documents were checked', byMethod]] as const).map(([title, data]) => {
            const total = data.reduce((sum, [, count]) => sum + count, 0) || 1;
            return (
              <Card key={title} className="p-5">
                <h3 className="font-bold text-[#082F4D] mb-3">{title}</h3>
                {data.length === 0 && <p className="text-sm text-[#9BA8B5]">No data in this period.</p>}
                <div className="space-y-2">
                  {data.map(([label, count]) => (
                    <div key={label}>
                      <div className="flex justify-between text-xs text-[#6B7A8D] mb-0.5 capitalize"><span>{label}</span><span>{count} · {Math.round((count / total) * 100)}%</span></div>
                      <div className="h-2 rounded-full bg-[#EEF2F7]"><div className="h-2 rounded-full bg-[#0A5FA3]" style={{ width: `${(count / total) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab !== 'summary' && (
        <Card className="mt-4 overflow-hidden overflow-x-auto">
          {tab === 'issuance' && (
            <table>
              <thead><tr><th>Document ID</th><th>Holder</th><th>Type</th><th>Issued</th><th>Status</th></tr></thead>
              <tbody>{credentials.slice(0, 50).map(item => <tr key={item.id}><td><code className="text-xs">{item.id}</code></td><td>{item.holder}</td><td>{item.type}</td><td className="text-xs">{item.issueDate ? stamp(item.issueDate) : '—'}</td><td><StatusBadge status={item.status} /></td></tr>)}</tbody>
            </table>
          )}
          {tab === 'verification' && (
            <table>
              <thead><tr><th>Time</th><th>Document</th><th>Method</th><th>Result</th><th>Checked by</th></tr></thead>
              <tbody>{verifications.slice(0, 50).map(record => <tr key={record.id}><td className="text-xs whitespace-nowrap">{stamp(record.at)}</td><td><code className="text-xs">{record.credentialId ?? record.input}</code></td><td className="text-xs uppercase">{record.method}</td><td><StatusBadge status={record.result === 'valid' ? 'verified' : record.result === 'not_found' ? 'not found' : record.result} /></td><td className="text-xs text-[#6B7A8D]">{record.verifier}</td></tr>)}</tbody>
            </table>
          )}
          {tab === 'audit' && (
            <table>
              <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
              <tbody>{audit.slice(-50).reverse().map(event => <tr key={event.id}><td className="text-xs whitespace-nowrap">{stamp(event.at)}</td><td>{event.actor}</td><td>{event.action}</td><td><code className="text-xs">{event.target}</code></td></tr>)}</tbody>
            </table>
          )}
          <p className="p-3 text-xs text-[#9BA8B5] border-t border-[#D7DEE7]">Showing up to 50 rows here. The export contains every row in the period.</p>
        </Card>
      )}

      <div className="mt-4 flex gap-2 flex-wrap">
        <Button variant="outline" onClick={() => navigate('inst-verifications')}>Open verification history</Button>
        <Button variant="outline" onClick={() => navigate('inst-audit')}>Open complete audit trail</Button>
      </div>

      <Card className="mt-5 p-5">
        <h3 className="font-bold text-[#082F4D] mb-3">Generated reports</h3>
        <div className="space-y-2">{generated.slice(0, 6).map(item => <div key={item} className="p-3 border border-[#D7DEE7] rounded-lg text-sm text-[#6B7A8D]">{item}</div>)}</div>
      </Card>

      {scheduleOpen && (
        <Modal title="Schedule report distribution" onClose={() => setScheduleOpen(false)}
          actions={<><Button variant="outline" onClick={() => setScheduleOpen(false)}>Cancel</Button><Button disabled={!/^\S+@\S+\.\S+(,\s*\S+@\S+\.\S+)*$/.test(distribution)} onClick={() => { setScheduleOpen(false); setScheduled(`${frequency} ${tab === 'summary' ? 'management summary' : tab} report scheduled for ${distribution}.`); }}>Save schedule</Button></>}>
          <div className="space-y-4">
            <Input label="Distribution list" value={distribution} onChange={setDistribution} hint="Separate several email addresses with commas." />
            <div><label className="block text-sm font-semibold mb-1" htmlFor="freq">Frequency</label><select id="freq" value={frequency} onChange={e => setFrequency(e.target.value)} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg bg-white"><option>Monthly</option><option>Weekly</option><option>Quarterly</option></select></div>
            <Alert type="info" message="Each report covers the previous period and arrives as an attachment in the format you chose." />
          </div>
        </Modal>
      )}
    </div>
  );
}
