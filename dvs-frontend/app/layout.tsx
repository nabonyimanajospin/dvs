import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import NavLinks from "@/components/NavLinks";
import { LanguageProvider } from "@/lib/i18n/LanguageProvider";
import PublicAnnouncements from "@/components/PublicAnnouncements";
import Toast from "@/components/Toast";
import { SessionUserProvider } from "@/lib/session-user";
import BrandLogo from "@/components/BrandLogo";
import MaintenanceBanner from "@/components/MaintenanceBanner";
import { fontDisplay, fontSans } from "@/app/fonts";
import NextTopLoader from "nextjs-toploader";

export const metadata: Metadata = {
  title: {
    default: "DDVS — Digital Document Verification System",
    template: "%s | DDVS",
  },
  description:
    "Official platform for issuing and verifying academic, professional, and institutional credentials in Rwanda. Verify degrees, transcripts, licences and certificates instantly.",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://ddvs.rw"
  ),
  openGraph: {
    type: "website",
    siteName: "DDVS — Digital Document Verification System",
    title: "DDVS — Digital Document Verification System",
    description:
      "Verify academic and professional credentials issued by approved institutions in Rwanda. Instant, cryptographically secure, tamper-evident.",
    images: [
      {
        url: "/brand/og-image.png",
        width: 1200,
        height: 630,
        alt: "DDVS — Digital Document Verification System",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DDVS — Digital Document Verification System",
    description:
      "Verify academic and professional credentials issued by approved institutions in Rwanda.",
    images: ["/brand/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: "/brand/favicon.ico",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

import { headers } from "next/headers";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const headerList = await headers();
  const nonce = headerList.get("x-nonce") || undefined;

  return (
    <html lang="en" className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <head>
        {nonce && (
          <script
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html: `window.__DDVS_NONCE__="${nonce}";`,
            }}
          />
        )}
      </head>
      {/* Browser extensions (for example Grammarly) add attributes to <body> before React loads. They are not part of the
            page, so React is told not to treat them as a mismatch. */}
      <body suppressHydrationWarning className={`${fontSans.className} flex min-h-dvh flex-col overflow-x-clip`}>
        {/* Skip navigation — first focusable element for keyboard/screen-reader users */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[9999] focus:rounded-md focus:bg-brand-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>

        <SessionUserProvider>
          <LanguageProvider>
          <NextTopLoader
            color="#3b82f6"
            initialPosition={0.08}
            crawlSpeed={200}
            height={3}
            crawl={true}
            showSpinner={false}
            easing="ease"
            speed={200}
            shadow="0 0 10px #3b82f6,0 0 5px #3b82f6"
          />

          <header
            role="banner"
            className="sticky top-0 z-50 flex h-[var(--ddvs-header-h)] print:hidden shrink-0 items-center border-b border-slate-200 bg-white md:bg-white/95 md:backdrop-blur-[2px]"
          >
            <div className="relative mx-auto flex h-full w-full max-w-6xl flex-col justify-center px-4 sm:px-6 lg:px-8">
              <div className="flex items-center justify-between gap-3 min-w-0">
                <BrandLogo size="sm" className="shrink-0 md:hidden" />
                <BrandLogo descriptor className="hidden min-w-0 md:flex" />
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                  <NavLinks />
                  <LanguageSwitcher />
                </div>
              </div>
            </div>
          </header>

          <MaintenanceBanner />
          <PublicAnnouncements />

          <main id="main-content" className="min-w-0 flex-1" tabIndex={-1}>
            {children}
          </main>

          <Toast />
          </LanguageProvider>
        </SessionUserProvider>
      </body>
    </html>
  );
}
