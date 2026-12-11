"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { AcousticStethoscope } from "@/components/AcousticStethoscope";
import { EngineerDrawer, type MaintenanceEvent } from "@/components/EngineerDrawer";
import { ExplainDrawer } from "@/components/ExplainDrawer";
import { FaultLabDrawer, type FaultSandbox } from "@/components/FaultLabDrawer";
import { FirstVisitTour } from "@/components/FirstVisitTour";
import { NumberTween } from "@/components/NumberTween";
import { ProvenanceDrawer } from "@/components/ProvenanceDrawer";
import { ShiftHandoffModal } from "@/components/ShiftHandoffModal";
import { Term } from "@/components/Term";
import { ThermalRunway } from "@/components/ThermalRunway";
import {
  apiBase,
  buildVerdict,
  formatInr,
  getJson,
  statusColor,
  type Spectrum,
  type State,
} from "@/lib/api";

const BearingTwin3D = dynamic(
  () => import("@/components/BearingTwin3D").then(m => m.BearingTwin3D),
  { ssr: false },
);

const LAST_CURSOR = 69;
const SPEEDS = [1, 5, 15];
const DEFAULT_COSTS = {
  planned: 15000,
  failure: 120000,
  downtime_per_hour: 40000,
  planned_hours: 2,
  unplanned_hours: 12,
};

export default function MachinePage({ params }: { params: { id: string } }) {
  const [cursor, setCursor] = useState(48);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [engineerOpen, setEngineerOpen] = useState(false);
  const [faultLabOpen, setFaultLabOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [sandbox, setSandbox] = useState<FaultSandbox>({ enabled: false, race: "bpfo", severityHi: 0.75, rmsMult: 2.2 });
  const [compareId, setCompareId] = useState<string>("");
  const [compareTimeline, setCompareTimeline] = useState<State[]>([]);
  const [maintenanceCursor, setMaintenanceCursor] = useState<number | null>(null);
  const [maintenanceLog, setMaintenanceLog] = useState<MaintenanceEvent[]>([]);
  const [rulMethod, setRulMethod] = useState<"exponential" | "foundation">("exponential");
  const [costs, setCosts] = useState<Record<string, number>>(DEFAULT_COSTS);
  const [timeline, setTimeline] = useState<State[]>([]);
  const [spectra, setSpectra] = useState<Spectrum[] | null>(null);
  const [waveforms, setWaveforms] = useState<number[][] | null>(null);
  const [error, setError] = useState("");
  const accRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search).get("asof");
    if (q !== null) {
      const n = Number(q);
      if (Number.isFinite(n) && n >= 0 && n <= LAST_CURSOR) setCursor(Math.round(n));
    }
  }, []);

  useEffect(() => {
    let active = true;
    getJson<State[]>(`/machines/${params.id}/timeline`)
      .then(data => {
        if (active) {
          setTimeline(data);
          setError("");
        }
      })
      .catch(err => {
        if (active) setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [params.id]);

  // Batch-load waveform & spectrum only when Engineer drawer opens
  useEffect(() => {
    if (!engineerOpen) return;
    let active = true;
    if (!spectra) {
      getJson<Spectrum[]>(`/api/machines/${params.id}/spectra`)
        .then(d => active && setSpectra(d))
        .catch(() => {});
    }
    if (!waveforms) {
      getJson<number[][]>(`/api/machines/${params.id}/waveforms`)
        .then(d => active && setWaveforms(d))
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [engineerOpen, params.id, spectra, waveforms]);

  useEffect(() => {
    if (!compareId) {
      setCompareTimeline([]);
      return;
    }
    let active = true;
    getJson<State[]>(`/machines/${compareId}/timeline`)
      .then(d => active && setCompareTimeline(d))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [compareId]);

  async function recompute(nextCosts = costs, nextMethod = rulMethod, nextMaint: number | null = maintenanceCursor) {
    try {
      const q = new URLSearchParams({ rul_method: nextMethod });
      if (nextMaint !== null) q.set("maintenance_cursor", String(nextMaint));
      const res = await fetch(
        `${apiBase}/api/machines/${params.id}/timeline_decision?${q.toString()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(nextCosts),
        },
      );
      if (!res.ok) throw new Error(await res.text());
      setTimeline((await res.json()) as State[]);
    } catch (err) {
      setError(String(err));
    }
  }

  // Smooth RAF playback
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      accRef.current += dt * (speed === 1 ? 2.5 : speed === 5 ? 6 : 14);
      if (accRef.current >= 1) {
        const step = Math.floor(accRef.current);
        accRef.current -= step;
        setCursor(prev => {
          const next = prev + step;
          if (next >= LAST_CURSOR) {
            setPlaying(false);
            return LAST_CURSOR;
          }
          return next;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  // Keyboard shortcuts: Space play/pause, Left/Right step, [ / ] speed
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying(v => {
          if (!v && cursor >= LAST_CURSOR) setCursor(0);
          return !v;
        });
      } else if (e.key === "ArrowLeft") {
        setCursor(v => Math.max(0, v - 1));
      } else if (e.key === "ArrowRight") {
        setCursor(v => Math.min(LAST_CURSOR, v + 1));
      } else if (e.key === "[") {
        setSpeed(v => SPEEDS[Math.max(0, SPEEDS.indexOf(v) - 1)]);
      } else if (e.key === "]") {
        setSpeed(v => SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(v) + 1)]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cursor]);

  if (error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <section className="border border-ember/60 bg-surface p-6 rounded-[2px]">
          <h1 className="text-xl font-semibold text-ink">Machine unavailable</h1>
          <p className="mt-2 text-sm text-muted">{error}</p>
        </section>
      </main>
    );
  }

  const state = timeline[cursor];
  if (!state) {
    return (
      <main className="flex h-[calc(100vh-48px)] items-center justify-center bg-bg font-mono text-xs text-muted">
        Loading causal replay…
      </main>
    );
  }

  const machineName = state.name ?? params.id;
  const verdict = buildVerdict(state, machineName);
  const stColor = statusColor(state.status);
  const maxMeter = 3000;
  const meterPct = Math.min(100, (verdict.costPerHour / maxMeter) * 100);

  const effectiveHealth = sandbox.enabled ? sandbox.severityHi : state.health_index;
  const effectiveRms = sandbox.enabled ? sandbox.rmsMult : (state.evidence?.rms_multiple_of_baseline ?? 1);
  const effectiveFault = sandbox.enabled ? sandbox.race : state.localisation?.location;
  const compareMachineName = compareTimeline[0]?.name ?? compareId;

  return (
    <main className="flex h-[calc(100vh-48px)] flex-col overflow-hidden bg-bg">
      {/* Viewport Stage: 3D Twin fills the background with no card around it */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <BearingTwin3D
          health={effectiveHealth}
          cursor={cursor}
          playing={playing}
          speed={speed}
          rmsMultiple={effectiveRms}
          faultLocation={effectiveFault}
          presetName={state.preset_name}
          dataSource={sandbox.enabled ? "SANDBOX OVERRIDE" : (state.data_source ?? "SYNTHETIC")}
          rpm={state.rpm}
          rollerCount={state.roller_count}
        />

        {/* Top-left HUD Overlay: Machine Name, Tag & Hero Verdict */}
        <div className="pointer-events-none absolute left-4 top-4 z-10 max-w-2xl">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <a href="/" className="font-mono text-xs text-muted hover:text-ink">
              ← Triage
            </a>
            <span className="text-muted">/</span>
            <span className="font-mono text-xs font-semibold text-ink">{machineName}</span>
            <span className="border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-cool rounded-[2px]">
              {state.data_source ?? "SYNTHETIC"}
            </span>
            <span
              className="border border-hairline bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider rounded-[2px]"
              style={{ color: stColor }}
            >
              {state.status}
            </span>
            <button
              type="button"
              onClick={() => setEngineerOpen(v => !v)}
              aria-expanded={engineerOpen}
              className={`border px-2.5 py-1 text-xs font-medium rounded-[2px] ${
                engineerOpen ? "border-cool bg-cool/15 text-cool" : "border-hairline bg-surface text-ink hover:border-cool"
              }`}
            >
              Engineer
            </button>
            <button
              type="button"
              onClick={() => setFaultLabOpen(v => !v)}
              className={`border px-2.5 py-1 text-xs font-medium rounded-[2px] ${
                sandbox.enabled ? "border-amber bg-amber/15 text-amber" : "border-hairline bg-surface text-ink hover:border-cool"
              }`}
            >
              Fault Lab
            </button>
            <button
              type="button"
              onClick={() => setHandoffOpen(true)}
              className="border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-cool rounded-[2px]"
            >
              Shift Handoff
            </button>
            <select
              aria-label="Compare with another pump"
              value={compareId}
              onChange={e => setCompareId(e.target.value)}
              className="border border-hairline bg-surface px-2 py-1 font-mono text-[11px] text-ink rounded-[2px]"
            >
              <option value="">Compare: Off</option>
              {[
                { id: "synthetic-001", label: "Demo Pump P-103" },
                { id: "synthetic-002", label: "Demo Pump P-104" },
                { id: "synthetic-003", label: "Demo Pump P-105" },
                { id: "synthetic-004", label: "Demo Pump P-106" },
                { id: "synthetic-005", label: "Demo Pump P-107" },
                { id: "synthetic-006", label: "Demo Pump P-108" },
              ]
                .filter(m => m.id !== params.id)
                .map(m => (
                  <option key={m.id} value={m.id}>
                    vs {m.label}
                  </option>
                ))}
            </select>
            <ProvenanceDrawer state={state} machineId={params.id} />
            <ExplainDrawer mode="machine" />
            <FirstVisitTour />
          </div>

          <h1 className="mt-3 text-[34px] md:text-[44px] font-semibold leading-[1.08] tracking-tight text-ink">
            {verdict.sentence}
          </h1>

          <div className="mt-4">
            <AcousticStethoscope
              health={effectiveHealth}
              rmsMultiple={effectiveRms}
              faultLocation={effectiveFault}
              rpm={state.rpm}
            />
          </div>
        </div>

        {/* Narrow Right Rail HUD Overlay */}
        <aside
          aria-label="Key decision metrics"
          className="absolute bottom-4 right-4 top-16 z-10 w-64 overflow-y-auto border border-hairline bg-surface p-4 rounded-[2px] flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="border-b border-hairline pb-3">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Service-by hour</p>
              <div className="mt-1 font-mono text-[56px] leading-none font-semibold tracking-tight" style={{ color: stColor }}>
                {state.recommended_service_at_hours === null ? (
                  <span className="text-2xl text-muted">Baseline</span>
                ) : (
                  <NumberTween value={state.recommended_service_at_hours} decimals={1} />
                )}
              </div>
              {verdict.serviceIn !== null && (
                <p className="mt-1 font-mono text-xs text-muted">
                  in <span className="text-ink">{verdict.serviceIn.toFixed(1)} h</span> · HI{" "}
                  <span className="text-ink">{state.health_index?.toFixed(3) ?? "—"}</span>
                </p>
              )}
            </div>

            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted">
                <Term k="90% Window">90% RUL window</Term>
              </p>
              <p className="mt-1 font-mono text-lg font-medium text-ink">
                {state.rul_lower_hours === null
                  ? "Pending baseline"
                  : `${state.rul_lower_hours.toFixed(1)} – ${state.rul_upper_hours?.toFixed(1)} h`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-hairline pt-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Expected cost</p>
                <p className="mt-1 font-mono text-sm font-medium text-ink">{formatInr(state.expected_cost)}</p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Saved vs wait</p>
                <p className="mt-1 font-mono text-sm font-medium text-cool">
                  {state.recommended_service_at_hours === null ? "—" : formatInr(verdict.saved)}
                </p>
              </div>
            </div>

            <div className="border-t border-hairline pt-3">
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted">Cost of waiting</span>
                <span className="font-mono text-xs font-semibold text-ember">
                  {verdict.costPerHour > 0 ? `${formatInr(verdict.costPerHour)} / h` : "—"}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full border border-hairline bg-bg rounded-[2px]">
                <div
                  className="h-full"
                  style={{ width: `${meterPct}%`, backgroundColor: stColor }}
                />
              </div>
            </div>
          </div>

          <a
            href={`${apiBase}/machines/${params.id}/export?asof=${cursor}`}
            className="border border-hairline bg-bg px-3 py-1.5 text-center font-mono text-[11px] text-ink hover:border-cool rounded-[2px]"
          >
            Export CSV (hour {cursor})
          </a>
        </aside>
      </div>

      {/* Bottom Thermal Runway & Scrubber */}
      <ThermalRunway
        timeline={timeline}
        cursor={cursor}
        onCursorChange={next => {
          setPlaying(false);
          setCursor(next);
        }}
        playing={playing}
        onTogglePlay={() => {
          if (!playing && cursor >= LAST_CURSOR) setCursor(0);
          setPlaying(v => !v);
        }}
        speed={speed}
        onCycleSpeed={dir =>
          setSpeed(v => SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(v) + dir))])
        }
        compareTimeline={compareTimeline}
        compareName={compareMachineName}
      />

      {/* Engineer, Fault Lab & Shift Handoff Drawers */}
      <EngineerDrawer
        open={engineerOpen}
        onClose={() => setEngineerOpen(false)}
        machineId={params.id}
        state={state}
        waveform={waveforms?.[cursor]}
        spectrum={spectra?.[cursor]}
        rulMethod={rulMethod}
        onRulMethodChange={next => {
          setRulMethod(next);
          recompute(costs, next, maintenanceCursor);
        }}
        costs={costs}
        onCostsChange={next => {
          setCosts(next);
          recompute(next, rulMethod, maintenanceCursor);
        }}
        maintenanceCursor={maintenanceCursor}
        maintenanceLog={maintenanceLog}
        onLogMaintenance={() => {
          setMaintenanceCursor(cursor);
          setMaintenanceLog(prev => [
            ...prev,
            { cursor, note: "Overhaul / bearing swap", prevStatus: state.status },
          ]);
          recompute(costs, rulMethod, cursor);
        }}
        onResetMaintenance={() => {
          setMaintenanceCursor(null);
          setMaintenanceLog([]);
          recompute(costs, rulMethod, null);
        }}
      />
      <FaultLabDrawer
        open={faultLabOpen}
        onClose={() => setFaultLabOpen(false)}
        sandbox={sandbox}
        onChange={setSandbox}
      />
      <ShiftHandoffModal
        open={handoffOpen}
        onClose={() => setHandoffOpen(false)}
        state={state}
        machineId={params.id}
        machineName={machineName}
      />
    </main>
  );
}
