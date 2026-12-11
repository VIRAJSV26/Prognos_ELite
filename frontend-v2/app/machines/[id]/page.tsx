"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { AcousticStethoscope } from "@/components/AcousticStethoscope";
import { EngineerDrawer } from "@/components/EngineerDrawer";
import { ExplainDrawer } from "@/components/ExplainDrawer";
import { FirstVisitTour } from "@/components/FirstVisitTour";
import { NumberTween } from "@/components/NumberTween";
import { ProvenanceDrawer } from "@/components/ProvenanceDrawer";
import { Term } from "@/components/Term";
import { ThermalRunway } from "@/components/ThermalRunway";
import {
  apiBase,
  buildVerdict,
  formatInr,
  getJson,
  statusColor,
  WAIT_H,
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
  const [diveIntro, setDiveIntro] = useState(false);
  const [diveVeil, setDiveVeil] = useState(false);
  const [costs, setCosts] = useState<Record<string, number>>(DEFAULT_COSTS);
  const [timeline, setTimeline] = useState<State[]>([]);
  const [spectra, setSpectra] = useState<Spectrum[] | null>(null);
  const [waveforms, setWaveforms] = useState<number[][] | null>(null);
  const [error, setError] = useState("");
  const accRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get("asof");
    if (q !== null) {
      const n = Number(q);
      if (Number.isFinite(n) && n >= 0 && n <= LAST_CURSOR) setCursor(Math.round(n));
    }
    if (sp.get("dive") === "1") {
      setDiveIntro(true);
      setDiveVeil(true);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setDiveVeil(false));
      });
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

  async function recompute(nextCosts = costs) {
    try {
      const res = await fetch(`${apiBase}/api/machines/${params.id}/timeline_decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextCosts),
      });
      if (!res.ok) throw new Error(await res.text());
      setTimeline((await res.json()) as State[]);
    } catch (err) {
      setError(String(err));
    }
  }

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
  const maxMeter = 100_000;
  const meterPct = Math.min(100, ((verdict.marginal1h ?? 0) / maxMeter) * 100);
  const failureMult = costs.failure / 120_000;
  const pastFailure = state.health_index !== null && state.health_index > 1.0;

  return (
    <main className="flex h-[calc(100vh-48px)] flex-col overflow-hidden bg-bg">
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <BearingTwin3D
          state={state}
          health={state.health_index}
          cursor={cursor}
          playing={playing}
          speed={speed}
          rmsMultiple={state.evidence?.rms_multiple_of_baseline ?? 1}
          faultLocation={state.localisation?.location}
          presetName={state.preset_name}
          dataSource={state.data_source ?? "SYNTHETIC"}
          engineerOpen={engineerOpen}
          diveIntro={diveIntro}
        />

        {diveIntro && (
          <div
            className={`pointer-events-none absolute inset-0 z-40 bg-[#0A0C0F] transition-opacity duration-500 ${
              diveVeil ? "opacity-80" : "opacity-0"
            }`}
          />
        )}

        {/* Top-left HUD Overlay */}
        <div className="pointer-events-none absolute left-4 top-4 z-10 max-w-2xl">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <a href="/" className="font-mono text-xs text-muted hover:text-ink">
              ← Orrery
            </a>
            <span className="text-muted">/</span>
            <span className="font-mono text-xs font-semibold text-ink">{machineName}</span>
            <span className="border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-cool rounded-[2px]">
              Synthetic simulator fixture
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
            <ProvenanceDrawer state={state} machineId={params.id} />
            <ExplainDrawer mode="machine" />
            <FirstVisitTour />
          </div>

          <h1 className="mt-3 text-[34px] md:text-[44px] font-semibold leading-[1.08] tracking-tight text-ink">
            {verdict.sentence}
          </h1>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <AcousticStethoscope
              health={state.health_index}
              rmsMultiple={state.evidence?.rms_multiple_of_baseline ?? 1}
              faultLocation={state.localisation?.location}
              rpm={state.rpm}
            />
            <a
              href="/benchmark"
              className="pointer-events-auto border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] text-cool hover:border-cool rounded-[2px]"
            >
              Real FEMTO and IMS results →
            </a>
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
                  in <span className="text-ink">{verdict.serviceIn.toFixed(1)} h</span> ·{" "}
                  <span style={{ color: pastFailure ? "#FF5A36" : undefined }}>
                    HI {state.health_index?.toFixed(2) ?? "—"}
                    {pastFailure && " (past failure level)"}
                  </span>
                </p>
              )}
            </div>

            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted">
                <Term k="90% target window">90% target window</Term>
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
                <p className="font-mono text-[9px] text-muted">illustrative costs</p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Saved if we wait {WAIT_H} h</p>
                <p className="mt-1 font-mono text-sm font-medium text-cool">
                  {state.recommended_service_at_hours === null ? "—" : formatInr(verdict.saved)}
                </p>
                <p className="font-mono text-[9px] text-muted">illustrative costs</p>
              </div>
            </div>

            <div className="border-t border-hairline pt-3">
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted">1 h delay cost</span>
                <span className="font-mono text-xs font-semibold text-ember">
                  {verdict.marginal1h !== null ? `${formatInr(verdict.marginal1h)} / h` : "–"}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full border border-hairline bg-bg rounded-[2px]">
                <div className="h-full" style={{ width: `${verdict.marginal1h !== null ? meterPct : 0}%`, backgroundColor: stColor }} />
              </div>
            </div>

            {/* Step 3: Cockpit What-If Failure Cost Slider (x0.5 to x2) */}
            <div className="border-t border-hairline pt-3">
              <label className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                <span className="flex justify-between">
                  <span>Failure cost ({failureMult.toFixed(2)}×)</span>
                  <span className="text-ink">{formatInr(costs.failure)}</span>
                </span>
                <input
                  aria-label="Failure cost multiplier"
                  type="range"
                  min={60000}
                  max={240000}
                  step={15000}
                  value={costs.failure}
                  onChange={e => {
                    const next = { ...costs, failure: Number(e.target.value) };
                    setCosts(next);
                    recompute(next);
                  }}
                  className="mt-1.5 w-full"
                />
                <span className="mt-0.5 flex justify-between text-[9px] text-muted">
                  <span>×0.5</span>
                  <span>×1</span>
                  <span>×2 · illustrative costs</span>
                </span>
              </label>
            </div>
          </div>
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
      />

      <EngineerDrawer
        open={engineerOpen}
        onClose={() => setEngineerOpen(false)}
        state={state}
        waveform={waveforms?.[cursor]}
        spectrum={spectra?.[cursor]}
        costs={costs}
        onCostsChange={next => {
          setCosts(next);
          recompute(next);
        }}
      />
    </main>
  );
}
