"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { sendSupportMessage } from "@/lib/services/support";
import { showToast } from "@/lib/toast";

export default function SupportContactPanel() {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!subject.trim() || body.trim().length < 10) {
      showToast("Please add a subject and a message (at least 10 characters).", "error");
      return;
    }
    setLoading(true);
    try {
      await sendSupportMessage({ subject: subject.trim(), body: body.trim() });
      setSent(true);
      setSubject("");
      setBody("");
      showToast("Message sent — DDVS admin will be notified.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not send message", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setSent(false);
        }}
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-12 w-12 items-center justify-center gap-2 rounded-full bg-brand-700 text-sm font-semibold text-white shadow-lg hover:bg-brand-800 transition-colors sm:h-auto sm:w-auto sm:px-4 sm:py-3 md:right-6 lg:bottom-6"
        aria-label="Want to talk to admin?"
      >
        <span aria-hidden className="text-lg">💬</span>
        <span className="hidden sm:inline">Want to talk to admin?</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            className="absolute inset-0 bg-slate-900/40"
            aria-label="Close"
            onClick={() => setOpen(false)}
          />
          <div className="relative w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Talk to DDVS Admin</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Billing, enterprise plans, technical help — we get your message in the admin portal and by email.
                </p>
              </div>
              <button
                type="button"
                className="text-slate-400 hover:text-slate-600 text-xl leading-none"
                onClick={() => setOpen(false)}
                aria-label="Close panel"
              >
                ×
              </button>
            </div>

            {sent ? (
              <div className="mt-5 rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800">
                <p className="font-semibold">Message delivered</p>
                <p className="mt-1">Our team will review it and follow up in the portal and on your institution email.</p>
                <Link href="/dashboard/messages" className="btn btn-primary mt-4 w-full text-center">
                  View my messages
                </Link>
                <button type="button" className="btn btn-outline mt-2 w-full" onClick={() => setOpen(false)}>
                  Close
                </button>
              </div>
            ) : (
              <form className="mt-5 space-y-3" onSubmit={onSubmit}>
                <div>
                  <label className="label" htmlFor="support-subject">Subject</label>
                  <input
                    id="support-subject"
                    className="input w-full"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Upgrade to Professional plan"
                    maxLength={200}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="support-body">Your message</label>
                  <textarea
                    id="support-body"
                    className="input w-full min-h-[120px] resize-y"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Tell us what you need…"
                    maxLength={5000}
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary w-full" disabled={loading}>
                  {loading ? "Sending…" : "Send to admin"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
