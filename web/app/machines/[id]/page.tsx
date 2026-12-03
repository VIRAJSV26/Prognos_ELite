"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { CostControls } from "../../../components/CostControls";
import { ExplainDrawer } from "../../../components/ExplainDrawer";
import { GuidedTour } from "../../../components/GuidedTour";
import { MachinePassport } from "../../../components/MachinePassport";
import { RulChart } from "../../../components/RulChart";
import { RunwayTimeline } from "../../../components/RunwayTimeline";
import { ScientificChart } from "../../../components/ScientificChart";
import { SpectrumChart } from "../../../components/SpectrumChart";
import { StateCard } from "../../../components/StateCard";
import { Term } from "../../../components/Term";
import { apiBase, formatFaultLocation, getJson, type Spectrum, type State } from "../../../lib/api";

const BearingTwin = dynamic(
  () => import("../../../components/BearingTwin").then(m => m.BearingTwin),
  { ssr: false },
);

const LAST_CURSOR = 69;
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
  const [engineerMode, setEngineerMode] = useState(false);
  const [rulMethod, setRulMethod] = useState<"exponential" | "foundation">("exponential");
  const [costs, setCosts] = useState<Record<string, number>>(DEFAULT_COSTS);
  const [timeline, setTimeline] = useState<State[]>([]);
  const [spectra, setSpectra] = useState<Spectrum[] | null>(null);
  const [updatingModel, setUpdatingModel] = useState(false);
  const [error, setError] = useState("");
  const playAccRef = useRef(0);

  // Sync initial cursor from query param (?asof=48)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("asof");
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= LAST_CURSOR) setCursor(Math.round(parsed));
    }
  }, []);

  // Load full causal timeline ONCE (zero network requests while scrubbing/playing)
  useEffect(() => {
    let active = true;
    getJson<State[]>(`/machines/${params.id}/timeline`)
      .then(data => {
        if (active) {
          setTimeline(data);
          setError("");
        }
      })
      .catch(caught => {
        if (active) setError(String(caught));
      });
    return () => {
      active = false;
    };
  }, [params.id]);

  // Batch-load all 70 spectra once when Engineer Mode is toggled on
  useEffect(() => {
    if (!engineerMode || spectra !== null) return;
    let active = true;
    getJson<Spectrum[]>(`/api/machines/${params.id}/spectra`)
      .then(data => {
        if (active) setSpectra(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [engineerMode, params.id, spectra]);

  // Batch recompute timeline only when cost sliders or RUL model actually change
  async function recomputeTimeline(nextCosts = costs, nextMethod = rulMethod) {
    setUpdatingModel(true);
    try {
      const response = await fetch(
        `${apiBase}/api/machines/${params.id}/timeline_decision?rul_method=${nextMethod}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(nextCosts),
        },
      );
      if (!response.ok) throw new Error(await response.text());
      setTimeline((await response.json()) as State[]);
      setError("");
    } catch (caught) {
      setError(String(caught));
    } finally {
      setUpdatingModel(false);
    }
  }

  // Smooth requestAnimationFrame tape playback (zero network calls, zero page refresh)
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();
    const hoursPerSec = speed === 1 ? 2.5 : speed === 5 ? 6 : speed === 10 ? 12 : 24;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      playAccRef.current += dt * hoursPerSec;
      if (playAccRef.current >= 1) {
        const step = Math.floor(playAccRef.current);
        playAccRef.current -= step;
        setCursor(prev => {
          const next = prev + step;
          if (next >= LAST_CURSOR) {
            setPlaying(false);
            return LAST_CURSOR;
          }
          return next;
        });
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (event.key === " ") {
        event.preventDefault();
        setPlaying(value => {
          if (!value && cursor >= LAST_CURSOR) setCursor(0);
          return !value;
        });
      }
      if (event.key === "ArrowLeft") setCursor(value => Math.max(0, value - 1));
      if (event.key === "ArrowRight") setCursor(value => Math.min(LAST_CURSOR, value + 1));
      if (event.key === "[") setSpeed(value => (value === 25 ? 10 : value === 10 ? 5 : 1));
      if (event.key === "]") setSpeed(value => (value === 1 ? 5 : value === 5 ? 10 : 25));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cursor]);

  const state = timeline[cursor];
  const spectrum = spectra ? spectra[cursor] : undefined;
  const visible = useMemo(
    () => timeline.filter(point => point.cursor <= cursor && point.health_index !== null),
    [timeline, cursor],
  );
  const hiPoints = useMemo<[number, number][]>(
    () => visible.map(p => [p.cursor, p.health_index!]),
    [visible],
  );

  if (error) {
    return (
      <section className="panel error">
        <h1>Machine unavailable</h1>
        <p>{error}</p>
      </section>
    );
  }
  if (!state) return <section className="panel">Loading causal replay timeline…</section>;

  const machineLabel = state.name ?? params.id;
  const isSynthetic = (state.data_source ?? "SYNTHETIC") === "SYNTHETIC";
  const faultText = formatFaultLocation(state.localisation?.location, isSynthetic);

  return (
    <>
      <div className="machine-topbar">
        <div className="crumb-group">
          <p className="eyebrow">
            <a href="/">Fleet</a> / {machineLabel} / causal replay
          </p>
          <div className="chip-row">
            <span className="source-tag">
              {state.data_source ?? "SYNTHETIC"} · {state.preset_name ?? "SKF 6205-2RS · 3600 RPM"}
            </span>
            {updatingModel && <span className="muted">Recalculating costs…</span>}
          </div>
        </div>
        <div className="machine-toolbar">
          <button
            type="button"
            className={engineerMode ? "selected" : ""}
            aria-pressed={engineerMode}
            onClick={() => setEngineerMode(v => !v)}
          >
            {engineerMode ? "Engineer mode: ON" : "Engineer mode: OFF"}
          </button>
          <ExplainDrawer mode="machine" />
          <GuidedTour onOpenEngineer={() => setEngineerMode(true)} />
        </div>
      </div>

      {/* LAYER 1: Plain-English Verdict + Runway Timeline + Cost-of-Waiting Meter */}
      <StateCard state={state} machineName={machineLabel} />
      <RunwayTimeline state={state} />

      {/* LAYER 2: Digital Twin, Tape-Smooth Scrubber, Cost What-If & Passport */}
      <section className="machine-grid" aria-label="Digital twin and operational controls">
        <div>
          <BearingTwin
            health={state.health_index}
            cursor={cursor}
            playing={playing}
            speed={speed}
            rmsMultiple={state.evidence?.rms_multiple_of_baseline ?? 1}
            faultLocation={state.localisation?.location ?? "bpfo"}
            presetName={state.preset_name}
            dataSource={state.data_source ?? "SYNTHETIC"}
            rpm={state.rpm}
          />
          <section className="panel tape-deck" aria-label="Replay time scrubber">
            <div className="replay-bar">
              <button
                type="button"
                className={playing ? "selected" : ""}
                aria-label={playing ? "Pause replay" : "Play replay"}
                onClick={() => {
                  if (!playing && cursor >= LAST_CURSOR) setCursor(0);
                  setPlaying(v => !v);
                }}
              >
                {playing ? "❚❚ Pause" : "▶ Play"}
              </button>
              <button
                type="button"
                aria-label="Previous hour"
                onClick={() => setCursor(v => Math.max(0, v - 1))}
              >
                −1h
              </button>
              <button
                type="button"
                aria-label="Next hour"
                onClick={() => setCursor(v => Math.min(LAST_CURSOR, v + 1))}
              >
                +1h
              </button>
              <div className="speed-pills">
                {[1, 5, 10, 25].map(v => (
                  <button
                    key={v}
                    type="button"
                    className={speed === v ? "selected" : ""}
                    onClick={() => setSpeed(v)}
                  >
                    {v}×
                  </button>
                ))}
              </div>
              <label className="scrubber-label">
                <span>
                  Hour <strong>{cursor}</strong> / {LAST_CURSOR}
                </span>
                <input
                  aria-label="Global replay cursor"
                  type="range"
                  min="0"
                  max={LAST_CURSOR}
                  value={cursor}
                  onChange={e => {
                    setPlaying(false);
                    setCursor(Number(e.target.value));
                  }}
                />
              </label>
            </div>
            <div className="tape-meta">
              <small>Space play/pause · ←/→ step hour · [ ] speed · zero-refresh local tape scrub (0..{cursor})</small>
              {state.onset_cursor !== null && (
                <small className="onset-pill">Onset triggered: hour {state.onset_cursor}</small>
              )}
            </div>
          </section>
        </div>

        <aside className="side-stack">
          <CostControls
            onChange={nextCosts => {
              setCosts(nextCosts);
              recomputeTimeline(nextCosts, rulMethod);
            }}
          />
          <MachinePassport machineId={params.id} status={state.status} />
          <section className="panel provenance-card">
            <p className="eyebrow">Replay provenance &amp; export</p>
            <span className="source-tag">{state.data_source ?? "SYNTHETIC"} · not benchmark data</span>
            <p className="muted">
              1 snapshot = 1 simulated operating hour on preset{" "}
              <strong>{state.preset_name ?? "SKF 6205-2RS · 3600 RPM"}</strong>.
            </p>
            <a className="export-link" href={`${apiBase}/machines/${params.id}/export?asof=${cursor}`}>
              ↓ Export CSV recommendation (hour {cursor})
            </a>
          </section>
        </aside>
      </section>

      {/* LAYER 3: Engineer Mode */}
      {engineerMode && (
        <section className="engineer-section" aria-label="Engineer diagnostics mode">
          <div className="engineer-header">
            <div>
              <p className="eyebrow">Layer 3 · Engineer diagnostics</p>
              <h2>Signals, conformal RUL fan, envelope spectrum &amp; evidence</h2>
            </div>
            <label className="model-select">
              RUL model
              <select
                aria-label="RUL model"
                value={rulMethod}
                onChange={e => {
                  const next = e.target.value as "exponential" | "foundation";
                  setRulMethod(next);
                  recomputeTimeline(costs, next);
                }}
              >
                <option value="exponential">Exponential</option>
                <option value="foundation">Chronos-T5 Tiny (experimental)</option>
              </select>
            </label>
          </div>

          <div className="linked-charts">
            <ScientificChart
              title="Health Index · onset and current cursor"
              points={hiPoints}
              marker={state.onset_cursor ?? cursor}
            />
            <RulChart timeline={timeline} cursor={cursor} />
          </div>

          <div className="linked-charts">
            <ScientificChart
              title="Expected cost · minimum service point"
              points={state.cost_curve}
              marker={state.recommended_service_at_hours ?? undefined}
            />
            <SpectrumChart spectrum={spectrum} />
          </div>

          <section className="panel">
            <p className="eyebrow">Signal &amp; fault evidence (as of hour {cursor})</p>
            <div className="two-col">
              <div>
                <p>
                  <Term term="Onset">Sustained onset</Term>:{" "}
                  <strong>{state.onset_cursor === null ? "Not yet reached" : `Hour ${state.onset_cursor}`}</strong>
                </p>
                <p>
                  Onset threshold:{" "}
                  <strong>{state.onset_threshold?.toFixed(3) ?? "Baseline calibrating"}</strong>
                </p>
                <p>
                  Diagnosed zone: <strong>{faultText}</strong>
                </p>
                <p className="muted">
                  Active model: {state.rul_method ?? "pending baseline"}
                  {state.challenger_status && state.challenger_status !== "available"
                    ? ` (${state.challenger_status})`
                    : ""}
                  . Empirical interval coverage is approximate.
                </p>
              </div>
              <div>
                <ul className="evidence-list">
                  <li>
                    <Term term="RMS">RMS</Term>: <strong>{state.evidence.rms?.toFixed(4) ?? "—"}</strong>{" "}
                    ({state.evidence.rms_multiple_of_baseline?.toFixed(2) ?? "—"}× baseline)
                  </li>
                  <li>
                    <Term term="Kurtosis">Kurtosis</Term>: <strong>{state.evidence.kurtosis?.toFixed(3) ?? "—"}</strong>
                  </li>
                  <li>
                    <Term term="Crest Factor">Crest factor</Term>:{" "}
                    <strong>{state.evidence.crest_factor?.toFixed(3) ?? "—"}</strong>
                  </li>
                  <li>
                    <Term term="Envelope Spectrum">Broadband envelope energy</Term>:{" "}
                    <strong>{state.evidence.broadband_envelope_energy?.toFixed(4) ?? "—"}</strong>{" "}
                    ({state.evidence.envelope_energy_multiple_of_baseline?.toFixed(2) ?? "—"}× baseline)
                  </li>
                </ul>
                {Object.entries(state.localisation?.scores ?? {}).map(([name, value]) => (
                  <small key={name}>
                    <Term term={name.toUpperCase()}>{name.toUpperCase()}</Term> normalized excess: {value.toFixed(3)}
                  </small>
                ))}
              </div>
            </div>
          </section>
        </section>
      )}
    </>
  );
}
