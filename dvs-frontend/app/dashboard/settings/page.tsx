"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { getAccessToken } from "@/lib/auth";
import { resolveCurrentUser } from "@/lib/services/auth";
import {
  getInstitutionSettings,
  updateInstitutionSettings,
  type InstitutionSettings,
} from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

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
  const [settings, setSettings] = useState<InstitutionSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // form state
  const [hasStudents, setHasStudents] = useState(true);
  const [hasCourses, setHasCourses] = useState(true);
  const [hasGrades, setHasGrades] = useState(true);
  const [holderLabel, setHolderLabel] = useState("Student");
  const [defaultEvidenceType, setDefaultEvidenceType] = useState("full_transcript");
  const [logoUrl, setLogoUrl] = useState("");
  const [website, setWebsite] = useState("");
  const [allowPublicPdf, setAllowPublicPdf] = useState(true);

  useEffect(() => {
    async function load() {
      if (!getAccessToken()) { router.replace("/login"); return; }
      const user = await resolveCurrentUser();
      if (!user || user.role !== "institution_admin") { router.replace("/dashboard"); return; }
      try {
        const s = await getInstitutionSettings();
        setSettings(s);
        setHasStudents(s.has_students);
        setHasCourses(s.has_courses);
        setHasGrades(s.has_grades);
        setHolderLabel(s.holder_label || "Student");
        setDefaultEvidenceType(s.default_evidence_type || "full_transcript");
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
  }, [router]);

  // Boolean cascade: if students disabled, force courses+grades off
  function handleHasStudents(val: boolean) {
    setHasStudents(val);
    if (!val) { setHasCourses(false); setHasGrades(false); }
  }
  function handleHasCourses(val: boolean) {
    setHasCourses(val);
    if (!val) setHasGrades(false);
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
        logo_url: logoUrl.trim() || null,
        website: website.trim() || null,
        allow_public_pdf: allowPublicPdf,
      });
      setSettings(updated);
      showToast("Institution settings saved successfully.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save settings", "error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return (
    <div className="container-page">
      <p className="text-sm text-slate-400 animate-pulse">Loading settings...</p>
    </div>
  );

  return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="card">
          <PageHeader
            title="Institution Settings"
            subtitle="Configure how DVS presents your institution to registrars and public verifiers."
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
              <label className="mb-1 block text-sm font-medium text-slate-700">
                What do you call the people you issue documents to?
              </label>
              <input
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
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Default Evidence Type
              </label>
              <select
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

            {/* Branding */}
            <div>
              <p className="text-sm font-semibold text-slate-700 mb-3">Institution Branding</p>
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Logo URL</label>
                  <input
                    className="input"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://your-institution.rw/logo.png"
                    maxLength={500}
                  />
                  <p className="mt-1 text-xs text-slate-400">
                    Shown at the top of every public verification page for your documents.
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Official Website</label>
                  <input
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
