"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CardSkeleton } from "@/components/Skeleton";
import PageHeader from "@/components/PageHeader";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { clearInstitutionSettingsCache } from "@/lib/hooks/useInstitutionSettings";
import {
  getInstitutionSettings,
  updateInstitutionSettings,
  uploadInstitutionLogo,
  type InstitutionSettings,
} from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";
import InstitutionLogo from "@/components/InstitutionLogo";

const EVIDENCE_TYPES = [
  { value: "full_transcript", label: "Full Transcript — University degree, diploma (students + courses + grades)" },
  { value: "training_record", label: "Training Record — Driving school, academy (participant + modules, no grades)" },
  { value: "completion", label: "Completion — Short course, bootcamp (participant + completion date)" },
  { value: "attendance", label: "Attendance — Conference, workshop (attendee + event)" },
  { value: "membership", label: "Membership — Professional body (member + validity dates)" },
  { value: "clearance", label: "Clearance — Government, HR (holder + issue/expiry dates)" },
  { value: "none", label: "None — Simple certificate (holder name + document type only)" },
];

export default function InstitutionSettingsPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [settings, setSettings] = useState<InstitutionSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // form state
  const [hasStudents, setHasStudents] = useState(true);
  const [hasCourses, setHasCourses] = useState(true);
  const [hasGrades, setHasGrades] = useState(true);
  const [holderLabel, setHolderLabel] = useState("Student");
  const [defaultEvidenceType, setDefaultEvidenceType] = useState("full_transcript");
  const [defaultQrPosition, setDefaultQrPosition] = useState("bottom_right");
  const [logoUrl, setLogoUrl] = useState("");
  // A logo uploaded here is kept on DDVS under /assets/logos/; it is not a link to type or paste, so the link box
  // stays empty for it.
  const usingUploadedLogo = logoUrl.startsWith("/assets/logos/");
  const [website, setWebsite] = useState("");
  const [allowPublicPdf, setAllowPublicPdf] = useState(true);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  useEffect(() => {
    async function load() {
      if (currentUser.role !== "institution_admin") {
        router.replace("/dashboard");
        return;
      }
      try {
        const s = await getInstitutionSettings();
        setSettings(s);
        setHasStudents(s.has_students);
        setHasCourses(s.has_courses);
        setHasGrades(s.has_grades);
        setHolderLabel(s.holder_label || "Student");
        setDefaultEvidenceType(s.default_evidence_type || "full_transcript");
        setDefaultQrPosition(s.default_qr_position || "bottom_right");
        setLogoUrl(s.logo_url || "");
        setWebsite(s.website || "");
        setAllowPublicPdf(s.allow_public_pdf);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load settings", "error");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [currentUser.role, router]);

  // Boolean cascade: if students disabled, force courses+grades off
  function handleHasStudents(val: boolean) {
    setHasStudents(val);
    if (!val) { setHasCourses(false); setHasGrades(false); }
  }
  function handleHasCourses(val: boolean) {
    setHasCourses(val);
    if (!val) setHasGrades(false);
  }

  async function onLogoFileSelected(file: File | null) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast("Logo must be 2 MB or smaller.", "error");
      return;
    }
    setUploadingLogo(true);
    try {
      const updated = await uploadInstitutionLogo(file);
      setSettings(updated);
      setLogoUrl(updated.logo_url || "");
      showToast("Logo uploaded successfully.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Logo upload failed", "error");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function onSave() {
    setSaving(true);
    try {
      const updated = await updateInstitutionSettings({
        has_students: hasStudents,
        has_courses: hasCourses,
        has_grades: hasGrades,
        holder_label: holderLabel.trim() || "Student",
        default_evidence_type: defaultEvidenceType,
        default_qr_position: defaultQrPosition,
        logo_url: logoUrl.trim(),
        website: website.trim() || null,
        allow_public_pdf: allowPublicPdf,
      });
      setSettings(updated);
      clearInstitutionSettingsCache();
      showToast("Institution settings saved successfully.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl"><CardSkeleton /></div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="card">
          <PageHeader
            title="Institution Settings"
            subtitle="Configure how DDVS presents your institution to registrars and public verifiers."
          />

          {settings && (
            <p className="mt-1 text-xs text-slate-400">
              {settings.name} &middot; {settings.code}
            </p>
          )}

          <div className="mt-6 space-y-6">

            {/* Participant capabilities */}
            <div>
              <p className="text-sm font-semibold text-slate-700 mb-3">Participant Records</p>
              <div className="space-y-2">
                <label className="flex items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={hasStudents}
                    onChange={(e) => handleHasStudents(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    <span className="font-medium">Register participants by ID</span>
                    <span className="ml-1 text-slate-400">(enables student/participant registry)</span>
                  </span>
                </label>
                <label className={`flex items-center gap-3 text-sm ${!hasStudents ? "opacity-40" : ""}`}>
                  <input
                    type="checkbox"
                    checked={hasCourses}
                    disabled={!hasStudents}
                    onChange={(e) => handleHasCourses(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    <span className="font-medium">Track courses or modules</span>
                    <span className="ml-1 text-slate-400">(enables academic records)</span>
                  </span>
                </label>
                <label className={`flex items-center gap-3 text-sm ${!hasCourses ? "opacity-40" : ""}`}>
                  <input
                    type="checkbox"
                    checked={hasGrades}
                    disabled={!hasCourses}
                    onChange={(e) => setHasGrades(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    <span className="font-medium">Assign grades or scores</span>
                    <span className="ml-1 text-slate-400">(shows grade columns in records)</span>
                  </span>
                </label>
              </div>
            </div>

            {/* Holder label */}
            <div>
              <label htmlFor="field-what-do-you-call-the-people-you-" className="mb-1 block text-sm font-medium text-slate-700">
                What do you call the people you issue documents to?
              </label>
              <input id="field-what-do-you-call-the-people-you-"
                className="input"
                value={holderLabel}
                onChange={(e) => setHolderLabel(e.target.value)}
                placeholder="e.g. Student, Participant, Attendee, Member, Trainee"
                maxLength={50}
              />
              <p className="mt-1 text-xs text-slate-400">
                This label appears everywhere — dashboard headings, verification page, and emails.
              </p>
            </div>

            {/* Default evidence type */}
            <div>
              <label htmlFor="field-default-evidence-type" className="mb-1 block text-sm font-medium text-slate-700">
                Default Evidence Type
              </label>
              <select id="field-default-evidence-type"
                className="input"
                value={defaultEvidenceType}
                onChange={(e) => setDefaultEvidenceType(e.target.value)}
              >
                {EVIDENCE_TYPES.map((et) => (
                  <option key={et.value} value={et.value}>{et.label}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-400">
                Pre-selected when registrars open the document form. They can override per document.
              </p>
            </div>

            {/* Default QR & Stamp Placement */}
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Default QR Code & Verification Stamp Placement
              </label>
              <p className="mb-3 text-xs text-slate-500">
                Choose where the official verification QR stamp should appear on PDF certificates by default. Registrars can also adjust this per document if the certificate template requires it.
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { id: "bottom_right", label: "Bottom Right", sub: "Standard", icon: "↘" },
                  { id: "bottom_left", label: "Bottom Left", sub: "Alternate", icon: "↙" },
                  { id: "top_right", label: "Top Right", sub: "Header area", icon: "↗" },
                  { id: "top_left", label: "Top Left", sub: "Header area", icon: "↖" },
                ].map((pos) => {
                  const active = defaultQrPosition === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => setDefaultQrPosition(pos.id)}
                      className={`relative flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                        active
                          ? "border-brand-600 bg-brand-50/70 text-brand-900 shadow-sm ring-2 ring-brand-500/20"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-xl mb-1">{pos.icon}</span>
                      <span className="text-xs font-semibold">{pos.label}</span>
                      <span className="text-[11px] text-slate-400">{pos.sub}</span>
                      {active && (
                        <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-brand-600 ring-2 ring-white" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Branding */}
            <div>
              <p className="text-sm font-semibold text-slate-700 mb-3">Institution Branding</p>
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <label htmlFor="field-upload-logo-recommended" className="mb-2 block text-sm font-medium text-slate-700">
                    Upload logo (recommended)
                  </label>
                  <input id="field-upload-logo-recommended"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingLogo}
                    onChange={(e) => void onLogoFileSelected(e.target.files?.[0] || null)}
                    className="block w-full text-sm text-slate-700 file:mr-4 file:rounded-lg file:border-0 file:bg-brand-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
                  />
                  <p className="mt-2 text-xs text-slate-500">
                    PNG, JPEG, or WebP — max 2 MB. Stored on DDVS and shown on verification results.
                  </p>
                  {(logoUrl.trim() || settings?.name) && (
                    <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-center">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Preview</p>
                      <InstitutionLogo
                        logoUrl={logoUrl}
                        name={settings?.name ?? "Institution"}
                        code={settings?.code}
                        size="lg"
                      />
                      {logoUrl.trim() && (
                        <button
                          type="button"
                          className="mt-3 text-xs font-medium text-red-700 underline underline-offset-2"
                          onClick={() => {
                            setLogoUrl("");
                            showToast("Logo removed. Save settings to apply.", "info");
                          }}
                        >
                          Remove logo
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="field-or-paste-logo-url-optional" className="mb-1 block text-sm font-medium text-slate-700">
                    Or paste logo URL (optional)
                  </label>
                  <input id="field-or-paste-logo-url-optional"
                    aria-label="Logo link"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={usingUploadedLogo ? "" : logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder={usingUploadedLogo ? "Using your uploaded logo" : "https://your-institution.rw/logo.png"}
                    maxLength={500}
                  />
                  <p className="mt-1 text-xs text-slate-400">
                    Use this only if you prefer hosting the image elsewhere. Save settings after changing the URL.
                  </p>
                </div>
                <div>
                  <label htmlFor="field-official-website" className="mb-1 block text-sm font-medium text-slate-700">Official Website</label>
                  <input id="field-official-website"
                    className="input"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://your-institution.rw"
                    maxLength={255}
                  />
                </div>
              </div>
            </div>

            {/* PDF visibility */}
            <div>
              <p className="text-sm font-semibold text-slate-700 mb-2">Public PDF Access</p>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={allowPublicPdf}
                  onChange={(e) => setAllowPublicPdf(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium">Allow public PDF download</span>
                  <span className="block text-slate-400 text-xs mt-0.5">
                    When enabled, anyone verifying a document can view and download the official PDF.
                    Disable this for privacy-sensitive documents.
                  </span>
                </span>
              </label>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={onSave}
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
