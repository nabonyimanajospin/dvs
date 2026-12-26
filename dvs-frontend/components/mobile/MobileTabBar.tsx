"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, MoreHorizontal, X, type LucideIcon } from "lucide-react";

export type TabItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** A count of things waiting (shown like an unread count); 0 or undefined shows nothing. */
  badge?: number;
  /** One line under the label in the "More" sheet. */
  hint?: string;
};

export type MoreGroup = { label: string; items: TabItem[] };

/** Whether a media query matches, following changes (rotation, resizing). False until the page has loaded. */
export function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(media);
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [media]);
  return matches;
}

/** True on screens where the tab bar is shown (below Tailwind's `lg`), so badge counts are only fetched there. */
export const usePhoneWidth = () => useMediaQuery("(max-width: 1023.98px)");

/** True below Tailwind's `md`, where lists are shown as chat rows instead of tables. */
export const useListAsRows = () => useMediaQuery("(max-width: 767.98px)");

function Badge({ count, label }: { count?: number; label: string }) {
  if (!count) return null;
  return (
    <span
      className="absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
      aria-label={label}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * Phone navigation, the way messaging apps do it: the four places people use most at the bottom, within reach of a
 * thumb, with a count on anything waiting, and "More" opening a sheet that lists every other section by group.
 * Hidden on large screens, where the sidebar does this job.
 */
export default function MobileTabBar({ label, tabs, more }: { label: string; tabs: TabItem[]; more: MoreGroup[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const closeRef = useRef<HTMLButtonElement>(null);

  // Any navigation closes the sheet.
  useEffect(() => {
    setOpen(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const moreActive = more.some((group) => group.items.some((item) => item.active));
  const moreBadge = more.reduce((sum, group) => sum + group.items.reduce((s, item) => s + (item.badge ?? 0), 0), 0);
  const tabClass = (active: boolean) =>
    `relative flex h-16 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${
      active ? "text-brand-700" : "text-slate-500 active:bg-slate-100"
    }`;
  const indicator = (active: boolean) =>
    active ? <span className="absolute inset-x-4 top-0 h-[3px] rounded-b-full bg-brand-600" aria-hidden="true" /> : null;

  return (
    <>
      <nav
        aria-label={label}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden print:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="min-w-0">
                <Link href={tab.href} prefetch aria-current={tab.active ? "page" : undefined} className={tabClass(tab.active)}>
                  {indicator(tab.active)}
                  <span className="relative">
                    <Icon className={`h-[22px] w-[22px] ${tab.active ? "stroke-[2.4]" : ""}`} aria-hidden="true" />
                    <Badge count={tab.badge} label={`${tab.badge} waiting`} />
                  </span>
                  <span className={`max-w-full truncate ${tab.active ? "font-semibold" : ""}`}>{tab.label}</span>
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-current={moreActive ? "page" : undefined}
              className={tabClass(moreActive)}
            >
              {indicator(moreActive)}
              <span className="relative">
                <MoreHorizontal className={`h-[22px] w-[22px] ${moreActive ? "stroke-[2.4]" : ""}`} aria-hidden="true" />
                <Badge count={moreBadge} label={`${moreBadge} waiting`} />
              </span>
              <span className={moreActive ? "font-semibold" : ""}>More</span>
            </button>
          </li>
        </ul>
      </nav>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label={`${label}: more`}>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 h-full w-full cursor-default bg-slate-950/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-slate-50 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl animate-ddvs-rise">
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 px-4 pb-3 pt-2 backdrop-blur">
              <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden="true" />
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">More</h2>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="space-y-5 px-4 pt-4">
              {more.map((group) =>
                group.items.length === 0 ? null : (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">{group.label}</h3>
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              prefetch
                              onClick={() => setOpen(false)}
                              aria-current={item.active ? "page" : undefined}
                              className={`flex min-h-[56px] items-center gap-3 px-3.5 py-2.5 transition-colors active:bg-slate-100 ${
                                item.active ? "bg-brand-50" : ""
                              }`}
                            >
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                  item.active ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700"
                                }`}
                                aria-hidden="true"
                              >
                                <Icon className="h-[18px] w-[18px]" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate text-[15px] ${item.active ? "font-semibold text-brand-800" : "font-medium text-slate-900"}`}>
                                  {item.label}
                                </span>
                                {item.hint && <span className="block truncate text-xs text-slate-500">{item.hint}</span>}
                              </span>
                              {item.badge ? (
                                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{item.badge}</span>
                              ) : null}
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ),
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
