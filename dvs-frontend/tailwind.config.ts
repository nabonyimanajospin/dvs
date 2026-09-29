import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Source Sans 3"', "Segoe UI", "sans-serif"],
        display: ['"Source Serif 4"', "Georgia", "serif"],
      },
      colors: {
        brand: {
          50:  "#eef8ff",
          100: "#d9eeff",
          200: "#bce4ff",
          300: "#8fd3fe",
          400: "#3ab8fd",
          500: "#0b6db7",
          600: "#0a5fa3",
          700: "#084b7e",
          800: "#075270",
          900: "#082f4d",
        },
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to:   { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in-right": {
          from: { opacity: "0", transform: "translateX(16px)" },
          to:   { opacity: "1", transform: "translateX(0)" },
        },
      },
      animation: {
        "fade-in":       "fade-in 0.25s ease-out both",
        "slide-in-right":"slide-in-right 0.25s ease-out both",
      },
    },
  },
  plugins: [],
};

export default config;

