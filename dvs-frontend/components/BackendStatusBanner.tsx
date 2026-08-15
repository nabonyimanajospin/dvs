"use client";

import { useEffect, useState } from "react";

import { resolveBackendOrigin } from "@/lib/api";

export default function BackendStatusBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const res = await fetch(`${resolveBackendOrigin()}/health`, {
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        });
        if (!cancelled) setOffline(!res.ok);
      } catch {
        if (!cancelled) setOffline(true);
      }
    }

    function scheduleCheck() {
      if (cancelled) return;
      void check();
    }

    const idleId =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(scheduleCheck, { timeout: 4000 })
        : window.setTimeout(scheduleCheck, 2000);

    const intervalId = window.setInterval(scheduleCheck, 60_000);

    return () => {
      cancelled = true;
      if (typeof window.requestIdleCallback === "function") {
        window.cancelIdleCallback(idleId as number);
      } else {
        window.clearTimeout(idleId as number);
      }
      window.clearInterval(intervalId);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="alert"
      className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900"
    >
      DDVS cannot reach the server. Make sure the backend is running, then refresh this page.
    </div>
  );
}
