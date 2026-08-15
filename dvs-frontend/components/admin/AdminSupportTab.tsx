"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { getAdminSupportMessages, markSupportMessageRead, type SupportMessage } from "@/lib/services/support";
import { showToast } from "@/lib/toast";

export default function AdminSupportTab() {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SupportMessage | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await getAdminSupportMessages();
      setMessages(data.messages);
      setUnreadCount(data.unread_count);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load messages", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function openMessage(msg: SupportMessage) {
    setSelected(msg);
    if (msg.status === "open" && !msg.admin_read_at) {
      setMarkingId(msg.id);
      try {
        const updated = await markSupportMessageRead(msg.id);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setSelected(updated);
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        /* non-blocking */
      } finally {
        setMarkingId(null);
      }
    }
  }

  if (loading) {
    return (
      <div className="mt-4">
        <TableSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Institution messages"
        subtitle="Messages from institutions via “Want to talk to admin?” — also emailed to you."
      />

      {unreadCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>{unreadCount}</strong> unread message{unreadCount === 1 ? "" : "s"}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card max-h-[520px] overflow-y-auto">
          {messages.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No messages yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {messages.map((msg) => (
                <li key={msg.id}>
                  <button
                    type="button"
                    className={`w-full text-left px-3 py-3 hover:bg-slate-50 transition-colors ${
                      selected?.id === msg.id ? "bg-brand-50" : ""
                    }`}
                    onClick={() => void openMessage(msg)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-slate-800 text-sm">{msg.subject}</p>
                      {msg.status === "open" && !msg.admin_read_at && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          NEW
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {msg.institution_name} · {new Date(msg.created_at).toLocaleString()}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card min-h-[280px]">
          {selected ? (
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Subject</p>
                <p className="font-semibold text-slate-900">{selected.subject}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Institution</p>
                <p className="text-slate-700">
                  {selected.institution_name}
                  {selected.institution_code ? ` (${selected.institution_code})` : ""}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">From</p>
                <p className="text-slate-700">{selected.sender_email}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Message</p>
                <p className="whitespace-pre-wrap text-slate-700 leading-relaxed">{selected.body}</p>
              </div>
              {markingId === selected.id && (
                <p className="text-xs text-slate-400">Marking as read…</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-8 text-center">Select a message to read.</p>
          )}
        </div>
      </div>
    </div>
  );
}
