"use client";

import { useSyncExternalStore } from "react";

import DashboardSidebar from "@/components/dashboard/DashboardSidebar";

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

/** Sidebar hooks/API calls only run on desktop — saves work on phones. */
export default function DashboardSidebarGate() {
  const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getDesktopServerSnapshot);
  if (!isDesktop) return null;
  return <DashboardSidebar />;
}
