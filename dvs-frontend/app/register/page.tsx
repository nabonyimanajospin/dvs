"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestInstitution } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

const PERSONAL_EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com"];

export default function RegisterInstitutionPage() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [physicalAddress, setPhysicalAddress] = useState("");
  const [applicantName, setApplicantName] = useState("");
  const [applicantRole, setApplicantRole] = useState("");
  const [agreedTerms, setAgreedTerms] = useState(false);

  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockedName, setBlockedName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Password strength calculations
  const hasMinLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);

  const strengthScore = (hasMinLength ? 1 : 0) + (hasUpper ? 1 : 0) + (hasNumberOrSymbol ? 1 : 0);

  // Email domain check
  const emailDomain = email.includes("@") ? email.split("@")[1]?.toLowerCase() : "";
  const isPersonalEmail = PERSONAL_EMAIL_DOMAINS.includes(emailDomain);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    // Validation checks
    if (name.trim().length < 3) {
      setError("Institution name must be at least 3 characters.");
      setLoading(false);
      return;
    }
    if (!/^[A-Z0-9]+$/.test(code.trim().toUpperCase())) {
      setError("Institution code must contain only uppercase letters and numbers (e.g. AUCA, UR2).");
      setLoading(false);
      return;
    }
    if (code.trim().length < 2 || code.trim().length > 10) {
      setError("Institution code must be between 2 and 10 characters.");
      setLoading(false);
      return;
    }
    if (!registrationNumber.trim()) {
      setError("Official Registration Number (RDB/RTB/MINEDUC) is required for institutional verification.");
      setLoading(false);
      return;
    }
    if (!phoneNumber.trim()) {
      setError("Official Institution Phone Number is required.");
      setLoading(false);
      return;
    }
    if (!applicantName.trim()) {
      setError("Applicant Full Name is required.");
      setLoading(false);
      return;
    }
    if (!hasMinLength) {
      setError("Password must be at least 8 characters.");
      setLoading(false);
      return;
    }
    if (!agreedTerms) {
      setError("Please acknowledge the platform Terms of Service to submit.");
      setLoading(false);
      return;
    }

    try {
      await requestInstitution({
        name: name.trim(),
        code: code.trim().toUpperCase(),
        official_email: email.trim().toLowerCase(),
        password,
        registration_number: registrationNumber.trim(),
        phone_number: phoneNumber.trim(),
        physical_address: physicalAddress.trim(),
        applicant_name: applicantName.trim(),
        applicant_role: applicantRole.trim(),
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
      <div className="container-page py-12">
        <div className="card mx-auto max-w-lg text-center space-y-4 p-8 border border-emerald-200 bg-emerald-50/30">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-800">
            ✓
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Registration Request Submitted</h1>
          
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-left text-xs text-slate-700 space-y-2">
            <p><strong>Institution:</strong> {name.trim()} ({code.trim().toUpperCase()})</p>
            <p><strong>Registration No.:</strong> {registrationNumber.trim()}</p>
            <p><strong>Official Email:</strong> {email.trim().toLowerCase()}</p>
            <p><strong>Applicant:</strong> {applicantName.trim()} ({applicantRole.trim() || "Applicant"})</p>
            <p><strong>Initial Status:</strong> <span className="font-semibold text-amber-700">Pending Administrative Approval</span></p>
            <p><strong>Trial Clock:</strong> Starts strictly upon official approval (90 Days / 150 Free Verified Documents)</p>
          </div>

          <p className="text-xs text-slate-600">
            Our platform administrators will review your institution credentials against official accreditation records. Once approved, you can log in and start issuing tamper-proof verified documents.
          </p>

          <div className="pt-2">
            <Link href="/login" className="btn btn-primary w-full text-xs py-2.5">
              Proceed to Login →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (blocked) {
    return (
      <div className="container-page py-12">
        <div className="card mx-auto max-w-lg text-center space-y-4 p-8 border border-amber-200 bg-amber-50/30">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-xl text-amber-800">
            ⚠️
          </div>
          <h1 className="text-xl font-bold text-amber-950">Registration Cannot Proceed</h1>
          <p className="text-xs text-slate-700">
            <strong>{blockedName}</strong> is already registered or restricted on the DDVS platform.
          </p>
          
          <div className="pt-4 flex justify-center gap-3">
            <button
              className="btn btn-outline text-xs py-2"
              onClick={() => { setBlocked(false); setName(""); setCode(""); }}
              type="button"
            >
              Try Different Name / Code
            </button>
            <Link href="/login" className="btn btn-primary text-xs py-2">
              Login Instead
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page py-8">
      <div className="card mx-auto max-w-lg space-y-6 shadow-lg border border-slate-200">
        <div>
          <Link href="/" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-brand-700 transition-colors mb-3">
            ← Back to Home
          </Link>
          <PageHeader
            title="Register Your Institution"
            subtitle="Request an official DDVS verification workspace for your university or institute."
          />
        </div>

        {/* Free Trial Highlight Badge */}
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-3 flex items-center gap-3">
          <span className="text-lg">🎓</span>
          <p className="text-xs text-brand-950">
            Once approved by administrative review, your institution receives a <strong>90-day or 150-document free trial</strong> with full Ed25519 signing and verification features. The trial clock begins strictly upon official approval.
          </p>
        </div>

        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField
            label="Institution Full Name *"
            value={name}
            onChange={setName}
            placeholder="e.g. Adventist University of Central Africa"
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <TextField
                label="Institution Code (Short Code) *"
                value={code}
                onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                placeholder="e.g. AUCA"
                required
              />
              {code.trim().length >= 2 && (
                <p className="mt-1 text-[11px] text-slate-600 font-medium">
                  Format: <span className="font-mono text-brand-700 bg-brand-50 px-1 py-0.5 rounded">{code.trim().toUpperCase()}-DEG-2026-ABC123</span>
                </p>
              )}
            </div>

            <TextField
              label="Registration Number (RDB/RTB/MINEDUC) *"
              value={registrationNumber}
              onChange={setRegistrationNumber}
              placeholder="e.g. RTB/ACCRED/2024/0912"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <TextField
                label="Official Institutional Email Address *"
                type="email"
                value={email}
                onChange={setEmail}
                placeholder="admin@auca.ac.rw"
                required
              />
              {isPersonalEmail && (
                <p className="mt-1 text-[11px] text-amber-700 font-medium">
                  💡 Official domain (e.g. @auca.ac.rw) speeds up approval.
                </p>
              )}
            </div>

            <TextField
              label="Official Institution Phone Number *"
              type="text"
              value={phoneNumber}
              onChange={setPhoneNumber}
              placeholder="e.g. +250 788 123 456"
              required
            />
          </div>

          <TextField
            label="Physical Campus Address *"
            value={physicalAddress}
            onChange={setPhysicalAddress}
            placeholder="e.g. Kigali, Gasabo District, KG 541 St"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField
              label="Applicant Full Name *"
              value={applicantName}
              onChange={setApplicantName}
              placeholder="e.g. Dr. Jean Baptiste Hakizimana"
              required
            />

            <TextField
              label="Applicant Official Role / Title"
              value={applicantRole}
              onChange={setApplicantRole}
              placeholder="e.g. Director of Academic Affairs / Registrar"
            />
          </div>

          <div>
            <TextField
              label="Administrator Password *"
              type="password"
              value={password}
              onChange={setPassword}
              placeholder="Minimum 8 characters"
              required
            />

            {/* Password Strength Indicator */}
            {password.length > 0 && (
              <div className="mt-2 space-y-1.5 bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-[11px]">
                <div className="flex items-center justify-between text-slate-600 font-semibold">
                  <span>Password Strength</span>
                  <span className={strengthScore === 3 ? "text-emerald-700" : strengthScore === 2 ? "text-amber-700" : "text-red-600"}>
                    {strengthScore === 3 ? "Strong" : strengthScore === 2 ? "Medium" : "Weak"}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      strengthScore === 3 ? "bg-emerald-500" : strengthScore === 2 ? "bg-amber-500" : "bg-red-500"
                    }`}
                    style={{ width: `${(strengthScore / 3) * 100}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-1">
                  <span className={hasMinLength ? "text-emerald-700 font-bold" : "text-slate-400"}>
                    {hasMinLength ? "✓" : "○"} 8+ characters
                  </span>
                  <span className={hasUpper ? "text-emerald-700 font-bold" : "text-slate-400"}>
                    {hasUpper ? "✓" : "○"} Uppercase letter
                  </span>
                  <span className={hasNumberOrSymbol ? "text-emerald-700 font-bold" : "text-slate-400"}>
                    {hasNumberOrSymbol ? "✓" : "○"} Number or symbol
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Terms & Data Privacy Agreement */}
          <div className="pt-2">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
              <input
                type="checkbox"
                required
                className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                checked={agreedTerms}
                onChange={(e) => setAgreedTerms(e.target.checked)}
              />
              <span>
                I represent that I am an authorized representative of this institution and agree to the <strong>DDVS Platform Terms of Service & Data Privacy Policy</strong>.
              </span>
            </label>
          </div>

          <SubmitButton
            label="Submit Registration Request →"
            loadingLabel="Submitting Request..."
            isLoading={loading}
            disabled={!agreedTerms}
            className="w-full text-xs py-2.5 mt-2"
          />
        </form>

        <p className="text-center text-xs text-slate-500 border-t border-slate-100 pt-4">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-brand-700 underline hover:text-brand-900">
            Log in to your workspace
          </Link>
        </p>
      </div>
    </div>
  );
}
