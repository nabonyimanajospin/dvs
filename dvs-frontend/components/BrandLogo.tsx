"use client";

import Link from "next/link";
import { useState } from "react";

type BrandLogoProps = {
  href?: string;
  showWordmark?: boolean;
  /** onLight = white/light header; onDark = footer / dark panels */
  variant?: "onLight" | "onDark";
  size?: "sm" | "md" | "lg" | "xl";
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
      {showWordmark && (
        <span className={`${dims.text} font-display font-semibold tracking-tight ${wordmarkClass}`}>
          DDVS
        </span>
      )}
    </>
  );

  const wrapClass = `flex min-w-0 shrink-0 items-center gap-2 ${className}`;

  if (href) {
    return (
      <Link href={href} className={wrapClass} aria-label="DDVS home">
        {content}
      </Link>
    );
  }

  return <div className={wrapClass}>{content}</div>;
}
