"use client";

import { useSyncExternalStore } from "react";

import AdminSidebar from "@/components/admin/AdminSidebar";

const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktop(callback: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getDesktopSnapshot() {
  return window.matchMedia(DESKTOP_QUERY).matches;
}

function getDesktopServerSnapshot() {
  return false;
}

/** Sidebar hooks only run on desktop — saves work on phones. */
export default function AdminSidebarGate({ activeTab }: { activeTab: string }) {
  const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getDesktopServerSnapshot);
  if (!isDesktop) return null;
  return <AdminSidebar activeTab={activeTab} />;
}
