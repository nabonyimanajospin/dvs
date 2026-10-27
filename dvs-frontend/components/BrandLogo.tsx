"use client";

import Link from "next/link";
import { useState } from "react";

type BrandLogoProps = {
  href?: string;
  showWordmark?: boolean;
  /** onLight = white/light header; onDark = footer / dark panels */
  variant?: "onLight" | "onDark";
  size?: "sm" | "md" | "lg" | "xl";
  /** Spell out the full system name and tagline beside the mark (the site header does this on wide screens). */
  descriptor?: boolean;
  className?: string;
};

const SIZE = {
  sm: { mark: "h-7 w-7", text: "text-lg" },
  md: { mark: "h-8 w-8", text: "text-xl" },
  lg: { mark: "h-10 w-10", text: "text-2xl" },
  xl: { mark: "h-14 w-14", text: "text-3xl" },
};

const ICON_ON_LIGHT = "/brand/ddvs-icon.svg";
const ICON_ON_DARK = "/brand/ddvs-icon-white.svg";

export default function BrandLogo({
  href = "/",
  showWordmark = true,
  variant = "onLight",
  size = "md",
  descriptor = false,
  className = "",
}: BrandLogoProps) {
  const [useFallback, setUseFallback] = useState(false);
  const dims = SIZE[size];
  const src = variant === "onDark" ? ICON_ON_DARK : ICON_ON_LIGHT;
  const wordmarkClass =
    variant === "onDark"
      ? "text-white"
      : "text-brand-900";

  const content = (
    <>
      {!useFallback ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          aria-hidden
          className={`${dims.mark} w-auto object-contain`}
          onError={() => setUseFallback(true)}
        />
      ) : (
        <span
          className={`flex ${dims.mark} items-center justify-center rounded-sm bg-brand-800 text-white text-sm font-bold shrink-0`}
        >
          D
        </span>
      )}
      {showWordmark && descriptor ? (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className={`${dims.text} truncate font-display font-semibold tracking-tight ${wordmarkClass}`}>
            <span className="lg:hidden">DDVS</span>
            <span className="hidden lg:inline">Digital Document Verification System (DDVS)</span>
          </span>
          <span className="truncate text-[11px] text-slate-500">
            <span className="lg:hidden">Digital Document Verification System</span>
            <span className="hidden lg:inline">Secure Digital Credential Issuance, Verification &amp; Tamper Detection Platform</span>
          </span>
        </span>
      ) : (
        showWordmark && (
          <span className={`${dims.text} font-display font-semibold tracking-tight ${wordmarkClass}`}>DDVS</span>
        )
      )}
    </>
  );

  const wrapClass = `tap flex min-w-0 shrink-0 items-center gap-2 ${className}`;

  if (href) {
    return (
      <Link href={href} className={wrapClass} aria-label="DDVS home">
        {content}
      </Link>
    );
  }

  return <div className={wrapClass}>{content}</div>;
}
