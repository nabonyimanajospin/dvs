"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";
import { getInstitutionBilling } from "@/lib/services/billing";

type Template = {
  id: string;
  name: string;
  template_file_url: string;
  created_at: string;
};

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message?: string; code?: string } | null;
};

export default function TemplatesPage() {
  const { user } = useDashboardAuth();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    async function init() {
      try {
        const billing = await getInstitutionBilling();
        const plan = billing.plan.slug;
        if (!["professional", "enterprise", "growth", "institutional"].includes(plan)) {
          setAllowed(false);
          setLoading(false);
          return;
        }
        setAllowed(true);
        const res = await apiFetchWithAuth<ApiEnvelope<Template[]>>("/templates/");
        if (res.success) {
          setTemplates(res.data);
        } else {
          showToast(res.error?.message || "Failed to load templates", "error");
        }
      } catch (e) {
        console.error(e);
        showToast("Error loading templates", "error");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  if (loading) {
    return (
      <div className="container-page py-8">
        <div className="animate-pulse text-slate-500">Loading templates...</div>
      </div>
    );
  }

  if (allowed === false) {
    return (
      <div className="container-page py-8">
        <PageHeader title="Document Templates" subtitle="Bulk generate documents from a template" />
        <div className="mt-8 p-6 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg">
          <h3 className="font-bold mb-2">Upgrade Required</h3>
          <p>This feature is only available on the Professional or Enterprise plans.</p>
          <Link href="/dashboard/billing" className="btn btn-primary mt-4 inline-block">Manage Subscription</Link>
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
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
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
