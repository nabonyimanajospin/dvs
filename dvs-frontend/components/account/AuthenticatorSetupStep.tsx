"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

type Props = {
  /** The otpauth:// address. On a phone, opening it hands the account to the authenticator app in one tap. */
  provisioningUri: string;
  /** The same secret as a picture to scan, from the server. */
  qrPngBase64?: string;
  /** The same secret in groups of four, to type in. */
  manualKey?: string;
};

/** Three ways to add the account to an authenticator app: scan it, tap it (phone), or type the key. */
export default function AuthenticatorSetupStep({ provisioningUri, qrPngBase64, manualKey }: Props) {
  const [copied, setCopied] = useState(false);

  async function copyKey() {
    try {
      await navigator.clipboard.writeText((manualKey ?? "").replace(/\s/g, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the key is shown in full, so it can still be copied by hand */
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        {qrPngBase64 && (
          <div className="shrink-0 self-center rounded-lg border border-slate-200 bg-white p-2 sm:self-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- a one-off image made for this person right now */}
            <img src={`data:image/png;base64,${qrPngBase64}`} alt="QR code to add this account to your authenticator app" width={176} height={176} className="h-44 w-44" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-3 text-sm text-slate-700">
          <p>
            <strong className="text-slate-900">On a computer:</strong> open your authenticator app on your phone, choose Add account, and scan the picture.
          </p>
          <p>
            <strong className="text-slate-900">On the phone you are using now:</strong> you cannot scan your own screen. Tap the button below, or type the key.
          </p>
          <div className="flex flex-wrap gap-2">
            <a href={provisioningUri} className="btn btn-primary px-3 py-2 text-xs">
              Open in my authenticator app
            </a>
          </div>
          {manualKey && (
            <div>
              <p className="text-xs text-slate-500">Or type this key into the app (spaces do not matter):</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="select-all break-all rounded bg-slate-100 px-2 py-1.5 font-mono text-sm tracking-wider text-slate-900">{manualKey}</code>
                <button type="button" className="btn btn-outline gap-1.5 px-3 py-1.5 text-xs" onClick={() => void copyKey()}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  {copied ? "Copied" : "Copy key"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
