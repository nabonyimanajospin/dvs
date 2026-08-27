let fontSans = {
  className: "font-sans-fallback",
  variable: "--font-sans",
};

let fontDisplay = {
  className: "font-display-fallback",
  variable: "--font-display",
};

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Source_Sans_3, Source_Serif_4 } = require("next/font/google");
  fontSans = Source_Sans_3({
    subsets: ["latin"],
    variable: "--font-sans",
    display: "swap",
  });
  fontDisplay = Source_Serif_4({
    subsets: ["latin"],
    variable: "--font-display",
    display: "swap",
  });
} catch {
  // Fallback when offline or behind restrictive proxy during build
}

export { fontSans, fontDisplay };
