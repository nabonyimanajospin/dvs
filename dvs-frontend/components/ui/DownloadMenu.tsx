"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, Printer, Table } from "lucide-react";

export type DownloadFormat = "pdf" | "xlsx" | "csv";

const FORMATS: Array<{ format: DownloadFormat; label: string; hint: string; Icon: typeof FileText }> = [
  { format: "pdf", label: "PDF", hint: "To read, share or print", Icon: FileText },
  { format: "xlsx", label: "Excel", hint: "To work with the numbers", Icon: FileSpreadsheet },
  { format: "csv", label: "CSV", hint: "To import into another system", Icon: Table },
];

/**
 * One "Download" button in place of a row of format buttons. The choices open when the pointer rests on it (and on
 * a click or tap, for touch screens and keyboards), and close when it leaves, on Escape or on a click elsewhere.
 */
export default function DownloadMenu({
  onDownload,
  onPrint,
  disabled = false,
  busy = false,
  label = "Download",
  formats = ["pdf", "xlsx", "csv"],
  printLabel = "Print this page",
}: {
  onDownload: (format: DownloadFormat) => void;
  onPrint?: () => void;
  /** No file can be made yet (for example the figures are still loading); printing stays possible. */
  disabled?: boolean;
  busy?: boolean;
  label?: string;
  /** Which files this report can be saved as, in this order. */
  formats?: DownloadFormat[];
  printLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when resting the pointer opened the menu: the click that usually follows must keep it open, not close it.
  const openedByHover = useRef(false);
  const menuId = useId();
  // While there is nothing to download, printing the page is still possible, so the menu stays open-able for it.
  const buttonDisabled = busy || (disabled && !onPrint) || (formats.length === 0 && !onPrint);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const hoverOpen = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse" || buttonDisabled) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (!open) openedByHover.current = true;
    setOpen(true);
  };
  const hoverClose = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    closeTimer.current = setTimeout(() => {
      openedByHover.current = false;
      setOpen(false);
    }, 180);
  };
  const choose = (action: () => void) => {
    openedByHover.current = false;
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative inline-block print:hidden" onPointerEnter={hoverOpen} onPointerLeave={hoverClose}>
      <button
        type="button"
        className="btn btn-outline gap-2 text-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={buttonDisabled}
        onClick={() => {
          if (openedByHover.current) {
            openedByHover.current = false;
            setOpen(true);
            return;
          }
          setOpen((value) => !value);
        }}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {busy ? "Preparing…" : label}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className="absolute left-0 z-30 mt-1 w-[min(16rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg sm:left-auto sm:right-0"
        >
          {FORMATS.filter((item) => formats.includes(item.format)).map(({ format, label: name, hint, Icon }) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => choose(() => onDownload(format))}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            >
              <Icon className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-900">{name}</span>
                <span className="block text-xs text-slate-500">{hint}</span>
              </span>
            </button>
          ))}
          {onPrint && (
            <>
              <div className="my-1 border-t border-slate-100" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(onPrint)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
              >
                <Printer className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                <span className="text-sm font-medium text-slate-900">{printLabel}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
