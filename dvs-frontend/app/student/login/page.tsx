"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestStudentOtp, verifyStudentOtp, resolveStudentSession, logoutStudent } from "@/lib/services/student_portal";
import { notifyStudentAuthChanged } from "@/lib/student-auth";
import { showToast } from "@/lib/toast";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

export default function StudentLoginPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "otp">("email");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isAlreadyLoggedIn, setIsAlreadyLoggedIn] = useState(false);

  const [resendTimer, setResendTimer] = useState(0);

  useEffect(() => {
    async function checkSession() {
      const student = await resolveStudentSession();
      if (student) {
        setIsAlreadyLoggedIn(true);
        router.push("/student/dashboard");
      }
    }
    void checkSession();
  }, [router]);

  // Countdown timer for Resend Code
  useEffect(() => {
    if (resendTimer > 0) {
      const timer = setTimeout(() => setResendTimer(resendTimer - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendTimer]);

  // Auto-submit OTP when 6 digits are entered
  useEffect(() => {
    if (step === "otp" && code.length === 6 && !loading) {
      void handleVerifyOtp();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, step]);

  async function handleSendOtp(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!email.trim() || resendTimer > 0) return;

    setFormError(null);
    setLoading(true);
    try {
      const ok = await requestStudentOtp(email);
      if (ok) {
        showToast(step === "email" ? t("holder.codeSent") : t("holder.codeResent"), "success");
        setStep("otp");
        setResendTimer(180); // Start 3 min cooldown
        setCode(""); // Clear previous code on resend
      } else {
        const msg = t("holder.codeNotSent");
        setFormError(msg);
        showToast(msg, "error");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("form.requestFailed");
      setFormError(msg);
      showToast(msg, "error");
      setStep("email");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e?: FormEvent) {
    if (e) e.preventDefault();
    if (code.length !== 6) {
      if (e) setFormError(t("holder.codeSixDigits"));
      return;
    }

    setFormError(null);
    setLoading(true);
    try {
      await verifyStudentOtp(email, code);
      showToast(t("login.success"), "success");
      // Trigger a window event so header re-renders
      notifyStudentAuthChanged();
      router.replace("/student/dashboard");
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("holder.verifyFailed");
      setFormError(msg);
      showToast(msg, "error");
      setCode(""); // Clear on failure for easy re-entry
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await logoutStudent();
      setIsAlreadyLoggedIn(false);
      showToast(t("holder.signedOut"), "success");
      notifyStudentAuthChanged();
    } catch {
      showToast(t("holder.signOutFailed"), "error");
    } finally {
      setLoading(false);
    }
  }

  if (isAlreadyLoggedIn) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center">
          <p className="text-slate-700">
            {t("holder.alreadyIn")}
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <Link href="/student/dashboard" className="btn btn-primary text-sm">
              {t("holder.goDashboard")}
            </Link>
            <button
              onClick={handleLogout}
              className="btn btn-outline text-sm"
              disabled={loading}
            >
              {t("holder.signOut")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md relative overflow-hidden">
        <div className="mb-4">
          {step === "email" ? (
            <Link
              href="/"
              className="tap inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors"
            >
              {t("form.backHome")}
            </Link>
          ) : (
            <button
              onClick={() => {
                setStep("email");
                setCode("");
                setResendTimer(0);
              }}
              className="tap inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors"
            >
              {t("holder.changeEmail")}
            </button>
          )}
        </div>

        <div className="text-center mb-6">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-brand-700 text-white text-xl font-bold mb-3">
            S
          </div>
          <h1 className="text-2xl font-bold text-slate-800">{t("holder.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {step === "email"
              ? t("holder.emailText")
              : t("holder.codeText", { email })}
          </p>
        </div>

        {step === "email" ? (
          <form className="space-y-4" onSubmit={handleSendOtp}>
            <TextField
              label={t("holder.emailLabel")}
              type="email"
              value={email}
              autoFocus
              onChange={(value) => {
                setEmail(value);
                if (formError) setFormError(null);
              }}
              autoComplete="email"
              placeholder={t("holder.emailExample")}
              required
            />
            {formError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {formError}
              </p>
            ) : null}
            <SubmitButton
              label={t("holder.send")}
              loadingLabel={t("holder.sending")}
              isLoading={loading}
              className="w-full"
            />
          </form>
        ) : (
          <form className="space-y-4" onSubmit={handleVerifyOtp}>
            <TextField
              label={t("holder.codeLabel")}
              autoComplete="one-time-code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(value) => {
                // Only allow numbers
                const numericVal = value.replace(/\D/g, "");
                if (numericVal.length <= 6) {
                  setCode(numericVal);
                }
                if (formError) setFormError(null);
              }}
              placeholder="123456"
              required
            />
            {formError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {formError}
              </p>
            ) : null}
            <SubmitButton
              label={t("holder.verify")}
              loadingLabel={t("holder.verifying")}
              isLoading={loading || code.length === 6} // Shows loading during auto-submit
              className="w-full"
            />
            
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => void handleSendOtp()}
                disabled={resendTimer > 0 || loading}
                className={`text-sm ${resendTimer > 0 ? "text-slate-400 cursor-not-allowed" : "text-brand-700 hover:underline font-medium"}`}
              >
                {resendTimer > 0 
                  ? t("holder.resendIn", { time: `${Math.floor(resendTimer / 60)}:${(resendTimer % 60).toString().padStart(2, "0")}` }) 
                  : t("holder.resend")}
              </button>
            </div>
          </form>
        )}

        <p className="mt-5 text-center text-sm text-slate-400">
          {t("holder.lookingFor")}{" "}
          <Link href="/login" className="text-brand-700 underline">
            {t("holder.institutionSignIn")}
          </Link>
        </p>
        <p className="mt-3 text-center text-sm">
          <Link href="/privacy" className="tap text-slate-500 underline hover:text-brand-700">
            {t("holder.privacyNote")}
          </Link>
        </p>
      </div>
    </div>
  );
}
