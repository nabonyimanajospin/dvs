"use client";

import { useEffect, useRef, useState } from "react";
import { loginWithGoogle, type CurrentUser } from "@/lib/services/auth";
import { notifyAuthStateChanged } from "@/lib/auth";

interface GoogleSignInButtonProps {
  onMfaRequired?: (challenge: string) => void;
  onSuccess?: (user: CurrentUser) => void;
  onError?: (error: string) => void;
  disabled?: boolean;
  text?: string;
  className?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          prompt: () => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: "standard" | "icon";
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with" | "signin";
              shape?: "rectangular" | "pill" | "circle" | "square";
              logo_alignment?: "left" | "center";
              width?: string | number;
            }
          ) => void;
        };
      };
    };
  }
}

export default function GoogleSignInButton({
  onSuccess,
  onMfaRequired,
  onError,
  disabled = false,
  text = "Sign in with Google",
  className = "",
}: GoogleSignInButtonProps) {
  const [loading, setLoading] = useState(false);
  const [showConfigNotice, setShowConfigNotice] = useState(false);
  const gisContainerRef = useRef<HTMLDivElement>(null);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

  useEffect(() => {
    if (!clientId) return;

    // Load Google Identity Services script if not already present
    const existingScript = document.getElementById("google-gsi-client");
    if (!existingScript) {
      const script = document.createElement("script");
      script.id = "google-gsi-client";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = initializeGis;
      document.body.appendChild(script);
    } else if (window.google?.accounts?.id) {
      initializeGis();
    }

    function initializeGis() {
      if (!window.google?.accounts?.id || !clientId) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response: { credential: string }) => {
          if (!response.credential) {
            onError?.("Failed to obtain Google authentication credential.");
            return;
          }
          await handleGoogleCredential(response.credential);
        },
      });
    }
  }, [clientId]);

  async function handleGoogleCredential(idToken: string) {
    setLoading(true);
    try {
      const result = await loginWithGoogle(idToken);
      if (result.mfa_required && result.mfa_challenge_token) {
        if (onMfaRequired) { onMfaRequired(result.mfa_challenge_token); return; }
        throw new Error("Sign in with email to complete your two-step verification.");
      }
      if (!result.user) {
        throw new Error("Authentication succeeded but account details could not be retrieved.");
      }
      notifyAuthStateChanged();
      onSuccess?.(result.user as CurrentUser);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Google authentication failed";
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleButtonClick() {
    if (disabled || loading) return;

    if (clientId && window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
    } else {
      // If client ID is not configured yet in environment, show user-friendly notice
      setShowConfigNotice(true);
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={handleButtonClick}
        disabled={disabled || loading}
        className={`group relative flex w-full items-center justify-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-xs transition-all duration-200 hover:border-slate-300 hover:bg-slate-50/80 hover:shadow-sm active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80 ${className}`}
        aria-label={text}
      >
        {/* Subtle top indicator bar with Google 4-color gradient on hover */}
        <div className="absolute inset-x-0 -top-px h-[2px] rounded-t-lg bg-gradient-to-r from-[#4285F4] via-[#EA4335] via-[#FBBC05] to-[#34A853] opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

        {/* Official Multi-Color Google G Logo */}
        {loading ? (
          <svg
            className="h-5 w-5 animate-spin text-[#4285F4]"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        ) : (
          <svg
            className="h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-105"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            {/* Google Blue */}
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            {/* Google Green */}
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            {/* Google Yellow */}
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            {/* Google Red */}
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
        )}

        <span className="font-medium tracking-tight">
          {loading ? "Authenticating with Google..." : text}
        </span>
      </button>

      {/* Hidden GIS container for Google One-Tap or button rendering */}
      <div ref={gisContainerRef} className="hidden" />

      {/* Helpful info modal if Google Client ID is not configured yet */}
      {showConfigNotice && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-900/30">
                <svg className="h-6 w-6" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Google Workspace & Gmail Sign-In
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ready for Production & Institution Domains
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                The backend <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">/api/v1/auth/google</code> endpoint is fully wired and active.
              </p>
              <p>
                To enable live browser popups with Google, add your Google OAuth Client ID to your environment:
              </p>
              <div className="rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-emerald-400">
                NEXT_PUBLIC_GOOGLE_CLIENT_ID=&quot;your-google-client-id.apps.googleusercontent.com&quot;
              </div>
              <p className="pt-1 text-slate-500">
                Institutions using custom domains (e.g., <code className="font-semibold text-slate-700 dark:text-slate-300">@ur.ac.rw</code>) and standard Gmail accounts (<code className="font-semibold text-slate-700 dark:text-slate-300">@gmail.com</code>) can sign in immediately once registered.
              </p>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfigNotice(false)}
                className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
