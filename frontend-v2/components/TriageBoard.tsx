"use client";

import { useEffect, useMemo, useState } from "react";
import { buildVerdict, formatInr, getJson, statusColor, thermalColor, waitingCostAtRisk, type Machine } from "@/lib/api";
import { ExplainDrawer } from "./ExplainDrawer";
import { Term } from "./Term";

function MiniRunway({ machine }: { machine: Machine }) {
  const st = machine.state;
  const now = st.asof_hours ?? st.cursor;
  const lo = st.rul_lower_hours ?? 0;
  const hi = st.rul_upper_hours ?? 0;
  const svc = st.recommended_service_at_hours !== null ? Math.max(0, st.recommended_service_at_hours - now) : null;
  const span = Math.max(30, hi + 6);
  const x = (h: number) => Math.max(0, Math.min(100, (h / span) * 100));
  const color = thermalColor(st.health_index);

  return (
    <svg viewBox="0 0 100 14" className="h-3.5 w-full" aria-hidden="true">
      <rect x="0" y="5" width="100" height="4" fill="#0A0C0F" stroke="#222A33" strokeWidth="0.6" />
      {st.rul_lower_hours !== null && (
        <rect
          x={x(lo)}
          y="4"
          width={Math.max(3, x(hi) - x(lo))}
          height="6"
          fill={color}
          fillOpacity="0.35"
          stroke={color}
          strokeWidth="0.7"
        />
      )}
      {svc !== null && (
        <polygon points={`${x(svc)},2 ${x(svc) + 3},7 ${x(svc)},12 ${x(svc) - 3},7`} fill="#E8ECF1" />
      )}
    </svg>
  );
}

export function TriageBoard({ initialMachines }: { initialMachines: Machine[] }) {
  const [frames, setFrames] = useState<Record<string, Machine[]> | null>(null);
  const [asof, setAsof] = useState<number>(initialMachines[0]?.fleet_asof ?? 48);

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

  const machines = frames?.[String(asof)] ?? initialMachines;

  const { actNow, watch, healthy, urgentSixHours, actNowWaitRisk } = useMemo(() => {
    const sorted = [...machines].sort(
      (a, b) => (a.state.rul_lower_hours ?? Infinity) - (b.state.rul_lower_hours ?? Infinity),
    );
    const act = sorted.filter(m => m.state.status === "Critical" || m.state.status === "Alert");
    const w = sorted.filter(m => m.state.status === "Watch");
    const h = sorted.filter(m => m.state.status === "Healthy");
    const within6 = act.filter(m => (m.state.service_in_hours ?? Infinity) <= 6).length;
    const risk6h = act.reduce((sum, m) => sum + waitingCostAtRisk(m.state), 0);
    return { actNow: act, watch: w, healthy: h, urgentSixHours: within6, actNowWaitRisk: risk6h };
  }, [machines]);

  const headline =
    asof < 20
      ? `Collecting healthy baseline across ${machines.length} machines (hour ${asof + 1} of 20).`
      : urgentSixHours > 0
        ? `${urgentSixHours} machine${urgentSixHours === 1 ? "" : "s"} need action in the next 6 hours.`
        : `${actNow.length} machines need action, ${watch.length} under watch, ${healthy.length} healthy.`;

  const renderColumn = (title: string, items: Machine[], accentHex: string) => (
    <section aria-label={title} className="flex flex-col border border-hairline bg-surface rounded-[2px]">
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-[2px]" style={{ backgroundColor: accentHex }} />
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">{title}</h2>
        </div>
        <span className="font-mono text-xs text-muted">{items.length}</span>
      </div>
      <div className="divide-y divide-hairline">
        {items.length === 0 ? (
          <p className="px-4 py-6 font-mono text-xs text-muted">No machines in this band at hour {asof}.</p>
        ) : (
          items.map(m => {
            const v = buildVerdict(m.state, m.name);
            const col = statusColor(m.state.status);
            return (
              <a
                key={m.id}
                href={`/machines/${m.id}?asof=${asof}`}
                className="block px-4 py-3.5 hover:bg-bg/70 focus-visible:bg-bg/70"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-sm text-ink truncate">{m.name}</span>
                    <span
                      className="font-mono text-[10px] uppercase tracking-wider"
                      style={{ color: col }}
                    >
                      {m.state.status}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-ink whitespace-nowrap">
                    {v.costPerHour > 0 ? `${formatInr(v.costPerHour)}/h` : "—"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted leading-snug">{v.summaryLine}</p>
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="flex-1">
                    <MiniRunway machine={m} />
                  </div>
                  <span className="font-mono text-[11px] text-muted whitespace-nowrap">
                    HI {m.state.health_index?.toFixed(2) ?? "—"}
                  </span>
                </div>
              </a>
            );
          })
        )}
      </div>
    </section>
  );

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-6">
      {/* Top Verdict Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div className="max-w-4xl">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted">
            <span>Fleet Triage · Hour {asof} · <Term k="HI">Thermal Ramp</Term></span>
            <span className="border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-cool rounded-[2px]">
              Synthetic simulator fixture
            </span>
            <a href="/benchmark" className="text-cool underline underline-offset-4">
              Real FEMTO and IMS results
            </a>
          </div>
          <h1 className="mt-2 text-[44px] md:text-[52px] font-semibold leading-[1.06] tracking-tight text-ink">
            {headline}
          </h1>
          <p className="mt-2 font-mono text-xs text-muted">
            Cost at risk if all act-now machines wait 6 h:{" "}
            <strong className="text-ink">{formatInr(actNowWaitRisk)}</strong>{" "}
            <span>(illustrative costs)</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2.5 border border-hairline bg-surface px-3 py-1.5 font-mono text-xs text-muted rounded-[2px]">
            <span>Clock h{asof}</span>
            <input
              aria-label="Shared fleet clock"
              type="range"
              min="0"
              max="69"
              value={asof}
              onChange={e => setAsof(Number(e.target.value))}
              className="w-28"
            />
          </label>
          <ExplainDrawer mode="triage" />
        </div>
      </div>

      {/* Three Triage Columns: Act now / Watch / Healthy */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {renderColumn("Act now", actNow, "#FF5A36")}
        {renderColumn("Watch", watch, "#F5B83D")}
        {renderColumn("Healthy", healthy, "#2DD4BF")}
      </div>
    </main>
  );
}
