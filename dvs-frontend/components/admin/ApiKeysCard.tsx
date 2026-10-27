"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { CardSkeleton } from "@/components/Skeleton";
import { createApiKey, listApiKeys, revokeApiKey, type ApiKeyRow } from "@/lib/services/system";
import { showToast } from "@/lib/toast";

function day(value: string | null): string {
  if (!value) return "never";
  const parsed = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return Number.isNaN(parsed.getTime()) ? "never" : parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Access keys for trusted verifiers, such as an employer's HR system that checks many documents by program. */
export default function ApiKeysCard() {
  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null);
  const [limit, setLimit] = useState(600);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<ApiKeyRow | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const data = await listApiKeys();
      setKeys(data.keys);
      setLimit(data.per_key_requests_per_minute);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load the access keys.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const made = await createApiKey(name);
      setShown({ name: made.name, key: made.key });
      setCopied(false);
      setName("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "That did not work. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copyKey() {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.key);
      setCopied(true);
    } catch {
      showToast("Could not copy. Select the key and copy it by hand.", "error");
    }
  }

  async function revoke() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    try {
      await revokeApiKey(target.id);
      showToast(`${target.name} can no longer use its key.`, "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That did not work. Please try again.", "error");
    }
  }

  return (
    <div className="card space-y-4" aria-labelledby="keys-heading">
      <div>
        <h3 id="keys-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
          Verifier access keys
        </h3>
        <p className="mt-1 max-w-prose text-sm text-slate-600">
          For a trusted organisation that checks many documents by program, such as an employer&apos;s HR system. A key allows up to {limit} checks a minute (a visitor
          without a key gets far fewer), and every check it makes is recorded under its name. The organisation sends it in an <code className="rounded bg-slate-100 px-1">X-API-Key</code>{" "}
          header on <code className="rounded bg-slate-100 px-1">GET /api/v1/verification/DOCUMENT-ID</code>.
        </p>
      </div>

      {shown && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-950">Copy the key for {shown.name} now. It will not be shown again.</p>
          <p className="mt-2 break-all rounded bg-white p-2 font-mono text-xs text-slate-900">{shown.key}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary gap-2 px-3 py-2 text-xs" onClick={() => void copyKey()}>
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied ? "Copied" : "Copy key"}
            </button>
            <button type="button" className="btn btn-outline px-3 py-2 text-xs" onClick={() => setShown(null)}>
              I have saved it
            </button>
          </div>
        </div>
      )}

      {problem && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          {problem}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      {!keys && !problem && <CardSkeleton />}

      {keys && keys.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {keys.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">
                  {item.name}
                  {!item.active && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Revoked</span>}
                </p>
                <p className="font-mono text-xs text-slate-500">{item.prefix}…</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Used {item.uses.toLocaleString()} {item.uses === 1 ? "time" : "times"}, last {day(item.last_used_at)}. Created {day(item.created_at)}.
                </p>
              </div>
              {item.active && (
                <button type="button" className="btn btn-outline gap-1.5 px-3 py-2 text-xs text-rose-700" onClick={() => setRemoving(item)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {keys && keys.length === 0 && <p className="text-sm text-slate-600">No keys yet.</p>}

      <form onSubmit={(event) => void create(event)} className="space-y-2 rounded-md bg-slate-50 p-3 sm:p-4" noValidate>
        <label className="block text-sm font-medium text-slate-700">
          Who is it for?
          <input className="input mt-1 w-full" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Acme Recruitment, HR system" />
        </label>
        {formError && (
          <p role="alert" className="text-sm text-rose-700">
            {formError}
          </p>
        )}
        <button type="submit" className="btn btn-primary text-sm" disabled={saving || !name.trim()}>
          {saving ? "Creating..." : "Create a key"}
        </button>
      </form>

      <ConfirmDialog
        open={removing !== null}
        title="Revoke this key?"
        message={removing ? `${removing.name} will stop being able to check documents with this key straight away. This cannot be undone; you can issue a new key.` : ""}
        confirmLabel="Revoke"
        danger
        onConfirm={() => void revoke()}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
