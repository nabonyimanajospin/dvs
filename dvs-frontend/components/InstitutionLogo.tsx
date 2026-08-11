"use client";

import { useState } from "react";
import { resolveAssetUrl } from "@/lib/assets";

type InstitutionLogoProps = {
  logoUrl?: string | null;
  name: string;
  code?: string | null;
  /** default = centered banner; card = fixed box for directory/list rows */
  variant?: "default" | "card";
  size?: "sm" | "md" | "lg";
  className?: string;
};

const MAX_HEIGHT = {
  sm: "max-h-10",
  md: "max-h-14",
  lg: "max-h-20",
};

const CARD_BOX = {
  sm: "h-11 w-11",
  md: "h-14 w-14",
  lg: "h-16 w-16",
};

function buildInitials(name: string, code?: string | null): string {
  if (code?.trim()) return code.trim().slice(0, 2).toUpperCase();
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function InstitutionLogo({
  logoUrl,
  name,
  code,
  variant = "default",
  size = "md",
  className = "",
}: InstitutionLogoProps) {
  const [failed, setFailed] = useState(false);
  const resolvedUrl = resolveAssetUrl(logoUrl);
  const showImage = Boolean(resolvedUrl) && !failed;
  const initials = buildInitials(name, code);

  if (variant === "card") {
    const box = CARD_BOX[size];
    if (showImage) {
      return (
        <div
          className={`${box} shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-white p-1.5 ${className}`}
        >
          <img
            src={resolvedUrl}
            alt=""
            role="presentation"
            className="h-full w-full object-contain object-center"
            onError={() => setFailed(true)}
          />
        </div>
      );
    }
    return (
      <div
        className={`${box} flex shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-brand-50 text-sm font-extrabold text-brand-700 ${className}`}
        aria-label={`${name} logo`}
      >
        {initials || "?"}
      </div>
    );
  }

  if (showImage) {
    return (
      <img
        src={resolvedUrl}
        alt={`${name} logo`}
        className={`mx-auto w-auto object-contain ${MAX_HEIGHT[size]} ${className}`}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div
      className={`mx-auto flex min-w-[2.5rem] items-center justify-center rounded-xl border border-slate-200 bg-white px-2 font-bold text-brand-700 aspect-square ${MAX_HEIGHT[size]} ${className}`}
      aria-label={`${name} logo placeholder`}
    >
      {initials || "?"}
    </div>
  );
}
