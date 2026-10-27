"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

export type DayCount = { day: string; count: number };

type Props = {
  /** First and last day of the period, as YYYY-MM-DD. Days with no activity are drawn as zero. */
  from: string;
  to: string;
  issued: DayCount[];
  checked: DayCount[];
};

// Categorical slots 1 and 2 of the reference palette. Validated together: normal-vision and colour-blind separation both pass.
const COLOURS = { issued: "#2a78d6", checked: "#eb6834" } as const;
const HEIGHT = 230;
const MARGIN = { top: 14, right: 14, bottom: 28, left: 38 };

function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

function allDays(from: string, to: string): string[] {
  const days: string[] = [];
  const cursor = parseDay(from);
  const end = parseDay(to);
  for (let guard = 0; cursor <= end && guard < 400; guard += 1) {
    days.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

const shortDate = (day: string) => parseDay(day).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const longDate = (day: string) => parseDay(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });

/** A round upper limit and four evenly spaced gridlines, so the axis reads in clean numbers. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (max <= 4) return { top: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? rough;
  return { top: step * 4, ticks: [0, 1, 2, 3, 4].map((i) => i * step) };
}

export default function ActivityChart({ from, to, issued, checked }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(280, Math.floor(node.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(() => {
    const issuedBy = new Map(issued.map((item) => [item.day, item.count]));
    const checkedBy = new Map(checked.map((item) => [item.day, item.count]));
    return allDays(from, to).map((day) => ({ day, issued: issuedBy.get(day) ?? 0, checked: checkedBy.get(day) ?? 0 }));
  }, [from, to, issued, checked]);

  const totals = useMemo(() => ({ issued: rows.reduce((s, r) => s + r.issued, 0), checked: rows.reduce((s, r) => s + r.checked, 0) }), [rows]);
  const scale = useMemo(() => niceScale(Math.max(0, ...rows.map((r) => Math.max(r.issued, r.checked)))), [rows]);

  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const n = rows.length;
  const x = (i: number) => MARGIN.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (value: number) => MARGIN.top + plotH - (value / scale.top) * plotH;
  const path = (key: "issued" | "checked") => rows.map((row, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(row[key]).toFixed(1)}`).join(" ");

  const tickCount = width < 420 ? 3 : 5;
  const xTicks = n <= tickCount ? rows.map((_, i) => i) : Array.from({ length: tickCount }, (_, k) => Math.round((k * (n - 1)) / (tickCount - 1)));

  function indexAt(clientX: number, target: SVGSVGElement): number {
    const box = target.getBoundingClientRect();
    const ratio = (clientX - box.left - MARGIN.left) / plotW;
    return Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
  }
  function onMove(event: PointerEvent<SVGSVGElement>) {
    setHover(indexAt(event.clientX, event.currentTarget));
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    else if (event.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n) - 1));
    else if (event.key === "Escape") setHover(null);
    else return;
    event.preventDefault();
  }

  const active = hover !== null ? rows[hover] : null;
  const tipLeft = hover !== null ? Math.min(width - 168, Math.max(4, x(hover) + 12 > width - 168 ? x(hover) - 168 : x(hover) + 12)) : 0;
  const style = { "--series-issued": COLOURS.issued, "--series-checked": COLOURS.checked } as CSSProperties;

  return (
    <div style={style} className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-700" aria-label="Legend">
          <li className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 rounded" style={{ background: COLOURS.issued }} aria-hidden="true" />
            Documents issued <strong className="font-semibold text-slate-900">{totals.issued.toLocaleString()}</strong>
          </li>
          <li className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 rounded" style={{ background: COLOURS.checked }} aria-hidden="true" />
            Times checked <strong className="font-semibold text-slate-900">{totals.checked.toLocaleString()}</strong>
          </li>
        </ul>
        <button type="button" className="tap text-xs font-semibold text-slate-600 underline hover:text-slate-900" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show the chart" : "View as a table"}
        </button>
      </div>

      {asTable ? (
        <div className="mt-3 max-h-64 overflow-auto rounded-md border border-slate-200">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Documents issued and times checked, day by day</caption>
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Day</th>
                <th scope="col" className="px-3 py-2 font-medium">Issued</th>
                <th scope="col" className="px-3 py-2 font-medium">Checked</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.day} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 text-slate-700">{longDate(row.day)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.issued}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.checked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={frame}
          className="relative mt-3 w-full min-w-0 select-none overflow-hidden rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          tabIndex={0}
          role="group"
          aria-label={`Line chart of documents issued and times checked, ${shortDate(from)} to ${shortDate(to)}. Use the left and right arrow keys to read each day.`}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
        >
          <svg width={width} height={HEIGHT} role="img" aria-hidden="true" onPointerMove={onMove} onPointerLeave={() => setHover(null)} className="block touch-pan-y">
            {scale.ticks.map((tick) => (
              <g key={tick}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "#c3c2b7" : "#e1e0d9"} strokeWidth={1} />
                <text x={MARGIN.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" fontSize={11} fill="#898781" className="tabular-nums">
                  {tick}
                </text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text key={i} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize={11} fill="#898781">
                {shortDate(rows[i].day)}
              </text>
            ))}
            <path d={path("checked")} fill="none" stroke={COLOURS.checked} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <path d={path("issued")} fill="none" stroke={COLOURS.issued} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {n === 1 &&
              (["issued", "checked"] as const).map((key) => <circle key={key} cx={x(0)} cy={y(rows[0][key])} r={4} fill={COLOURS[key]} stroke="#fcfcfb" strokeWidth={2} />)}
            {hover !== null && active && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke="#898781" strokeWidth={1} />
                {(["checked", "issued"] as const).map((key) => (
                  <circle key={key} cx={x(hover)} cy={y(active[key])} r={4.5} fill={COLOURS[key]} stroke="#fcfcfb" strokeWidth={2} />
                ))}
              </g>
            )}
            <rect x={MARGIN.left} y={0} width={plotW} height={HEIGHT} fill="transparent" />
          </svg>
          {hover !== null && active && (
            <div
              role="status"
              className="pointer-events-none absolute top-2 z-10 w-40 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md"
              style={{ left: tipLeft }}
            >
              <p className="font-semibold text-slate-900">{longDate(active.day)}</p>
              <p className="mt-1 flex items-center justify-between gap-3 text-slate-700">
                <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: COLOURS.issued }} aria-hidden="true" />Issued</span>
                <strong className="tabular-nums text-slate-900">{active.issued}</strong>
              </p>
              <p className="flex items-center justify-between gap-3 text-slate-700">
                <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: COLOURS.checked }} aria-hidden="true" />Checked</span>
                <strong className="tabular-nums text-slate-900">{active.checked}</strong>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
