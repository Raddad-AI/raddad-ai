import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "#eef5fb", 100: "#d6e7f4", 500: "#1f6aa5", 600: "#185a8d", 700: "#124872", 900: "#0b2c47" },
        accent: { 400: "#fbb040", 500: "#f59e0b" },
      },
      fontFamily: { sans: ["Tahoma", "Segoe UI", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
};
export default config;
