import { CheckCircle2, Circle, ShieldCheck, FileText, BookOpen, Building2 } from "lucide-react";
import type { VerifyData } from "@/lib/services/verification";

type Indicator = {
  label: string;
  ok: boolean;
  icon: React.ComponentType<{ className?: string }>;
};

export default function ConfidenceIndicators({ data }: { data: VerifyData }) {
  if (data.status !== "VERIFIED") return null;

  const indicators: Indicator[] = [
    { label: "Institution verified by DDVS", ok: true, icon: Building2 },
    { label: "Digital signature valid", ok: data.signature_verified === true, icon: ShieldCheck },
    { label: "Document active in registry", ok: data.status === "VERIFIED", icon: CheckCircle2 },
    { label: "Official stamped PDF sealed", ok: data.has_pdf === true, icon: FileText },
    { label: "Academic records on file", ok: data.has_academic_records === true, icon: BookOpen },
  ];

  const confirmedCount = indicators.filter((i) => i.ok).length;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      {/* Header bar */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Verification Confidence
        </p>
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
          {confirmedCount}/{indicators.length} checks passed
        </span>
      </div>

      {/* Indicators grid */}
      <div className="grid grid-cols-1 gap-px bg-slate-100 sm:grid-cols-2 lg:grid-cols-3">
        {indicators.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={`flex items-center gap-2.5 bg-white px-4 py-3 text-xs font-medium transition-colors ${
                item.ok ? "text-slate-700" : "text-slate-400"
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  item.ok
                    ? "bg-emerald-100 text-emerald-600"
                    : "bg-slate-100 text-slate-400"
                }`}
                aria-hidden="true"
              >
                {item.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Circle className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="leading-tight">
                <span className="sr-only">{item.ok ? "Confirmed: " : "Not confirmed: "}</span>
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
