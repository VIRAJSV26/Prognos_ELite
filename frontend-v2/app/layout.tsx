import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prognos — Thermal Runway",
  description: "Causal predictive maintenance mission control",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen bg-bg text-ink font-sans antialiased">
        <header className="sticky top-0 z-40 h-12 border-b border-hairline bg-bg px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <a href="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink whitespace-nowrap">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-cool" aria-hidden="true" />
              PROGNOS
            </a>
            <span className="hidden sm:inline-block border border-hairline bg-surface px-2 py-0.5 font-mono text-[11px] text-muted rounded-[2px]">
              Synthetic simulator fixture
            </span>
          </div>
          <nav aria-label="Primary navigation" className="flex items-center gap-5 text-xs font-medium text-muted">
            <a href="/" className="hover:text-ink">Orrery</a>
            <a href="/triage" className="hover:text-ink">Triage</a>
            <a href="/benchmark" className="hover:text-ink">Benchmark</a>
            <a href="/assumptions" className="hover:text-ink">Assumptions</a>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
