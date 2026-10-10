"use client";

import { useEffect, useState, type FocusEvent, type PointerEvent } from "react";

const STORAGE_KEY = "ddvs.sidebarPinned";
/** Wide enough that an expanded menu does not crowd the page. */
const WIDE_SCREEN_QUERY = "(min-width: 1280px)";

/**
 * Whether the menu starts expanded. A saved choice always wins; otherwise new visitors on a
 * wide screen get the labelled menu, so nobody has to guess what an icon means.
 */
export function initialPinnedState(saved: string | null, isWideScreen: boolean): boolean {
  if (saved === "1") return true;
  if (saved === "0") return false;
  return isWideScreen;
}

/** Shared pin / hover / focus expand state for institution and admin sidebars. */
export function useCollapsibleSidebar() {
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const isExpanded = isPinned || isHovered || hasFocus;

  // Browser-only settings are read after the first render so the server and browser agree.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      setIsPinned(initialPinnedState(saved, window.matchMedia(WIDE_SCREEN_QUERY).matches));
    } catch {
      /* storage blocked: keep the collapsed default */
    }
  }, []);

  function togglePinned() {
    setIsPinned((pinned) => {
      const next = !pinned;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* the choice just is not remembered */
      }
      return next;
    });
  }

  function onPointerEnter(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(true);
  }

  function onPointerLeave(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(false);
  }

  function onFocusCapture() {
    setHasFocus(true);
  }

  function onBlurCapture(event: FocusEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHasFocus(false);
  }

  return {
    isPinned,
    isExpanded,
    togglePinned,
    onPointerEnter,
    onPointerLeave,
    onFocusCapture,
    onBlurCapture,
  };
}
