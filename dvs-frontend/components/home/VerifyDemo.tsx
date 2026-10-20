"use client";

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";

/**
 * A short looping example of how verification works, for the home page. It is plainly labelled as an example (nothing
 * on it is a real document), it can be closed and stays closed, it pauses while the pointer or keyboard is on it, and
 * it does not move at all for people who have asked their device for reduced motion.
 */

const EXAMPLE_ID = "EXAMPLE-CRT-2026-0001";
const HIDE_KEY = "ddvs.hideHomeDemo";

type Step = { id: "type" | "check" | "valid" | "upload" | "scan" | "valid2"; label: string; ms: number };
const STEPS: Step[] = [
  { id: "type", label: "1 · Type the document ID", ms: 2600 },
  { id: "check", label: "Checking the registry…", ms: 1100 },
  { id: "valid", label: "Result", ms: 2600 },
  { id: "upload", label: "2 · Or upload the PDF", ms: 1700 },
  { id: "scan", label: "Comparing the file with the registry…", ms: 1200 },
  { id: "valid2", label: "Result", ms: 2600 },
];

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function VerifyDemo() {
  const [hidden, setHidden] = useState(false);
  const [still, setStill] = useState(false);
  const [paused, setPaused] = useState(false);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    setHidden(readHidden());
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setStill(query.matches);
    const onChange = () => setStill(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const step = STEPS[still ? 2 : index];

  useEffect(() => {
    if (hidden || still || paused) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % STEPS.length);
      setTyped("");
    }, STEPS[index].ms);
    return () => window.clearTimeout(timer);
  }, [hidden, still, paused, index]);

  useEffect(() => {
    if (hidden || still || paused || STEPS[index].id !== "type" || typed.length >= EXAMPLE_ID.length) return;
    const timer = window.setTimeout(() => setTyped(EXAMPLE_ID.slice(0, typed.length + 1)), 70);
    return () => window.clearTimeout(timer);
  }, [hidden, still, paused, index, typed]);

  function hide() {
    setHidden(true);
    try {
      window.localStorage.setItem(HIDE_KEY, "1");
    } catch {
      /* it just comes back next visit */
    }
  }

  if (hidden) return null;

  const showId = step.id === "type" || step.id === "check" || step.id === "valid";
  const showResult = step.id === "valid" || step.id === "valid2";
  const checking = step.id === "check" || step.id === "scan";

  return (
    <aside
      aria-label="An example of how verification works"
      className="w-full max-w-sm rounded-lg border border-white/15 bg-[#082F4D]/80 p-5 shadow-lg backdrop-blur"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">See how verification works</p>
          <p className="mt-1 inline-block rounded bg-white/10 px-2 py-0.5 text-[0.7rem] font-medium text-white/70">
            Example only · not a real document
          </p>
        </div>
        <button
          type="button"
          onClick={hide}
          aria-label="Hide this example"
          className="-mr-1 -mt-1 rounded p-1.5 text-lg leading-none text-white/50 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          ×
        </button>
      </div>

      <div className="space-y-3" aria-hidden="true">
        <p className="text-xs font-medium text-white/60">{step.label}</p>

        {showId && (
          <div className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 font-mono text-sm text-white">
            {still || step.id !== "type" ? EXAMPLE_ID : typed}
            {step.id === "type" && !still && <span className="ml-0.5 inline-block h-3.5 w-0.5 animate-pulse bg-white/70 align-middle" />}
          </div>
        )}
        {(step.id === "upload" || step.id === "scan" || step.id === "valid2") && (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-white/30 bg-white/5 px-3 py-2 text-sm text-white/80">
            <FileText className="h-4 w-4" aria-hidden="true" /> example-certificate.pdf
          </div>
        )}
        {checking && (
          <div className="flex items-center gap-2 text-xs text-white/70">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-300 border-t-transparent" /> Checking…
          </div>
        )}
        {showResult && (
          <div className="rounded-lg border border-emerald-300/40 bg-emerald-400/15 p-3">
            <p className="text-sm font-bold text-emerald-200">✓ Valid — document is authentic</p>
            <dl className="mt-2 space-y-1 text-xs text-white/75">
              <div className="flex justify-between gap-3"><dt>Issued by</dt><dd className="text-right text-white">Example Institute</dd></div>
              <div className="flex justify-between gap-3"><dt>Holder</dt><dd className="text-right text-white">A**** M*******</dd></div>
              <div className="flex justify-between gap-3"><dt>Document</dt><dd className="text-right text-white">Certificate · 2026</dd></div>
            </dl>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-white/50">
        Real checks need no account and take seconds. The holder&apos;s name is hidden from the public.
      </p>
    </aside>
  );
}
