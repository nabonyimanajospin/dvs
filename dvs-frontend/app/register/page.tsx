"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { requestInstitution, uploadAccreditationFile } from "@/lib/services/institutions";
import { ACCREDITATION_MAX_BYTES, ACCREDITATION_TYPES, INSTITUTION_TYPES } from "@/lib/institution-types";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { MessageKey } from "@/lib/i18n/messages";

const STEPS = ["reg.step1", "reg.step2", "reg.step3"] as const satisfies readonly MessageKey[];

const PERSONAL_EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com"];

export default function RegisterInstitutionPage() {
  const { t } = useLanguage();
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

  // What must be filled before moving on from each step, said in plain words.
  function problemWithStep(index: number): MessageKey | null {
    if (index === 0) {
      if (name.trim().length < 3) return "reg.e.name";
      if (code.trim().length < 2 || code.trim().length > 10) return "reg.e.code";
      if (!institutionType) return "reg.e.type";
      if (!registrationNumber.trim()) return "reg.e.number";
      if (accreditationBody.trim().length < 2) return "reg.e.body";
    }
    if (index === 1) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "reg.e.email";
      if (!phoneNumber.trim()) return "reg.e.phone";
      if (!physicalAddress.trim()) return "reg.e.address";
      if (!applicantName.trim()) return "reg.e.applicant";
      if (website.trim() && !/^https?:\/\/\S+$/i.test(website.trim())) return "reg.e.website";
    }
    if (index === 2) {
      if (password.length < 10) return "form.passwordShort";
    }
    return null;
  }

  function goNext() {
    const problem = problemWithStep(step);
    if (problem) {
      setError(t(problem));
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
    const problem = problemWithStep(step);
    if (problem || password !== confirmPassword) {
      setError(t(problem ?? "form.passwordsDiffer"));
      return;
    }
    setLoading(true);
    setError(null);

    if (!agreedTerms) {
      setError(t("reg.e.terms"));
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
        setError(parsed.error.issues[0].message);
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
              t("reg.fileNotice", { reason: uploadError instanceof Error ? uploadError.message : t("form.requestFailed") }),
            );
          }
        }
        setSubmitted(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : t("reg.e.failed");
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
      setError(t("form.requestFailed"));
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
          <h1 className="text-2xl font-bold text-slate-900">{t("reg.done")}</h1>
          
          <div className="rounded-lg border border-slate-200 bg-white p-4 text-left text-xs text-slate-700 space-y-2">
            <p><strong>{t("reg.step1")}:</strong> {name.trim()} ({code.trim().toUpperCase()})</p>
            <p><strong>{t("reg.r.number")}:</strong> {registrationNumber.trim()}</p>
            <p><strong>{t("reg.done.document")}:</strong> {accreditationFile && !fileNotice ? t("reg.done.uploaded") : t("reg.done.notAttached")}</p>
            <p><strong>{t("reg.r.email")}:</strong> {email.trim().toLowerCase()}</p>
            <p><strong>{t("reg.r.applicant")}:</strong> {applicantName.trim()}{applicantRole.trim() ? ` (${applicantRole.trim()})` : ""}</p>
            <p><strong>{t("reg.done.status")}:</strong> <span className="font-semibold text-amber-700">{t("reg.done.pending")}</span></p>
            <p><strong>{t("reg.done.trial")}:</strong> {t("reg.done.trialText")}</p>
          </div>

          {fileNotice && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900">{fileNotice}</p>}

          <p className="text-xs text-slate-600">
            {t("reg.done.next")}
          </p>

          <div className="pt-2">
            <Link href="/login" className="btn btn-primary w-full text-xs py-2.5">
              {t("reg.done.login")}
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
          <h1 className="text-xl font-bold text-amber-950">{t("reg.blocked")}</h1>
          <p className="text-xs text-slate-700">
            {t("reg.blockedText", { name: blockedName })}
          </p>
          
          <div className="pt-4 flex justify-center gap-3">
            <button
              className="btn btn-outline text-xs py-2"
              onClick={() => { setBlocked(false); setError(null); setStep(0); setName(""); setCode(""); }}
              type="button"
            >
              {t("reg.blockedRetry")}
            </button>
            <Link href="/login" className="btn btn-primary text-xs py-2">
              {t("reg.blockedLogin")}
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
            {t("form.backHome")}
          </Link>
          <PageHeader
            title={t("reg.title")}
            subtitle={t("reg.subtitle")}
          />
        </div>

        {/* Free Trial Highlight Badge */}
        <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-3 flex items-center gap-3">
          <p className="text-xs text-brand-950">
            {t("reg.trial")}
          </p>
        </div>

        {/* Progress */}
        <div>
        {/* On a phone the step names do not fit beside the circles, so the current one is written here. */}
        <p className="mb-2 text-xs font-medium text-brand-700 sm:hidden">
          {t("reg.stepOf", { step: step + 1, total: STEPS.length })}: {t(STEPS[step])}
        </p>
        <ol className="flex items-center gap-2" aria-label={t("reg.progress")}>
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
              <span className={`hidden text-xs font-medium sm:block ${index === step ? "text-brand-700" : "text-slate-500"}`}>{t(label)}</span>
              {index < STEPS.length - 1 && <span className={`h-0.5 flex-1 ${index < step ? "bg-brand-600" : "bg-slate-200"}`} />}
            </li>
          ))}
        </ol>
        </div>

        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">{t("reg.h1")}</h2>
              <TextField label={t("reg.name")} value={name} onChange={setName} placeholder="e.g. Adventist University of Central Africa" required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <TextField
                    label={t("reg.code")}
                    maxLength={10}
                    value={code}
                    onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                    placeholder="e.g. AUCA"
                    required
                  />
                  {code.trim().length >= 2 && (
                    <p className="mt-1 text-[11px] text-slate-600 font-medium">
                      {t("reg.codeExample")} <span className="font-mono text-brand-700 bg-brand-50 px-1 py-0.5 rounded">{code.trim().toUpperCase()}-CRT-2026-ABC123</span>
                    </p>
                  )}
                </div>
                <TextField
                  label={t("reg.number")}
                  value={registrationNumber}
                  onChange={setRegistrationNumber}
                  placeholder="e.g. RTB/ACCRED/2024/0912"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium" htmlFor="institution-type">{t("reg.type")}</label>
                  <select id="institution-type" className="input" value={institutionType} onChange={(e) => setInstitutionType(e.target.value)} required>
                    <option value="">{t("reg.selectType")}</option>
                    {INSTITUTION_TYPES.map((type) => <option key={type} value={type}>{t(`reg.type.${type}`)}</option>)}
                  </select>
                </div>
                <TextField label={t("reg.body")} value={accreditationBody} onChange={setAccreditationBody} placeholder="e.g. Rwanda TVET Board, Higher Education Council" required />
              </div>
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {t("reg.numberNote")}
              </p>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">{t("reg.h2")}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <TextField label={t("reg.email")} type="email" value={email} onChange={setEmail} placeholder="admin@auca.ac.rw" required />
                  {isPersonalEmail && (
                    <p className="mt-1 text-[11px] text-amber-700 font-medium">{t("reg.emailTip")}</p>
                  )}
                </div>
                <TextField label={t("reg.phone")} inputMode="tel" autoComplete="tel" value={phoneNumber} onChange={setPhoneNumber} placeholder="e.g. +250 788 123 456" required />
              </div>
              <TextField label={t("reg.website")} inputMode="url" value={website} onChange={setWebsite} placeholder={t("reg.websiteExample")} />
              <TextField label={t("reg.address")} value={physicalAddress} onChange={setPhysicalAddress} placeholder="e.g. Kigali, Gasabo District, KG 541 St" required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <TextField label={t("reg.applicant")} autoComplete="name" value={applicantName} onChange={setApplicantName} placeholder="e.g. Dr. Jean Baptiste Hakizimana" required />
                <TextField label={t("reg.role")} value={applicantRole} onChange={setApplicantRole} placeholder="e.g. Registrar" />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-slate-900">{t("reg.h3")}</h2>
              <div>
                <TextField label={t("reg.password")} type="password" autoComplete="new-password" value={password} onChange={setPassword} placeholder={t("reg.passwordExample")} required />
                {password.length > 0 && (
                  <div className="mt-2 space-y-1.5 bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-[11px]">
                    <div className="flex items-center justify-between text-slate-600 font-semibold">
                      <span>{t("reg.strength")}</span>
                      <span className={strengthScore === 3 ? "text-emerald-700" : strengthScore === 2 ? "text-amber-700" : "text-red-600"}>
                        {strengthScore === 3 ? t("reg.strong") : strengthScore === 2 ? t("reg.medium") : t("reg.weak")}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${strengthScore === 3 ? "bg-emerald-500" : strengthScore === 2 ? "bg-amber-500" : "bg-red-500"}`}
                        style={{ width: `${(strengthScore / 3) * 100}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 pt-1">
                      <span className={hasMinLength ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasMinLength ? "✓" : "○"} {t("reg.ruleLength")}</span>
                      <span className={hasUpper ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasUpper ? "✓" : "○"} {t("reg.ruleUpper")}</span>
                      <span className={hasNumberOrSymbol ? "text-emerald-700 font-bold" : "text-slate-400"}>{hasNumberOrSymbol ? "✓" : "○"} {t("reg.ruleSymbol")}</span>
                    </div>
                  </div>
                )}
              </div>
              <TextField label={t("reg.confirm")} type="password" autoComplete="new-password" value={confirmPassword} onChange={setConfirmPassword} placeholder={t("reg.confirmExample")} required />
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p role="alert" className="text-xs font-medium text-red-600">{t("form.passwordsDiffer")}</p>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="accreditation-file">{t("reg.file")}</label>
                <input
                  id="accreditation-file"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg"
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0] ?? null;
                    if (chosen && !ACCREDITATION_TYPES.includes(chosen.type)) {
                      setError(t("reg.e.fileType"));
                      e.target.value = "";
                      setAccreditationFile(null);
                    } else if (chosen && chosen.size > ACCREDITATION_MAX_BYTES) {
                      setError(t("reg.e.fileSize"));
                      e.target.value = "";
                      setAccreditationFile(null);
                    } else {
                      setError(null);
                      setAccreditationFile(chosen);
                    }
                  }}
                />
                <p className="mt-1 text-[11px] text-slate-500">{t("reg.fileText")}</p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white">
                <p className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{t("reg.check")}</p>
                {[
                  [t("reg.step1"), `${name.trim()} (${code.trim().toUpperCase()})`],
                  [t("reg.r.type"), institutionType ? t(`reg.type.${institutionType}` as MessageKey) : ""],
                  [t("reg.r.number"), registrationNumber.trim()],
                  [t("reg.r.accreditation"), `${accreditationBody.trim()}${accreditationFile ? ` · ${accreditationFile.name}` : ` · ${t("reg.r.noDocument")}`}`],
                  [t("reg.r.website"), website.trim() || t("reg.r.none")],
                  [t("reg.r.email"), email.trim().toLowerCase()],
                  [t("reg.r.phone"), phoneNumber.trim()],
                  [t("reg.r.address"), physicalAddress.trim()],
                  [t("reg.r.applicant"), `${applicantName.trim()}${applicantRole.trim() ? `, ${applicantRole.trim()}` : ""}`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3 border-b border-slate-50 px-3 py-2 text-xs last:border-b-0">
                    <span className="text-slate-500">{label}</span>
                    <span className="min-w-0 break-words text-right font-medium text-slate-900">{value}</span>
                  </div>
                ))}
                <p className="px-3 py-2 text-[11px] text-slate-500">{t("reg.checkNote")}</p>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                />
                <span>
                  {t("reg.agree").split(/(\{terms\}|\{privacy\})/).map((part) =>
                    part === "{terms}" || part === "{privacy}" ? (
                      // A new tab, so what has been typed here is not lost.
                      <a key={part} href={part === "{terms}" ? "/terms" : "/privacy"} target="_blank" rel="noopener" className="font-semibold text-brand-700 underline">
                        {part === "{terms}" ? t("reg.agreeTerms") : t("reg.agreePrivacy")}
                      </a>
                    ) : (
                      part
                    ),
                  )}
                </span>
              </label>
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            {step === 0 ? (
              <Link href="/" className="btn btn-outline text-xs py-2.5">{t("reg.cancel")}</Link>
            ) : (
              <button type="button" className="btn btn-outline text-xs py-2.5" onClick={() => { setError(null); setStep(step - 1); }}>
                {t("reg.back")}
              </button>
            )}
            {step < STEPS.length - 1 ? (
              <button type="submit" className="btn btn-primary text-xs py-2.5">{t("reg.continue")}</button>
            ) : (
              <SubmitButton
                label={t("reg.submit")}
                loadingLabel={t("reg.submitting")}
                isLoading={loading}
                disabled={!agreedTerms || password.length === 0 || confirmPassword !== password}
                className="text-xs py-2.5"
              />
            )}
          </div>
        </form>

        <p className="text-center text-xs text-slate-500 border-t border-slate-100 pt-4">
          {t("reg.already")}{" "}
          <Link href="/login" className="tap font-semibold text-brand-700 underline hover:text-brand-900">
            {t("reg.logIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
