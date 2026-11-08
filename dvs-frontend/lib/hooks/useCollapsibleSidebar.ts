"use client";

import { useEffect, useState, type FocusEvent, type PointerEvent } from "react";

const STORAGE_KEY = "ddvs.sidebarPinned";

/**
 * Whether the menu starts pinned open. Only a saved "keep it open" choice pins it; otherwise it starts as the narrow
 * rail and opens while the pointer is over it, so the page keeps its full width.
 */
export function initialPinnedState(saved: string | null): boolean {
  return saved === "1";
}

/**
 * Shared pin / hover / keyboard-focus expand state for the institution and admin sidebars.
 *
 * - The pointer over the menu opens it; leaving it closes it again.
 * - Keyboard focus inside the menu opens it, so keyboard users see the labels. A mouse click does not count as
 *   focus here: otherwise the link or button just clicked would hold the menu open after the pointer left.
 * - The pin button keeps it open on every page until it is unpinned. Unpinning closes it at once.
 */
export function useCollapsibleSidebar() {
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const isExpanded = isPinned || isHovered || hasFocus;

  // Browser-only settings are read after the first render so the server and browser agree.
  useEffect(() => {
    try {
      setIsPinned(initialPinnedState(window.localStorage.getItem(STORAGE_KEY)));
    } catch {
      /* storage blocked: keep the collapsed default */
    }
  }, []);

  function togglePinned() {
    const next = !isPinned;
    setIsPinned(next);
    if (!next) {
      // Close now, even though the pointer is still over the menu; it opens again the next time the pointer enters.
      setIsHovered(false);
      setHasFocus(false);
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* the choice just is not remembered */
    }
  }

  function onPointerEnter(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(true);
  }

  function onPointerLeave(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" || event.pointerType === "pen") setIsHovered(false);
  }

  function onFocusCapture(event: FocusEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (typeof target.matches === "function" && target.matches(":focus-visible")) setHasFocus(true);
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
