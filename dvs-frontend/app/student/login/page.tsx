"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestStudentOtp, verifyStudentOtp, resolveStudentSession, logoutStudent } from "@/lib/services/student_portal";
import { notifyStudentAuthChanged } from "@/lib/student-auth";
import { showToast } from "@/lib/toast";

export default function StudentLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "otp">("email");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isAlreadyLoggedIn, setIsAlreadyLoggedIn] = useState(false);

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

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;

    setFormError(null);
    setLoading(true);
    try {
      const ok = await requestStudentOtp(email);
      if (ok) {
        showToast("Verification code sent to your email.", "success");
        setStep("otp");
      } else {
        const msg = "Could not send code. Please try again.";
        setFormError(msg);
        showToast(msg, "error");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Request failed";
      setFormError(msg);
      showToast(msg, "error");
      setStep("email");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;

    setFormError(null);
    setLoading(true);
    try {
      await verifyStudentOtp(email, code);
      showToast("Signed in successfully.", "success");
      // Trigger a window event so header re-renders
      notifyStudentAuthChanged();
      router.replace("/student/dashboard");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Verification failed";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    setLoading(true);
    try {
      await logoutStudent();
      setIsAlreadyLoggedIn(false);
      showToast("Logged out successfully.", "success");
      notifyStudentAuthChanged();
    } catch {
      showToast("Logout failed.", "error");
    } finally {
      setLoading(false);
    }
  }

  if (isAlreadyLoggedIn) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center">
          <p className="text-slate-700">
            You are already logged into the Student Portal.
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <Link href="/student/dashboard" className="btn btn-primary text-sm">
              Go to Dashboard
            </Link>
            <button
              onClick={handleLogout}
              className="btn btn-outline text-sm"
              disabled={loading}
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md relative overflow-hidden">
        {/* Visual Top Highlight Bar */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500" />

        <div className="mb-4">
          {step === "email" ? (
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors"
            >
              ← Back to Home
            </Link>
          ) : (
            <button
              onClick={() => setStep("email")}
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors"
            >
              ← Change Email
            </button>
          )}
        </div>

        <div className="text-center mb-6">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white text-xl font-bold mb-3 shadow-md">
            S
          </div>
          <h1 className="text-2xl font-bold text-slate-800">Credential Holder Portal</h1>
          <p className="mt-1 text-sm text-slate-500">
            {step === "email"
              ? "Enter the email your institution used when issuing your credentials."
              : `Enter the 6-digit code sent to ${email}`}
          </p>
        </div>

        {step === "email" ? (
          <form className="space-y-4" onSubmit={handleSendOtp}>
            <TextField
              label="Enter your registered email"
              type="email"
              value={email}
              onChange={(value) => {
                setEmail(value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g. student@auca.ac.rw"
              required
            />
            {formError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {formError}
              </p>
            ) : null}
            <SubmitButton
              label="Send Verification Code"
              loadingLabel="Sending code..."
              isLoading={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-700 border-indigo-600 text-white"
            />
          </form>
        ) : (
          <form className="space-y-4" onSubmit={handleVerifyOtp}>
            <TextField
              label="6-Digit Verification Code"
              type="text"
              value={code}
              onChange={(value) => {
                setCode(value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g. 123456"
              required
            />
            {formError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {formError}
              </p>
            ) : null}
            <SubmitButton
              label="Verify and Log In"
              loadingLabel="Verifying..."
              isLoading={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-700 border-indigo-600 text-white"
            />
          </form>
        )}

        <p className="mt-5 text-center text-sm text-slate-400">
          Looking for institution dashboard?{" "}
          <Link href="/login" className="text-brand-700 underline">
            Institution Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
