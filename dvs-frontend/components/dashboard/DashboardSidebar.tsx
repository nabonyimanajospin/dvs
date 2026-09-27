"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import DashboardOverflowMenu from "@/components/dashboard/DashboardOverflowMenu";
import { getDashboardNavItems, isDashboardNavActive } from "@/lib/permissions";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { useDashboardAuth } from "@/lib/dashboard-auth";

import {
  LayoutDashboard,
  FileText,
  UploadCloud,
  FolderPlus,
  Clock,
  Users,
  CheckCircle2,
  ClipboardList,
  UserCheck,
  Settings,
  CreditCard,
  KeyRound,
  LucideIcon,
} from "lucide-react";

const NAV_ICONS: Record<string, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/dashboard/documents": FileText,
  "/dashboard/documents/new": UploadCloud,
  "/dashboard/documents/bulk": FolderPlus,
  "/dashboard/documents/pending": Clock,
  "/dashboard/students": Users,
  "/dashboard/verifications": CheckCircle2,
  "/dashboard/audit-logs": ClipboardList,
  "/dashboard/users": UserCheck,
  "/dashboard/settings": Settings,
  "/dashboard/billing": CreditCard,
  "/dashboard/change-password": KeyRound,
};

export default function DashboardSidebar() {
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const items = getDashboardNavItems(user.role, holderLabelPlural);

  const initials = user.email
    ? user.email.slice(0, 2).toUpperCase()
    : "??";

  return (
    <aside className="hidden w-60 shrink-0 border-r border-slate-100 bg-white lg:block">
      <div className="sticky top-[var(--ddvs-dash-top)] flex max-h-[calc(100vh-var(--ddvs-dash-top))] flex-col overflow-y-auto px-3 py-5">

        {/* Section label */}
        <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
          Institution Portal
        </p>

        {/* Nav items */}
        <nav className="space-y-0.5">
          {items.map((item) => {
            const active = isDashboardNavActive(pathname, item.href);
            const Icon = NAV_ICONS[item.href] || FileText;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
                  active
                    ? "border-l-[3px] border-brand-500 bg-brand-50 text-brand-700 font-semibold pl-[9px]"
                    : "border-l-[3px] border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 pl-[9px]"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 transition-colors ${active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600"}`} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <DashboardOverflowMenu />

        {/* User footer */}
        <div className="mt-auto border-t border-slate-100 pt-4 px-2">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-700">{user.email}</p>
              <p className="text-[10px] text-slate-400 capitalize">{user.role.replace(/_/g, " ")}</p>
            </div>
          </div>
        </div>

      </div>
    </aside>
  );
}
