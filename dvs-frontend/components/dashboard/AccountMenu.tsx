"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import { getAccountMenuItems } from "@/lib/permissions";
import { getEffectiveRole, type CurrentUser } from "@/lib/services/auth";

type AccountMenuProps = {
  user: Pick<CurrentUser, "email" | "role" | "effective_role" | "delegation">;
  onSignOut: () => void;
  /** "list" lays the same entries out flat, for the phone menu. */
  variant?: "dropdown" | "list";
  onNavigate?: () => void;
};

/** The person's name opens everything about the account: usage, plan, settings, password, sign out. */
export default function AccountMenu({ user, onSignOut, variant = "dropdown", onNavigate }: AccountMenuProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const items = getAccountMenuItems(getEffectiveRole(user));
  const role = user.role.replace(/_/g, " ");
  const initials = user.email.slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (variant === "list") {
    return (
      <div className="border-t border-slate-100 pt-2" data-testid="account-menu-list">
        <p className="px-3 pb-1 text-xs text-slate-500">
          Signed in as <span className="font-semibold text-slate-700">{user.email}</span> · <span className="capitalize">{role}</span>
        </p>
        {items.map((item) => (
          <Link key={item.href} href={item.href} onClick={onNavigate}>
            {item.label}
          </Link>
        ))}
        <button type="button" onClick={onSignOut}>Sign out</button>
      </div>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex min-h-10 items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 text-sm text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{initials}</span>
        <span className="max-w-[10rem] truncate font-medium">{user.email}</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-900">{user.email}</p>
            <p className="text-xs capitalize text-slate-500">
              {role}
              {user.delegation ? " · temporary admin" : ""}
            </p>
          </div>
          {items.map((item) => {
            const active = pathname === item.href.split("?")[0];
            return (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                onClick={() => { setOpen(false); onNavigate?.(); }}
                className={`block px-4 py-2.5 hover:bg-slate-50 ${active ? "bg-brand-50" : ""}`}
              >
                <span className={`block text-sm font-medium ${active ? "text-brand-800" : "text-slate-800"}`}>{item.label}</span>
                <span className="block text-xs text-slate-500">{item.hint}</span>
              </Link>
            );
          })}
          <div className="border-t border-slate-100">
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onSignOut(); }}
              className="block w-full px-4 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
