import React from "react";

export default function HashTamperSeal({ hash }: { hash?: string | null }) {
  if (!hash) return null;
  const preview = hash.length > 16 ? `${hash.slice(0, 8)}...${hash.slice(-8)}` : hash;
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">PDF Tamper Seal</p>
      <p className="mt-1 text-sm text-emerald-900">
        The official PDF hash is registered with DDVS and checked during verification.
      </p>
      <p className="mt-2 break-all font-mono text-xs font-semibold text-emerald-800">{preview}</p>
    </div>
  );
}
