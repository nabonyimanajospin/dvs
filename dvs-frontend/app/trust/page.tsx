import type { Metadata } from "next";
import TrustContent from "@/components/trust/TrustContent";

export const metadata: Metadata = {
  title: "Trust & Security — DDVS",
  description:
    "How DDVS protects credentials: approved issuers, QR-stamped PDFs, Ed25519 signatures, public verification, and audit controls.",
};

// The page title above is set on the server; the content is a client component so it follows the chosen language.
export default function TrustPage() {
  return <TrustContent />;
}
