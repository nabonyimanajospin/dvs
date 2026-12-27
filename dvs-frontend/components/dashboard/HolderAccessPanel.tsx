"use client";

import { FormEvent, useState } from "react";
import HolderPin from "@/components/dashboard/HolderPin";
import TextField from "@/components/form/TextField";
import { addHolderAccess, type HolderAccess } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type Props = {
  publicDocumentId: string;
  access: HolderAccess;
  canChange: boolean;
  /** Called after an email or a PIN was added, so the page can show the new state. */
  onChanged: () => void;
};

/** Lets an institution add an email or a PIN to a document whose holder cannot open the details yet. */
export default function HolderAccessPanel({ publicDocumentId, access, canChange, onChanged }: Props) {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>();
  const [busy, setBusy] = useState<"email" | "pin" | null>(null);
  const [pin, setPin] = useState<string | null>(null);

  async function save(change: { holder_email: string } | { create_pin: true }) {
    setBusy("holder_email" in change ? "email" : "pin");
    try {
      const result = await addHolderAccess(publicDocumentId, change);
      setPin(result.verification_pin ?? null);
      showToast(result.verification_pin ? "PIN created. Write it down now." : "Email added. The holder can now ask for a code.", "success");
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save this.", "error");
    } finally {
      setBusy(null);
    }
  }

  function submitEmail(e: FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    setEmailError(undefined);
    void save({ holder_email: value });
  }

  if (access.email) return null; // the holder already gets codes by email

  return (
    <section className={`card space-y-4 ${access.missing ? "border-amber-300" : ""}`} aria-labelledby="holder-access-heading">
      <div>
        <h2 id="holder-access-heading" className="text-base font-semibold text-slate-900">
          {access.missing ? "The holder cannot open this document yet" : "The holder opens this document with a PIN"}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          {access.missing
            ? "The document is still genuine and still verifies. The public sees only part of the name, never the grades or the PDF. Add the holder's email or create a PIN, so the holder can show the full details. The signature and the PDF do not change."
            : "Is the PIN lost? Create a new one, and the old one stops working. You can also add the holder's email instead."}
        </p>
      </div>
      {pin && <HolderPin pin={pin} />}
      {canChange && (
        <div className="space-y-4">
          <form onSubmit={submitEmail} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <TextField label="Holder's email" type="email" value={email} onChange={setEmail} error={emailError} placeholder="name@example.com" />
            </div>
            <button type="submit" className="btn btn-primary min-h-11" disabled={busy !== null}>
              {busy === "email" ? "Saving..." : "Add email"}
            </button>
          </form>
          <button type="button" className="btn btn-outline min-h-11" disabled={busy !== null} onClick={() => void save({ create_pin: true })}>
            {busy === "pin" ? "Creating..." : access.pin ? "Create a new PIN" : "No email? Create a PIN"}
          </button>
        </div>
      )}
    </section>
  );
}
