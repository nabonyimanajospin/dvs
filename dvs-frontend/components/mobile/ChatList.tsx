"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MoreVertical, Search, X } from "lucide-react";

import { initials } from "@/lib/chat-date";

/** Calm tints in the DDVS palette; the same name always gets the same one, so people are easy to spot again. */
const AVATAR_TINTS = [
  "bg-brand-100 text-brand-800",
  "bg-sky-100 text-sky-800",
  "bg-emerald-100 text-emerald-800",
  "bg-amber-100 text-amber-800",
  "bg-indigo-100 text-indigo-800",
  "bg-teal-100 text-teal-800",
];

function tintFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[hash % AVATAR_TINTS.length];
}

export function ChatAvatar({ name }: { name: string }) {
  return (
    <span
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${tintFor(name)}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export type ChipTone = "green" | "amber" | "red" | "orange" | "slate" | "brand";

const CHIP_TONES: Record<ChipTone, string> = {
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-red-50 text-red-700",
  orange: "bg-orange-50 text-orange-700",
  slate: "bg-slate-100 text-slate-600",
  brand: "bg-brand-50 text-brand-700",
};

/** A small status pill sized for the second line of a row. */
export function ChatChip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP_TONES[tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

export type ChatMenuItem = { label: string; onSelect: () => void; danger?: boolean };

/** A small "⋯" menu for the less frequent, riskier actions, so they do not sit on every row. */
function RowMenu({ label, items }: { label: string; items: ChatMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <MoreVertical className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-10 z-30 min-w-[190px] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`block w-full px-4 py-3 text-left text-sm font-medium active:bg-slate-100 ${item.danger ? "text-red-700" : "text-slate-800"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One line in a phone list, laid out like a chat: who it is about (avatar and bold name), one line of detail, the
 * date at the top right and the status under it. The whole row opens the item; anything that needs a decision is a
 * button under the text, and rarer actions sit behind "⋯".
 */
export function ChatRow({
  href,
  name,
  title,
  subtitle,
  meta,
  chip,
  actions,
  menu,
  leading,
}: {
  href: string;
  /** Used for the avatar initials and the accessible names. */
  name: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  chip?: ReactNode;
  actions?: ReactNode;
  menu?: ChatMenuItem[];
  /** A control before the avatar, such as a checkbox for choosing several rows. */
  leading?: ReactNode;
}) {
  return (
    <li className="relative">
      <div className="flex items-start gap-3 px-1 py-3">
        {leading && <div className="flex h-11 shrink-0 items-center">{leading}</div>}
        <Link href={href} className="flex min-w-0 flex-1 items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-lg">
          <ChatAvatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[15px] font-semibold text-slate-900">{title ?? name}</span>
              {meta && <span className="shrink-0 text-xs text-slate-500">{meta}</span>}
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[13px] text-slate-500">{subtitle}</span>
              {chip && <span className="shrink-0">{chip}</span>}
            </span>
          </span>
        </Link>
        {menu && menu.length > 0 && <RowMenu label={name} items={menu} />}
      </div>
      {actions && <div className={`-mt-1 flex flex-wrap gap-2 pb-3 pr-1 ${leading ? "pl-[5.5rem]" : "pl-[3.75rem]"}`}>{actions}</div>}
    </li>
  );
}

export function ChatList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="divide-y divide-slate-100">
      {children}
    </ul>
  );
}

export type FilterChip<T extends string> = { value: T; label: string };

/**
 * The one search for a list on a phone, held under the site header while the list scrolls, with the filters as a
 * row of chips (like "All / Unread / Groups") instead of a drop-down and a Search button.
 */
export function PhoneListSearch<T extends string>({
  value,
  onChange,
  placeholder,
  chips,
  chip,
  onChip,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  chips?: FilterChip<T>[];
  chip?: T;
  onChip?: (value: T) => void;
}) {
  return (
    <div className="sticky top-[var(--ddvs-header-h)] z-20 -mx-4 border-b border-slate-100 bg-white/95 px-4 pb-2 pt-2 backdrop-blur md:hidden">
      <label className="relative block">
        <span className="sr-only">{placeholder}</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-11 w-full rounded-full border-0 bg-slate-100 pl-10 pr-10 text-[15px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500 [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 active:bg-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </label>
      {chips && onChip && (
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Filter">
          {chips.map((item) => {
            const active = item.value === chip;
            return (
              <button
                key={item.value || "all"}
                type="button"
                aria-pressed={active}
                onClick={() => onChip(item.value)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  active ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-600 active:bg-slate-200"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
