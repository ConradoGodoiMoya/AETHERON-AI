import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        void: "#08090C",
        panel: "#0F1117",
        rim: "#1E1B4B",
        aether: {
          50: "#F5F3FF",
          200: "#DDD6FE",
          300: "#C4B5FD",
          400: "#A78BFA",
          500: "#8B5CF6",
          600: "#7C3AED",
          700: "#6D28D9",
          900: "#2E1065",
        },
        signal: {
          ok: "#34D399",
          warn: "#FBBF24",
          err: "#F87171",
          info: "#38BDF8",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "SFMono-Regular", "monospace"],
        brand: ["var(--font-brand)", "var(--font-inter)", "ui-sans-serif", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(139,92,246,0.18), 0 0 24px -6px rgba(139,92,246,0.35)",
        "glow-strong": "0 0 0 1px rgba(139,92,246,0.45), 0 0 40px -4px rgba(139,92,246,0.55)",
      },
      keyframes: {
        scan: {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(100%)" },
        },
      },
      animation: {
        scan: "scan 6s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
