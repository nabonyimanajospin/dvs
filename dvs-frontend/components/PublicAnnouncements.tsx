"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import AnnouncementBanner from "@/components/AnnouncementBanner";
import { readDismissed, rememberDismissed } from "@/lib/announcement-style";
import { apiFetch } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import type { Announcement, AnnouncementPage } from "@/lib/services/admin-operations";

/** Notices meant for the public website, under the top bar. Silent when there are none or the server is away. */
export default function PublicAnnouncements() {
  const pathname = usePathname();
  const [items, setItems] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const signedInArea = pathname.startsWith("/dashboard") || pathname.startsWith("/admin");

  useEffect(() => {
    if (signedInArea) return;
    setDismissed(readDismissed());
    const controller = new AbortController();
    apiFetch<ApiEnvelope<AnnouncementPage>>("/public/announcements", { signal: controller.signal })
      .then((res) => { if (res.success) setItems(res.data.items); })
      .catch(() => { /* a notice is a courtesy; the page works without it */ });
    return () => controller.abort();
  }, [signedInArea]);

  if (signedInArea) return null;
  const visible = items.filter((item) => item.severity === "critical" || !dismissed.includes(item.id));
  if (visible.length === 0) return null;
  return (
    <div className="mx-auto w-full max-w-6xl space-y-2 px-4 pt-3 sm:px-6 lg:px-8" aria-label="Platform notices">
      {visible.map((item) => (
        <AnnouncementBanner
          key={item.id}
          title={item.title}
          body={item.body}
          severity={item.severity}
          onDismiss={item.severity === "critical" ? undefined : () => setDismissed(rememberDismissed(item.id))}
        />
      ))}
    </div>
  );
}
