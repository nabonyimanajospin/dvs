"use client";

import { PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";

import { useAdminAuth } from "@/lib/admin-auth";
import { adminTabHref, getAdminNavGroups } from "@/lib/admin-nav";
import { useCollapsibleSidebar } from "@/lib/hooks/useCollapsibleSidebar";

type AdminSidebarProps = {
  activeTab: string;
};

export default function AdminSidebar({ activeTab }: AdminSidebarProps) {
  const { user } = useAdminAuth();
  const groups = getAdminNavGroups(user.role);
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
      className={`hidden shrink-0 border-r border-slate-200 bg-white lg:block ${
        isExpanded ? "w-60" : "w-[4.5rem]"
      } transition-[width] duration-200 ease-out motion-reduce:transition-none`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
    >
      <div className="sticky top-[var(--ddvs-header-h)] flex max-h-[calc(100dvh-var(--ddvs-header-h))] flex-col overflow-y-auto px-2 py-4">
        <div className={`mb-3 flex min-h-10 items-center ${isExpanded ? "justify-between px-1" : "justify-center"}`}>
          <div className={`min-w-0 ${isExpanded ? "flex items-center gap-2 px-2" : "sr-only"}`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Administration</p>
              <p className="truncate text-xs text-slate-500">Platform workspace</p>
            </div>
          </div>
          <button
            type="button"
            onClick={togglePinned}
            aria-label={isPinned ? "Unpin expanded navigation" : "Pin expanded navigation"}
            aria-expanded={isExpanded}
            aria-controls="admin-console-navigation"
            title={isPinned ? "Unpin navigation" : "Keep navigation expanded"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {isExpanded ? <PanelLeftClose className="h-4 w-4" aria-hidden="true" /> : <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>

        <nav id="admin-console-navigation" aria-label="Administration" className="space-y-3">
          {groups.map((group) => (
            <div key={group.label}>
              <p className={`mb-1 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 ${isExpanded ? "" : "sr-only"}`}>
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <li key={id}>
                      <a
                        href={adminTabHref(id)}
                        aria-label={label}
                        aria-current={active ? "page" : undefined}
                        title={isExpanded ? undefined : label}
                        onPointerDown={(event) => {
                          if (
                            event.button !== 0 ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          ) {
                            return;
                          }
                          event.preventDefault();
                          window.location.assign(adminTabHref(id));
                        }}
                        className={`group flex min-h-10 items-center rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${
                          isExpanded ? "gap-2.5 px-3" : "justify-center px-2"
                        } ${
                          active
                            ? "border-l-[3px] border-brand-500 bg-brand-50 text-brand-700 font-semibold"
                            : "border-l-[3px] border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        }`}
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600"}`} aria-hidden="true" />
                        {isExpanded && <span className="truncate">{label}</span>}
                      </a>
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-white"
            >
              {initials}
            </div>
            {isExpanded && (
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-700">{user.email}</p>
                <p className="text-[11px] capitalize text-slate-400">{user.role.replace(/_/g, " ")}</p>
              </div>
            )}
            {!isExpanded && <span className="sr-only">Signed in as {user.email}</span>}
          </div>
        </div>
      </div>
    </aside>
  );
}
