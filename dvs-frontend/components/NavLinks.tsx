"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { clearAccessToken, subscribeToAuthState } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import {
  canRegisterDocuments,
  clearAuthCache,
  isSuperAdmin,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";
import { resolveStudentSession, logoutStudent, fetchStudentSessionFresh, clearStudentCache } from "@/lib/services/student_portal";

export default function NavLinks() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [studentEmail, setStudentEmail] = useState<string | null>(null);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isLandingPage = pathname === "/";
  const isDashboard = pathname.startsWith("/dashboard");
  const isAdminConsole = pathname.startsWith("/admin");
  const isPublicPage =
    pathname === "/" ||
    pathname === "/verify" ||
    pathname.startsWith("/verify/") ||
    pathname === "/register" ||
    pathname === "/institutions" ||
    pathname === "/trust" ||
    pathname.startsWith("/student/");

  useEffect(() => {
    const syncAuthState = async () => {
      try {
        clearAuthCache();
        const currentUser = await resolveCurrentUser({ force: true });
        setUser(currentUser);
      } catch {
        setUser(null);
      }
    };
    void syncAuthState();
    return subscribeToAuthState(syncAuthState);
  }, [pathname]);

  useEffect(() => {
    if (isPublicPage) {
      setStudentEmail(null);
      return;
    }
    const syncStudentState = async () => {
      try {
        clearStudentCache();
        const student = await fetchStudentSessionFresh();
        setStudentEmail(student ? student.email : null);
      } catch {
        setStudentEmail(null);
      }
    };
    void syncStudentState();
    window.addEventListener("student-auth-changed", syncStudentState);
    return () => {
      window.removeEventListener("student-auth-changed", syncStudentState);
    };
  }, [isPublicPage]);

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

  function handleLogout() {
    const wasAdmin = user?.role === "super_admin";
    void (async () => {
      try {
        await apiFetch("/auth/logout", { method: "POST", credentials: "include" as RequestCredentials });
      } catch {
        // ignore
      }
      clearAuthCache();
      clearAccessToken();
      router.push(wasAdmin ? "/dvs-admin" : "/login");
      router.refresh();
    })();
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
      window.dispatchEvent(new Event("student-auth-changed"));
    })();
  }

  const status = (
    <span className="hidden items-center gap-1.5 sm:inline-flex">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden />
      <span className="text-xs font-medium tracking-wide text-slate-500">Operational</span>
    </span>
  );

  // ── Dashboard: sidebar handles navigation ───────────────────────────────
  if (isDashboard && user && !isSuperAdmin(user.role)) {
    return (
      <nav className="flex items-center gap-3 text-sm">
        {status}
        <Link href="/verify" className="text-slate-700 hover:text-brand-700">Verify</Link>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
          {user.role.replace("_", " ")}
        </span>
        <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
          Logout
        </button>
      </nav>
    );
  }

  // ── Admin console: tabs in page ─────────────────────────────────────────
  if (isAdminConsole && user && isSuperAdmin(user.role)) {
    return (
      <nav className="flex items-center gap-3 text-sm">
        {status}
        <Link href="/verify" className="text-slate-700 hover:text-brand-700">Verify</Link>
        <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-medium uppercase tracking-wide text-white">
          Super Admin
        </span>
        <button className="text-slate-700 hover:text-brand-700" onClick={handleLogout} type="button">
          Logout
        </button>
      </nav>
    );
  }

  // ── Landing page and public pages: minimal nav ──────────────────────────
  if (isPublicPage) {
    return (
      <nav className="flex items-center gap-4 text-sm">
        {status}
        <Link href="/verify" className="text-slate-700 hover:text-brand-700">Verify</Link>
        <Link href="/institutions" className="text-slate-700 hover:text-brand-700">Institutions</Link>
        <Link href="/trust" className="text-slate-700 hover:text-brand-700">Trust</Link>
        {studentEmail ? (
          <>
            <Link href="/student/dashboard" className="text-slate-700 hover:text-brand-700 font-semibold">Student Portal</Link>
            <button className="text-xs text-slate-500 hover:text-brand-700 font-medium" onClick={handleStudentLogout} type="button">
              Logout
            </button>
          </>
        ) : user ? (
          <>
            <Link
              href={isSuperAdmin(user.role) ? "/admin" : "/dashboard"}
              className="btn btn-primary py-1.5 px-4 text-xs"
            >
              {isSuperAdmin(user.role) ? "Admin Console" : "Dashboard"}
            </Link>
            <button className="text-xs text-slate-500 hover:text-brand-700" onClick={handleLogout} type="button">
              Logout
            </button>
          </>
        ) : (
          <>
            <Link href="/student/login" className="text-slate-700 hover:text-brand-700">Student Portal</Link>
            <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs">Register institution</Link>
          </>
        )}
      </nav>
    );
  }

  // ── Inner pages ──────────────────────────────────────────────────────────
  return (
    <nav className="flex items-center gap-3 text-sm flex-wrap">
      {status}

      <Link href="/verify" className="text-slate-700 hover:text-brand-700">Verify</Link>

      {!user && (
        <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs">Register institution</Link>
      )}

      {user && isSuperAdmin(user.role) && (
        <>
          {/* Super Admin nav links */}
          <Link
            href="/admin"
            className={`text-slate-700 hover:text-brand-700 ${pathname === "/admin" ? "font-semibold text-brand-700" : ""}`}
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
          <Link href="/dashboard" className="text-slate-700 hover:text-brand-700">Dashboard</Link>

          {canRegisterDocuments(user.role) && (
            <Link href="/dashboard/documents/new" className="text-slate-700 hover:text-brand-700">
              Register Doc
            </Link>
          )}

          <Link href="/dashboard/students" className="text-slate-700 hover:text-brand-700">
            Students
          </Link>

          {user.role === "institution_admin" && (
            <Link href="/dashboard/users" className="text-slate-700 hover:text-brand-700">
              Users
            </Link>
          )}

          <Link href="/dashboard/change-password" className="text-slate-700 hover:text-brand-700">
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
    </nav>
  );
}
