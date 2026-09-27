import React from "react";
import type { VerifyData } from "@/lib/services/verification";

export default function ConfidenceIndicators({ data }: { data: VerifyData }) {
  if (data.status !== "VERIFIED") return null;
  const items = [
    { label: "Institution verified by DDVS", ok: true },
    { label: "Digital signature valid", ok: data.signature_verified === true },
    { label: "Document active", ok: data.status === "VERIFIED" },
    { label: "Official PDF available", ok: data.has_pdf === true },
    { label: "Academic records on file", ok: data.has_academic_records === true },
  ];
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Verification Confidence</p>
      <div className="space-y-1">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-2 text-sm">
            <span className={item.ok ? "text-green-600" : "text-slate-400"}>
              <span aria-hidden="true">{item.ok ? "✓" : "–"}</span>
              <span className="sr-only">{item.ok ? "Confirmed:" : "Not confirmed:"}</span>
            </span>
            <span className={item.ok ? "text-slate-700" : "text-slate-400"}>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
