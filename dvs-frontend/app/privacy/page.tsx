import type { Metadata } from "next";
import LegalContent from "@/components/legal/LegalContent";

export const metadata: Metadata = {
  title: "Privacy — DDVS",
  description: "What information DDVS keeps about people, why, who can see it, and how to have it corrected.",
};

export default function PrivacyPage() {
  return <LegalContent page="privacy" />;
}
