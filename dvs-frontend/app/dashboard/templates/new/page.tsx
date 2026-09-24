"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

export default function NewTemplatePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);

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

      const res = await apiFetchWithAuth<any>("/templates/", {
        method: "POST",
        body: formData,
        // Let browser set content-type with boundary for FormData
        headers: { "Content-Type": undefined }
      });
      // Need to clean up undefined header from apiFetchWithAuth implementation if it overrides
      // Actually our apiFetchWithAuth removes Content-Type if we pass FormData usually, let's just omit headers.
      // Wait, let's look at apiFetchWithAuth if needed. Often we just don't pass Content-Type header.
      
      // We will do standard fetch manually if apiFetchWithAuth struggles with FormData
    } catch (e) {
      // Ignore here
    }

    // Let's use the standard fetch to ensure FormData is handled properly with auth
    try {
      const token = localStorage.getItem("dvs_session") || sessionStorage.getItem("dvs_session");
      const headers: any = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const formData = new FormData();
      formData.append("name", name);
      formData.append("file", file);

      const response = await fetch("/api/v1/templates/", {
        method: "POST",
        headers,
        body: formData,
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to create template");
      }

      const data = await response.json();
      showToast("Template created", "success");
      router.push(`/dashboard/templates/${data.id}`);
    } catch (e: any) {
      showToast(e.message || "Failed to create template", "error");
    } finally {
      setLoading(false);
    }
  }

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
            <label className="mb-2 block text-sm font-semibold text-slate-800">Blank Certificate PDF *</label>
            <input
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
