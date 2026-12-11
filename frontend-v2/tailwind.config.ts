import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0A0C0F",
        surface: "#10141A",
        hairline: "#222A33",
        ink: "#E8ECF1",
        muted: "#8793A1",
        cool: "#2DD4BF",
        amber: "#F5B83D",
        ember: "#FF5A36",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "monospace"],
      },
      borderRadius: {
        DEFAULT: "2px",
        sm: "2px",
      },
    },
  },
  plugins: [],
};

export default config;
