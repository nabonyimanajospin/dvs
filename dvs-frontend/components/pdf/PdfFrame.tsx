"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";

type PdfFrameProps = {
  /** The PDF itself. Needed on phones, where the page is drawn from the file data. */
  blob?: Blob | null;
  /** A temporary address for the same file. Used by the desktop browser's own viewer. */
  url?: string | null;
  title: string;
  className?: string;
  height?: number;
};

// Largest canvas we ask a phone to hold (pixels). Bigger pages are drawn a little softer instead of failing.
const MAX_CANVAS_PIXELS = 4_000_000;

/**
 * Shows a PDF. Desktop browsers have a good built-in viewer, so it goes in a frame there.
 * Phone browsers (Android Chrome in particular) show an empty box for a PDF in a frame, so on
 * touch devices the page is drawn with pdf.js, one page at a time, with Previous / Next buttons.
 */
export default function PdfFrame({ blob, url, title, className = "", height = 520 }: PdfFrameProps) {
  const [touch, setTouch] = useState<boolean | null>(null);
  const [ownUrl, setOwnUrl] = useState<string | null>(null);

  useEffect(() => {
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  // A link for "open in a new tab" and for the desktop frame, when the caller only gave us the file.
  useEffect(() => {
    if (url || !blob) {
      setOwnUrl(null);
      return;
    }
    const made = URL.createObjectURL(blob);
    setOwnUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob, url]);

  const link = url ?? ownUrl;

  // A photo (JPG, PNG) waiting to become a PDF: every browser can show it as a picture.
  if (blob?.type.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element
    return link ? <img src={link} alt={title} style={{ maxHeight: height }} className={`mx-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain ${className}`} /> : null;
  }

  if (touch === null) {
    return (
      <div className={`flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-500 ${className}`} style={{ height }}>
        Preparing the preview…
      </div>
    );
  }
  if (!touch) {
    return <iframe title={title} src={link ?? undefined} style={{ height }} className={`w-full rounded-lg border border-slate-200 bg-white ${className}`} />;
  }
  return <PdfPages blob={blob ?? null} link={link} title={title} className={className} />;
}

function PdfPages({ blob, link, title, className }: { blob: Blob | null; link: string | null; title: string; className: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [resized, setResized] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  // Open the file.
  useEffect(() => {
    if (!blob) {
      setDoc(null);
      setState("loading");
      return;
    }
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    setState("loading");
    setPage(1);
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
        }
        const data = new Uint8Array(await blob.arrayBuffer());
        // isEvalSupported:false keeps PDF font code from ever being run through eval (a past pdf.js bug class).
        opened = await pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false }).promise;
        if (cancelled) {
          void opened.destroy();
          return;
        }
        setDoc(opened);
        setState("ready");
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
      if (opened) void opened.destroy();
    };
  }, [blob]);

  // Redraw when the phone turns sideways.
  useEffect(() => {
    const redraw = () => setResized((count) => count + 1);
    window.addEventListener("orientationchange", redraw);
    window.addEventListener("resize", redraw);
    return () => {
      window.removeEventListener("orientationchange", redraw);
      window.removeEventListener("resize", redraw);
    };
  }, []);

  // Draw the current page.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!doc || !canvas || !wrap) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    (async () => {
      try {
        const current = await doc.getPage(Math.min(page, doc.numPages));
        const natural = current.getViewport({ scale: 1 });
        const cssWidth = Math.max(160, wrap.clientWidth);
        let scale = (cssWidth / natural.width) * Math.min(window.devicePixelRatio || 1, 2);
        if (natural.width * scale * natural.height * scale > MAX_CANVAS_PIXELS) {
          scale = Math.sqrt(MAX_CANVAS_PIXELS / (natural.width * natural.height));
        }
        const viewport = current.getViewport({ scale });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const context = canvas.getContext("2d");
        if (!context || cancelled) return;
        task = current.render({ canvasContext: context, viewport, canvas });
        await task.promise;
      } catch {
        // A render that was cancelled by a newer page or size is not an error.
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, resized]);

  const go = useCallback((step: number) => {
    setPage((now) => Math.min(Math.max(1, now + step), doc?.numPages ?? 1));
  }, [doc]);

  const total = doc?.numPages ?? 1;

  return (
    <div className={`space-y-2 ${className}`}>
      <div ref={wrapRef} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {state === "failed" ? (
          <p role="alert" className="p-4 text-sm text-amber-900">
            This document cannot be shown on this device. Use the link below to open it.
          </p>
        ) : state === "loading" ? (
          <p className="p-6 text-center text-sm text-slate-500">Preparing the preview…</p>
        ) : (
          <canvas ref={canvasRef} role="img" aria-label={`${title}, page ${page} of ${total}`} className="block h-auto w-full" />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-outline px-3 py-1.5 text-xs" disabled={page <= 1 || state !== "ready"} onClick={() => go(-1)}>
            ← Page
          </button>
          <span className="text-slate-600" aria-live="polite">{state === "ready" ? `Page ${page} of ${total}` : ""}</span>
          <button type="button" className="btn btn-outline px-3 py-1.5 text-xs" disabled={page >= total || state !== "ready"} onClick={() => go(1)}>
            Page →
          </button>
        </div>
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline">
            Open full document
          </a>
        )}
      </div>
    </div>
  );
}
