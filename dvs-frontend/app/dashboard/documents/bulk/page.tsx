"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { canRegisterDocuments } from "@/lib/services/auth";
import { useDashboardAuth } from "@/lib/dashboard-auth";

export default function BulkRegisterPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);

  if (accessDenied) {
    return (
      <div className="container-page">
        <PageHeader title="Bulk register documents" />
        <p className="mt-4 text-sm text-slate-600">You do not have permission to register documents.</p>
      </div>
    );
  }

  return (
    <div className="container-page max-w-2xl">
      <PageHeader
        title="Bulk register documents"
        subtitle="Temporarily unavailable"
      />

      <div className="mt-8 border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <p className="font-semibold">Bulk CSV registration is disabled</p>
        <p className="mt-3 leading-relaxed text-amber-900/90">
          Every document on DDVS must include a PDF so the platform can apply a QR stamp
          and cryptographic signature. CSV-only bulk import cannot meet that requirement,
          so the feature is unavailable until it is redesigned (for example CSV metadata
          plus a ZIP of PDFs).
        </p>
        <p className="mt-3 leading-relaxed text-amber-900/90">
          Register documents one at a time with a PDF upload. Student bulk import remains
          available for holder records.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/dashboard/documents/new" className="btn btn-primary">
          Register a document
        </Link>
        <button type="button" className="btn btn-outline" onClick={() => router.push("/dashboard/documents")}>
          Back to documents
        </button>
      </div>
    </div>
  );
}
