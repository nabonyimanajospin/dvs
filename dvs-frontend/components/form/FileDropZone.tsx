"use client";

import { useRef, useState } from "react";

type FileDropZoneProps = {
  file: File | null;
  onFile: (file: File | null) => void;
  accept: string;
  /** Short description of what is allowed, shown under the prompt. */
  hint?: string;
  disabled?: boolean;
  compact?: boolean;
};

function readableSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Drop a file or click to choose one. Once chosen it shows the name and size, with a way to remove it. */
export default function FileDropZone({ file, onFile, accept, hint, disabled = false, compact = false }: FileDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
        <span aria-hidden="true" className="text-xl">✓</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-emerald-900">{file.name}</p>
          <p className="text-xs text-emerald-700">{readableSize(file.size)} · ready to be secured</p>
        </div>
        <button
          type="button"
          className="rounded px-2 py-1 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 hover:text-red-700"
          aria-label={`Remove ${file.name}`}
          disabled={disabled}
          onClick={() => onFile(null)}
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={disabled}
      onClick={() => { if (!disabled) inputRef.current?.click(); }}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const dropped = event.dataTransfer.files?.[0];
        if (dropped) onFile(dropped);
      }}
      className={`cursor-pointer rounded-lg border-2 border-dashed text-center transition ${compact ? "px-4 py-5" : "px-6 py-9"} ${dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-slate-50 hover:border-brand-500"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
    >
      <p className="text-sm font-semibold text-slate-900">Drop the file here, or click to choose</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          onFile(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
      />
    </div>
  );
}
