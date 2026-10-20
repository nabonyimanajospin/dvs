"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type ModalProps = {
  open: boolean;
  title: string;
  /** One plain sentence under the title; also read out when the dialog opens. */
  description?: string;
  onClose: () => void;
  /** While true the dialog cannot be dismissed, so a request in flight is never abandoned by a stray click. */
  busy?: boolean;
  size?: "sm" | "md" | "lg";
  children?: ReactNode;
  /** Buttons, right-aligned on a desktop and full-width stacked on a phone. */
  footer?: ReactNode;
};

const WIDTH: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-lg",
  lg: "sm:max-w-2xl",
};

/**
 * The one dialog for the whole app. It uses the browser's own <dialog>, so focus is trapped, Escape closes it
 * and the page behind cannot be tabbed into. On a phone it rises from the bottom edge and never grows taller than
 * the visible screen, so the on-screen keyboard does not hide the buttons.
 */
export default function Modal({ open, title, description, onClose, busy = false, size = "md", children, footer }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      aria-busy={busy}
      className={`m-auto w-[calc(100%-1.5rem)] ${WIDTH[size]} bg-transparent p-0 backdrop:bg-slate-900/50 max-sm:mb-0 max-sm:mt-auto max-sm:w-full max-sm:max-w-none`}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] flex-col rounded-lg border border-slate-200 bg-white shadow-lg max-sm:rounded-b-none">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-slate-600">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {children && <div className="overflow-y-auto px-5 py-4 text-sm text-slate-700">{children}</div>}

        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:flex-row sm:justify-end [&>.btn]:max-sm:w-full">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
