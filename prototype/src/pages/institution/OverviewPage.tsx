import React, { useMemo, useState } from 'react';
import { MetricCard, Card, Icon, Button, Alert } from '../../components/ui';
import { usePlans } from '../../data/planStore';
import { isLive, markAnnouncementSeen, usePlatform } from '../../data/platformStore';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function lastSixMonths() {
  const out: { key: string; label: string }[] = [];
  const now = new Date();
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    out.push({ key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, label: MONTHS[date.getMonth()] });
  }
  return out;
}

export default function InstOverviewPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const plans = usePlans();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const growth = plans.find(plan => plan.name === 'Growth') ?? plans[0];

  const months = lastSixMonths();
  const issuedPerMonth = months.map(month => platform.credentials.filter(item => item.issueDate?.startsWith(month.key)).length);
  const verifiedPerMonth = months.map(month => platform.verifications.filter(record => record.at.startsWith(month.key)).length);
  const maxIssued = Math.max(1, ...issuedPerMonth);
  const maxVerified = Math.max(1, ...verifiedPerMonth);

  const thisMonth = months[months.length - 1].key;
  const usedThisMonth = platform.credentials.filter(item => item.issueDate?.startsWith(thisMonth)).length + 214; // earlier-in-month usage carried over from the demo base
  const limit = growth.docsPerMonth;
  const pending = platform.credentials.filter(item => item.status === 'pending').length;
  const issued = platform.credentials.filter(item => item.status === 'verified').length;
  const alerts = platform.credentials.filter(item => item.recordTampered).length;
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const checks30 = platform.verifications.filter(record => record.at >= monthAgo).length;
  const holders = new Set(platform.credentials.map(item => item.holderId)).size;
  const mix = {
    valid: platform.verifications.filter(record => record.result === 'valid').length,
    revoked: platform.verifications.filter(record => record.result === 'revoked').length,
    tampered: platform.verifications.filter(record => record.result === 'tampered').length,
    missing: platform.verifications.filter(record => record.result === 'not_found').length,
  };
  const mixTotal = Math.max(1, mix.valid + mix.revoked + mix.tampered + mix.missing);
  const announcements = platform.announcements.filter(item => isLive(item) && item.target !== 'public' && !dismissed.includes(item.id));
  const usedPercent = Math.min(100, Math.round((usedThisMonth / limit) * 100));

  const attention = [
    pending > 0 && { text: `${pending} credential${pending === 1 ? '' : 's'} waiting for your approval`, action: 'Review', page: 'inst-pending', tone: 'amber' },
    alerts > 0 && { text: `${alerts} credential${alerts === 1 ? '' : 's'} no longer match their signature`, action: 'Investigate', page: 'inst-validation', tone: 'red' },
    usedPercent >= 80 && { text: `You have used ${usedPercent}% of this month's ${limit} documents`, action: 'Plan', page: 'inst-billing', tone: 'amber' },
    { text: 'Your Growth plan renews in 18 days', action: 'Billing', page: 'inst-billing', tone: 'blue' },
  ].filter(Boolean) as { text: string; action: string; page: string; tone: string }[];

  return (
    <div>
      {platform.maintenance && <div className="mb-4"><Alert type="warning" message="Maintenance mode is on. Issuing is paused for everyone; public verification keeps working." /></div>}
      {announcements.map(item => (
        <div key={item.id} className="mb-3"><Alert type={item.severity === 'info' ? 'info' : item.severity === 'warning' ? 'warning' : 'error'} message={`${item.title}: ${item.message}`} onClose={() => { markAnnouncementSeen(item.id); setDismissed(list => [...list, item.id]); }} /></div>
      ))}

      <div className="flex items-start justify-between mt-2 mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#082F4D]">Kigali Learning Institute</h1>
          <p className="text-sm text-[#6B7A8D]">Growth plan, billed monthly · {usedThisMonth} of {limit} documents used this month</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate('inst-credentials')}>All credentials</Button>
          <Button onClick={() => navigate('inst-bulk')} icon="upload">Issue documents</Button>
        </div>
      </div>

      <Card className="p-4 mb-6">
        <h3 className="text-sm font-bold text-[#082F4D] mb-3">What needs your attention</h3>
        <div className="space-y-2">
          {attention.map(item => (
            <div key={item.text} className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${item.tone === 'red' ? 'border-red-200 bg-red-50' : item.tone === 'amber' ? 'border-amber-200 bg-amber-50' : 'border-[#D7DEE7] bg-[#F8FAFC]'}`}>
              <span className="text-sm text-[#0C1B2A]">{item.text}</span>
              <button onClick={() => navigate(item.page)} className="text-xs font-semibold text-[#0A5FA3] hover:underline whitespace-nowrap">{item.action} →</button>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <div className="flex justify-between text-xs text-[#6B7A8D] mb-1"><span>Monthly documents</span><span>{usedThisMonth} / {limit}</span></div>
          <div className="h-2 bg-[#EEF2F7] rounded-full overflow-hidden"><div className={`h-full rounded-full ${usedPercent >= 90 ? 'bg-red-500' : usedPercent >= 80 ? 'bg-amber-500' : 'bg-[#0A5FA3]'}`} style={{ width: `${usedPercent}%` }} /></div>
          <p className="text-[11px] text-[#9BA8B5] mt-1">The monthly limit is firm: a batch that would pass it is refused before anything is issued.</p>
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Issued credentials" value={issued} sub={`${platform.credentials.length} in the registry`} icon="document-check" color="blue" onClick={() => navigate('inst-credentials')} />
        <MetricCard label="Pending approvals" value={pending} sub="Awaiting review" icon="clock" color="amber" onClick={() => navigate('inst-pending')} />
        <MetricCard label="Verifications (30 days)" value={checks30} sub="Public checks" icon="shield-check" color="green" onClick={() => navigate('inst-verifications')} />
        <MetricCard label="Tamper alerts" value={alerts} sub={alerts ? 'Investigate now' : 'None open'} icon="alert" color={alerts ? 'red' : 'gray'} onClick={() => navigate('inst-validation')} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <h3 className="text-sm font-bold text-[#082F4D] mb-4">Documents issued, last 6 months</h3>
              <div className="flex items-end gap-2 h-32">
                {months.map((month, index) => (
                  <div key={month.key} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-xs text-[#9BA8B5]">{issuedPerMonth[index]}</span>
                    <div className="w-full rounded-t-md bg-[#0A5FA3]" style={{ height: `${Math.max(3, (issuedPerMonth[index] / maxIssued) * 88)}px` }} />
                    <span className="text-xs text-[#9BA8B5]">{month.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#082F4D] mb-4">Verifications, last 6 months</h3>
              <div className="flex items-end gap-2 h-32">
                {months.map((month, index) => (
                  <div key={month.key} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-xs text-[#9BA8B5]">{verifiedPerMonth[index]}</span>
                    <div className="w-full rounded-t-md bg-green-500" style={{ height: `${Math.max(3, (verifiedPerMonth[index] / maxVerified) * 88)}px` }} />
                    <span className="text-xs text-[#9BA8B5]">{month.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <h3 className="text-sm font-bold text-[#082F4D] mt-6 mb-2">What verifiers found</h3>
          <div className="flex h-3 rounded-full overflow-hidden bg-[#EEF2F7]">
            <div className="bg-green-500" style={{ width: `${(mix.valid / mixTotal) * 100}%` }} title={`Valid ${mix.valid}`} />
            <div className="bg-red-400" style={{ width: `${(mix.revoked / mixTotal) * 100}%` }} title={`Revoked ${mix.revoked}`} />
            <div className="bg-red-700" style={{ width: `${(mix.tampered / mixTotal) * 100}%` }} title={`Tampered ${mix.tampered}`} />
            <div className="bg-gray-400" style={{ width: `${(mix.missing / mixTotal) * 100}%` }} title={`Not found ${mix.missing}`} />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-[#6B7A8D]">
            <span><span className="inline-block w-2 h-2 rounded-full bg-green-500 mr-1" />Valid {mix.valid}</span>
            <span><span className="inline-block w-2 h-2 rounded-full bg-red-400 mr-1" />Revoked {mix.revoked}</span>
            <span><span className="inline-block w-2 h-2 rounded-full bg-red-700 mr-1" />Tampered {mix.tampered}</span>
            <span><span className="inline-block w-2 h-2 rounded-full bg-gray-400 mr-1" />Not found {mix.missing}</span>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#082F4D] mb-3">Recent activity</h3>
            <div className="space-y-3">
              {platform.events.slice(-5).reverse().map(event => (
                <div key={event.id} className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#0A5FA3] mt-1.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-[#0C1B2A]">{event.action}</p>
                    <p className="text-[10px] text-[#9BA8B5] break-all">{event.target} · {event.actor}</p>
                    <p className="text-[10px] text-[#9BA8B5]">{new Date(event.at).toLocaleString('en-GB')}</p>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => navigate('inst-audit')} className="text-xs text-[#0A5FA3] mt-3 hover:underline font-semibold">View audit trail →</button>
          </Card>
          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#082F4D] mb-2">Registry</h3>
            <div className="flex items-center gap-3 text-sm text-[#6B7A8D]"><Icon name="users" size={16} />{holders} holders with credentials</div>
            <button onClick={() => navigate('inst-holders')} className="text-xs text-[#0A5FA3] mt-2 hover:underline font-semibold">Open the student register →</button>
          </Card>
        </div>
      </div>
    </div>
  );
}
