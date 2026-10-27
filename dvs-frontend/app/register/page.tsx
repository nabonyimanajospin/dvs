"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestInstitution, uploadAccreditationFile } from "@/lib/services/institutions";
import { ACCREDITATION_MAX_BYTES, ACCREDITATION_TYPES, INSTITUTION_TYPES } from "@/lib/institution-types";
import { showToast } from "@/lib/toast";

const STEPS = ["Institution", "Contact & applicant", "Account & review"];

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
  const [confirmPassword, setConfirmPassword] = useState("");
  const [institutionType, setInstitutionType] = useState("");
  const [accreditationBody, setAccreditationBody] = useState("");
  const [website, setWebsite] = useState("");
  const [accreditationFile, setAccreditationFile] = useState<File | null>(null);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockedName, setBlockedName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Password strength calculations
  const hasMinLength = password.length >= 10;
  const hasUpper = /[A-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);

  const strengthScore = (hasMinLength ? 1 : 0) + (hasUpper ? 1 : 0) + (hasNumberOrSymbol ? 1 : 0);

  // Email domain check
  const emailDomain = email.includes("@") ? email.split("@")[1]?.toLowerCase() : "";
  const isPersonalEmail = PERSONAL_EMAIL_DOMAINS.includes(emailDomain);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  // What must be filled before moving on from each step, said in plain words.
  function problemWithStep(index: number): string | null {
    if (index === 0) {
      if (!name.trim()) return "Please enter the institution's full name.";
      if (code.trim().length < 2) return "Please enter a short code of at least 2 letters or numbers.";
      if (!institutionType) return "Please choose the type of institution.";
      if (!registrationNumber.trim()) return "Please enter the official registration number.";
      if (accreditationBody.trim().length < 2) return "Please enter the accreditation or regulatory body.";
    }
    if (index === 1) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Please enter a valid official email address.";
      if (!phoneNumber.trim()) return "Please enter the institution's phone number.";
      if (!physicalAddress.trim()) return "Please enter the physical campus address.";
      if (!applicantName.trim()) return "Please enter your full name as the applicant.";
      if (website.trim() && !/^https?:\/\/\S+$/i.test(website.trim())) return "The website must start with http:// or https://";
    }
    if (index === 2) {
      if (password.length < 10) return "The password must be at least 10 characters.";
    }
    return null;
  }

  function goNext() {
    const problem = problemWithStep(step);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step < STEPS.length - 1) {
      goNext();
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords are not the same.");
      return;
    }
    setLoading(true);
    setError(null);

    if (!agreedTerms) {
      setError("Please acknowledge the platform Terms of Service to submit.");
      setLoading(false);
      return;
    }

    import("@/lib/schemas/institution").then(async ({ requestInstitutionSchema }) => {
      const parsed = requestInstitutionSchema.safeParse({
        name: name.trim(),
        code: code.trim().toUpperCase(),
        official_email: email.trim().toLowerCase(),
        password,
        institution_type: institutionType,
        accreditation_body: accreditationBody.trim(),
        website: website.trim() || undefined,
        registration_number: registrationNumber.trim(),
        phone_number: phoneNumber.trim(),
        physical_address: physicalAddress.trim(),
        applicant_name: applicantName.trim(),
        applicant_role: applicantRole.trim(),
      });

      if (!parsed.success) {
        setError(parsed.error.errors[0].message);
        setLoading(false);
        return;
      }

      try {
        const created = await requestInstitution(parsed.data);
        if (accreditationFile) {
          try {
            await uploadAccreditationFile(created.id, accreditationFile);
          } catch (uploadError) {
            setFileNotice(
              `Your application was received, but the document could not be uploaded (${uploadError instanceof Error ? uploadError.message : "unknown problem"}). Please send it to support so the review can continue.`,
            );
          }
        }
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
    }).catch(() => {
      setError("Failed to load validation rules");
      setLoading(false);
    });
  }

  if (submitted) {
    return (
      <div className="container-page py-12">
        <div className="card mx-auto max-w-lg text-center space-y-4 p-8 border border-emerald-200 bg-emerald-50/30">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-800">
            ✓
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Registration Request Submitted</h1>
          
          <div className="rounded-lg border border-slate-200 bg-white p-4 text-left text-xs text-slate-700 space-y-2">
            <p><strong>Institution:</strong> {name.trim()} ({code.trim().toUpperCase()})</p>
            <p><strong>Registration No.:</strong> {registrationNumber.trim()}</p>
            <p><strong>Accreditation document:</strong> {accreditationFile && !fileNotice ? "Uploaded" : "Not attached"}</p>
            <p><strong>Official Email:</strong> {email.trim().toLowerCase()}</p>
            <p><strong>Applicant:</strong> {applicantName.trim()} ({applicantRole.trim() || "Applicant"})</p>
            <p><strong>Initial Status:</strong> <span className="font-semibold text-amber-700">Pending Administrative Approval</span></p>
            <p><strong>Trial Clock:</strong> Starts strictly upon official approval (90 Days / 150 Free Verified Documents)</p>
          </div>

          {fileNotice && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900">{fileNotice}</p>}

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
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <TriangleAlert className="h-6 w-6" aria-hidden="true" />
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
          <Link href="/" className="tap inline-flex items-center gap-1 text-xs text-slate-500 hover:text-brand-700 transition-colors mb-3">
            ← Back to Home
          </Link>
          <PageHeader
            title="Register Your Institution"
            subtitle="Request an official DDVS verification workspace for your university or institute."
          />
        </div>

        {/* Free Trial Highlight Badge */}
        <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-3 flex items-center gap-3">
          <p className="text-xs text-brand-950">
            Once approved by administrative review, your institution receives a <strong>90-day or 150-document free trial</strong> with full Ed25519 signing and verification features. The trial clock begins strictly upon official approval.
          </p>
        </div>

        {/* Progress */}
        <ol className="flex items-center gap-2" aria-label="Registration progress">
          {STEPS.map((label, index) => (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                aria-current={index === step ? "step" : undefined}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  index < step ? "bg-brand-600 text-white" : index === step ? "bg-brand-600 text-white ring-4 ring-brand-600/20" : "border border-slate-300 bg-white text-slate-400"
                }`}
              >
                {index < step ? "✓" : index + 1}
              </span>
              <span className={`hidden text-xs font-medium sm:block ${index === step ? "text-brand-700" : "text-slate-400"}`}>{label}</span>
              {index < STEPS.length - 1 && <span className={`h-0.5 flex-1 ${index < step ? "bg-brand-600" : "bg-slate-200"}`} />}
            </li>
          ))}
        </ol>

        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">Institution details</h2>
              <TextField label="Institution Full Name *" value={name} onChange={setName} placeholder="e.g. Adventist University of Central Africa" required />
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
                      Document IDs will look like <span className="font-mono text-brand-700 bg-brand-50 px-1 py-0.5 rounded">{code.trim().toUpperCase()}-CRT-2026-ABC123</span>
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
                  <label className="mb-1 block text-sm font-medium" htmlFor="institution-type">Institution Type *</label>
                  <select id="institution-type" className="input" value={institutionType} onChange={(e) => setInstitutionType(e.target.value)} required>
                    <option value="">Select type</option>
                    {INSTITUTION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </div>
                <TextField label="Accreditation / Regulatory Body *" value={accreditationBody} onChange={setAccreditationBody} placeholder="e.g. Rwanda TVET Board, Higher Education Council" required />
              </div>
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                Your registration number is checked against official records as part of the review.
              </p>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">Contact and applicant</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <TextField label="Official Institutional Email Address *" type="email" value={email} onChange={setEmail} placeholder="admin@auca.ac.rw" required />
                  {isPersonalEmail && (
                    <p className="mt-1 text-[11px] text-amber-700 font-medium">An official domain (e.g. @auca.ac.rw) speeds up approval.</p>
                  )}
                </div>
                <TextField label="Official Institution Phone Number *" type="text" value={phoneNumber} onChange={setPhoneNumber} placeholder="e.g. +250 788 123 456" required />
              </div>
              <TextField label="Website" value={website} onChange={setWebsite} placeholder="https://www.yourinstitution.rw (optional)" />
              <TextField label="Physical Campus Address *" value={physicalAddress} onChange={setPhysicalAddress} placeholder="e.g. Kigali, Gasabo District, KG 541 St" required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TextField label="Applicant Full Name *" value={applicantName} onChange={setApplicantName} placeholder="e.g. Dr. Jean Baptiste Hakizimana" required />
                <TextField label="Applicant Role / Title" value={applicantRole} onChange={setApplicantRole} placeholder="e.g. Registrar" />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">Account and review</h2>
              <div>
                <TextField label="Administrator Password *" type="password" value={password} onChange={setPassword} placeholder="Minimum 10 characters" required />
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
                        className={`h-full transition-all duration-300 ${strengthScore === 3 ? "bg-emerald-500" : strengthScore === 2 ? "bg-amber-500" : "bg-red-500"}`}
                        style={{ width: `${(strengthScore / 3) * 100}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 pt-1">
                      <span className={hasMinLength ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasMinLength ? "✓" : "○"} 10+ characters</span>
                      <span className={hasUpper ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasUpper ? "✓" : "○"} Uppercase letter</span>
                      <span className={hasNumberOrSymbol ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasNumberOrSymbol ? "✓" : "○"} Number or symbol</span>
                    </div>
                  </div>
                )}
              </div>
              <TextField label="Confirm Password *" type="password" value={confirmPassword} onChange={setConfirmPassword} placeholder="Type the password again" required />
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p role="alert" className="text-xs font-medium text-red-600">The two passwords are not the same.</p>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="accreditation-file">Accreditation document (recommended)</label>
                <input
                  id="accreditation-file"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg"
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0] ?? null;
                    if (chosen && !ACCREDITATION_TYPES.includes(chosen.type)) {
                      setError("The document must be a PDF, PNG or JPEG file.");
                      e.target.value = "";
                      setAccreditationFile(null);
                    } else if (chosen && chosen.size > ACCREDITATION_MAX_BYTES) {
                      setError("The document must be 5 MB or smaller.");
                      e.target.value = "";
                      setAccreditationFile(null);
                    } else {
                      setAccreditationFile(chosen);
                    }
                  }}
                />
                <p className="mt-1 text-[11px] text-slate-500">Your accreditation certificate or licence (PDF, PNG or JPEG, up to 5 MB). Applications with a document are approved faster.</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white">
                <p className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Check your details</p>
                {[
                  ["Institution", `${name.trim()} (${code.trim().toUpperCase()})`],
                  ["Type", institutionType],
                  ["Registration No.", registrationNumber.trim()],
                  ["Accreditation", `${accreditationBody.trim()}${accreditationFile ? ` · ${accreditationFile.name}` : " · no document"}`],
                  ["Website", website.trim() || "None"],
                  ["Official email", email.trim().toLowerCase()],
                  ["Phone", phoneNumber.trim()],
                  ["Address", physicalAddress.trim()],
                  ["Applicant", `${applicantName.trim()}${applicantRole.trim() ? `, ${applicantRole.trim()}` : ""}`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3 border-b border-slate-50 px-3 py-2 text-xs last:border-b-0">
                    <span className="text-slate-500">{label}</span>
                    <span className="text-right font-medium text-slate-900">{value}</span>
                  </div>
                ))}
                <p className="px-3 py-2 text-[11px] text-slate-500">Once submitted, changes go through support. Use Back if something needs fixing.</p>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                />
                <span>
                  I represent that I am an authorized representative of this institution and agree to the <strong>DDVS Platform Terms of Service &amp; Data Privacy Policy</strong>.
                </span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            {step === 0 ? (
              <Link href="/" className="btn btn-outline text-xs py-2.5">Cancel</Link>
            ) : (
              <button type="button" className="btn btn-outline text-xs py-2.5" onClick={() => { setError(null); setStep(step - 1); }}>
                ← Back
              </button>
            )}
            {step < STEPS.length - 1 ? (
              <button type="submit" className="btn btn-primary text-xs py-2.5">Continue →</button>
            ) : (
              <SubmitButton
                label="Submit Registration Request →"
                loadingLabel="Submitting Request..."
                isLoading={loading}
                disabled={!agreedTerms || password.length === 0 || confirmPassword !== password}
                className="text-xs py-2.5"
              />
            )}
          </div>
        </form>

        <p className="text-center text-xs text-slate-500 border-t border-slate-100 pt-4">
          Already registered?{" "}
          <Link href="/login" className="tap font-semibold text-brand-700 underline hover:text-brand-900">
            Log in to your workspace
          </Link>
        </p>
      </div>
    </div>
  );
}
