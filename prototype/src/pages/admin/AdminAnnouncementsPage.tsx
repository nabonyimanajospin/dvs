import React, { useState } from 'react';
import { PageHeader, Button, StatusBadge, Icon, Card, Alert, Modal } from '../../components/ui';
import { INSTITUTION_COUNT, isLive, publishAnnouncement, usePlatform, withdrawAnnouncement, type Announcement } from '../../data/platformStore';

const TARGET_LABEL: Record<string, { label: string; color: string }> = {
  institutions: { label: 'Institution dashboards', color: 'text-[#0A5FA3] bg-[#EEF8FF] border-blue-200' },
  public: { label: 'Public website', color: 'text-green-700 bg-green-50 border-green-200' },
  all: { label: 'All — institutions + public', color: 'text-purple-700 bg-purple-50 border-purple-200' },
};

const SEVERITY = {
  info: { label: 'Information', color: 'text-[#0A5FA3] bg-[#EEF8FF] border-blue-200' },
  warning: { label: 'Warning', color: 'text-amber-700 bg-amber-50 border-amber-200' },
  critical: { label: 'Critical', color: 'text-red-700 bg-red-50 border-red-200' },
} as const;

const reach = (target: Announcement['target']) => (target === 'public' ? 'the public website only' : target === 'institutions' ? `${INSTITUTION_COUNT} institution dashboards` : `${INSTITUTION_COUNT} institution dashboards and the public website`);

export default function AdminAnnouncementsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const announcements = platform.announcements;
  const [showCreate, setShowCreate] = useState(false);
  const [preview, setPreview] = useState(false);
  const [withdrawModal, setWithdrawModal] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', message: '', expiry: '', target: 'institutions' as Announcement['target'], severity: 'info' as Announcement['severity'] });
  const [notice, setNotice] = useState('');
  const expiryPast = !!form.expiry && new Date(`${form.expiry}T23:59:59`).getTime() < Date.now();
  const reachText = `Will appear on ${reach(form.target)} from now ${form.expiry ? `until ${new Date(`${form.expiry}T18:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, 18:00` : 'until you withdraw it'}.`;

  const handlePublish = () => {
    publishAnnouncement({ title: form.title.trim(), message: form.message.trim(), target: form.target, severity: form.severity, expiresAt: form.expiry ? new Date(`${form.expiry}T18:00:00`).toISOString() : null });
    setNotice(`Published. ${reachText}`);
    setShowCreate(false);
    setPreview(false);
    setForm({ title: '', message: '', expiry: '', target: 'institutions', severity: 'info' });
  };

  const handleWithdraw = (id: string) => {
    withdrawAnnouncement(id);
    setNotice('Withdrawn. It disappeared from every dashboard immediately.');
    setWithdrawModal(null);
  };

  return (
    <div>
      <PageHeader
        title="Announcements"
        description="Publish notices to institution dashboards, the public website, or both. They appear as dismissible banners."
        action={<Button onClick={() => setShowCreate(true)} icon="plus">New announcement</Button>}
      />

      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}

      {/* Target explanation */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        {Object.entries(TARGET_LABEL).map(([key, val]) => (
          <div key={key} className={`px-3 py-2 rounded-lg border text-xs font-semibold ${val.color}`}>
            {val.label}
          </div>
        ))}
      </div>

      <div className="space-y-3">
        {announcements.map(ann => {
          const tgt = TARGET_LABEL[ann.target];
          return (
            <Card key={ann.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <StatusBadge status={ann.status === 'withdrawn' ? 'withdrawn' : isLive(ann) ? 'published' : 'expired'} />
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${SEVERITY[ann.severity].color}`}>{SEVERITY[ann.severity].label}</span>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${tgt.color}`}>{tgt.label}</span>
                    <p className="font-bold text-[#082F4D] text-sm">{ann.title}</p>
                  </div>
                  <p className="text-sm text-[#6B7A8D] mb-2">{ann.message}</p>
                  <div className="flex items-center gap-4 text-xs text-[#9BA8B5]">
                    <span>Published: {new Date(ann.publishedAt).toLocaleDateString('en-GB')}</span>
                    <span>{ann.expiresAt ? `Ends: ${new Date(ann.expiresAt).toLocaleDateString('en-GB')}` : 'No end date'}</span>
                    <span>Reaches: {reach(ann.target)}</span>
                    {ann.target !== 'public' && <span>Seen by {ann.seen} of {INSTITUTION_COUNT} institutions</span>}
                  </div>
                </div>
                {isLive(ann) && (
                  <Button variant="danger" size="sm" onClick={() => setWithdrawModal(ann.id)}>Withdraw</Button>
                )}
              </div>
            </Card>
          );
        })}
        {announcements.length === 0 && (
          <div className="text-center py-16 text-[#9BA8B5] text-sm">No announcements yet.</div>
        )}
      </div>

      {/* Create modal */}
      {showCreate && !preview && (
        <Modal title="New announcement" onClose={() => setShowCreate(false)} size="lg"
          actions={
            <>
              <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button variant="secondary" onClick={() => setPreview(true)}>Preview</Button>
              <Button disabled={form.title.trim().length < 3 || form.message.trim().length < 5 || expiryPast} onClick={handlePublish}>Publish now</Button>
            </>
          }>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Title <span className="text-red-500">*</span></label>
              <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Announcement title…"
                className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Message <span className="text-red-500">*</span></label>
              <textarea value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} rows={4}
                placeholder="Announcement message…"
                className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 resize-none" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Show on</label>
              <div className="grid grid-cols-3 gap-2">
                {(['institutions', 'public', 'all'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => setForm(f => ({ ...f, target: t }))}
                    className={`px-3 py-2.5 rounded-lg border text-sm font-semibold transition-all text-left
                      ${form.target === t ? 'border-[#0A5FA3] bg-[#EEF8FF] text-[#0A5FA3]' : 'border-[#D7DEE7] text-[#6B7A8D] hover:border-[#0A5FA3]/40'}`}
                  >
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <Icon name={t === 'institutions' ? 'building' : t === 'public' ? 'users' : 'bell'} size={13} />
                      {t === 'institutions' ? 'Institutions only' : t === 'public' ? 'Public website' : 'Both'}
                    </div>
                    <p className="text-xs opacity-60 leading-tight">{TARGET_LABEL[t].label}</p>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">How serious is it?</label>
              <div className="grid grid-cols-3 gap-2">
                {(['info', 'warning', 'critical'] as const).map(level => (
                  <button key={level} onClick={() => setForm(f => ({ ...f, severity: level }))} className={`px-3 py-2 rounded-lg border text-sm font-semibold ${form.severity === level ? 'border-[#0A5FA3] bg-[#EEF8FF] text-[#0A5FA3]' : 'border-[#D7DEE7] text-[#6B7A8D]'}`}>{SEVERITY[level].label}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="ann-expiry">Ends on (optional)</label>
              <input id="ann-expiry" type="date" value={form.expiry} onChange={e => setForm(f => ({ ...f, expiry: e.target.value }))}
                className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30" />
              {expiryPast && <p className="text-xs text-red-600 mt-1">That date has already passed.</p>}
            </div>
            <Alert type="info" message={reachText} />
          </div>
        </Modal>
      )}

      {/* Preview modal */}
      {showCreate && preview && (
        <Modal title="Preview announcement" onClose={() => setPreview(false)} size="lg"
          actions={
            <>
              <Button variant="outline" onClick={() => setPreview(false)}>← Edit</Button>
              <Button disabled={!form.title.trim() || !form.message.trim()} onClick={handlePublish}>Publish now</Button>
            </>
          }>
          <p className="text-xs text-[#6B7A8D] mb-3">Dismissible banner preview:</p>
          <div className="border border-[#D7DEE7] rounded-xl overflow-hidden">
            {(form.target === 'public' || form.target === 'all') && (
              <div className="bg-[#082F4D] text-white px-4 py-3 flex items-start gap-3">
                <Icon name="bell" size={16} className="text-white/70 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-bold">{form.title}</p>
                  <p className="text-xs text-white/70 mt-0.5">{form.message}</p>
                </div>
                <button onClick={() => setPreview(false)} className="text-white/50 hover:text-white"><Icon name="x" size={14} /></button>
              </div>
            )}
            {(form.target === 'institutions' || form.target === 'all') && (
              <div className="bg-[#EEF8FF] border-b border-blue-200 px-4 py-3 flex items-start gap-3">
                <Icon name="bell" size={16} className="text-[#0A5FA3] mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-bold text-[#082F4D]">{form.title}</p>
                  <p className="text-xs text-[#6B7A8D] mt-0.5">{form.message}</p>
                </div>
                <button onClick={() => setPreview(false)} className="text-[#9BA8B5] hover:text-[#0C1B2A]"><Icon name="x" size={14} /></button>
              </div>
            )}
          </div>
          <p className="text-xs text-[#9BA8B5] mt-2">Target: {TARGET_LABEL[form.target].label}</p>
        </Modal>
      )}

      {/* Withdraw modal */}
      {withdrawModal && (
        <Modal title="Withdraw announcement" onClose={() => setWithdrawModal(null)}
          actions={<><Button variant="outline" onClick={() => setWithdrawModal(null)}>Cancel</Button><Button variant="danger" onClick={() => handleWithdraw(withdrawModal)}>Withdraw</Button></>}>
          <p className="text-sm text-[#6B7A8D]">Withdrawing this announcement will immediately remove it from all targeted pages. Users who have already dismissed it will not see it again. This action is logged.</p>
        </Modal>
      )}
    </div>
  );
}
