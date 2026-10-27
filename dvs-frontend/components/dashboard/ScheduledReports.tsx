"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Mail, Pause, Play, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { CardSkeleton } from "@/components/Skeleton";
import {
  createSchedule,
  deleteSchedule,
  listSchedules,
  parseRecipients,
  sendScheduleNow,
  updateSchedule,
  type ReportSchedule,
  type ScheduleList,
} from "@/lib/services/report-schedules";
import { showToast } from "@/lib/toast";

const WHEN = { weekly: "Every Monday morning, covering the week before", monthly: "On the 1st of each month, covering the month before" } as const;

function dateText(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** Emails the report's totals to a list of people on a schedule. Totals only: no names or document numbers. */
export default function ScheduledReports() {
  const [data, setData] = useState<ScheduleList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<"weekly" | "monthly">("weekly");
  const [recipients, setRecipients] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<ReportSchedule | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setData(await listSchedules());
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load the scheduled reports.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await createSchedule(frequency, parseRecipients(recipients));
      setRecipients("");
      showToast("Scheduled. The first report arrives at the next date shown below.", "success");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "That did not work. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function act(id: string, work: () => Promise<string | void>) {
    setBusyId(id);
    try {
      const message = await work();
      if (message) showToast(message, "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That did not work. Please try again.", "error");
    } finally {
      setBusyId(null);
    }
  }

  const full = data ? data.schedules.length >= data.limits.schedules : false;

  return (
    <section className="card space-y-5 print:hidden" aria-labelledby="schedules-heading">
      <div>
        <h2 id="schedules-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <CalendarClock className="h-4 w-4 text-slate-500" aria-hidden="true" />
          Scheduled reports
        </h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">
          Email the key figures to a board, a regulator or your own team without anyone signing in. The email holds totals only, with no holder names and no
          document numbers. The full report stays here.
        </p>
      </div>

      {problem && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          {problem}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      {!data && !problem && <CardSkeleton />}

      {data && data.schedules.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {data.schedules.map((item) => (
            <li key={item.id} className="space-y-2 p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {item.frequency === "weekly" ? "Weekly report" : "Monthly report"}
                    {!item.active && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Paused</span>}
                  </p>
                  <p className="text-sm text-slate-600">{WHEN[item.frequency]}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline gap-1.5 px-3 py-2 text-xs"
                    disabled={busyId === item.id}
                    onClick={() => void act(item.id, async () => (await sendScheduleNow(item.id), `Sent to ${item.recipients.length} ${item.recipients.length === 1 ? "person" : "people"}.`))}
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    Send now
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline gap-1.5 px-3 py-2 text-xs"
                    disabled={busyId === item.id}
                    onClick={() => void act(item.id, async () => (await updateSchedule(item.id, { active: !item.active }), item.active ? "Paused." : "Resumed."))}
                  >
                    {item.active ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                    {item.active ? "Pause" : "Resume"}
                  </button>
                  <button type="button" className="btn btn-outline gap-1.5 px-3 py-2 text-xs text-rose-700" disabled={busyId === item.id} onClick={() => setRemoving(item)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </div>
              <p className="break-words text-sm text-slate-700">
                <span className="text-slate-500">To: </span>
                {item.recipients.join(", ")}
              </p>
              <p className="text-xs text-slate-500">
                {item.active ? `Next: ${dateText(item.next_run_at)}` : "Not sending while paused."}
                {item.last_result ? ` · Last: ${item.last_result}${item.last_run_at ? `, ${dateText(item.last_run_at)}` : ""}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}

      {data && (
        <form onSubmit={(event) => void add(event)} className="space-y-3 rounded-md bg-slate-50 p-3 sm:p-4" noValidate>
          <p className="text-sm font-semibold text-slate-900">Add a scheduled report</p>
          <fieldset>
            <legend className="sr-only">How often</legend>
            <div className="flex flex-wrap gap-4 text-sm text-slate-800">
              {(["weekly", "monthly"] as const).map((value) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="frequency" value={value} checked={frequency === value} onChange={() => setFrequency(value)} />
                  {value === "weekly" ? "Every week" : "Every month"}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium text-slate-700">
            Who receives it
            <textarea
              className="input mt-1 min-h-[5.5rem]"
              value={recipients}
              onChange={(event) => setRecipients(event.target.value)}
              placeholder={"board@example.org\nregistrar@example.org"}
              aria-describedby="recipients-hint"
            />
          </label>
          <p id="recipients-hint" className="text-xs text-slate-500">
            One email address per line, or separated by commas. Up to {data.limits.recipients} people.
          </p>
          {formError && (
            <p role="alert" className="text-sm text-rose-700">
              {formError}
            </p>
          )}
          <button type="submit" className="btn btn-primary text-sm" disabled={saving || full || !recipients.trim()}>
            {saving ? "Saving..." : "Schedule this report"}
          </button>
          {full && <p className="text-xs text-slate-600">You have reached {data.limits.schedules} scheduled reports. Remove one to add another.</p>}
        </form>
      )}

      <ConfirmDialog
        open={removing !== null}
        title="Remove this scheduled report?"
        message="The people on it will stop receiving the report. You can add it again at any time."
        confirmLabel="Remove"
        danger
        busy={busyId !== null}
        onConfirm={() => {
          const target = removing;
          setRemoving(null);
          if (target) void act(target.id, async () => (await deleteSchedule(target.id), "Removed."));
        }}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}
