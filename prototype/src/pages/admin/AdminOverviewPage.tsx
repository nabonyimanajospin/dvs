import React, { useState } from 'react';
import { MetricCard, Card, Icon, Button, StatusBadge } from '../../components/ui';
import { DEMO_PAYMENTS } from '../../data/mockData';
import { usePlatform } from '../../data/platformStore';

export default function AdminOverviewPage({ navigate }: { navigate: (p: string) => void }) {
  const [institutionFilter, setInstitutionFilter] = useState('All institutions');
  const [period, setPeriod] = useState('Last 30 days');
  const platform = usePlatform();
  const institutions = platform.institutions;
  const pending = institutions.filter(i => i.status === 'pending');
  const alerts = platform.credentials.filter(item => item.recordTampered).length;
  const pendingPayments = DEMO_PAYMENTS.filter(p => p.status === 'pending');

  return (
    <div>
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-[#082F4D]">Platform Overview</h1>
          <p className="text-sm text-[#6B7A8D]">DDVS administration · {new Date().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
        </div>
        <div className="flex gap-2">
          <select value={institutionFilter} onChange={e => setInstitutionFilter(e.target.value)} className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm"><option>All institutions</option><option>Kigali Learning Institute</option><option>Rwanda Polytechnic University</option></select>
          <select value={period} onChange={e => setPeriod(e.target.value)} className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm"><option>Last 30 days</option><option>Last 6 months</option><option>This year</option></select>
        </div>
      </div>
      <div className="mb-5"><div className={`p-3 border rounded-lg flex items-center gap-2 text-sm ${alerts ? 'bg-red-50 border-red-200 text-red-800' : 'bg-green-50 border-green-200 text-green-800'}`}><Icon name={alerts ? 'alert' : 'shield-check'} size={16} />Tamper monitoring: {alerts} unresolved alert{alerts === 1 ? '' : 's'} · Automated integrity services operational</div></div>

      {(alerts > 0 || platform.maintenance || pending.length > 0) && (
        <div className="mb-5 space-y-2">
          {pending.length > 0 && <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm"><span>{pending.length} institution application{pending.length === 1 ? '' : 's'} waiting for review</span><button onClick={() => navigate('admin-institutions')} className="text-xs font-semibold text-[#0A5FA3] hover:underline">Review →</button></div>}
          {alerts > 0 && <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm"><span>{alerts} credential{alerts === 1 ? '' : 's'} flagged as tampered</span><button onClick={() => navigate('admin-documents')} className="text-xs font-semibold text-[#0A5FA3] hover:underline">Look →</button></div>}
          {platform.maintenance && <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm"><span>Maintenance mode is on. Issuing is paused.</span><button onClick={() => navigate('admin-system')} className="text-xs font-semibold text-[#0A5FA3] hover:underline">Open →</button></div>}
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard label="Total Institutions" value={institutions.length} sub="All statuses" icon="building" color="blue" onClick={() => navigate('admin-institutions')} />
        <MetricCard label="Pending Applications" value={pending.length} sub="Awaiting review" icon="clock" color="amber" onClick={() => navigate('admin-institutions')} />
        <MetricCard label="Global Credentials" value={platform.credentials.length} sub="All institutions" icon="document-check" color="green" onClick={() => navigate('admin-documents')} />
        <MetricCard label="Payment Claims" value={pendingPayments.length} sub="Awaiting confirmation" icon="credit_card" color="amber" onClick={() => navigate('admin-payments')} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pending applications */}
        <Card>
          <div className="px-5 py-4 border-b border-[#D7DEE7] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#082F4D]">Pending institution applications</h3>
            <button onClick={() => navigate('admin-institutions')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">View all</button>
          </div>
          <div className="divide-y divide-[#F4F6F8]">
            {pending.map(inst => (
              <div key={inst.id} className="flex items-center gap-3 px-5 py-3">
                <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center text-amber-700 text-xs font-bold shrink-0">{inst.code}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#0C1B2A] truncate">{inst.name}</p>
                  <p className="text-xs text-[#9BA8B5]">Applied {inst.appliedDate}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => navigate('admin-institutions')}>Review</Button>
              </div>
            ))}
          </div>
        </Card>

        {/* Pending payments */}
        <Card>
          <div className="px-5 py-4 border-b border-[#D7DEE7] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#082F4D]">Pending payment claims</h3>
            <button onClick={() => navigate('admin-payments')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">View all</button>
          </div>
          <div className="divide-y divide-[#F4F6F8]">
            {pendingPayments.map(pmt => (
              <div key={pmt.id} className="flex items-center gap-3 px-5 py-3">
                <div className="w-9 h-9 rounded-lg bg-[#EEF8FF] flex items-center justify-center text-[#0A5FA3] shrink-0">
                  <Icon name="credit_card" size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#0C1B2A] truncate">{pmt.institution}</p>
                  <p className="text-xs text-[#9BA8B5]">{pmt.plan} · {pmt.amount.toLocaleString()} RWF · {pmt.submittedDate}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => navigate('admin-payments')}>Review</Button>
              </div>
            ))}
            {pendingPayments.length === 0 && (
              <div className="py-6 text-center text-sm text-[#9BA8B5]">No pending payment claims.</div>
            )}
          </div>
        </Card>

        {/* Recent activity */}
        <Card>
          <div className="px-5 py-4 border-b border-[#D7DEE7]">
            <h3 className="text-sm font-bold text-[#082F4D]">Recent platform activity</h3>
          </div>
          <div className="px-5 py-3 space-y-3">
            {platform.events.filter(event => event.institution === 'Platform' || event.category === 'security').slice(-6).reverse().map(event => ({ action: event.action, target: event.target, time: new Date(event.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }), icon: event.category === 'security' ? 'shield' : event.action.includes('rejected') || event.action.includes('suspended') ? 'x-circle' : event.action.includes('approved') ? 'check-circle' : 'bell', color: event.category === 'security' ? 'text-amber-600' : event.action.includes('rejected') || event.action.includes('suspended') ? 'text-red-500' : 'text-green-600' })).map((item, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <Icon name={item.icon} size={14} className={`${item.color} mt-0.5 shrink-0`} />
                <div>
                  <p className="text-sm font-medium text-[#0C1B2A]">{item.action}</p>
                  <p className="text-xs text-[#9BA8B5]">{item.target} · {item.time}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Institution summary */}
        <Card>
          <div className="px-5 py-4 border-b border-[#D7DEE7]">
            <h3 className="text-sm font-bold text-[#082F4D]">Institution summary</h3>
          </div>
          <div className="p-5">
            {[
              { label: 'Approved', count: institutions.filter(i => i.status === 'approved').length, color: 'bg-green-500' },
              { label: 'Pending', count: institutions.filter(i => i.status === 'pending').length, color: 'bg-amber-500' },
              { label: 'Suspended', count: institutions.filter(i => i.status === 'suspended').length, color: 'bg-red-500' },
            ].map(item => (
              <div key={item.label} className="flex items-center gap-3 mb-3">
                <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.color}`} />
                <span className="text-sm text-[#6B7A8D] flex-1">{item.label}</span>
                <span className="text-sm font-bold text-[#082F4D]">{item.count}</span>
                <div className="w-24 h-1.5 bg-[#F4F6F8] rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${item.color}`} style={{ width: `${(item.count / institutions.length) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
