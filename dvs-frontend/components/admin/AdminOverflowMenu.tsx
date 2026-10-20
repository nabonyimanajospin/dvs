"use client";

import { useState } from "react";

type AdminOverflowMenuProps = {
  onSelectBilling: () => void;
  onSelectSupport?: () => void;
  /** Optional second action label for row context menus */
  billingLabel?: string;
  compact?: boolean;
};

export default function AdminOverflowMenu({
  onSelectBilling,
  onSelectSupport,
  billingLabel = "Billing & Subscriptions",
  compact = false,
}: AdminOverflowMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className={
          compact
            ? "flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            : "flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
        }
        title="More"
        aria-label="More admin options"
      >
        {compact ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="8" cy="3" r="1.4" />
            <circle cx="8" cy="8" r="1.4" />
            <circle cx="8" cy="13" r="1.4" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
            <rect x="2" y="4" width="14" height="1.8" rx="0.9" />
            <rect x="2" y="8.1" width="14" height="1.8" rx="0.9" />
            <rect x="2" y="12.2" width="14" height="1.8" rx="0.9" />
          </svg>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <button
            type="button"
            className="block w-full px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpen(false);
              onSelectBilling();
            }}
          >
            {billingLabel}
          </button>
          {onSelectSupport && (
            <button
              type="button"
              className="block w-full px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                onSelectSupport();
              }}
            >
              Institution messages
            </button>
          )}
        </div>
      )}
    </div>
  );
}
