"use client";

import { useCallback, useEffect, useState } from "react";
import { Laptop, Smartphone } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { CardSkeleton } from "@/components/Skeleton";
import { listMySessions, signOutOtherSessions, signOutSession, type SessionEntry } from "@/lib/services/sessions";
import { showToast } from "@/lib/toast";

function when(value: string): string {
  const parsed = new Date(value.endsWith("Z") || /[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  return parsed.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const isPhone = (device: string) => /Android|iPhone|iPad/.test(device);

/** The devices an account is signed in on, with a way to end any session that is not recognised. */
export default function SessionsPanel() {
  const [sessions, setSessions] = useState<SessionEntry[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ending, setEnding] = useState<SessionEntry | "others" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setSessions(await listMySessions());
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load your sessions.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmEnd() {
    if (!ending) return;
    setBusy(true);
    try {
      if (ending === "others") {
        const count = await signOutOtherSessions();
        showToast(count === 0 ? "There was nothing else to sign out." : `Signed out ${count} other ${count === 1 ? "device" : "devices"}.`, "success");
      } else {
        await signOutSession(ending.id);
        showToast(`Signed out ${ending.device}.`, "success");
      }
      setEnding(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That did not work. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  const others = (sessions ?? []).filter((session) => !session.current);

  return (
    <section className="card space-y-4" aria-labelledby="sessions-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="sessions-heading" className="text-lg font-bold text-slate-900">
            Where you are signed in
          </h2>
          <p className="mt-1 max-w-prose text-sm text-slate-600">
            If you see a device you do not recognise, sign it out and then change your password. A device you sign out loses access within 30 minutes at the latest.
          </p>
        </div>
        {others.length > 0 && (
          <button type="button" className="btn btn-outline px-3 py-2 text-sm" onClick={() => setEnding("others")}>
            Sign out all other devices
          </button>
        )}
      </div>

      {problem && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          {problem}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {!sessions && !problem && <CardSkeleton />}

      {sessions && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {sessions.map((session) => {
            const Icon = isPhone(session.device) ? Smartphone : Laptop;
            return (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
                <div className="flex min-w-0 items-start gap-3">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {session.device}
                      {session.current && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">This device</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-600">
                      Last active {when(session.last_active_at)}
                      {session.ip_address ? ` · ${session.ip_address}` : ""}
                    </p>
                    <p className="text-xs text-slate-500">Signed in {when(session.signed_in_at)}</p>
                  </div>
                </div>
                {!session.current && (
                  <button type="button" className="btn btn-outline px-3 py-2 text-xs" onClick={() => setEnding(session)}>
                    Sign out
                  </button>
                )}
              </li>
            );
          })}
          {sessions.length === 0 && <li className="p-4 text-sm text-slate-600">No active sessions found.</li>}
        </ul>
      )}

      <ConfirmDialog
        open={ending !== null}
        title={ending === "others" ? "Sign out all other devices?" : "Sign out this device?"}
        message={
          ending === "others"
            ? "Every device except this one will have to sign in again."
            : ending
              ? `${ending.device} will have to sign in again.`
              : ""
        }
        confirmLabel="Sign out"
        danger
        busy={busy}
        onConfirm={() => void confirmEnd()}
        onCancel={() => setEnding(null)}
      />
    </section>
  );
}
