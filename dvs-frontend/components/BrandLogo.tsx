"use client";

import Link from "next/link";
import { useState } from "react";

type BrandLogoProps = {
  href?: string;
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const SIZE = {
  sm: { mark: "h-7 w-7", text: "text-lg" },
  md: { mark: "h-8 w-8", text: "text-xl" },
  lg: { mark: "h-10 w-10", text: "text-2xl" },
};

/** Platform DDVS mark — drop PNG/SVG at public/brand/ddvs-logo.png to override. */
const CUSTOM_LOGO = "/brand/ddvs-logo.png";

export default function BrandLogo({
  href = "/",
  showWordmark = true,
  size = "md",
  className = "",
}: BrandLogoProps) {
  const [useFallback, setUseFallback] = useState(false);
  const dims = SIZE[size];

  const content = (
    <>
      {!useFallback ? (
        <img
          src={CUSTOM_LOGO}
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
        <span className={`${dims.text} font-display font-semibold tracking-tight text-brand-900`}>
          DDVS
        </span>
      )}
    </>
  );

  const wrapClass = `flex items-center gap-2 ${className}`;

  if (href) {
    return (
      <Link href={href} className={wrapClass}>
        {content}
      </Link>
    );
  }

  return <div className={wrapClass}>{content}</div>;
}
