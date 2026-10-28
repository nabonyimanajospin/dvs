"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { hasPermission } from "@/lib/permissions";
import { getSigningInfo, type SigningInfo } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

const STATE: Record<string, { label: string; tone: string; meaning: string }> = {
  active: { label: "Active", tone: "bg-emerald-100 text-emerald-900", meaning: "New documents are signed with this key, and every earlier one still verifies." },
  retired: { label: "Retired", tone: "bg-amber-100 text-amber-900", meaning: "Replaced by a newer key. Documents signed with it still verify." },
  revoked: { label: "Revoked", tone: "bg-rose-100 text-rose-900", meaning: "This key is no longer trusted. Documents signed with it cannot be confirmed." },
};

function when(value: string | null): string {
  if (!value) return "Not recorded";
  const parsed = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return Number.isNaN(parsed.getTime()) ? "Not recorded" : parsed.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

export default function SigningPage() {
  const { user } = useDashboardAuth();
  const canRunCheck = hasPermission(user.effective_role ?? user.role, "approve_documents");
  const [info, setInfo] = useState<SigningInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setInfo(await getSigningInfo());
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load the signing details.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyKey() {
    if (!info?.key.public_key_pem) return;
    try {
      await navigator.clipboard.writeText(info.key.public_key_pem);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Could not copy. Select the key and copy it by hand.", "error");
    }
  }

  const state = STATE[info?.key.state ?? "active"] ?? { label: info?.key.state ?? "", tone: "bg-slate-100 text-slate-800", meaning: "" };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
      <PageHeader
        title="How your documents are signed"
        subtitle="Every document you issue is signed with your institution's own key. Anyone who changes the document afterwards breaks the signature."
      />

      {problem && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          {problem}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {!info && !problem && <CardSkeleton />}

      {info && (
        <>
          <section className="card space-y-4" aria-labelledby="key-heading">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="key-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Your signing key
              </h2>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${state.tone}`}>{state.label}</span>
            </div>
            <p className="text-sm text-slate-700">{state.meaning}</p>
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-slate-500">Signature method</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900">{info.algorithm} digital signature</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">File fingerprint</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900">{info.file_fingerprint_algorithm}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Key created</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900">{when(info.key.created_at)}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Documents signed</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{info.documents_signed.toLocaleString()}</dd>
              </div>
              {info.key.retired_at && (
                <div>
                  <dt className="text-sm text-slate-500">Retired on</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900">{when(info.key.retired_at)}</dd>
                </div>
              )}
              <div>
                <dt className="text-sm text-slate-500">Earlier keys kept for checking old documents</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{info.earlier_keys.length}</dd>
              </div>
            </dl>
            <div>
              <p className="text-sm text-slate-500">Key fingerprint (its short name)</p>
              <p className="mt-0.5 break-all font-mono text-xs leading-relaxed text-slate-900">{info.key.fingerprint ?? "No key yet: one is created when your first document is signed."}</p>
            </div>
          </section>

          {info.key.public_key_pem && (
            <section className="card space-y-3" aria-labelledby="public-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="public-heading" className="text-base font-semibold text-slate-900">
                  Public key
                </h2>
                <button type="button" className="btn btn-outline gap-2 px-3 py-2 text-xs" onClick={() => void copyKey()}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  {copied ? "Copied" : "Copy public key"}
                </button>
              </div>
              <p className="max-w-prose text-sm text-slate-600">
                This half of the key is meant to be shared. With it, anyone can confirm that a document's signature was made by your institution, without asking us. The
                private half never leaves the server.
              </p>
              <pre className="max-h-48 overflow-auto rounded-md bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800">{info.key.public_key_pem}</pre>
            </section>
          )}

          <section className="card space-y-2" aria-labelledby="check-heading">
            <h2 id="check-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Checking signatures
            </h2>
            <p className="max-w-prose text-sm text-slate-600">
              Each time someone verifies a document, its signature is checked against the key above. The history of those checks shows every result.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href="/dashboard/verifications" className="btn btn-outline px-3 py-2 text-xs">
                Signature check history
              </Link>
              {canRunCheck && (
                <Link href="/dashboard/integrity" className="btn btn-outline px-3 py-2 text-xs">
                  Check all my documents now
                </Link>
              )}
            </div>
            <p className="pt-1 text-xs text-slate-500">If you think your key was exposed, contact the platform administrator: the key can be replaced, and every document signed earlier keeps verifying.</p>
          </section>
        </>
      )}
    </div>
  );
}
