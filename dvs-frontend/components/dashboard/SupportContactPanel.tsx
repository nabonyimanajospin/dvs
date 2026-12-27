"use client";

import { FormEvent, useId, useState } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { sendSupportMessage } from "@/lib/services/support";
import { showToast } from "@/lib/toast";

export default function SupportContactPanel() {
  // The page holds this twice (top bar, and under the content on a phone), so the field ids must differ.
  const id = useId();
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
        className="btn btn-outline gap-2 whitespace-nowrap text-sm"
      >
        <MessageCircle className="h-4 w-4 text-brand-700" aria-hidden="true" />
        Want to talk to admin?
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={loading}
        title="Talk to DDVS Admin"
        description="Billing, enterprise plans, technical help: we get your message in the admin portal and by email."
      >
        {sent ? (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800">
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
          <form className="space-y-3" onSubmit={onSubmit}>
            <div>
              <label className="label" htmlFor={`${id}-subject`}>Subject</label>
              <input
                id={`${id}-subject`}
                className="input w-full"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Upgrade to Professional plan"
                maxLength={200}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor={`${id}-body`}>Your message</label>
              <textarea
                id={`${id}-body`}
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
      </Modal>
    </>
  );
}
