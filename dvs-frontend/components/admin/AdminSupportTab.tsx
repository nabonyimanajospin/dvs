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
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageHeader
            title="Institution Messages"
            subtitle="Support and inquiry messages sent by institution administrators via DDVS support."
          />
          {unreadCount > 0 && (
            <span className="badge badge-amber shrink-0 font-bold">
              {unreadCount} unread
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Messages List */}
        <div className="card max-h-[560px] overflow-y-auto p-0">
          <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/50">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Inbox ({messages.length})
            </p>
          </div>
          {messages.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400" aria-hidden>
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75" />
                </svg>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-700">No support messages yet</p>
              <p className="mt-1 text-xs text-slate-400">Messages sent by institutions will appear here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {messages.map((msg) => {
                const isUnread = msg.status === "open" && !msg.admin_read_at;
                const isSelected = selected?.id === msg.id;
                return (
                  <li key={msg.id}>
                    <button
                      type="button"
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        isSelected
                          ? "bg-brand-50/80 border-l-4 border-brand-600 pl-3"
                          : isUnread
                          ? "bg-amber-50/40 hover:bg-slate-50"
                          : "hover:bg-slate-50"
                      }`}
                      onClick={() => void openMessage(msg)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-sm ${isUnread ? "font-bold text-slate-900" : "font-medium text-slate-700"}`}>
                          {msg.subject}
                        </p>
                        {isUnread && (
                          <span className="shrink-0 badge badge-amber text-[10px]">
                            UNREAD
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        <span className="font-semibold text-slate-700">{msg.institution_name}</span> ·{" "}
                        {new Date(msg.created_at).toLocaleDateString()}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Selected Message Detail View */}
        <div className="card min-h-[320px]">
          {selected ? (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Subject</p>
                  <h3 className="text-base font-bold text-slate-900 mt-0.5">{selected.subject}</h3>
                </div>
                <a
                  href={`mailto:${selected.sender_email}?subject=${encodeURIComponent("Re: " + selected.subject)}`}
                  className="btn btn-primary text-xs py-1.5 px-3 shrink-0"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                    <path d="M3 4a2 2 0 00-2 2v1.161l8.441 4.221a1.25 1.25 0 001.118 0L19 7.162V6a2 2 0 00-2-2H3z" />
                    <path d="M19 8.839l-7.77 3.885a2.75 2.75 0 01-2.46 0L1 8.839V14a2 2 0 002 2h14a2 2 0 002-2V8.839z" />
                  </svg>
                  Reply by Email
                </a>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                <div>
                  <p className="font-bold uppercase tracking-widest text-[10px] text-slate-400">Institution</p>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {selected.institution_name}
                    {selected.institution_code ? ` (${selected.institution_code})` : ""}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-widest text-[10px] text-slate-400">From Email</p>
                  <p className="font-semibold text-slate-800 mt-0.5">{selected.sender_email}</p>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Message Body</p>
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-slate-700 whitespace-pre-wrap leading-relaxed text-sm">
                  {selected.body}
                </div>
              </div>

              {markingId === selected.id && (
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  Marking as read…
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400" aria-hidden>
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 0 1 .865-.501 48.172 48.172 0 0 0 3.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
                </svg>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-700">Select a message</p>
              <p className="mt-1 text-xs text-slate-400">Click any message from the inbox list to read and reply.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
