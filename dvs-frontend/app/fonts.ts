import { Source_Sans_3, Source_Serif_4 } from "next/font/google";

/** Self-hosted via next/font — avoids blocking Google Fonts @import on mobile. */
export const fontSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const fontDisplay = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});
