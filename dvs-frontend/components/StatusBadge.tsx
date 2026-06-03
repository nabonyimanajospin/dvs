type Status = "VERIFIED" | "VALID" | "NOT_FOUND" | "INVALID" | "REVOKED" | "EXPIRED" | "DISPUTED" | "TAMPERED" | "RATE_LIMITED" | "PENDING_APPROVAL";

type StatusBadgeProps = {
  status: Status;
};

const styles: Record<Status, string> = {
  VERIFIED:     "bg-green-100 text-green-800 border border-green-200",
  VALID:        "bg-green-100 text-green-800 border border-green-200",
  NOT_FOUND:    "bg-slate-100 text-slate-700 border border-slate-200",
  INVALID:      "bg-red-100 text-red-800 border border-red-200",
  REVOKED:      "bg-red-100 text-red-800 border border-red-200",
  EXPIRED:      "bg-amber-100 text-amber-800 border border-amber-200",
  DISPUTED:     "bg-orange-100 text-orange-800 border border-orange-200",
  TAMPERED:     "bg-red-200 text-red-900 border border-red-300",
  RATE_LIMITED: "bg-slate-100 text-slate-700 border border-slate-200",
  PENDING_APPROVAL: "bg-blue-100 text-blue-800 border border-blue-200",
};

const icons: Record<Status, string> = {
  VERIFIED:     "✅",
  VALID:        "✅",
  NOT_FOUND:    "🔍",
  INVALID:      "❌",
  REVOKED:      "🚫",
  EXPIRED:      "⏰",
  DISPUTED:     "⚖️",
  TAMPERED:     "🚨",
  RATE_LIMITED: "⏳",
  PENDING_APPROVAL: "📝",
};

export default function StatusBadge({ status }: StatusBadgeProps) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${styles[status]}`}>
      <span>{icons[status]}</span>
      {status}
    </span>
  );
}
