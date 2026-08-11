import Link from "next/link";
import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  icon?: ReactNode;
};

export default function EmptyState({
  title,
  message,
  actionLabel,
  actionHref,
  icon,
}: EmptyStateProps) {
  return (
    <div className="mt-6 flex flex-col items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-6 py-14 text-center">
      {icon ? (
        <div className="flex h-12 w-12 items-center justify-center rounded-md bg-white text-sm font-semibold text-slate-500 shadow-sm ring-1 ring-slate-100">
          {icon}
        </div>
      ) : null}
      <h3 className={`text-base font-semibold text-slate-800 ${icon ? "mt-5" : ""}`}>{title}</h3>
      <p className="mx-auto mt-2 max-w-sm text-sm text-slate-500 leading-relaxed">{message}</p>
      {actionLabel && actionHref && (
        <Link href={actionHref} className="btn btn-primary mt-6">
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
