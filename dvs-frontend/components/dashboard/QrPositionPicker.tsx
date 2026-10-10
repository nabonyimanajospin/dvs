"use client";

import { useEffect, useRef } from "react";
import { QrCode } from "lucide-react";

export type QrPosition = "top_left" | "top_right" | "bottom_left" | "bottom_right";

const STORAGE_KEY = "ddvs.qrPosition";

const CORNERS: { id: QrPosition; label: string; quadrant: string; stamp: string }[] = [
  { id: "top_left", label: "Top left", quadrant: "left-0 top-0", stamp: "left-0 top-0" },
  { id: "top_right", label: "Top right", quadrant: "right-0 top-0", stamp: "right-0 top-0" },
  { id: "bottom_left", label: "Bottom left", quadrant: "bottom-0 left-0", stamp: "bottom-0 left-0" },
  { id: "bottom_right", label: "Bottom right", quadrant: "bottom-0 right-0", stamp: "bottom-0 right-0" },
];

export function parseQrPosition(value: unknown): QrPosition | null {
  return CORNERS.some((corner) => corner.id === value) ? (value as QrPosition) : null;
}

/** The corner this person used last time, if the browser lets us remember it. */
export function loadSavedQrPosition(): QrPosition | null {
  try {
    return parseQrPosition(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveQrPosition(value: QrPosition) {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* private mode or blocked storage: the choice just is not remembered */
  }
}

type QrPositionPickerProps = {
  value: QrPosition | string;
  onChange: (value: QrPosition) => void;
  disabled?: boolean;
};

/**
 * Where the verification QR stamp goes on the first page. The stamp is drawn at its real
 * relative size (about 3.5 x 4 cm), so staff can see what space it covers.
 */
export default function QrPositionPicker({ value, onChange, disabled = false }: QrPositionPickerProps) {
  const current = parseQrPosition(value) ?? "bottom_right";
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const saved = loadSavedQrPosition();
    if (saved && saved !== current) onChange(saved);
    // Run once on mount: later changes come from the person clicking.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (next: QrPosition) => {
    if (disabled) return;
    saveQrPosition(next);
    onChange(next);
  };

  const selected = CORNERS.find((corner) => corner.id === current)!;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-slate-800">Where should the QR stamp go?</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Pick a corner that is empty on your certificate. The stamp goes on the first page.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="QR stamp position on the first page"
        className="relative mx-auto aspect-[1.414/1] w-full max-w-xs select-none overflow-hidden rounded-md border border-slate-300 bg-white shadow-inner"
      >
        {/* A stand-in certificate so the corners make sense */}
        <div className="pointer-events-none absolute inset-3 flex flex-col items-center justify-center gap-1.5 rounded border border-amber-200/80 p-3 text-center">
          <div className="h-1.5 w-16 rounded bg-amber-300/60" />
          <div className="h-2 w-28 rounded bg-slate-200" />
          <div className="h-1.5 w-20 rounded bg-slate-100" />
        </div>

        {CORNERS.map((corner) => {
          const isSelected = corner.id === current;
          return (
            <button
              key={corner.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={corner.label}
              disabled={disabled}
              onClick={() => choose(corner.id)}
              className={`absolute h-1/2 w-1/2 transition-colors focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${corner.quadrant} ${
                isSelected ? "bg-brand-50/60" : "hover:bg-slate-100/70"
              } disabled:cursor-not-allowed`}
            />
          );
        })}

        {/* Faint outlines show the other places the stamp can go */}
        {CORNERS.filter((corner) => corner.id !== current).map((corner) => (
          <div
            key={corner.id}
            aria-hidden="true"
            className={`pointer-events-none absolute h-[20%] w-[12%] rounded-[2px] border border-dashed border-slate-300 ${corner.stamp}`}
          />
        ))}

        {/* The stamp at its real relative size on a landscape A4 page (3.5 x 4.2 cm) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute flex h-[20%] w-[12%] items-center justify-center rounded-[2px] border border-brand-700 bg-brand-600 text-white shadow ${selected.stamp}`}
        >
          <QrCode className="h-3/5 w-3/5" />
        </div>
      </div>

      <p className="text-center text-sm font-medium text-slate-700" aria-live="polite">
        {selected.label}
        {selected.id === "bottom_right" ? <span className="font-normal text-slate-400"> (most common)</span> : null}
      </p>
    </div>
  );
}
