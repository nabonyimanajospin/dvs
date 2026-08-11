"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function VerifyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl text-center space-y-4">
        <p className="text-sm font-semibold uppercase tracking-wide text-amber-800">Error</p>
        <h1 className="text-xl font-bold text-slate-700">Verification Failed</h1>
        <p className="text-sm text-slate-500">
          An error occurred while loading the verification result. Please try again.
        </p>
        <div className="flex justify-center gap-3">
          <button onClick={reset} className="btn btn-primary">
            Try Again
          </button>
          <Link href="/verify" className="btn btn-outline">
            Verify Another Document
          </Link>
        </div>
        {error.digest && (
          <p className="font-mono text-xs text-slate-400">Error ID: {error.digest}</p>
        )}
      </div>
    </div>
  );
}
