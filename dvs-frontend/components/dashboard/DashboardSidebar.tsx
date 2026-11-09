"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { getDashboardNavGroups, isDashboardNavActive } from "@/lib/permissions";
import { getEffectiveRole } from "@/lib/services/auth";
import SidebarPinButton from "@/components/SidebarPinButton";
import { useCollapsibleSidebar } from "@/lib/hooks/useCollapsibleSidebar";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { useDashboardAuth } from "@/lib/dashboard-auth";

import { FileText } from "lucide-react";
import { DASHBOARD_NAV_ICONS } from "@/lib/dashboard-nav-icons";

export default function DashboardSidebar() {
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const groups = getDashboardNavGroups(getEffectiveRole(user), holderLabelPlural);
  const {
    isPinned,
    isExpanded,
    togglePinned,
    onPointerEnter,
    onPointerLeave,
    onFocusCapture,
    onBlurCapture,
  } = useCollapsibleSidebar();

  const initials = user.email ? user.email.slice(0, 2).toUpperCase() : "??";

  return (
    <aside
      className={`hidden shrink-0 border-r border-slate-200 bg-white lg:block print:hidden ${
        isExpanded ? "w-60" : "w-[4.5rem]"
      } transition-[width] duration-200 ease-out motion-reduce:transition-none`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
    >
      <div className="sticky top-[var(--ddvs-dash-top)] flex max-h-[calc(100vh-var(--ddvs-dash-top))] flex-col overflow-y-auto px-2 py-4">
        <div className={`mb-3 flex min-h-10 items-center ${isExpanded ? "justify-between px-1" : "justify-center"}`}>
          <p className={`truncate px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 ${isExpanded ? "" : "sr-only"}`}>
            Institution Portal
          </p>
          <SidebarPinButton isPinned={isPinned} isExpanded={isExpanded} controls="institution-dashboard-navigation" onToggle={togglePinned} />
        </div>

        <nav id="institution-dashboard-navigation" aria-label="Dashboard sections" className="space-y-3">
          {groups.map((group) => (
            <div key={group.label}>
              <p className={`mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 ${isExpanded ? "" : "sr-only"}`}>
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isDashboardNavActive(pathname, item.href, item.alsoActiveFor);
                  const Icon = DASHBOARD_NAV_ICONS[item.href] || FileText;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-label={item.label}
                        aria-current={active ? "page" : undefined}
                        title={isExpanded ? undefined : item.label}
                        className={`group flex min-h-10 items-center rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${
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
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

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
                <p className="text-[11px] capitalize text-slate-400">
                  {user.role.replace(/_/g, " ")}
                  {user.delegation ? " · temp admin" : ""}
                </p>
              </div>
            )}
            {!isExpanded && <span className="sr-only">Signed in as {user.email}</span>}
          </div>
        </div>
      </div>
    </aside>
  );
}
