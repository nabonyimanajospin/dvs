"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, CircleDashed, RefreshCw, TriangleAlert } from "lucide-react";
import ApiKeysCard from "@/components/admin/ApiKeysCard";
import ConfirmDialog from "@/components/ConfirmDialog";
import { CardSkeleton } from "@/components/Skeleton";
import { getSystemOverview, runChecksNow, sendTestEmail, setMaintenance, type SystemOverview, type TestEmailResult } from "@/lib/services/system";
import { showToast } from "@/lib/toast";

const CHECK_NAMES: Record<string, string> = {
  database: "Database",
  storage: "File storage on the server",
  object_store: "Document storage (S3 bucket)",
  redis: "Redis (limits and one-time codes)",
};

function ago(iso: string | null): string {
  if (!iso) return "never";
  const then = new Date(iso.endsWith("Z") ? iso : `${iso}Z`).getTime();
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

function Mark({ state }: { state: "ok" | "bad" | "off" }) {
  if (state === "ok") return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Working" />;
  if (state === "bad") return <CircleAlert className="h-4 w-4 shrink-0 text-rose-600" aria-label="Not working" />;
  return <CircleDashed className="h-4 w-4 shrink-0 text-slate-400" aria-label="Not set up" />;
}

export default function AdminSystemTab() {
  const [data, setData] = useState<SystemOverview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmOn, setConfirmOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testingMail, setTestingMail] = useState(false);
  const [mailResult, setMailResult] = useState<TestEmailResult | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const overview = await getSystemOverview();
      setData(overview);
      setMessage((current) => current || overview.maintenance.message);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load the system status.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function checkNow() {
    setChecking(true);
    try {
      await runChecksNow();
      await load();
      showToast("Checked just now.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "The check did not run.", "error");
    } finally {
      setChecking(false);
    }
  }

  async function testMail() {
    setTestingMail(true);
    setMailResult(null);
    try {
      setMailResult(await sendTestEmail());
    } catch (err) {
      setMailResult({ sent: false, configured: true, message: err instanceof Error ? err.message : "The test could not be sent." });
    } finally {
      setTestingMail(false);
    }
  }

  async function changeMaintenance(enabled: boolean) {
    setBusy(true);
    try {
      await setMaintenance(enabled, message);
      showToast(enabled ? "Maintenance mode is on. Institutions can look but not change anything." : "Maintenance mode is off.", "success");
      setConfirmOn(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That did not work. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  if (problem) {
    return (
      <div role="alert" className="card border-rose-200 bg-rose-50 text-sm text-rose-900">
        {problem}{" "}
        <button type="button" className="font-semibold underline" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) return <CardSkeleton />;

  const critical = data.watchdog.problems.filter((item) => item.severity === "critical").length;
  const allClear = data.watchdog.problems.length === 0 && data.health.status === "ok";
  const backup = data.backup;

  return (
    <section className="space-y-6" aria-labelledby="system-heading">
      <div className="card flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="system-heading" className="text-lg font-bold text-slate-900">
            System and health
          </h2>
          <p className="mt-1 max-w-prose text-sm text-slate-600">
            {data.app.name}, {data.app.environment} environment. A watchdog checks every 5 minutes and emails you when something breaks, again if it stays broken, and once
            more when it is fixed.
          </p>
          <p className="mt-2 text-xs text-slate-500">Last checked {ago(data.watchdog.last_run_at)}.</p>
        </div>
        <button type="button" className="btn btn-outline gap-2 text-sm" onClick={() => void checkNow()} disabled={checking}>
          <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} aria-hidden="true" />
          {checking ? "Checking..." : "Check now"}
        </button>
      </div>

      <div className={`card ${allClear ? "border-emerald-200 bg-emerald-50" : "border-amber-300 bg-amber-50"}`} role="status">
        {allClear ? (
          <p className="flex items-center gap-2 font-semibold text-emerald-900">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> Everything is working. No problems found.
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2 font-semibold text-amber-950">
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
              {data.watchdog.problems.length === 0
                ? "Something is not answering. Run the check again in a moment."
                : `${data.watchdog.problems.length} ${data.watchdog.problems.length === 1 ? "problem needs" : "problems need"} attention${critical ? `, ${critical} urgent` : ""}.`}
            </p>
            <ul className="mt-3 space-y-3">
              {data.watchdog.problems.map((item) => (
                <li key={item.code} className="rounded-md bg-white p-3 text-sm">
                  <p className="font-semibold text-slate-900">
                    <span className={`mr-2 rounded-full px-2 py-0.5 text-xs ${item.severity === "critical" ? "bg-rose-100 text-rose-900" : "bg-amber-100 text-amber-900"}`}>
                      {item.severity === "critical" ? "Urgent" : "Soon"}
                    </span>
                    {item.title}
                  </p>
                  <p className="mt-1 text-slate-600">What to do first: {item.action}</p>
                  <p className="mt-1 text-xs text-slate-500">Since {ago(item.first_seen)}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h3 className="text-base font-semibold text-slate-900">What the system depends on</h3>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {Object.entries(CHECK_NAMES).map(([key, label]) => {
              const state = data.health.checks[key];
              return (
                <li key={key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-slate-800">{label}</span>
                  <span className="flex items-center gap-2 text-slate-600">
                    <Mark state={state === "ok" ? "ok" : state === "error" ? "bad" : "off"} />
                    {state === "ok" ? "Working" : state === "error" ? "Not working" : "Not set up"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="card">
          <h3 className="text-base font-semibold text-slate-900">Backups</h3>
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Mark state={backup.state === "ok" ? "ok" : backup.state === "stale" ? "bad" : "off"} />
            {backup.state === "ok" && `Last good backup ${ago(backup.last_success_at)}`}
            {backup.state === "stale" && `Last good backup was ${backup.age_hours} hours ago. It should never be more than ${backup.max_age_hours}.`}
            {backup.state === "never" && "No backup has been reported yet."}
          </p>
          {backup.stamp && <p className="mt-1 text-xs text-slate-500">Backup {backup.stamp}</p>}
          {!backup.reporting_enabled && (
            <p className="mt-2 text-sm text-amber-900">Reporting is switched off because METRICS_TOKEN is empty on this server.</p>
          )}
          <p className="mt-3 text-sm text-slate-600">
            The nightly script encrypts the backup, copies it off the server, and only then tells the system. To restore, follow the restore guide on the server
            (docs/BACKUP-RESTORE-DRILL.md). Restoring is deliberately not a button here: a mistaken click must never be able to overwrite the registry.
          </p>
        </div>
      </div>

      <div className="card space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Maintenance mode</h3>
        <p className="max-w-prose text-sm text-slate-600">
          While it is on, institutions and holders can look but cannot change anything, and a notice appears at the top of every page. Checking documents, signing in
          and this console keep working, so you can update or restore without taking verification offline.
        </p>
        <label className="block text-sm font-medium text-slate-700">
          Notice shown to people (optional)
          <textarea
            className="input mt-1 min-h-[4.5rem]"
            maxLength={300}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="DDVS is being updated and is read-only for a short while. Please try again in a few minutes."
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {data.maintenance.enabled ? (
            <button type="button" className="btn btn-primary text-sm" disabled={busy} onClick={() => void changeMaintenance(false)}>
              Turn maintenance mode off
            </button>
          ) : (
            <button type="button" className="btn btn-outline text-sm" disabled={busy} onClick={() => setConfirmOn(true)}>
              Turn maintenance mode on
            </button>
          )}
          <span className={`text-sm font-semibold ${data.maintenance.enabled ? "text-amber-800" : "text-slate-500"}`}>
            {data.maintenance.enabled ? "On now" : "Off"}
          </span>
        </div>
      </div>

      <ApiKeysCard />

      <div className="card">
        <h3 className="text-base font-semibold text-slate-900">Connected services</h3>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {data.integrations.map((item) => (
            <li key={item.name} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <span className="flex items-center gap-2 font-medium text-slate-800">
                <Mark state={item.connected ? "ok" : "off"} />
                {item.name}
              </span>
              <span className="max-w-md text-right text-slate-600">{item.detail}</span>
            </li>
          ))}
        </ul>
        {data.emails && (
          <div className="mt-4 border-t border-slate-100 pt-4 text-sm">
            <h4 className="font-semibold text-slate-900">Emails to institutions and holders</h4>
            <ul className="mt-2 space-y-1.5 text-slate-700">
              <li className="flex items-center gap-2">
                <Mark state={data.emails.pending ? "off" : "ok"} />
                {data.emails.pending === 0 ? "None waiting" : `${data.emails.pending} waiting to be sent`}
              </li>
              {data.emails.failed > 0 && (
                <li className="flex items-center gap-2">
                  <Mark state="bad" /> {data.emails.failed} could not be delivered after three tries
                </li>
              )}
              {data.emails.not_sent > 0 && (
                <li className="flex items-center gap-2">
                  <Mark state="bad" /> {data.emails.not_sent} never sent, because no mail server was set up
                </li>
              )}
            </ul>
          </div>
        )}
        <div className="mt-4 border-t border-slate-100 pt-4">
          <button type="button" className="btn btn-outline px-3 py-2 text-xs" onClick={() => void testMail()} disabled={testingMail}>
            {testingMail ? "Sending..." : "Send me a test email"}
          </button>
          {mailResult && (
            <p
              role="status"
              className={`mt-2 max-w-prose text-sm ${mailResult.sent ? "text-emerald-800" : mailResult.configured ? "text-rose-800" : "text-amber-900"}`}
            >
              {mailResult.message}
            </p>
          )}
        </div>
      </div>

      <div className="card">
        <h3 className="text-base font-semibold text-slate-900">Security policy in force</h3>
        <p className="mt-1 text-sm text-slate-600">What the server is actually enforcing right now. These are set on the server, not here, so they cannot be loosened from a browser.</p>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {data.security_policy.map((item) => (
            <li key={item.name} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <span className="flex items-center gap-2 font-medium text-slate-800">
                <Mark state={item.good ? "ok" : "off"} />
                {item.name}
              </span>
              <span className="max-w-md text-right text-slate-600">{item.value}</span>
            </li>
          ))}
        </ul>
      </div>

      <ConfirmDialog
        open={confirmOn}
        title="Turn maintenance mode on?"
        message="Institutions and holders will not be able to change anything until you turn it off. Checking documents keeps working."
        confirmLabel="Turn on"
        busy={busy}
        onConfirm={() => void changeMaintenance(true)}
        onCancel={() => setConfirmOn(false)}
      />
    </section>
  );
}
