"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Bell, Building2, CirclePause, ClipboardCheck, FileCheck2, LayoutDashboard,
  Mail, Receipt, ScrollText, ShieldCheck, TriangleAlert, UserPlus, Users,
} from "lucide-react";

const groups = [
  { label: "Workspace", items: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
  ] },
  { label: "Institutions", items: [
    { id: "pending", label: "Pending applications", icon: ClipboardCheck },
    { id: "approved", label: "Approved institutions", icon: Building2 },
    { id: "suspended", label: "Suspended institutions", icon: CirclePause },
  ] },
  { label: "Operations", items: [
    { id: "documents", label: "Global documents", icon: FileCheck2 },
    { id: "disputes", label: "Disputes", icon: TriangleAlert },
    { id: "billing", label: "Payments & trials", icon: Receipt },
  ] },
  { label: "Platform", items: [
    { id: "manage_users", label: "All users", icon: Users },
    { id: "users", label: "Create user", icon: UserPlus },
    { id: "support", label: "Messages", icon: Mail },
    { id: "announcements", label: "Announcements", icon: Bell },
    { id: "audit", label: "Audit logs", icon: ScrollText },
    { id: "security", label: "Security & MFA", icon: ShieldCheck },
  ] },
] as const;

export default function AdminWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const requested = pathname.startsWith("/admin/institutions/")
    ? searchParams.get("from") || "approved"
    : searchParams.get("tab") || "overview";
  const active = groups.some(group => group.items.some(item => item.id === requested)) ? requested : "overview";

  return (
    <div className="admin-workspace mx-auto min-h-[calc(100dvh-var(--ddvs-header-h))] max-w-[1600px] lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-[var(--ddvs-header-h)] max-h-[calc(100dvh-var(--ddvs-header-h))] overflow-y-auto px-4 pb-6 pt-5">
          <div className="mb-5 flex items-center gap-3 px-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><ShieldCheck className="h-5 w-5" aria-hidden="true" /></span>
            <div><p className="text-sm font-semibold text-slate-900">Administration</p><p className="text-xs text-slate-500">Platform workspace</p></div>
          </div>
          <nav aria-label="Administration" className="space-y-4">
            {groups.map(group => (
              <div key={group.label}>
                <p className="mb-1 px-3 text-xs font-semibold text-slate-500">{group.label}</p>
                <ul className="space-y-0.5">
                  {group.items.map(({ id, label, icon: Icon }) => (
                    <li key={id}>
                      <Link href={`/admin?tab=${id}`} aria-current={active === id ? "page" : undefined}
                        className={`flex min-h-9 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${active === id ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="border-b border-slate-200 bg-white px-4 py-3 sm:px-6 lg:hidden">
          <label htmlFor="admin-section" className="mb-1.5 block text-xs font-semibold text-slate-600">Admin section</label>
          <select id="admin-section" className="input" value={active} onChange={event => router.push(`/admin?tab=${event.target.value}`)}>
            {groups.map(group => <optgroup key={group.label} label={group.label}>{group.items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>)}
          </select>
        </div>
        {children}
      </div>
    </div>
  );
}
