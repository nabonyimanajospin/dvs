"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

function NavMenuIcon({ open }: { open: boolean }) {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      {open ? (
        <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
      ) : (
        <>
          <path strokeLinecap="round" d="M4 7h16" />
          <path strokeLinecap="round" d="M4 12h16" />
          <path strokeLinecap="round" d="M4 17h16" />
        </>
      )}
    </svg>
  );
}

type ResponsiveNavShellProps = {
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  children: ReactNode;
};

/** Desktop: inline links. Mobile: hamburger + dropdown (links only). */
export default function ResponsiveNavShell({ mobileOpen, setMobileOpen, children }: ResponsiveNavShellProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;

    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (buttonRef.current?.contains(target)) return;
      setMobileOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [mobileOpen, setMobileOpen]);

  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        <nav className="hidden items-center gap-3 text-sm md:flex lg:gap-4">{children}</nav>
        <button
          ref={buttonRef}
          type="button"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-700 active:bg-slate-100 md:hidden"
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          onClick={() => setMobileOpen(!mobileOpen)}
        >
          <NavMenuIcon open={mobileOpen} />
        </button>
      </div>
      {mobileOpen && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="fixed inset-0 z-[100] bg-black/25 md:hidden"
            onClick={() => setMobileOpen(false)}
          />
          <nav
            ref={menuRef}
            aria-label="Mobile navigation"
            className="absolute inset-x-0 top-full z-[101] border-b border-slate-200 bg-white shadow-lg md:hidden"
          >
            <div className="mx-auto flex max-w-6xl flex-col px-4 py-2 [&_.nav-desktop-only]:hidden [&_a:not(.btn)]:rounded-lg [&_a:not(.btn)]:px-3 [&_a:not(.btn)]:py-3 [&_a:not(.btn)]:text-[0.9375rem] [&_a:not(.btn)]:font-medium [&_a:not(.btn)]:text-slate-800 [&_a:not(.btn):hover]:bg-slate-50 [&_a.btn]:mx-0 [&_a.btn]:mt-2 [&_a.btn]:w-full [&_a.btn]:justify-center [&_a.btn]:text-white [&_a.btn]:hover:text-white [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-3 [&_button]:text-left [&_button]:text-[0.9375rem] [&_button]:font-medium [&_button]:text-slate-700 [&_button:hover]:bg-slate-50">
              {children}
            </div>
          </nav>
        </>
      )}
    </>
  );
}
