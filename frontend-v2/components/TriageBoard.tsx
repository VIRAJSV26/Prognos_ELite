"use client";

import { useEffect, useMemo, useState } from "react";
import { buildVerdict, formatInr, getJson, statusColor, thermalColor, type Machine } from "@/lib/api";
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
  const [simOpen, setSimOpen] = useState(false);
  const [bays, setBays] = useState(1);
  const [leadHours, setLeadHours] = useState(1.5);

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

  const { actNow, watch, healthy, urgentSixHours } = useMemo(() => {
    const sorted = [...machines].sort(
      (a, b) => (a.state.rul_lower_hours ?? Infinity) - (b.state.rul_lower_hours ?? Infinity),
    );
    const act = sorted.filter(m => m.state.status === "Critical" || m.state.status === "Alert");
    const w = sorted.filter(m => m.state.status === "Watch");
    const h = sorted.filter(m => m.state.status === "Healthy");
    const within6 = act.filter(m => (m.state.service_in_hours ?? Infinity) <= 6).length;
    return { actNow: act, watch: w, healthy: h, urgentSixHours: within6 };
  }, [machines]);

  // Greedy earliest-deadline dispatch simulation across Act now + Watch pumps
  const dispatchPlan = useMemo(() => {
    const queue = [...actNow, ...watch];
    const bayFreeAt = Array.from({ length: bays }, () => 0);
    const assignments: Record<string, { bay: number; start: number; cleared: boolean }> = {};
    let preventedSavings = 0;

    for (const m of queue) {
      let bestBay = 0;
      for (let b = 1; b < bays; b++) {
        if (bayFreeAt[b] < bayFreeAt[bestBay]) bestBay = b;
      }
      const start = Math.max(leadHours, bayFreeAt[bestBay]);
      const deadline = m.state.rul_lower_hours ?? Infinity;
      const cleared = start <= deadline;
      bayFreeAt[bestBay] = start + 2.0; // 2h planned swap
      assignments[m.id] = { bay: bestBay + 1, start, cleared };
      if (cleared) {
        preventedSavings += Math.max(
          0,
          m.state.money_saved_vs_waiting ?? ((m.state.cost_of_waiting_3_days ?? 0) - (m.state.expected_cost ?? 0)),
        );
      }
    }
    const clearedCount = Object.values(assignments).filter(a => a.cleared).length;
    return { assignments, clearedCount, totalQueue: queue.length, preventedSavings };
  }, [actNow, watch, bays, leadHours]);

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
                    {simOpen && dispatchPlan.assignments[m.id] && (
                      <span
                        className={`border px-1.5 py-0.5 font-mono text-[9px] uppercase rounded-[2px] ${
                          dispatchPlan.assignments[m.id].cleared
                            ? "border-cool/40 text-cool"
                            : "border-ember/50 text-ember"
                        }`}
                      >
                        {dispatchPlan.assignments[m.id].cleared
                          ? `BAY ${dispatchPlan.assignments[m.id].bay} · +${dispatchPlan.assignments[m.id].start.toFixed(1)}h`
                          : "LEAD BREACH"}
                      </span>
                    )}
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
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
            Fleet Triage · Shared Replay Clock Hour {asof} · <Term k="HI">Thermal Ramp</Term>
          </p>
          <h1 className="mt-2 text-[44px] md:text-[52px] font-semibold leading-[1.06] tracking-tight text-ink">
            {headline}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-pressed={simOpen}
            onClick={() => setSimOpen(v => !v)}
            className={`border px-2.5 py-1 text-xs font-medium rounded-[2px] ${
              simOpen ? "border-cool bg-cool/15 text-cool" : "border-hairline bg-surface text-ink hover:border-cool"
            }`}
          >
            Dispatch Sim
          </button>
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

      {simOpen && (
        <section
          aria-label="Maintenance dispatch simulator"
          className="mt-4 flex flex-wrap items-center justify-between gap-4 border border-hairline bg-surface px-4 py-3 text-xs rounded-[2px]"
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5 font-mono">
              <span className="text-muted">Crew bays:</span>
              {[1, 2, 3].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBays(n)}
                  className={`border px-2 py-0.5 rounded-[2px] ${
                    bays === n ? "border-cool bg-cool/15 text-cool" : "border-hairline text-muted hover:text-ink"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 font-mono text-muted">
              <span>Parts lead {leadHours.toFixed(1)}h</span>
              <input
                aria-label="Parts lead time"
                type="range"
                min="0"
                max="8"
                step="0.5"
                value={leadHours}
                onChange={e => setLeadHours(Number(e.target.value))}
                className="w-24"
              />
            </label>
          </div>
          <div className="font-mono">
            <span className="text-ink">
              {dispatchPlan.clearedCount} / {dispatchPlan.totalQueue} queued cleared before RUL lower bound
            </span>
            <span className="ml-3 text-cool">
              Saved: {formatInr(dispatchPlan.preventedSavings)}
            </span>
          </div>
        </section>
      )}

      {/* Three Triage Columns: Act now / Watch / Healthy */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {renderColumn("Act now", actNow, "#FF5A36")}
        {renderColumn("Watch", watch, "#F5B83D")}
        {renderColumn("Healthy", healthy, "#2DD4BF")}
      </div>
    </main>
  );
}
