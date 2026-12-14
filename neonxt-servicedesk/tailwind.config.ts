import type { Config } from "tailwindcss";

/**
 * Neonxt design tokens.
 * - `brand`: one deep petrol ink used for primary actions, focus and active navigation.
 * - `slate`: re-tuned neutral scale (cool, low-saturation) – every surface, border and text colour.
 * - `accent`: reserved for rare emphasis (warnings), never decoration.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f1f6f8", 100: "#e0ebf0", 200: "#c2d6e0", 300: "#93b5c6", 400: "#5f8ea6",
          500: "#3c6f89", 600: "#2b5a72", 700: "#22495d", 800: "#1b3a4a", 900: "#132a36",
        },
        slate: {
          50: "#f7f8f9", 100: "#f0f2f4", 200: "#e3e6ea", 300: "#cfd4da", 400: "#9aa2ab",
          500: "#6b737d", 600: "#4f5660", 700: "#3a4048", 800: "#252a30", 900: "#16191d",
        },
        accent: { 400: "#e2a23b", 500: "#c98a24" },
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
