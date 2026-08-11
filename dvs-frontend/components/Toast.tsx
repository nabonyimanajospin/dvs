"use client";

import { useEffect, useState } from "react";
import { TOAST_EVENT, type ToastPayload } from "@/lib/toast";

type ToastItem = ToastPayload & {
  id: number;
};

const ICONS: Record<ToastPayload["variant"], string> = {
  success: "✓",
  error:   "✕",
  info:    "ℹ",
};

const styles: Record<ToastPayload["variant"], { wrapper: string; icon: string }> = {
  success: {
    wrapper: "border-emerald-200 bg-white text-slate-800 shadow-emerald-100",
    icon:    "bg-emerald-100 text-emerald-700",
  },
  error: {
    wrapper: "border-red-200 bg-white text-slate-800 shadow-red-100",
    icon:    "bg-red-100 text-red-700",
  },
  info: {
    wrapper: "border-blue-200 bg-white text-slate-800 shadow-blue-100",
    icon:    "bg-blue-100 text-blue-700",
  },
};

export default function Toast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    function onToast(event: Event) {
      const detail = (event as CustomEvent<ToastPayload>).detail;
      if (!detail?.message) return;
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((current) => [...current, { id, ...detail }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, 4500);
    }

    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed right-4 top-20 z-[100] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5">
      {toasts.map((toast) => {
        const s = styles[toast.variant];
        return (
          <div
            key={toast.id}
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 shadow-lg animate-fade-in ${s.wrapper}`}
            role="status"
          >
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.icon}`}>
              {ICONS[toast.variant]}
            </span>
            <p className="min-w-0 flex-1 text-sm font-medium leading-snug">{toast.message}</p>
            <button
              type="button"
              className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
              aria-label="Dismiss"
              onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 1l10 10M11 1L1 11" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
