"use client";

import { useState } from "react";
import QrPositionPicker, { loadSavedQrPosition } from "@/components/dashboard/QrPositionPicker";
import { formatCustomPosition, parseCustomPosition, placeOfCorner } from "@/lib/qr-placement";
import { typeLabel, type MatchItem } from "@/lib/bulk-match";
import type { CertificateStudent } from "@/lib/services/documents";
import QrPlacer from "./QrPlacer";
import StampPreview from "./StampPreview";

type QrStepProps = {
  items: MatchItem[];
  students: CertificateStudent[];
  filesByName: Map<string, File>;
  qrPosition: string;
  onQrPosition: (position: string) => void;
  onBack: () => void;
  onNext: () => void;
};

export default function QrStep({ items, students, filesByName, qrPosition, onQrPosition, onBack, onNext }: QrStepProps) {
  const [sample, setSample] = useState(0);
  const index = Math.min(sample, Math.max(items.length - 1, 0));
  const item = items[index];
  const person = item ? students.find((student) => student.student_number === item.studentNumber) : undefined;
  const free = parseCustomPosition(qrPosition) !== null;

  function chooseFree() {
    if (!free) onQrPosition(formatCustomPosition(placeOfCorner(qrPosition)));
  }

  function chooseCorner() {
    if (free) onQrPosition(loadSavedQrPosition() ?? "bottom_right");
  }

  return (
    <section className="card !p-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Add a QR code to every document</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Each of the {items.length} document{items.length === 1 ? "" : "s"} gets its own unique QR code and ID. Choose where the stamp goes; it is applied to all of them.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline text-sm" onClick={onBack}>← Back to matching</button>
          <button type="button" className="btn btn-primary text-sm" disabled={items.length === 0} onClick={onNext}>Preview documents →</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-[1fr_340px]">
        <div>
          <StampPreview file={item ? filesByName.get(item.filename.toLowerCase()) : undefined} position={qrPosition} />
          <div className="mt-3 flex items-center justify-center gap-3 text-xs text-slate-600">
            <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40" disabled={index === 0} onClick={() => setSample(Math.max(0, index - 1))}>← Previous</button>
            <span>
              Showing document {items.length ? index + 1 : 0} of {items.length}
              {person ? ` · ${person.full_name}` : ""}{item ? ` · ${typeLabel(item.documentType).split(" — ")[0]}` : ""}
            </span>
            <button type="button" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40" disabled={index >= items.length - 1} onClick={() => setSample(Math.min(items.length - 1, index + 1))}>Next →</button>
          </div>
        </div>
        <div className="space-y-4">
          <div role="radiogroup" aria-label="How to place the stamp" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button type="button" role="radio" aria-checked={!free} onClick={chooseCorner} className={`rounded-lg py-2 ${!free ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
              Pick a corner
            </button>
            <button type="button" role="radio" aria-checked={free} onClick={chooseFree} className={`rounded-lg py-2 ${free ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
              Place it by hand
            </button>
          </div>
          {free ? <QrPlacer value={qrPosition} onChange={onQrPosition} /> : <QrPositionPicker value={qrPosition} onChange={onQrPosition} />}
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            The red dashed box is a simulation, drawn exactly where the real stamp will go. The stamp keeps a margin from the page edge so it prints cleanly. If a place would cover something important, move it; the change applies to every document.
          </p>
        </div>
      </div>
    </section>
  );
}
