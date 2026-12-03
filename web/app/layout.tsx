import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Prognos — Causal Predictive Maintenance",
  description: "Causal signal processing, conformal RUL intervals, and cost-optimal maintenance replay analytics",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <a className="brand" href="/">
            <span className="brand-mark" aria-hidden="true" />
            Prognos
          </a>
          <span className="badge">Replay · SYNTHETIC demo data</span>
          <nav aria-label="Primary navigation">
            <a href="/">Fleet</a>
            <a href="/benchmark">Benchmark</a>
            <a href="/assumptions">Assumptions</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
