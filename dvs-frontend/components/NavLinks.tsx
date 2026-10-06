"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import ResponsiveNavShell from "@/components/ResponsiveNavShell";
import { clearAccessToken, subscribeToAuthState } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import {
  canRegisterDocuments,
  clearAuthCache,
  getCachedUser,
  getEffectiveRole,
  isSuperAdmin,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";
import { hasPermission } from "@/lib/permissions";
import { subscribeToStudentAuth, notifyStudentAuthChanged } from "@/lib/student-auth";
import { resolveStudentSession, logoutStudent } from "@/lib/services/student_portal";

export default function NavLinks() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(() => getCachedUser());
  const [studentEmail, setStudentEmail] = useState<string | null>(null);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMobile = () => setMobileOpen(false);

  const isDashboard = pathname.startsWith("/dashboard");
  const isAdminConsole = pathname.startsWith("/admin");
  const isPublicPage =
    pathname === "/" ||
    pathname === "/verify" ||
    pathname.startsWith("/verify/") ||
    pathname === "/register" ||
    pathname === "/institutions" ||
    pathname === "/trust" ||
    pathname === "/login" ||
    pathname === "/dvs-admin" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/student/");

  useEffect(() => {
    let cancelled = false;

    const syncAuthState = async (force = false) => {
      try {
        const currentUser = await resolveCurrentUser(force ? { force: true } : undefined);
        if (!cancelled) setUser(currentUser);
      } catch {
        if (!cancelled) setUser(null);
      }
    };

    void syncAuthState(false);

    const unsubscribe = subscribeToAuthState(() => {
      clearAuthCache();
      void syncAuthState(true);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    for (const href of ["/verify", "/login", "/register", "/institutions", "/trust", "/dashboard"]) {
      router.prefetch(href);
    }
  }, [mobileOpen, router]);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    const isStudentPortal = pathname.startsWith("/student/");
    if (!isStudentPortal) {
      setStudentEmail(null);
      return;
    }

    let cancelled = false;
    const syncStudentState = async () => {
      try {
        const student = await resolveStudentSession();
        if (!cancelled) setStudentEmail(student ? student.email : null);
      } catch {
        if (!cancelled) setStudentEmail(null);
      }
    };
    void syncStudentState();
    const unsubscribe = subscribeToStudentAuth(() => {
      void syncStudentState();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [pathname]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAdminMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleLogout() {
    const wasAdmin = user?.role === "super_admin";
    const targetRoute = wasAdmin ? "/dvs-admin" : "/login";

    // 1. Immediately drop local user state & clear auth cache
    setUser(null);
    clearAuthCache();

    // 2. Await backend logout so the HTTP-only cookie is destroyed FIRST
    try {
      await apiFetch("/auth/logout", {
        method: "POST",
        credentials: "include" as RequestCredentials,
      });
    } catch {
      /* non-blocking */
    }

    // 3. Clear tokens & notify event listeners only AFTER cookie is gone
    clearAccessToken();

    // 4. Force router replace + refresh to target route
    router.replace(targetRoute);
    router.refresh();
  }

  function handleStudentLogout() {
    void (async () => {
      try {
        await logoutStudent();
      } catch {
        // ignore
      }
      setStudentEmail(null);
      router.push("/student/login");
      router.refresh();
      notifyStudentAuthChanged();
    })();
  }

  // ── Dashboard: sidebar handles navigation ───────────────────────────────
  if (isDashboard && user && !isSuperAdmin(user.role)) {
    return (
      <ResponsiveNavShell mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}>
        <Link href="/verify" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
          Verify
        </Link>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
          {user.role.replace("_", " ")}
        </span>
        <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
          Logout
        </button>
      </ResponsiveNavShell>
    );
  }

  // ── Admin console: tabs in page ─────────────────────────────────────────
  if (isAdminConsole && user && isSuperAdmin(user.role)) {
    return (
      <ResponsiveNavShell mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}>
        <Link href="/verify" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
          Verify
        </Link>
        <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium uppercase tracking-wide text-white">
          Super Admin
        </span>
        <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
          Logout
        </button>
      </ResponsiveNavShell>
    );
  }

  // ── Landing page and public pages: minimal nav ──────────────────────────
  if (isPublicPage) {
    return (
      <ResponsiveNavShell mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}>
        <Link href="/verify" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
          Verify
        </Link>
        <Link href="/institutions" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
          Institutions
        </Link>
        <Link href="/trust" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
          Trust
        </Link>
        {studentEmail ? (
          <>
            <Link
              href="/student/dashboard"
              className="text-slate-700 hover:text-brand-700 font-semibold"
              onClick={closeMobile}
            >
              Student Portal
            </Link>
            <button
              className="text-xs text-slate-500 hover:text-brand-700 font-medium"
              onClick={handleStudentLogout}
              type="button"
            >
              Logout
            </button>
          </>
        ) : user ? (
          <>
            <Link
              href={isSuperAdmin(user.role) ? "/admin" : "/dashboard"}
              className="btn btn-primary py-1.5 px-4 text-xs"
              onClick={closeMobile}
            >
              {isSuperAdmin(user.role) ? "Admin Console" : "Dashboard"}
            </Link>
            <button className="text-xs text-slate-500 hover:text-brand-700" onClick={handleLogout} type="button">
              Logout
            </button>
          </>
        ) : (
          <>
            <Link href="/student/login" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
              Student Portal
            </Link>
            <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs" onClick={closeMobile}>
              Register institution
            </Link>
          </>
        )}
      </ResponsiveNavShell>
    );
  }

  // ── Inner pages ──────────────────────────────────────────────────────────
  return (
    <ResponsiveNavShell mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}>
      <Link href="/verify" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
        Verify
      </Link>

      {!user && (
        <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs" onClick={closeMobile}>
          Register institution
        </Link>
      )}

      {user && isSuperAdmin(user.role) && (
        <>
          {/* Super Admin nav links */}
          <Link
            href="/admin"
            className={`text-slate-700 hover:text-brand-700 ${pathname === "/admin" ? "font-semibold text-brand-700" : ""}`}
            onClick={closeMobile}
          >
            Overview
          </Link>

          {/* Dropdown for admin sections */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setAdminMenuOpen((v) => !v)}
              className="flex items-center gap-1 text-slate-700 hover:text-brand-700"
            >
              Manage
              <svg className={`h-3 w-3 transition-transform ${adminMenuOpen ? "rotate-180" : ""}`} viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
              </svg>
            </button>
            {adminMenuOpen && (
              <div className="absolute right-0 top-7 z-50 w-52 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                <Link href="/admin?tab=overview" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Dashboard overview
                </Link>
                <Link href="/admin?tab=approved" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Institutions
                </Link>
                <Link href="/admin?tab=pending" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Pending approvals
                </Link>
                <Link href="/admin?tab=manage_users" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  All users
                </Link>
                <Link href="/admin?tab=disputes" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Disputes
                </Link>
                <Link href="/admin?tab=audit" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Audit logs
                </Link>
                <div className="my-1 border-t border-slate-100" />
                <Link href="/verify" onClick={() => setAdminMenuOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Public verify
                </Link>
              </div>
            )}
          </div>

          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium uppercase tracking-wide text-white">
            Super Admin
          </span>

          <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
            Logout
          </button>
        </>
      )}

      {user && !isSuperAdmin(user.role) && (
        <>
          <Link href="/dashboard" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
            Dashboard
          </Link>

          {canRegisterDocuments(getEffectiveRole(user)) && (
            <Link href="/dashboard/documents/new" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
              Register Doc
            </Link>
          )}

          {hasPermission(getEffectiveRole(user), "manage_students") && (
            <Link href="/dashboard/students" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
              Students
            </Link>
          )}

          {hasPermission(getEffectiveRole(user), "manage_users") && (
            <Link href="/dashboard/users" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
              Users
            </Link>
          )}

          <Link href="/dashboard/change-password" className="text-slate-700 hover:text-brand-700" onClick={closeMobile}>
            Change Password
          </Link>

          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
            {user.role.replace("_", " ")}
          </span>

          <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
            Logout
          </button>
        </>
      )}
    </ResponsiveNavShell>
  );
}
