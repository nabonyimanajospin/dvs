"use client";

import { useEffect, useState } from "react";
import PdfFrame from "@/components/pdf/PdfFrame";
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
  const [blob, setBlob] = useState<Blob | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setBlob(null);
      return;
    }
    let cancelled = false;
    setProblem(null);
    previewStampOnCertificate(file, position)
      .then((made) => {
        if (!cancelled) setBlob(made);
      })
      .catch((error) => {
        if (cancelled) return;
        setBlob(null);
        setProblem(error instanceof Error ? error.message : "This file could not be previewed.");
      });
    return () => {
      cancelled = true;
    };
  }, [file, position]);

  if (problem) {
    return (
      <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {problem} The stamp will still be placed in the chosen corner when you generate the documents.
      </div>
    );
  }
  if (!blob) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-500" style={{ height }}>
        Preparing the preview…
      </div>
    );
  }
  return <PdfFrame title="Stamp preview" blob={blob} height={height} />;
}
