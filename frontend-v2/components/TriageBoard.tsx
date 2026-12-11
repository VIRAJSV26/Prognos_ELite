"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildVerdict,
  formatInr,
  formatShaftCage,
  getJson,
  statusColor,
  thermalColor,
  waitingCostAtRisk,
  type Machine,
} from "@/lib/api";
import { ExplainDrawer } from "./ExplainDrawer";
import { Term } from "./Term";

const LAST_CURSOR = 69;

function WideStripRunway({ machine, asof }: { machine: Machine; asof: number }) {
  const st = machine.state;
  const now = st.asof_hours ?? asof;
  const lo = st.rul_lower_hours;
  const hi = st.rul_upper_hours;
  const svc = st.recommended_service_at_hours;
  const span = Math.max(LAST_CURSOR, now + (hi ?? 0) + 6, (svc ?? 0) + 6);
  const xOf = (h: number) => 8 + (Math.max(0, Math.min(span, h)) / span) * 484;
  const color = thermalColor(st.health_index);
  const ticks = [0, 20, 40, 60, 69];

  return (
    <svg viewBox="0 0 500 38" className="h-9 w-full" aria-hidden="true">
      <rect x="8" y="8" width="484" height="14" fill="#0A0C0F" stroke="#222A33" strokeWidth="1" />
      {lo !== null && hi !== null && (
        <rect
          x={xOf(now + lo)}
          y="9"
          width={Math.max(4, xOf(now + hi) - xOf(now + lo))}
          height="12"
          fill={color}
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="0.9"
          strokeDasharray="2 2"
        />
      )}
      {svc !== null && (
        <polygon
          points={`${xOf(svc)},5 ${xOf(svc) + 4.5},15 ${xOf(svc)},25 ${xOf(svc) - 4.5},15`}
          fill="#E8ECF1"
          stroke="#0A0C0F"
          strokeWidth="1"
        />
      )}
      {/* NOW cursor line */}
      <line x1={xOf(now)} y1="4" x2={xOf(now)} y2="26" stroke="#2DD4BF" strokeWidth="1.5" />
      {ticks.map(t => (
        <g key={t}>
          <line x1={xOf(t)} y1="22" x2={xOf(t)} y2="26" stroke="#222A33" strokeWidth="1" />
          <text
            x={xOf(t)}
            y="35"
            textAnchor="middle"
            fill="#8793A1"
            fontSize="8.5"
            fontFamily="var(--font-geist-mono)"
          >
            h{t}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function TriageBoard({ initialMachines }: { initialMachines: Machine[] }) {
  const [frames, setFrames] = useState<Record<string, Machine[]> | null>(null);
  const [asof, setAsof] = useState<number>(initialMachines[0]?.fleet_asof ?? 48);
  const [playing, setPlaying] = useState(false);
  const [filter, setFilter] = useState<"All" | "Act now" | "Watch" | "Healthy">("All");

  useEffect(() => {
    let active = true;
    getJson<Record<string, Machine[]>>("/api/fleet_timeline")
      .then(data => {
        if (active) setFrames(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Auto-advance 1 hour per 250 ms when playing, pausing cleanly at h69
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setAsof(prev => {
        if (prev >= LAST_CURSOR) {
          setPlaying(false);
          return LAST_CURSOR;
        }
        return prev + 1;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [playing]);

  const machines = frames?.[String(asof)] ?? initialMachines;

  const { ranked, actCount, watchCount, healthyCount, urgentWithin6h, actNowWaitRisk } = useMemo(() => {
    const rankOrder: Record<string, number> = { Critical: 0, Alert: 1, Watch: 2, Healthy: 3 };
    const sorted = [...machines].sort((a, b) => {
      const d = (rankOrder[a.state.status] ?? 9) - (rankOrder[b.state.status] ?? 9);
      if (d !== 0) return d;
      return (a.state.rul_lower_hours ?? Infinity) - (b.state.rul_lower_hours ?? Infinity);
    });
    const act = sorted.filter(m => m.state.status === "Critical" || m.state.status === "Alert");
    const w = sorted.filter(m => m.state.status === "Watch");
    const h = sorted.filter(m => m.state.status === "Healthy");
    const within6 = act.filter(m => (m.state.service_in_hours ?? Infinity) <= 6).length;
    const risk6h = act.reduce((sum, m) => sum + waitingCostAtRisk(m.state), 0);
    return {
      ranked: sorted,
      actCount: act.length,
      watchCount: w.length,
      healthyCount: h.length,
      urgentWithin6h: within6,
      actNowWaitRisk: risk6h,
    };
  }, [machines]);

  const visible = useMemo(() => {
    if (filter === "Act now") return ranked.filter(m => m.state.status === "Critical" || m.state.status === "Alert");
    if (filter === "Watch") return ranked.filter(m => m.state.status === "Watch");
    if (filter === "Healthy") return ranked.filter(m => m.state.status === "Healthy");
    return ranked;
  }, [ranked, filter]);

  const headline =
    asof < 20
      ? `Collecting healthy baseline across ${machines.length} pumps`
      : `${urgentWithin6h} of ${machines.length} pumps need action within 6 hours`;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-48px)] max-w-[1440px] flex-col justify-between px-4 py-5 md:px-6">
      <div>
        {/* Provenance & Benchmark Link */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted">
          <span>Fleet Triage · <Term k="HI">Thermal Ramp</Term></span>
          <span className="border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-cool rounded-[2px]">
            Synthetic simulator fixture
          </span>
          <a href="/benchmark" className="text-cool underline underline-offset-4">
            Real FEMTO and IMS results
          </a>
        </div>

        {/* Clean 2-line balanced headline (~48px) */}
        <h1
          className="mt-2 max-w-3xl text-[38px] md:text-[48px] font-semibold leading-[1.08] tracking-tight text-ink"
          style={{ textWrap: "balance" }}
        >
          {headline}
        </h1>

        {/* Single aligned control row: chips + 6h risk + replay controls */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-hairline py-2.5">
          <div className="flex items-center gap-1.5 font-mono text-xs" role="group" aria-label="Filter by status">
            {[
              { key: "Act now" as const, count: actCount, dot: "#FF5A36" },
              { key: "Watch" as const, count: watchCount, dot: "#F5B83D" },
              { key: "Healthy" as const, count: healthyCount, dot: "#2DD4BF" },
            ].map(chip => {
              const active = filter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(prev => (prev === chip.key ? "All" : chip.key))}
                  className={`inline-flex items-center gap-1.5 border px-2 py-1 rounded-[2px] ${
                    active ? "border-cool bg-cool/15 text-ink" : "border-hairline bg-surface text-muted hover:text-ink"
                  }`}
                >
                  <span className="inline-block h-1.5 w-1.5 rounded-[2px]" style={{ backgroundColor: chip.dot }} />
                  <span>{chip.key} {chip.count}</span>
                </button>
              );
            })}
          </div>

          <span className="font-mono text-xs text-muted">
            cost at risk if act-now machines wait 6 h:{" "}
            <strong className="text-ink">{formatInr(actNowWaitRisk)}</strong>{" "}
            <span>(illustrative costs)</span>
          </span>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (!playing && asof >= LAST_CURSOR) setAsof(0);
                setPlaying(v => !v);
              }}
              className={`border px-2.5 py-1 font-mono text-xs rounded-[2px] ${
                playing ? "border-cool bg-cool/15 text-cool" : "border-hairline bg-surface text-ink hover:border-cool"
              }`}
            >
              {playing ? "Pause" : "Play"}
            </button>
            <label className="flex items-center gap-2 font-mono text-xs text-muted">
              <span>h{asof} · 70 snapshots, h0 to h69 (1 h each)</span>
              <input
                aria-label="Shared fleet clock"
                type="range"
                min="0"
                max={LAST_CURSOR}
                value={asof}
                onChange={e => {
                  setPlaying(false);
                  setAsof(Number(e.target.value));
                }}
                className="w-28"
              />
            </label>
            <ExplainDrawer mode="triage" />
          </div>
        </div>
      </div>

      {/* Ranked List of 6 Machine Strips (Most Urgent First, filling height cleanly) */}
      <section aria-label="Ranked machine strips" className="mt-4 flex flex-1 flex-col justify-between gap-2.5">
        {visible.map(m => {
          const st = m.state;
          const v = buildVerdict(st, m.name);
          const col = statusColor(st.status);
          const shaft = formatShaftCage(st);
          const hiVal = st.health_index;
          const pastFailure = hiVal !== null && hiVal > 1.0;

          return (
            <a
              key={m.id}
              href={`/machines/${m.id}?asof=${asof}`}
              className="grid grid-cols-1 items-center gap-3 border border-hairline bg-surface px-4 py-3 hover:border-cool focus-visible:border-cool rounded-[2px] lg:grid-cols-[240px_minmax(0,1fr)_170px_165px]"
            >
              {/* Status, Name, RPM */}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: col }} />
                  <span className="font-mono text-[11px] uppercase tracking-wider" style={{ color: col }}>
                    {st.status}
                  </span>
                  <span className="truncate font-semibold text-sm text-ink">{m.name}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="border border-hairline bg-bg px-1.5 py-0.5 font-mono text-[10px] text-muted rounded-[2px]">
                    {shaft.rpmLabel}
                  </span>
                </div>
              </div>

              {/* Wide Runway + One-line Verdict */}
              <div className="min-w-0">
                <p className="truncate text-xs text-ink">{v.summaryLine}</p>
                <div className="mt-1">
                  <WideStripRunway machine={m} asof={asof} />
                </div>
              </div>

              {/* Health Index */}
              <div className="font-mono text-xs">
                <span className="block text-[10px] uppercase text-muted"><Term k="HI">Health Index</Term></span>
                <span
                  className="text-sm font-semibold"
                  style={{ color: pastFailure ? "#FF5A36" : thermalColor(hiVal) }}
                >
                  HI {hiVal !== null ? hiVal.toFixed(2) : "—"}
                </span>
                {pastFailure && (
                  <span className="ml-1.5 font-mono text-[10px] uppercase text-ember">past failure level</span>
                )}
              </div>

              {/* Marginal 1 h Delay Cost */}
              <div className="font-mono text-xs lg:text-right">
                <span className="block text-[10px] uppercase text-muted">1 h delay cost</span>
                <span className="text-sm font-semibold text-ink">
                  {v.marginal1h !== null ? `${formatInr(v.marginal1h)} / h` : "–"}
                </span>
                <span className="block text-[9px] text-muted">
                  {v.marginal1h !== null ? "illustrative costs" : "Healthy baseline"}
                </span>
              </div>
            </a>
          );
        })}
      </section>
    </main>
  );
}
