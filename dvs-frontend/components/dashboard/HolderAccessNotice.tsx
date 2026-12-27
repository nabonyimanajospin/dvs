"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listDocumentPage } from "@/lib/services/documents";

export const NEEDS_ACCESS_HREF = "/dashboard/documents?show=needs-access";

/** Tells the institution that some documents have neither an email nor a PIN. Shows nothing when all is well. */
export default function HolderAccessNotice() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listDocumentPage({ needs_holder_access: true, limit: 1 })
      .then((page) => {
        if (!cancelled) setCount(page.items[0]?.needs_holder_access ? page.total : 0);
      })
      .catch(() => { /* A reminder only: the page itself reports connection problems. */ });
    return () => {
      cancelled = true;
    };
  }, []);

  if (count === 0) return null;
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-sm font-semibold text-amber-950">
          {count === 1 ? "1 document needs an email or a PIN" : `${count.toLocaleString()} documents need an email or a PIN`}
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-5 text-amber-900">
          They still verify, but their holders cannot open the full details or the PDF until you add one.
        </p>
      </div>
      <Link href={NEEDS_ACCESS_HREF} className="btn btn-outline min-h-11 shrink-0 text-sm">
        Show {count === 1 ? "it" : "them"}
      </Link>
    </div>
  );
}
