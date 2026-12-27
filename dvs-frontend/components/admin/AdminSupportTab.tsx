"use client";

import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { deleteSupportMessage, getAdminSupportMessages, markSupportMessageRead, replyToSupportMessage, type SupportMessage } from "@/lib/services/support";
import { showToast } from "@/lib/toast";

function ReplyDropdown({ email, subject }: { email: string; subject: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const reSubject = encodeURIComponent("Re: " + subject);
  const mailtoUrl = `mailto:${email}?subject=${reSubject}`;
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${reSubject}`;
  const outlookUrl = `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(email)}&subject=${reSubject}`;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleDefaultReply() {
    try {
      await navigator.clipboard.writeText(email);
      showToast(`Copied ${email} to clipboard! Opening email app...`, "success");
    } catch {
      showToast(`Replying to ${email}...`, "info");
    }
    window.location.href = mailtoUrl;
  }

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(email);
      showToast(`Copied email address: ${email}`, "success");
    } catch {
      showToast(`Email: ${email}`, "info");
    }
    setOpen(false);
  }

  return (
    <div className="relative shrink-0" ref={ref}>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => void handleDefaultReply()}
          className="btn btn-primary text-xs py-1.5 px-3 rounded-r-none border-r border-brand-800"
          title="Open email app and copy address to clipboard"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
            <path d="M3 4a2 2 0 00-2 2v1.161l8.441 4.221a1.25 1.25 0 001.118 0L19 7.162V6a2 2 0 00-2-2H3z" />
            <path d="M19 8.839l-7.77 3.885a2.75 2.75 0 01-2.46 0L1 8.839V14a2 2 0 002 2h14a2 2 0 002-2V8.839z" />
          </svg>
          Reply by Email
        </button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="btn btn-primary text-xs py-1.5 px-2 rounded-l-none"
          aria-label="More reply options"
          aria-expanded={open}
        >
          <svg className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
            <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        </button>
      </div>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-lg text-xs">
          <a
            href={gmailUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <span className="font-bold text-red-600">G</span>
            <span>Reply with Gmail Web ↗</span>
          </a>
          <a
            href={outlookUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <span className="font-bold text-blue-600">O</span>
            <span>Reply with Outlook Web ↗</span>
          </a>
          <button
            type="button"
            onClick={() => void handleCopyEmail()}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-slate-700 hover:bg-slate-50 transition-colors border-t border-slate-100"
          >
            <svg className="h-3.5 w-3.5 text-slate-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M8 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z" />
              <path d="M6 3a2 2 0 00-2 2v11a2 2 0 002 2h8a2 2 0 002-2V5a2 2 0 00-2-2 3 3 0 01-3 3H9a3 3 0 01-3-3z" />
            </svg>
            <span>Copy Email Address</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminSupportTab() {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SupportMessage | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replying, setReplying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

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
    setReplyBody("");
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

  async function sendReply() {
    if (!selected || replyBody.trim().length < 10) {
      showToast("Write a reply of at least 10 characters.", "error");
      return;
    }
    setReplying(true);
    try {
      const updated = await replyToSupportMessage(selected.id, replyBody.trim());
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setSelected(updated);
      setReplyBody("");
      showToast("Reply sent to the institution portal and the sender’s email.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send reply", "error");
    } finally {
      setReplying(false);
    }
  }

  async function removeSelected() {
    if (!selected) return;
    setDeleting(true);
    try {
      await deleteSupportMessage(selected.id);
      const wasUnread = selected.status === "open" && !selected.admin_read_at;
      setMessages((prev) => prev.filter((m) => m.id !== selected.id));
      if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1));
      setSelected(null);
      setConfirmDelete(false);
      showToast("The message was deleted.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete the message", "error");
    } finally {
      setDeleting(false);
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
          <PageHeader as="h2"
            title="Institution Messages"
            subtitle="Support messages from institution staff. Reply in DDVS; email remains available as a secondary option."
          />
          {unreadCount > 0 && (
            <span className="badge badge-amber shrink-0 font-bold">
              {unreadCount} unread
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 min-w-0 gap-4 lg:grid-cols-2">
        {/* Messages List */}
        <div className="card min-w-0 max-h-[560px] overflow-y-auto p-0">
          <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/50">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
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
                        <p className={`text-sm break-words ${isUnread ? "font-bold text-slate-900" : "font-medium text-slate-700"}`}>
                          {msg.subject}
                        </p>
                        {isUnread && (
                          <span className="shrink-0 badge badge-amber text-[11px]">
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
        <div className="card min-h-[320px] min-w-0">
          {selected ? (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Subject</p>
                  <h3 className="text-base font-bold text-slate-900 mt-0.5 break-words">{selected.subject}</h3>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <ReplyDropdown email={selected.sender_email} subject={selected.subject} />
                  <button type="button" className="btn-danger-outline px-3 py-1.5 text-xs" onClick={() => setConfirmDelete(true)}>
                    Delete
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold uppercase tracking-[0.06em] text-[11px] text-slate-500">Institution</p>
                  <p className="font-semibold text-slate-800 mt-0.5 break-words">
                    {selected.institution_name}
                    {selected.institution_code ? ` (${selected.institution_code})` : ""}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="font-semibold uppercase tracking-[0.06em] text-[11px] text-slate-500">From</p>
                  <p className="font-semibold text-slate-800 mt-0.5 break-words">{selected.sender_email}</p>
                  {selected.sender_role ? (
                    <span className="badge badge-slate mt-1">{selected.sender_role.replace(/_/g, " ")}</span>
                  ) : null}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 mb-1.5">Message Body</p>
                <div data-testid="support-message-body" className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 text-slate-700 whitespace-pre-wrap break-words leading-relaxed text-sm">
                  {selected.body}
                </div>
              </div>

              {(selected.replies ?? []).length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Replies</p>
                  {selected.replies!.map((reply) => (
                    <div key={reply.id} className="rounded-lg border border-brand-100 bg-brand-50/40 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {reply.author_role.replace(/_/g, " ")}
                        {reply.created_at ? ` · ${new Date(reply.created_at).toLocaleString()}` : ""}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-slate-800">{reply.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <form
                className="space-y-2 border-t border-slate-100 pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendReply();
                }}
              >
                <label className="label" htmlFor="admin-support-reply">Reply in DDVS</label>
                <textarea
                  id="admin-support-reply"
                  className="input w-full min-h-[100px] resize-y"
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write a reply the institution will see in the portal…"
                  maxLength={5000}
                />
                <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={replying}>
                  {replying ? "Sending…" : "Send reply"}
                </button>
              </form>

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

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this message?"
        message="The message and every reply under it are removed for you and for the institution. This cannot be undone. The audit log keeps who deleted it and its subject, but not its text."
        confirmLabel="Delete message"
        danger
        busy={deleting}
        onConfirm={() => void removeSelected()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
