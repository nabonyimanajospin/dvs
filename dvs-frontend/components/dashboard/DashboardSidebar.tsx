"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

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
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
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
  "/dashboard/templates": Layers,
  "/dashboard/settings": Settings,
  "/dashboard/billing": CreditCard,
  "/dashboard/change-password": KeyRound,
};

export default function DashboardSidebar() {
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const items = getDashboardNavItems(user.role, holderLabelPlural);
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const isExpanded = isPinned || isHovered || hasFocus;

  const initials = user.email ? user.email.slice(0, 2).toUpperCase() : "??";

  return (
    <aside
      className={`hidden shrink-0 border-r border-slate-200 bg-white lg:block ${
        isExpanded ? "w-60" : "w-[4.5rem]"
      } transition-[width] duration-200 ease-out motion-reduce:transition-none`}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(false);
      }}
      onFocusCapture={() => setHasFocus(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHasFocus(false);
      }}
    >
      <div className="sticky top-[var(--ddvs-dash-top)] flex max-h-[calc(100vh-var(--ddvs-dash-top))] flex-col overflow-y-auto px-2 py-4">
        <div className={`mb-3 flex min-h-10 items-center ${isExpanded ? "justify-between px-1" : "justify-center"}`}>
          <p className={`truncate px-2 text-[10px] font-bold uppercase tracking-widest text-slate-400 ${isExpanded ? "" : "sr-only"}`}>
            Institution Portal
          </p>
          <button
            type="button"
            onClick={() => setIsPinned((pinned) => !pinned)}
            aria-label={isPinned ? "Unpin expanded navigation" : "Pin expanded navigation"}
            aria-expanded={isExpanded}
            aria-controls="institution-dashboard-navigation"
            title={isPinned ? "Unpin navigation" : "Keep navigation expanded"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {isExpanded ? <PanelLeftClose className="h-4 w-4" aria-hidden="true" /> : <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>

        <nav id="institution-dashboard-navigation" aria-label="Dashboard sections" className="space-y-0.5">
          {items.map((item) => {
            const active = isDashboardNavActive(pathname, item.href);
            const Icon = NAV_ICONS[item.href] || FileText;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                title={isExpanded ? undefined : item.label}
                className={`group flex min-h-10 items-center rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${
                  isExpanded ? "gap-2.5 px-3" : "justify-center px-2"
                } ${
                  active
                    ? "border-l-[3px] border-brand-500 bg-brand-50 text-brand-700 font-semibold"
                    : "border-l-[3px] border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600"}`} aria-hidden="true" />
                {isExpanded && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {isExpanded ? (
          <DashboardOverflowMenu />
        ) : (
          <div className="mt-3 border-t border-slate-100 pt-3">
            <DashboardOverflowMenu compact />
          </div>
        )}

        <div className={`mt-auto border-t border-slate-100 pt-4 ${isExpanded ? "px-2" : "px-1"}`}>
          <div className={`flex items-center ${isExpanded ? "gap-3" : "justify-center"}`}>
            <div
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white"
            >
              {initials}
            </div>
            {isExpanded && (
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-700">{user.email}</p>
                <p className="text-[10px] capitalize text-slate-400">{user.role.replace(/_/g, " ")}</p>
              </div>
            )}
            {!isExpanded && <span className="sr-only">Signed in as {user.email}</span>}
          </div>
        </div>
      </div>
    </aside>
  );
}
