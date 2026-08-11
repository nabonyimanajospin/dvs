import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import NavLinks from "@/components/NavLinks";
import Toast from "@/components/Toast";
import BrandLogo from "@/components/BrandLogo";

export const metadata: Metadata = {
  title: "DDVS — Digital Document Verification System",
  description:
    "Official platform for issuing and verifying academic, professional, and institutional credentials in Rwanda.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur-[2px]">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5 sm:px-8">
            <BrandLogo />
            <NavLinks />
          </div>
        </header>
        <main className="min-h-screen">{children}</main>
        <Toast />
      </body>
    </html>
  );
}
