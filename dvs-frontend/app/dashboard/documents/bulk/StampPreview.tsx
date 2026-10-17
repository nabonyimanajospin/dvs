"use client";

import { useEffect, useState } from "react";
import { previewStampOnCertificate } from "@/lib/services/documents";

type StampPreviewProps = {
  file: File | undefined;
  position: string;
  height?: number;
};

/**
 * The real certificate with a clearly marked SIMULATION of the QR stamp in the chosen corner.
 * It is drawn by the same code that places the real stamp, so the corner shown is the corner used.
 */
export default function StampPreview({ file, position, height = 560 }: StampPreviewProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let made: string | null = null;
    setProblem(null);
    previewStampOnCertificate(file, position)
      .then((blob) => {
        if (cancelled) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch((error) => {
        if (cancelled) return;
        setUrl(null);
        setProblem(error instanceof Error ? error.message : "This file could not be previewed.");
      });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file, position]);

  if (problem) {
    return (
      <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {problem} The stamp will still be placed in the chosen corner when you generate the documents.
      </div>
    );
  }
  if (!url) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-500" style={{ height }}>
        Preparing the preview…
      </div>
    );
  }
  return <iframe title="Stamp preview" src={url} style={{ height }} className="w-full rounded-lg border border-slate-200 bg-white" />;
}
