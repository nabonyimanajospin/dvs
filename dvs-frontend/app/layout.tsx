import "./globals.css";
import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import NavLinks from "@/components/NavLinks";
import Toast from "@/components/Toast";

export const metadata: Metadata = {
  title: "DVS — Digital Verification System",
  description: "Instantly verify the authenticity of any certificate issued by a trusted institution.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/90 backdrop-blur-sm shadow-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link href="/" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-white text-sm font-bold">D</span>
              <span className="text-xl font-bold text-brand-900">DVS</span>
            </Link>
            <NavLinks />
          </div>
        </header>
        <main className="min-h-screen">{children}</main>
        <Toast />
        <footer className="mt-16 border-t border-slate-200 bg-white py-6 text-center text-sm text-slate-400">
          © {new Date().getFullYear()} Digital Verification System · Rwanda
        </footer>
      </body>
    </html>
  );
}
