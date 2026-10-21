"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import TemplateUpgradeNotice from "@/components/dashboard/templates/TemplateUpgradeNotice";
import { ApiError, apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";
import type { ApiEnvelope } from "@/lib/api-types";

type Template = {
  id: string;
  name: string;
  created_at: string;
};

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [planDenied, setPlanDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<Template[]>>("/templates");
      setTemplates(res.data);
      setPlanDenied(false);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 402 || error.status === 403)) {
        setPlanDenied(true);
      } else {
        const message = error instanceof Error ? error.message : "Unable to load templates.";
        setLoadError(message);
        showToast(message, "error");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadTemplates(); }, [loadTemplates]);

  if (loading) {
    return (
      <div className="container-page py-8">
        <div className="mt-6 space-y-4" role="status" aria-label="Loading templates">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (planDenied) return <TemplateUpgradeNotice />;

  if (loadError) {
    return (
      <div className="container-page py-8">
        <PageHeader title="Document Templates" subtitle="Bulk generate documents from a template" />
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert">
          <p>{loadError}</p>
          <button type="button" onClick={() => void loadTemplates()} className="mt-3 font-semibold underline">Try again</button>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <PageHeader 
        title="Document Templates" 
        subtitle="Manage templates for bulk document generation"
        action={<Link href="/dashboard/templates/new" className="btn btn-primary">Create Template</Link>}
      />

      <div className="mt-8">
        {templates.length === 0 ? (
          <div className="text-center p-12 bg-slate-50 border border-slate-200 rounded-lg">
            <h3 className="text-lg font-medium text-slate-900 mb-2">No templates yet</h3>
            <p className="text-slate-500 mb-6">Create your first template to start generating bulk documents from CSV data.</p>
            <Link href="/dashboard/templates/new" className="btn btn-primary">Create Template</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {templates.map(t => (
              <div key={t.id} className="card flex flex-col justify-between">
                <div>
                  <h3 className="font-bold text-lg mb-1">{t.name}</h3>
                  <p className="text-sm text-slate-500 mb-4">Created: {new Date(t.created_at).toLocaleDateString()}</p>
                </div>
                <div className="flex gap-2 mt-4">
                  <Link href={`/dashboard/templates/${t.id}`} className="btn btn-outline flex-1 text-center text-sm">Edit Mapping</Link>
                  <Link href={`/dashboard/templates/${t.id}/generate`} className="btn btn-primary flex-1 text-center text-sm">Generate</Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
