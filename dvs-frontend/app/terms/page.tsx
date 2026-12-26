import type { Metadata } from "next";
import LegalContent from "@/components/legal/LegalContent";

export const metadata: Metadata = {
  title: "Terms of Service — DDVS",
  description: "The rules for using DDVS.",
};

export default function TermsPage() {
  return <LegalContent page="terms" />;
}
