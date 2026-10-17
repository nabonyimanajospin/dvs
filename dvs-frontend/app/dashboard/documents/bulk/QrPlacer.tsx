"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  PAD_RATIO,
  STAMP_SHARE,
  formatCustomPosition,
  padOffset,
  parseCustomPosition,
  placeFromPad,
  type Place,
} from "@/lib/qr-placement";

type QrPlacerProps = {
  value: string;
  onChange: (value: string) => void;
};

/**
 * Drag the stamp to exactly where it should go. The place is saved when you let go, so the
 * real preview next to it is redrawn once, and it is used for every document in the batch.
 */
export default function QrPlacer({ value, onChange }: QrPlacerProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<Place | null>(null);
  const saved = parseCustomPosition(value) ?? { x: 1, y: 1 };
  const place = dragging ?? saved;
  const offset = padOffset(place);

  function pointerPlace(event: PointerEvent<HTMLElement>): Place | null {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return placeFromPad((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const next = pointerPlace(event);
    if (next) setDragging(next);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    const next = pointerPlace(event);
    if (next) setDragging(next);
  }

  function finish() {
    if (dragging) onChange(formatCustomPosition(dragging));
    setDragging(null);
  }

  function nudge(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, Place> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    onChange(formatCustomPosition({ x: saved.x + delta.x, y: saved.y + delta.y }));
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-slate-800">Drag the stamp where you want it</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Click or drag on the page below. Arrow keys nudge it (hold Shift for bigger steps). The same place is used on every document, and the stamp always stays inside the print margin.
        </p>
      </div>
      <div
        ref={padRef}
        role="group"
        aria-label="Stamp placement on a page"
        className="relative mx-auto w-full max-w-[240px] touch-none select-none rounded border border-slate-300 bg-slate-50"
        style={{ aspectRatio: `1 / ${PAD_RATIO}` }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={() => setDragging(null)}
      >
        <div className="absolute inset-0 flex flex-col gap-2 p-4" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((line) => (
            <div key={line} className="h-1.5 rounded bg-slate-200" style={{ width: `${line % 3 === 2 ? 55 : 90}%` }} />
          ))}
        </div>
        <div
          tabIndex={0}
          role="slider"
          aria-label="QR stamp position"
          aria-valuetext={`${Math.round(place.x * 100)}% across, ${Math.round(place.y * 100)}% down`}
          aria-valuenow={Math.round(place.x * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          onKeyDown={nudge}
          className={`absolute flex cursor-grab items-center justify-center rounded-sm border-2 border-brand-700 bg-brand-100/80 text-[9px] font-bold text-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500 ${dragging ? "cursor-grabbing" : ""}`}
          style={{
            left: `${offset.left * 100}%`,
            top: `${offset.top * 100}%`,
            width: `${STAMP_SHARE.width * 100}%`,
            height: `${STAMP_SHARE.height * 100}%`,
          }}
        >
          QR
        </div>
      </div>
      <p className="text-center text-xs text-slate-500">
        {Math.round(place.x * 100)}% across · {Math.round(place.y * 100)}% down
      </p>
    </div>
  );
}
