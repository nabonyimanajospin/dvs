/** A list of labelled bars. The number and the share are always printed, so colour and length are only a help. */
export default function BarList({ title, rows, empty }: { title: string; rows: Array<{ label: string; count: number }>; empty: string }) {
  const largest = Math.max(1, ...rows.map((row) => row.count));
  const total = rows.reduce((sum, row) => sum + row.count, 0) || 1;
  return (
    <div className="card">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700">{row.label}</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {row.count.toLocaleString()} <span className="font-normal text-slate-500">· {Math.round((row.count / total) * 100)}%</span>
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(3, (row.count / largest) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
