"use client";

import Link from "next/link";
import { useState } from "react";
import PageHeader from "@/components/PageHeader";
import { runIntegrityCheck, type IntegrityFinding, type IntegrityResult } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

const PAGE = 100;

const KIND: Record<IntegrityFinding["kind"], { label: string; tone: string }> = {
  tampered: { label: "Signature does not match", tone: "bg-red-50 text-red-800 border-red-200" },
  blank: { label: "Blank original", tone: "bg-red-50 text-red-800 border-red-200" },
  unreadable: { label: "Could not be read", tone: "bg-amber-50 text-amber-900 border-amber-200" },
};

type Totals = { total: number; checked: number; fine: number; recordOnly: number; tampered: number; blank: number; unreadable: number };
const EMPTY: Totals = { total: 0, checked: 0, fine: 0, recordOnly: 0, tampered: 0, blank: 0, unreadable: 0 };

export default function IntegrityPage() {
  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<Totals>(EMPTY);
  const [findings, setFindings] = useState<IntegrityFinding[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const started = startedAt !== null;

  function add(result: IntegrityResult) {
    setTotals((current) => ({
      total: result.total,
      checked: current.checked + result.checked,
      fine: current.fine + result.fine,
      recordOnly: current.recordOnly + (result.record_only ?? 0),
      tampered: current.tampered + result.tampered,
      blank: current.blank + result.blank,
      unreadable: current.unreadable + result.unreadable,
    }));
    setFindings((current) => [...current, ...result.findings]);
    setNext(result.next_offset);
  }

  /** Check everything, one page after another, so a big institution shows progress and nothing times out. */
  async function run(fromStart: boolean) {
    if (running) return;
    setRunning(true);
    setProblem(null);
    if (fromStart) {
      setTotals(EMPTY);
      setFindings([]);
      setStartedAt(new Date().toISOString());
    }
    let offset = fromStart ? 0 : next;
    try {
      while (offset !== null) {
        const result = await runIntegrityCheck(offset, PAGE);
        add(result);
        offset = result.next_offset;
      }
      showToast("The check is finished.", "success");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The check stopped. You can continue it.");
    } finally {
      setRunning(false);
    }
  }

  const finished = started && next === null && !running && !problem;
  const attention = totals.tampered + totals.blank;
  const percent = totals.total > 0 ? Math.round((totals.checked / totals.total) * 100) : 0;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Tamper check"
          subtitle="Re-check every document you have issued against what was signed and the file that was stored. Nothing is changed or revoked; you decide what to do with anything it finds."
        />

        <section className="card space-y-4" aria-label="Run the check">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-slate-600">
              For each live document it checks that the stored PDF is unchanged, that the record still matches its digital signature, and that the
              original was not a blank sheet. It also runs automatically whenever anyone verifies a document; this checks all of them now.
            </p>
            <div className="flex gap-2">
              {started && next !== null && !running && (
                <button type="button" className="btn btn-outline" onClick={() => void run(false)}>Continue</button>
              )}
              <button type="button" className="btn btn-primary" disabled={running} onClick={() => void run(true)}>
                {running ? "Checking…" : started ? "Check again" : "Run the check"}
              </button>
            </div>
          </div>

          {started && (
            <div className="space-y-3">
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Check progress">
                <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${percent}%` }} />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Checked" value={`${totals.checked} of ${totals.total}`} />
                <Stat label="Fine" value={totals.fine} tone="text-emerald-700" />
                <Stat label="Need attention" value={attention} tone={attention ? "text-red-700" : undefined} />
                <Stat label="Could not be read" value={totals.unreadable} tone={totals.unreadable ? "text-amber-700" : undefined} />
              </div>
            </div>
          )}
          {started && totals.recordOnly > 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
              {totals.recordOnly} of the &ldquo;fine&rdquo; document{totals.recordOnly === 1 ? " has" : "s have"} no stored file, so only {totals.recordOnly === 1 ? "its" : "their"} record and signature could be checked.
            </p>
          )}
          {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}
          {finished && attention === 0 && totals.unreadable === 0 && (
            <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              All {totals.checked} documents match what was signed. Nothing needs your attention.
            </p>
          )}
          {finished && totals.total === 0 && <p className="text-sm text-slate-600">You have not issued any live documents yet, so there is nothing to check.</p>}
        </section>

        {findings.length > 0 && (
          <section className="card space-y-3" aria-label="Findings">
            <h2 className="text-lg font-bold text-slate-900">What the check found</h2>
            <ul className="space-y-3">
              {findings.map((item) => (
                <li key={item.public_document_id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-slate-900">{item.holder_name}</p>
                      <p className="font-mono text-xs text-slate-500">{item.public_document_id} · {item.document_type} · {item.issue_year}</p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${KIND[item.kind].tone}`}>{KIND[item.kind].label}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{item.reason}</p>
                  <div className="mt-3">
                    <Link href={`/dashboard/documents/view?id=${encodeURIComponent(item.public_document_id)}`} className="btn btn-outline text-xs">
                      Open this document{item.kind === "unreadable" ? "" : " to review or revoke it"}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-xl font-bold ${tone ?? "text-slate-900"}`}>{value}</p>
    </div>
  );
}
