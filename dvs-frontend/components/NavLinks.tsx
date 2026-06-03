"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { clearAccessToken, subscribeToAuthState } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import {
  canRegisterDocuments,
  isSuperAdmin,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";

export default function NavLinks() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);

  const isLandingPage = pathname === "/";

  useEffect(() => {
    const syncAuthState = async () => {
      try {
        const currentUser = await Promise.race([
          resolveCurrentUser(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
        setUser(currentUser);
      } catch {
        setUser(null);
      }
    };
    void syncAuthState();
    return subscribeToAuthState(syncAuthState);
  }, []);

  function handleLogout() {
    const wasAdmin = user?.role === "super_admin";
    // Call backend to clear httpOnly cookies, then clear local tokens and redirect
    void (async () => {
      try {
        await apiFetch("/auth/logout", { method: "POST", credentials: "include" as RequestCredentials });
      } catch {
        // ignore errors
      }
      clearAccessToken();
      router.push(wasAdmin ? "/dvs-admin" : "/login");
      router.refresh();
    })();
  }

  // ── Landing page: always minimal ─────────────────────────────────────────
  if (isLandingPage) {
    return (
      <nav className="flex items-center gap-4 text-sm">
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          <span className="flex h-2 w-2 rounded-full bg-green-400 shadow-[0_0_6px_1px_rgba(74,222,128,0.7)] animate-pulse" />
          <span className="text-xs font-medium text-slate-500">24/7</span>
        </span>
        <Link href="/verify" className="text-slate-700 hover:text-brand-700">
          Verify
        </Link>
        {user ? (
          <Link
            href={isSuperAdmin(user.role) ? "/admin" : "/dashboard"}
            className="btn btn-primary py-1.5 px-4 text-xs"
          >
            Dashboard
          </Link>
        ) : (
          <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs">
            Join DVS
          </Link>
        )}
      </nav>
    );
  }

  // ── Inner pages: full nav ─────────────────────────────────────────────────
  return (
    <nav className="flex items-center gap-4 text-sm">
      <span className="hidden items-center gap-1.5 sm:inline-flex">
        <span className="flex h-2 w-2 rounded-full bg-green-400 shadow-[0_0_6px_1px_rgba(74,222,128,0.7)] animate-pulse" />
        <span className="text-xs font-medium text-slate-500">24/7</span>
      </span>

      <Link href="/verify" className="text-slate-700 hover:text-brand-700">
        Verify
      </Link>

      {!user && (
        <Link href="/register" className="btn btn-primary py-1.5 px-4 text-xs">
          Join DVS
        </Link>
      )}

      {user && (
        <>
          {isSuperAdmin(user.role) ? (
            <Link href="/admin" className="text-slate-700 hover:text-brand-700">
              Admin Console
            </Link>
          ) : (
            <Link href="/dashboard" className="text-slate-700 hover:text-brand-700">
              Dashboard
            </Link>
          )}

          {canRegisterDocuments(user.role) && (
            <Link href="/dashboard/documents/new" className="text-slate-700 hover:text-brand-700">
              Register Document
            </Link>
          )}

          {!isSuperAdmin(user.role) && (
            <Link href="/dashboard/students" className="text-slate-700 hover:text-brand-700">
              Students
            </Link>
          )}

          {!isSuperAdmin(user.role) && (
            <Link href="/dashboard/change-password" className="text-slate-700 hover:text-brand-700">
              Change Password
            </Link>
          )}

          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
            {user.role.replace("_", " ")}
          </span>

          <button
            className="text-slate-700 hover:text-brand-700"
            onClick={handleLogout}
            type="button"
          >
            Logout
          </button>
        </>
      )}
    </nav>
  );
}
