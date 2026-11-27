import type { Metadata } from "next";
import "./styles.css";
export const metadata: Metadata = { title: "Prognos", description: "Predictive maintenance replay analytics" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><header><a className="brand" href="/">Prognos</a><span className="badge">Replay · SYNTHETIC demo data</span><nav><a href="/benchmark">Benchmark</a><a href="/assumptions">Assumptions</a></nav></header><main>{children}</main></body></html>;
}
