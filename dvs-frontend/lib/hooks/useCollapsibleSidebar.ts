"use client";

import { useState, type FocusEvent, type PointerEvent } from "react";

/** Shared pin / hover / focus expand state for institution and admin sidebars. */
export function useCollapsibleSidebar() {
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const isExpanded = isPinned || isHovered || hasFocus;

  function togglePinned() {
    setIsPinned((pinned) => !pinned);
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
