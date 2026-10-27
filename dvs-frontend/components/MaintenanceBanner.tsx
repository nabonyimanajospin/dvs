"use client";

import { useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { getPublicMaintenance } from "@/lib/services/system";

const CHECK_EVERY_MS = 60_000;

/** A bar under the top bar while the platform is in maintenance mode. Silent otherwise, and silent if the server is away. */
export default function MaintenanceBanner() {
  const [state, setState] = useState({ enabled: false, message: "" });

  useEffect(() => {
    const controller = new AbortController();
    const check = () => void getPublicMaintenance(controller.signal).then(setState);
    check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  if (!state.enabled) return null;
  return (
    <div role="status" className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950">
      <p className="mx-auto flex max-w-6xl items-start gap-2">
        <Wrench className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Maintenance.</strong> {state.message}
        </span>
      </p>
    </div>
  );
}
