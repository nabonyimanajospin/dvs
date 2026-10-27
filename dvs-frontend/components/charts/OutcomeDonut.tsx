"use client";

import { useState } from "react";

export type Slice = { key: string; label: string; count: number; colour: string };

const SIZE = 168;
const RADIUS = 62;
const STROKE = 22;
const GAP_DEGREES = 2.5; // a clear surface-coloured gap between neighbours

function arc(startDeg: number, endDeg: number): string {
  const point = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [SIZE / 2 + RADIUS * Math.cos(rad), SIZE / 2 + RADIUS * Math.sin(rad)];
  };
  const [x1, y1] = point(startDeg);
  const [x2, y2] = point(endDeg);
  return `M${x1.toFixed(2)},${y1.toFixed(2)} A${RADIUS},${RADIUS} 0 ${endDeg - startDeg > 180 ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
}

/** Part of a whole, for a handful of slices. Every slice is also named in the list beside it, so colour never works alone. */
export default function OutcomeDonut({ slices, centreLabel }: { slices: Slice[]; centreLabel: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const shown = slices.filter((slice) => slice.count > 0);
  const total = shown.reduce((sum, slice) => sum + slice.count, 0);
  const focus = shown.find((slice) => slice.key === hover);

  let cursor = 0;
  const arcs = shown.map((slice) => {
    const sweep = (slice.count / total) * 360;
    const gap = shown.length > 1 ? GAP_DEGREES : 0;
    const start = cursor + gap / 2;
    const end = Math.max(start + 0.5, cursor + sweep - gap / 2);
    cursor += sweep;
    // A single slice is a full ring: draw it as two halves, because one arc cannot start and end at the same point.
    return { slice, d: shown.length === 1 ? `${arc(0, 179.99)} ${arc(180, 359.99)}` : arc(start, Math.min(end, 359.9)) };
  });

  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} role="img" aria-label={`${total} checks: ${shown.map((s) => `${s.count} ${s.label}`).join(", ")}`}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="#f0efec" strokeWidth={STROKE} />
          {arcs.map(({ slice, d }) => (
            <path
              key={slice.key}
              d={d}
              fill="none"
              stroke={slice.colour}
              strokeWidth={hover === slice.key ? STROKE + 4 : STROKE}
              opacity={hover && hover !== slice.key ? 0.45 : 1}
              onPointerEnter={() => setHover(slice.key)}
              onPointerLeave={() => setHover(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-bold tabular-nums text-slate-900">{(focus ? focus.count : total).toLocaleString()}</span>
          <span className="max-w-[6.5rem] text-xs text-slate-600">{focus ? focus.label : centreLabel}</span>
        </div>
      </div>
      <ul className="min-w-[11rem] flex-1 space-y-2 text-sm">
        {shown.map((slice) => (
          <li
            key={slice.key}
            className="flex items-center justify-between gap-4"
            onPointerEnter={() => setHover(slice.key)}
            onPointerLeave={() => setHover(null)}
          >
            <span className="flex items-center gap-2 text-slate-700">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ background: slice.colour }} aria-hidden="true" />
              {slice.label}
            </span>
            <span className="font-semibold tabular-nums text-slate-900">
              {slice.count.toLocaleString()} <span className="font-normal text-slate-500">· {Math.round((slice.count / total) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
