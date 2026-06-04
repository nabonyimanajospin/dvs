"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestInstitution } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

export default function RegisterInstitutionPage() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockedName, setBlockedName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    // Frontend validation
    if (name.trim().length < 3) {
      setError("Institution name must be at least 3 characters.");
      setLoading(false);
      return;
    }
    if (!/^[A-Z0-9]+$/.test(code.trim().toUpperCase())) {
      setError("Institution code must contain only letters and numbers (e.g. AUCA, UR2).");
      setLoading(false);
      return;
    }
    if (code.trim().length < 2 || code.trim().length > 10) {
      setError("Institution code must be between 2 and 10 characters.");
      setLoading(false);
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      setLoading(false);
      return;
    }

    try {
      await requestInstitution({
        name: name.trim(),
        code: code.trim().toUpperCase(),
        official_email: email.trim().toLowerCase(),
        password,
      });
      setSubmitted(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Registration failed";
      if (message.toLowerCase().includes("suspended") || message.toLowerCase().includes("already") || message.toLowerCase().includes("conflict")) {
        setBlocked(true);
        setBlockedName(name.trim());
        setError(message);
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <div className="text-4xl">⏳</div>
          <h1 className="mt-3 text-2xl font-semibold text-brand-900">Request Submitted</h1>
          <p className="mt-3 text-slate-600">
            Your institution has been registered and is now <strong>pending approval</strong>.
          </p>
          <p className="mt-2 text-sm text-slate-500">
            Our team will review your request and verify your institution.
            Once approved, you will be able to log in and start registering documents.
          </p>
          <div className="mt-6">
            <Link href="/login" className="btn btn-primary">
              Go to Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (blocked) {
    const isSuspended = error?.toLowerCase().includes("suspended");
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <div className="text-4xl">{isSuspended ? "⛔" : "🚫"}</div>
          <h1 className="mt-3 text-2xl font-semibold text-red-800">
            {isSuspended ? "Institution Suspended" : "Institution Already Registered"}
          </h1>
          <p className="mt-3 text-slate-600">
            <strong>{blockedName}</strong> {isSuspended
              ? "has been suspended from the DVS platform."
              : "is already registered in this system."}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {isSuspended
              ? "To reactivate your institution, please contact DVS support."
              : "If you are the official representative of this institution and believe this is a mistake, please contact your institution's IT department or the person who originally registered your institution."}
          </p>
          {isSuspended && (
            <a
              href="mailto:support@dvs.rw"
              className="mt-4 inline-block btn btn-primary"
            >
              Contact support@dvs.rw
            </a>
          )}
          {!isSuspended && (
            <div className="mt-6 flex justify-center gap-3">
              <button
                className="btn btn-outline"
                onClick={() => { setBlocked(false); setName(""); }}
                type="button"
              >
                Try a Different Name
              </button>
              <Link href="/login" className="btn btn-primary">
                Login Instead
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-md">
        <div className="mb-4">
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Back to Home
          </Link>
        </div>
        <PageHeader
          title="Register Your Institution"
          subtitle="Submit your institution's details for review. Once approved, you can start issuing verified documents."
        />
        <form className="mt-5 space-y-4" onSubmit={onSubmit}>
          <TextField
            label="Institution Full Name"
            value={name}
            onChange={setName}
            placeholder="e.g. Adventist University of Central Africa"
            required
          />
          <TextField
            label="Institution Code"
            value={code}
            onChange={(v) => setCode(v.toUpperCase())}
            placeholder="e.g. AUCA"
            required
          />
          <TextField
            label="Official Email Address"
            type="email"
            value={email}
            onChange={setEmail}
            placeholder="admin@auca.ac.rw"
            required
          />
          <TextField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="Minimum 8 characters"
            required
          />
          <p className="-mt-2 text-xs text-slate-400">Minimum 8 characters required.</p>
          <SubmitButton
            label="Submit Request"
            loadingLabel="Submitting..."
            isLoading={loading}
            className="w-full"
          />
        </form>
        <p className="mt-4 text-center text-sm text-slate-500">
          Already approved?{" "}
          <Link href="/login" className="text-brand-700 underline">
            Login here
          </Link>
        </p>
      </div>
    </div>
  );
}
