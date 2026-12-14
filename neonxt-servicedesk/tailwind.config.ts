import type { Config } from "tailwindcss";

/**
 * Neonxt design tokens – BCare identity (source: bcare.com.sa logo + stylesheet).
 * - `brand`: BCare blue. brand-700 = #146394 (logo blue) is the primary action / active colour.
 * - `slate`: cool neutrals ending in BCare's dark ink #202838.
 * - `accent`: BCare orange #FAA62E (the logo swoosh) – used sparingly for emphasis, never for body text.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef5fa", 100: "#d8e9f3", 200: "#b2d3e7", 300: "#7fb5d6", 400: "#4b94c0",
          500: "#2779a9", 600: "#1a6d9f", 700: "#146394", 800: "#10507a", 900: "#0c3d5d",
        },
        slate: {
          50: "#f7f8fa", 100: "#f0f2f5", 200: "#e3e6eb", 300: "#cfd4dc", 400: "#9aa2ae",
          500: "#6b7380", 600: "#4f5663", 700: "#3a414d", 800: "#2a3140", 900: "#202838",
        },
        accent: { 50: "#fff6e9", 100: "#ffe9c8", 400: "#fbb955", 500: "#faa62e", 600: "#e08d12", 700: "#b46f0b" },
      },
      fontFamily: { sans: ["var(--font-sans)", "Segoe UI", "Tahoma", "system-ui", "sans-serif"] },
      fontSize: { "2xs": ["11px", "16px"] },
      borderRadius: { md: "6px", lg: "8px" },
      boxShadow: {
        pop: "0 1px 2px rgba(22,25,29,.06), 0 8px 24px -8px rgba(22,25,29,.18)",
      },
    },
  },
  plugins: [],
};
export default config;
