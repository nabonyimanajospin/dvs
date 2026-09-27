"use client";

import React, { useEffect, useState } from "react";
import { X, QrCode, Copy, Check, ExternalLink, ShieldCheck, Download } from "lucide-react";
import { resolveBackendOrigin } from "@/lib/api";

type VerificationQrModalProps = {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
  institutionName?: string;
  holderName?: string;
};

export default function VerificationQrModal({
  isOpen,
  onClose,
  documentId,
  institutionName,
  holderName,
}: VerificationQrModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.body.style.overflow = "unset";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const verifyUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/verify/${encodeURIComponent(documentId)}`
      : `/verify/${documentId}`;

  const qrImageUrl = `${resolveBackendOrigin()}/api/v1/verification/${encodeURIComponent(
    documentId
  )}/qr`;

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
      <div
        className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 text-center animate-ddvs-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-3 border border-emerald-100 shadow-sm">
          <QrCode className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-black text-slate-900 tracking-tight">
          Scan to Verify Credential
        </h2>
        <p className="mt-1 text-xs text-slate-500 max-w-xs mx-auto">
          Scan this QR code with any smartphone camera to inspect the cryptographic proof directly from the DDVS registry.
        </p>

        {/* Document Quick Metadata */}
        <div className="mt-4 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
          <div className="font-mono font-bold text-slate-800">{documentId}</div>
          {(institutionName || holderName) && (
            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
              {holderName ? `${holderName} • ` : ""}
              {institutionName ?? ""}
            </div>
          )}
        </div>

        {/* QR Code Graphic Container */}
        <div className="my-5 flex justify-center">
          <div className="p-3 bg-white rounded-2xl border-2 border-emerald-200/80 shadow-md inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrImageUrl}
              alt={`Verification QR Code for ${documentId}`}
              className="w-48 h-48 sm:w-56 sm:h-56 object-contain rounded-lg"
              loading="eager"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleCopy}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 px-4 text-xs shadow-sm transition active:scale-98"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4" />
                <span>Link Copied to Clipboard!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy Verification Link</span>
              </>
            )}
          </button>

          <a
            href={qrImageUrl}
            download={`ddvs-qr-${documentId}.png`}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold py-2 px-4 text-xs transition"
          >
            <Download className="w-4 h-4 text-slate-500" />
            <span>Download High-Res QR Image</span>
          </a>
        </div>
      </div>
    </div>
  );
}
