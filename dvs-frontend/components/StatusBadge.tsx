type Status =
  | "VERIFIED"
  | "VALID"
  | "ACTIVE"
  | "NOT_FOUND"
  | "INVALID"
  | "REVOKED"
  | "EXPIRED"
  | "DISPUTED"
  | "TAMPERED"
  | "RATE_LIMITED"
  | "PENDING_APPROVAL";

type StatusBadgeProps = {
  status: Status;
  /** The words to show instead of the usual English ones, on pages offered in several languages. */
  label?: string;
};

// SVG icons - no emoji rendering inconsistency
function CheckIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M2 6l3 3 5-5" />
    </svg>
  );
}
function XIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M2 2l8 8M10 2L2 10" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="6" cy="6" r="5" />
      <path d="M6 3v3l2 1.5" />
    </svg>
  );
}
function AlertIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M6 1L11 10H1L6 1z" />
      <path d="M6 5v2M6 8.5v.5" />
    </svg>
  );
}
function SearchIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="5" cy="5" r="3.5" />
      <path d="M8 8l2.5 2.5" />
    </svg>
  );
}
function EditIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M2 10l1-3L9 1l2 2-6 6-3 1z" />
    </svg>
  );
}

const config: Record<
  Status,
  { className: string; label: string; Icon: React.FC }
> = {
  VERIFIED:         { className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",    label: "Active",            Icon: CheckIcon },
  VALID:            { className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",    label: "Active",            Icon: CheckIcon },
  ACTIVE:           { className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",    label: "Active",            Icon: CheckIcon },
  NOT_FOUND:        { className: "bg-slate-100 text-slate-500 ring-1 ring-slate-200",         label: "Not Found",         Icon: SearchIcon },
  INVALID:          { className: "bg-red-50 text-red-700 ring-1 ring-red-200",               label: "Invalid",           Icon: XIcon },
  REVOKED:          { className: "bg-red-50 text-red-700 ring-1 ring-red-200",               label: "Revoked",           Icon: XIcon },
  EXPIRED:          { className: "bg-slate-50 text-slate-500 ring-1 ring-slate-200",          label: "Expired",           Icon: ClockIcon },
  DISPUTED:         { className: "bg-orange-50 text-orange-700 ring-1 ring-orange-200",       label: "Disputed",          Icon: AlertIcon },
  TAMPERED:         { className: "bg-red-100 text-red-800 ring-2 ring-red-300 font-bold",     label: "Tampered",        Icon: AlertIcon },
  RATE_LIMITED:     { className: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",         label: "Rate Limited",      Icon: ClockIcon },
  PENDING_APPROVAL: { className: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",          label: "Awaiting Approval", Icon: EditIcon },
};

export default function StatusBadge({ status, label }: StatusBadgeProps) {
  const { className, label: usualLabel, Icon } = config[status] ?? config["NOT_FOUND"];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>
      <Icon />
      {label ?? usualLabel}
    </span>
  );
}
