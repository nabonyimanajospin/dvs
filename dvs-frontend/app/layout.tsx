import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import NavLinks from "@/components/NavLinks";
import Toast from "@/components/Toast";
import BrandLogo from "@/components/BrandLogo";
import { fontDisplay, fontSans } from "@/app/fonts";

export const metadata: Metadata = {
  title: "DDVS — Digital Document Verification System",
  description:
    "Official platform for issuing and verifying academic, professional, and institutional credentials in Rwanda.",
  icons: {
    icon: [{ url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/brand/ddvs-logo.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <body className={`${fontSans.className} overflow-x-hidden`}>
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white md:bg-white/95 md:backdrop-blur-[2px]">
          <div className="relative mx-auto max-w-6xl px-4 py-2 sm:px-6 sm:py-3 lg:px-8">
            <div className="flex items-center justify-between gap-3 min-w-0">
              <BrandLogo size="sm" className="shrink-0 md:hidden" />
              <BrandLogo className="hidden shrink-0 md:flex" />
              <NavLinks />
            </div>
          </div>
        </header>
        <main className="min-h-screen overflow-x-hidden">{children}</main>
        <Toast />
      </body>
    </html>
  );
}
