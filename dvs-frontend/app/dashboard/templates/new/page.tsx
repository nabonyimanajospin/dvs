"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import TemplateUpgradeNotice from "@/components/dashboard/templates/TemplateUpgradeNotice";
import { ApiError, apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

export default function NewTemplatePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [planDenied, setPlanDenied] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      showToast("Please select a template file", "error");
      return;
    }
    if (!name.trim()) {
      showToast("Please enter a template name", "error");
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("name", name);
      formData.append("file", file);

      const res = await apiFetchWithAuth<{ success: boolean; data: { id: string } }>("/templates", {
        method: "POST",
        body: formData,
      });

      showToast("Template created successfully", "success");
      const templateId = res?.data?.id || (res as any)?.id;
      if (templateId) {
        router.push(`/dashboard/templates/${templateId}`);
      } else {
        router.push("/dashboard/templates");
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 402 || error.status === 403)) setPlanDenied(true);
      else showToast(error instanceof Error ? error.message : "Failed to create template.", "error");
    } finally {
      setLoading(false);
    }
  }

  if (planDenied) return <TemplateUpgradeNotice />;

  return (
    <div className="container-page">
      <PageHeader 
        title="Create New Template" 
        subtitle="Upload a blank certificate PDF to map fields onto."
      />

      <div className="mt-8 max-w-xl">
        <form onSubmit={handleSubmit} className="card space-y-6">
          <TextField 
            label="Template Name *" 
            value={name} 
            onChange={setName} 
            placeholder="e.g. 2026 CS Degree" 
            required
          />
          
          <div>
            <label htmlFor="field-blank-certificate-pdf" className="mb-2 block text-sm font-semibold text-slate-800">Blank Certificate PDF *</label>
            <input id="field-blank-certificate-pdf"
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full cursor-pointer text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-800"
              required
            />
            <p className="mt-2 text-xs text-slate-500">Upload the base design without any student details.</p>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
            <button type="button" onClick={() => router.back()} className="btn btn-outline" disabled={loading}>Cancel</button>
            <SubmitButton label="Create Template" loadingLabel="Uploading..." isLoading={loading} />
          </div>
        </form>
      </div>
    </div>
  );
}
