"use client";

import { PanelLeftClose, PanelLeftOpen, Pin } from "lucide-react";

type SidebarPinButtonProps = {
  isPinned: boolean;
  isExpanded: boolean;
  controls: string;
  onToggle: () => void;
};

/**
 * The button at the top of a sidebar. Its icon says what a click will do:
 * rail (closed) → "open and keep open"; open because the pointer is over it → "keep open" (pin);
 * pinned → "collapse".
 */
export default function SidebarPinButton({ isPinned, isExpanded, controls, onToggle }: SidebarPinButtonProps) {
  const label = isPinned ? "Collapse navigation" : "Keep navigation open";
  const Icon = isPinned ? PanelLeftClose : isExpanded ? Pin : PanelLeftOpen;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={isPinned}
      aria-expanded={isExpanded}
      aria-controls={controls}
      title={label}
      className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
        isPinned ? "bg-brand-50 text-brand-700 hover:bg-brand-100" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
