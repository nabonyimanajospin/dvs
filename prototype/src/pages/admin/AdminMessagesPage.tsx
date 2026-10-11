import React, { useState } from 'react';
import { PageHeader, Button, Card, SearchBar } from '../../components/ui';
import { markMessageRead, replyToMessage, usePlatform } from '../../data/platformStore';

const stamp = (value: string) => new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AdminMessagesPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [reply, setReply] = useState('');

  const messages = platform.messages.filter(item => `${item.from} ${item.institution} ${item.subject}`.toLowerCase().includes(search.toLowerCase()) && (filter === 'all' || !item.read));
  const selected = platform.messages.find(item => item.id === selectedId) ?? null;
  const unread = platform.messages.filter(item => !item.read).length;

  return (
    <div>
      <PageHeader title="Institution Messages" description={`${unread} unread message${unread === 1 ? '' : 's'}. Answers reach the institution's Support screen.`} />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="min-w-64 flex-1"><SearchBar value={search} onChange={setSearch} placeholder="Search by sender, institution or subject…" /></div>
        {(['all', 'unread'] as const).map(value => (
          <button key={value} onClick={() => setFilter(value)} className={`px-3 py-1.5 rounded-lg text-sm font-semibold capitalize ${filter === value ? 'bg-[#0A5FA3] text-white' : 'bg-white border border-[#D7DEE7] text-[#6B7A8D]'}`}>{value}{value === 'unread' ? ` (${unread})` : ''}</button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 space-y-2 max-h-[70vh] overflow-y-auto">
          {messages.map(message => (
            <button key={message.id} onClick={() => { setSelectedId(message.id); markMessageRead(message.id); setReply(''); }}
              className={`w-full text-left rounded-xl border p-4 transition ${selected?.id === message.id ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7] bg-white hover:border-[#0A5FA3]/40'}`}>
              <div className="flex items-center justify-between gap-2">
                <p className={`text-sm ${message.read ? 'font-medium' : 'font-bold'} text-[#082F4D] truncate`}>{message.subject}</p>
                {!message.read && <span className="w-2 h-2 rounded-full bg-[#0A5FA3] shrink-0" aria-label="Unread" />}
              </div>
              <p className="text-xs text-[#6B7A8D] mt-0.5">{message.from} · {message.institution}</p>
              <p className="text-xs text-[#9BA8B5] mt-1 line-clamp-2">{message.thread[message.thread.length - 1].text}</p>
              <p className="text-[10px] text-[#9BA8B5] mt-1">{stamp(message.thread[message.thread.length - 1].at)}</p>
            </button>
          ))}
          {messages.length === 0 && <p className="text-center py-10 text-sm text-[#9BA8B5]">No messages here.</p>}
        </div>

        <Card className="lg:col-span-3 p-5">
          {selected ? (
            <>
              <h2 className="text-base font-bold text-[#082F4D]">{selected.subject}</h2>
              <p className="text-xs text-[#6B7A8D] mb-4">{selected.from} · {selected.institution}</p>
              <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
                {selected.thread.map((entry, index) => (
                  <div key={index} className={`rounded-lg p-3 text-sm ${entry.from === 'platform' ? 'bg-[#EEF8FF] border border-[#C0DEFF] ml-8' : 'bg-[#F4F6F8] mr-8'}`}>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-1">{entry.from === 'platform' ? 'DDVS support' : selected.from} · {stamp(entry.at)}</p>
                    <p className="text-[#0C1B2A]">{entry.text}</p>
                  </div>
                ))}
              </div>
              <label className="block text-sm font-semibold mt-4 mb-1" htmlFor="reply">Your answer</label>
              <textarea id="reply" value={reply} onChange={event => setReply(event.target.value)} rows={3} placeholder="Write a clear answer. The institution sees it on its Support screen." className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm resize-none" />
              <div className="flex items-center justify-between mt-2">
                <button onClick={() => navigate('admin-institutions')} className="text-xs text-[#0A5FA3] font-semibold hover:underline">Open the institution →</button>
                <Button disabled={reply.trim().length < 3} onClick={() => { replyToMessage(selected.id, reply.trim()); setReply(''); }}>Send answer</Button>
              </div>
            </>
          ) : <p className="text-sm text-[#9BA8B5]">Choose a message to read the conversation and answer it.</p>}
        </Card>
      </div>
    </div>
  );
}
