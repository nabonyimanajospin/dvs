import React, { useState } from 'react';
import { Alert, Button, Card, Input, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { institutionReply, sendMessage, usePlatform } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function SupportPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const tickets = platform.messages.filter(item => item.institution === 'KLI');
  const [open, setOpen] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [reply, setReply] = useState('');
  const [form, setForm] = useState({ subject: '', message: '' });
  const viewing = tickets.find(item => item.id === viewId) ?? null;

  return (
    <div>
      <PageHeader
        title="Support"
        description="Get help from the DDVS platform team and follow the answers."
        action={<Button icon="plus" onClick={() => setOpen(true)}>New support request</Button>}
      />
      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 lg:col-span-2">
          <h3 className="text-sm font-bold text-[#082F4D] mb-4">Your requests</h3>
          <div className="space-y-3">
            {tickets.map(ticket => {
              const last = ticket.thread[ticket.thread.length - 1];
              const answered = last.from === 'platform';
              return (
                <div key={ticket.id} className="p-4 border border-[#D7DEE7] rounded-xl flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2"><StatusBadge status={answered ? 'confirmed' : 'pending'} /><span className="text-xs text-[#6B7A8D]">{answered ? 'Answered' : 'Waiting for the platform team'}</span></div>
                    <p className="text-sm font-semibold text-[#082F4D] mt-1 truncate">{ticket.subject}</p>
                    <p className="text-xs text-[#9BA8B5]">Updated {stamp(last.at)}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => { setViewId(ticket.id); setReply(''); }}>View conversation</Button>
                </div>
              );
            })}
            {tickets.length === 0 && <p className="text-sm text-[#9BA8B5] text-center py-8">No requests yet. Use "New support request" to ask the platform team.</p>}
          </div>
        </Card>
        <Card className="p-5 h-fit">
          <h3 className="text-sm font-bold text-[#082F4D] mb-3">Quick help</h3>
          <div className="space-y-2">
            <Button variant="outline" className="w-full" onClick={() => navigate('how-it-works')}>How DDVS works</Button>
            <Button variant="outline" className="w-full" onClick={() => navigate('inst-billing')}>Billing and plans</Button>
            <Button variant="outline" className="w-full" onClick={() => navigate('inst-bulk')}>Issue a whole class</Button>
          </div>
          <p className="text-xs text-[#6B7A8D] mt-4">Urgent security issue? Call +250 788 100 200.</p>
        </Card>
      </div>

      {open && (
        <Modal title="New support request" onClose={() => setOpen(false)}
          actions={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={form.subject.trim().length < 3 || form.message.trim().length < 10} onClick={() => { sendMessage({ from: 'Dr. Jean-Paul Habimana', institution: 'KLI', subject: form.subject.trim(), text: form.message.trim() }); setForm({ subject: '', message: '' }); setOpen(false); setNotice('Your request was sent. The platform team answers within one working day, and the answer appears here.'); }}>Send request</Button></>}>
          <div className="space-y-4">
            <Input label="Subject" value={form.subject} onChange={subject => setForm(f => ({ ...f, subject }))} required />
            <div>
              <label className="block text-sm font-semibold text-[#0C1B2A] mb-1" htmlFor="support-message">Message (at least 10 characters)</label>
              <textarea id="support-message" value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} rows={5} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm resize-none" />
            </div>
          </div>
        </Modal>
      )}

      {viewing && (
        <Modal title={viewing.subject} size="lg" onClose={() => setViewId(null)}
          actions={<><Button variant="outline" onClick={() => setViewId(null)}>Close</Button><Button disabled={reply.trim().length < 2} onClick={() => { institutionReply(viewing.id, reply.trim(), 'Dr. Jean-Paul Habimana'); setReply(''); }}>Send reply</Button></>}>
          <div className="space-y-3 max-h-72 overflow-y-auto mb-4">
            {viewing.thread.map((entry, index) => (
              <div key={index} className={`rounded-lg p-3 text-sm ${entry.from === 'platform' ? 'bg-[#EEF8FF] border border-[#C0DEFF] mr-8' : 'bg-[#F4F6F8] ml-8'}`}>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-1">{entry.from === 'platform' ? 'DDVS support' : 'You'} · {stamp(entry.at)}</p>
                <p className="text-[#0C1B2A]">{entry.text}</p>
              </div>
            ))}
          </div>
          <label className="block text-sm font-semibold mb-1" htmlFor="support-reply">Reply</label>
          <textarea id="support-reply" value={reply} onChange={event => setReply(event.target.value)} rows={3} className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm resize-none" />
        </Modal>
      )}
    </div>
  );
}
