"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";
import {
  listMySupportMessages,
  markMySupportRepliesRead,
  type SupportMessage,
} from "@/lib/services/support";
import { showToast } from "@/lib/toast";

export default function MySupportMessagesPage() {
  const { user } = useDashboardAuth();
  const role = getEffectiveRole(user);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SupportMessage | null>(null);

  async function load() {
    setLoading(true);
    try {
      const rows = await listMySupportMessages();
      setMessages(rows);
      setSelected((prev) => (prev ? rows.find((m) => m.id === prev.id) ?? prev : rows[0] ?? null));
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
    if ((msg.unread_reply_count ?? 0) > 0) {
      try {
        const updated = await markMySupportRepliesRead(msg.id);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setSelected(updated);
      } catch {
        /* non-blocking */
      }
    }
  }

  if (role !== "institution_admin" && role !== "registrar" && role !== "auditor") {
    return null;
  }

  if (loading) {
    return (
      <div className="container-page py-8">
        <TableSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="container-page py-8 space-y-4">
      <div className="card">
        <PageHeader
          title="My messages"
          subtitle="Messages you sent to DDVS admin, and replies posted in the portal. To follow up, send a new message."
        />
      </div>

      <div className="grid grid-cols-1 min-w-0 gap-4 lg:grid-cols-2">
        <div className="card min-w-0 max-h-[560px] overflow-y-auto p-0">
          <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/50">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              History ({messages.length})
            </p>
          </div>
          {messages.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-slate-500">
              No messages yet. Use “Want to talk to admin?” to send one.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {messages.map((msg) => {
                const unread = (msg.unread_reply_count ?? 0) > 0;
                const isSelected = selected?.id === msg.id;
                return (
                  <li key={msg.id}>
                    <button
                      type="button"
                      className={`w-full min-w-0 text-left px-4 py-3.5 ${
                        isSelected ? "bg-brand-50/80 border-l-4 border-brand-600 pl-3" : "hover:bg-slate-50"
                      }`}
                      onClick={() => void openMessage(msg)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-sm break-words ${unread ? "font-bold text-slate-900" : "font-medium text-slate-700"}`}>
                          {msg.subject}
                        </p>
                        {unread ? <span className="badge badge-amber text-[11px] shrink-0">REPLY</span> : null}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{new Date(msg.created_at).toLocaleString()}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card min-h-[320px] min-w-0">
          {selected ? (
            <div className="space-y-4 text-sm">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Subject</p>
                <h3 className="text-base font-bold text-slate-900 mt-0.5 break-words">{selected.subject}</h3>
                <p className="text-xs text-slate-500 mt-1">Status: {selected.status}</p>
              </div>
              <div data-testid="my-support-message-body" className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 whitespace-pre-wrap break-words text-slate-700">
                {selected.body}
              </div>
              {(selected.replies ?? []).length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Admin replies</p>
                  {selected.replies!.map((reply) => (
                    <div key={reply.id} className="rounded-lg border border-brand-100 bg-brand-50/40 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {reply.created_at ? new Date(reply.created_at).toLocaleString() : "Reply"}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-slate-800">{reply.body}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No reply yet. Follow up by sending a new message.</p>
              )}
              <Link href="/dashboard" className="text-sm font-semibold text-brand-700 hover:underline">
                Back to dashboard
              </Link>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-16 text-center">Select a message to read the thread.</p>
          )}
        </div>
      </div>
    </div>
  );
}
