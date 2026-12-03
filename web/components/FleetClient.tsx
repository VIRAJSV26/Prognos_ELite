"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiBase, buildVerdict, formatFaultLocation, getJson, rupee, type Machine } from "../lib/api";
import { ExplainDrawer } from "./ExplainDrawer";
import { Term } from "./Term";

const BearingTwin = dynamic(
  () => import("./BearingTwin").then(m => m.BearingTwin),
  {
    ssr: false,
    loading: () => <div className="panel twin-loading">Initializing 3D digital twin…</div>,
  },
);

const STATUS_RANK: Record<string, number> = { Critical: 0, Alert: 1, Watch: 2, Healthy: 3 };
const LAST_CURSOR = 69;

const PIPELINE_STAGES = [
  {
    id: "dsp",
    step: "01",
    title: "Envelope DSP",
    metric: "500–5000 Hz bandpass",
    summary: "Band-pass filters each snapshot, takes the Hilbert envelope FFT, and isolates ±5% bearing defect bands (BPFO, BPFI, BSF) without peeking at future frames.",
  },
  {
    id: "hi",
    step: "02",
    title: "Baseline-Only HI",
    metric: "Hours 0–19 calibration",
    summary: "Scales Mahalanobis distance strictly against each pump's own initial 20 healthy snapshots. Onset requires 5 consecutive readings above baseline + 3σ.",
  },
  {
    id: "rul",
    step: "03",
    title: "90% Conformal RUL",
    metric: "Stage-aware residuals",
    summary: "Fits a guarded trailing exponential degradation curve after onset and wraps it in empirical relative-residual intervals that narrow toward failure.",
  },
  {
    id: "cost",
    step: "04",
    title: "Cost Decision",
    metric: "Planned vs 3-day wait",
    summary: "Integrates failure probability across the conformal interval to pick the service hour minimizing planned downtime, failure penalty, and wasted life.",
  },
  {
    id: "replay",
    step: "05",
    title: "Causal Replay",
    metric: "Zero future leakage",
    summary: "Every number, chart, and 3D defect pulse at cursor k is computed exclusively from snapshots 0..k — deterministic under scrub, jump, or playback.",
  },
];

const hrs = (v: number | null) => (v === null ? "Baseline" : `${v.toFixed(1)} h`);

export function FleetClient({ initialMachines }: { initialMachines: Machine[] }) {
  const [fleetFrames, setFleetFrames] = useState<Record<string, Machine[]> | null>(null);
  const [fallbackMachines, setFallbackMachines] = useState<Machine[]>(initialMachines);
  const [asof, setAsof] = useState<number>(initialMachines[0]?.fleet_asof ?? 48);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [sortBy, setSortBy] = useState<"urgency" | "hi" | "savings">("urgency");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeStage, setActiveStage] = useState<string>("dsp");
  const playAccRef = useRef(0);

  // Preload all 70 fleet frames once so scrubbing & playback are 60fps with zero network churn
  useEffect(() => {
    let active = true;
    getJson<Record<string, Machine[]>>("/api/fleet_timeline")
      .then(data => {
        if (active) setFleetFrames(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Tape-smooth requestAnimationFrame fleet playback
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();
    const hoursPerSec = speed === 1 ? 2.5 : speed === 5 ? 6 : 14;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      playAccRef.current += dt * hoursPerSec;
      if (playAccRef.current >= 1) {
        const step = Math.floor(playAccRef.current);
        playAccRef.current -= step;
        setAsof(prev => {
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

  async function jumpClock(nextAsof: number) {
    setPlaying(false);
    setAsof(nextAsof);
    if (!fleetFrames) {
      const res = await fetch(`${apiBase}/api/machines?asof=${nextAsof}`, { cache: "no-store" });
      if (res.ok) setFallbackMachines(await res.json());
    }
  }

  const machines = fleetFrames?.[String(asof)] ?? fallbackMachines;

  const ranked = useMemo(() => {
    return [...machines].sort((a, b) => {
      if (sortBy === "hi") {
        return (b.state.health_index ?? -1) - (a.state.health_index ?? -1);
      }
      if (sortBy === "savings") {
        const sa = a.state.money_saved_vs_waiting ?? ((a.state.cost_of_waiting_3_days ?? 0) - (a.state.expected_cost ?? 0));
        const sb = b.state.money_saved_vs_waiting ?? ((b.state.cost_of_waiting_3_days ?? 0) - (b.state.expected_cost ?? 0));
        return sb - sa;
      }
      const rankDiff = (STATUS_RANK[a.state.status] ?? 9) - (STATUS_RANK[b.state.status] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      return (a.state.rul_lower_hours ?? Infinity) - (b.state.rul_lower_hours ?? Infinity);
    });
  }, [machines, sortBy]);

  const counts = useMemo(
    () => ({
      Critical: machines.filter(m => m.state.status === "Critical").length,
      Alert: machines.filter(m => m.state.status === "Alert").length,
      Watch: machines.filter(m => m.state.status === "Watch").length,
      Healthy: machines.filter(m => m.state.status === "Healthy").length,
    }),
    [machines],
  );

  const visibleMachines = useMemo(
    () => (statusFilter === "All" ? ranked : ranked.filter(m => m.state.status === statusFilter)),
    [ranked, statusFilter],
  );

  const spotlightMachine = useMemo(
    () => machines.find(m => m.id === selectedId) ?? ranked[0] ?? machines[0],
    [machines, ranked, selectedId],
  );

  const totalSaved = machines.reduce(
    (sum, m) =>
      sum + Math.max(0, m.state.money_saved_vs_waiting ?? ((m.state.cost_of_waiting_3_days ?? 0) - (m.state.expected_cost ?? 0))),
    0,
  );
  const asofHours = machines[0]?.state.asof_hours ?? asof;
  const total = Math.max(machines.length, 1);

  const earliestSvc = ranked.find(m => m.state.recommended_service_at_hours !== null)?.state;
  const activeFaults = Array.from(
    new Set(
      machines
        .filter(m => m.state.status !== "Healthy" && m.state.localisation?.location && m.state.localisation.location !== "unresolved")
        .map(m => m.state.localisation!.location.toUpperCase()),
    ),
  );

  const fleetHeadline =
    asofHours < 20
      ? `Collecting healthy baseline across all ${machines.length} pumps (${asofHours + 1}/20 hours).`
      : counts.Critical + counts.Alert > 0
        ? `${counts.Critical + counts.Alert} of ${machines.length} pumps need scheduled service — acting on time avoids ${rupee.format(totalSaved)} in 3-day delay risk.`
        : `Fleet stable at hour ${asofHours.toFixed(0)} — ${counts.Watch} Watch, ${counts.Healthy} Healthy, ${rupee.format(totalSaved)} in planned-vs-delay value tracked.`;

  const spotlightVerdict = spotlightMachine ? buildVerdict(spotlightMachine.state, spotlightMachine.name) : null;
  const spotlightFault = formatFaultLocation(spotlightMachine?.state.localisation?.location, true);
  const currentPipeline = PIPELINE_STAGES.find(s => s.id === activeStage) ?? PIPELINE_STAGES[0];

  // Shared runway span across all machines so swimlanes align to one real-hour scale
  const maxRunwaySpan = useMemo(() => {
    const spans = machines.map(m => {
      const now = m.state.asof_hours ?? asof;
      const upper = now + (m.state.rul_upper_hours ?? 40);
      const svcWait = (m.state.recommended_service_at_hours ?? now + 30) + 24;
      return Math.max(upper - now, svcWait - now, 36);
    });
    return Math.max(48, ...spans);
  }, [machines, asof]);

  return (
    <div className="fleet-shell">
      {/* LAYER 1: SPLIT HERO — COMMAND DESK + LIVE 3D TWIN SPOTLIGHT */}
      <section className="hero-split" aria-label="Fleet command desk and focused 3D twin">
        <div className="panel hero-command">
          <div className="hero-top-meta">
            <div className="chip-row">
              <span className="source-tag">SYNTHETIC · {machines[0]?.preset_name ?? "SKF 6205-2RS · 3600 RPM"}</span>
              <span className="clock-badge">Shared clock · Hour {asofHours.toFixed(0)} / {LAST_CURSOR}</span>
            </div>
            <ExplainDrawer mode="fleet" />
          </div>

          <h1 className="hero-headline">{fleetHeadline}</h1>

          {/* Interactive status segmentation bar + filter pills */}
          <div className="fleet-dist-bar" role="img" aria-label={`Fleet status mix: ${counts.Critical} critical, ${counts.Alert} alert, ${counts.Watch} watch, ${counts.Healthy} healthy`}>
            {counts.Critical > 0 && <div className="dist-seg dist-critical" style={{ width: `${(counts.Critical / total) * 100}%` }} />}
            {counts.Alert > 0 && <div className="dist-seg dist-alert" style={{ width: `${(counts.Alert / total) * 100}%` }} />}
            {counts.Watch > 0 && <div className="dist-seg dist-watch" style={{ width: `${(counts.Watch / total) * 100}%` }} />}
            {counts.Healthy > 0 && <div className="dist-seg dist-healthy" style={{ width: `${(counts.Healthy / total) * 100}%` }} />}
          </div>

          <div className="status-filter-row" role="group" aria-label="Filter fleet by health status">
            {(["All", "Critical", "Alert", "Watch", "Healthy"] as const).map(st => {
              const count = st === "All" ? machines.length : counts[st];
              return (
                <button
                  key={st}
                  type="button"
                  className={`filter-pill ${statusFilter === st ? "selected" : ""}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st !== "All" && <span className={`dot dot-${st.toLowerCase()}`} aria-hidden="true" />}
                  {st} ({count})
                </button>
              );
            })}
          </div>

          {/* 3 Architectural Metric Callouts */}
          <div className="hero-metrics">
            <div className="hero-metric">
              <span>Earliest service deadline</span>
              <strong>
                {earliestSvc?.recommended_service_at_hours !== null && earliestSvc?.recommended_service_at_hours !== undefined
                  ? `Hour ${earliestSvc.recommended_service_at_hours.toFixed(1)}`
                  : "Baseline"}
              </strong>
              <small>
                {earliestSvc?.service_in_hours !== null && earliestSvc?.service_in_hours !== undefined
                  ? `${earliestSvc.service_in_hours.toFixed(1)} h remaining`
                  : "Calibrating 0–19 h"}
              </small>
            </div>
            <div className="hero-metric">
              <span>Savings vs 3-day wait · illustrative</span>
              <strong>{rupee.format(totalSaved)}</strong>
              <small>Across {machines.length} pumps at hour {asofHours.toFixed(0)}</small>
            </div>
            <div className="hero-metric">
              <span>Active fault signatures</span>
              <strong>{activeFaults.length ? activeFaults.join(" · ") : "Baseline clean"}</strong>
              <small>{activeFaults.length ? "Diagnosed via envelope FFT" : "No band above 3σ threshold"}</small>
            </div>
          </div>

          {/* Master Fleet Tape Deck */}
          <div className="master-deck" aria-label="Shared fleet replay tape deck">
            <div className="replay-bar">
              <button
                type="button"
                className={playing ? "selected" : ""}
                aria-label={playing ? "Pause fleet replay" : "Play fleet replay"}
                onClick={() => {
                  if (!playing && asof >= LAST_CURSOR) setAsof(0);
                  setPlaying(v => !v);
                }}
              >
                {playing ? "❚❚ Pause" : "▶ Play fleet"}
              </button>
              <div className="speed-pills">
                {[1, 5, 15].map(v => (
                  <button key={v} type="button" className={speed === v ? "selected" : ""} onClick={() => setSpeed(v)}>
                    {v}×
                  </button>
                ))}
              </div>
              <label className="scrubber-label">
                <span>
                  Master clock: <strong>Hour {asof}</strong> {!fleetFrames && "(syncing tape…)"}
                </span>
                <input
                  aria-label="Shared fleet as-of clock"
                  type="range"
                  min="0"
                  max={LAST_CURSOR}
                  value={asof}
                  onChange={e => jumpClock(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="milestone-row">
              <small>Jump to stage:</small>
              {[
                { h: 15, label: "h15 Baseline" },
                { h: 35, label: "h35 Early wear" },
                { h: 48, label: "h48 Staggered mix" },
                { h: 62, label: "h62 Late failure" },
              ].map(m => (
                <button key={m.h} type="button" className={`chip-btn ${asof === m.h ? "selected" : ""}`} onClick={() => jumpClock(m.h)}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Live Interactive 3D Spotlight */}
        {spotlightMachine && (
          <div className="panel hero-spotlight">
            <div className="spotlight-head">
              <div>
                <p className="eyebrow">Focused digital twin · click any pump below to inspect</p>
                <div className="spotlight-title-row">
                  <h2>{spotlightMachine.name}</h2>
                  <span className={`status ${spotlightMachine.state.status.toLowerCase()}`}>
                    {spotlightMachine.state.status}
                  </span>
                </div>
              </div>
              <a className="cta-link" href={`/machines/${spotlightMachine.id}?asof=${asof}`}>
                Open full cockpit →
              </a>
            </div>

            <BearingTwin
              compact
              health={spotlightMachine.state.health_index}
              cursor={asof}
              playing={playing}
              speed={speed}
              rmsMultiple={spotlightMachine.state.evidence?.rms_multiple_of_baseline ?? 1}
              faultLocation={spotlightMachine.state.localisation?.location ?? "bpfo"}
              presetName={spotlightMachine.preset_name}
              dataSource={spotlightMachine.data_source ?? "SYNTHETIC"}
              rpm={spotlightMachine.state.rpm}
            />

            {spotlightVerdict && (
              <div className="spotlight-footer">
                <p className="spotlight-verdict">{spotlightVerdict.headline}</p>
                <div className="spotlight-pills">
                  <span>
                    <Term term="90% Conformal Window">90% RUL</Term>:{" "}
                    <strong>
                      {hrs(spotlightMachine.state.rul_lower_hours)}–{hrs(spotlightMachine.state.rul_upper_hours)}
                    </strong>
                  </span>
                  <span>
                    Zone: <strong>{spotlightFault}</strong>
                  </span>
                  <span>
                    <Term term="Health Index">HI</Term>:{" "}
                    <strong>{spotlightMachine.state.health_index?.toFixed(3) ?? "Calibrating"}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* LAYER 2: FLEET RUNWAY MATRIX (MULTI-MACHINE SWIMLANE GANTT) */}
      <section className="panel runway-matrix" aria-label="Fleet runway swimlane matrix">
        <div className="matrix-head">
          <div>
            <p className="eyebrow">Layer 2 · Fleet runway matrix (aligned from hour {asofHours.toFixed(0)} forward)</p>
            <h2>Compare failure windows, optimal service points &amp; delay savings side-by-side</h2>
          </div>
          <div className="sort-group" role="group" aria-label="Sort pumps">
            <span className="muted">Sort by:</span>
            {[
              { id: "urgency", label: "Urgency" },
              { id: "hi", label: "Health Index" },
              { id: "savings", label: "₹ Saved" },
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                className={sortBy === opt.id ? "selected" : ""}
                onClick={() => setSortBy(opt.id as "urgency" | "hi" | "savings")}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="swimlane-list">
          {visibleMachines.map(m => {
            const st = m.state;
            const verdict = buildVerdict(st, m.name);
            const now = st.asof_hours ?? asof;
            const isSelected = spotlightMachine?.id === m.id;
            const pct = (hrsAhead: number) => Math.max(0, Math.min(100, (hrsAhead / maxRunwaySpan) * 100));
            const loAhead = st.rul_lower_hours ?? 0;
            const hiAhead = st.rul_upper_hours ?? 0;
            const svcAhead = st.recommended_service_at_hours !== null ? Math.max(0, st.recommended_service_at_hours - now) : null;
            const hi = st.health_index ?? 0;

            return (
              <div
                key={m.id}
                className={`swimlane-row ${isSelected ? "swimlane-active" : ""}`}
                onClick={() => setSelectedId(m.id)}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                onKeyDown={e => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedId(m.id);
                  }
                }}
              >
                <div className="swim-id">
                  <div className="swim-name-line">
                    <strong>{m.name}</strong>
                    <span className={`status ${st.status.toLowerCase()}`}>{st.status}</span>
                  </div>
                  <small className="swim-sub">
                    {formatFaultLocation(st.localisation?.location, true)} · HI {st.health_index?.toFixed(2) ?? "—"}
                  </small>
                </div>

                <div className="swim-track-wrap">
                  {svcAhead !== null && st.rul_lower_hours !== null ? (
                    <div className="swim-track" aria-label={`${m.name} runway: service in ${svcAhead.toFixed(1)} hours, 90% failure ${loAhead.toFixed(1)} to ${hiAhead.toFixed(1)} hours`}>
                      <div
                        className="swim-wait"
                        style={{ left: `${pct(svcAhead)}%`, width: `${Math.max(0, 100 - pct(svcAhead))}%` }}
                      />
                      <div
                        className="swim-band"
                        style={{
                          left: `${pct(loAhead)}%`,
                          width: `${Math.max(2.5, pct(hiAhead) - pct(loAhead))}%`,
                        }}
                      />
                      <div className="swim-svc-pin" style={{ left: `${pct(svcAhead)}%` }} title={`Service by hour ${st.recommended_service_at_hours?.toFixed(1)}`}>
                        <span>{svcAhead <= 0.4 ? "Now" : `+${svcAhead.toFixed(0)}h`}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="swim-track swim-baseline">
                      <span>Baseline calibration ({asof + 1}/20 h)</span>
                    </div>
                  )}
                  <div className="swim-caption">{verdict.actionShort}</div>
                </div>

                <div className="swim-metrics">
                  <div>
                    <small>Saved vs 3d wait</small>
                    <strong>{st.recommended_service_at_hours === null ? "—" : rupee.format(verdict.saved)}</strong>
                  </div>
                  <div className="hi-mini-bar" title={`Health Index ${hi.toFixed(3)}`}>
                    <div className={`hi-mini-fill fill-${st.status.toLowerCase()}`} style={{ width: `${Math.min(100, hi * 100)}%` }} />
                  </div>
                </div>

                <div className="swim-cta">
                  <a
                    href={`/machines/${m.id}?asof=${asof}`}
                    onClick={e => e.stopPropagation()}
                  >
                    Cockpit →
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* LAYER 3: INTERACTIVE CAUSAL PIPELINE + FULL LEDGER */}
      <section className="panel pipeline-panel" aria-label="Causal predictive maintenance pipeline">
        <div className="pipeline-head">
          <div>
            <p className="eyebrow">Layer 3 · Scientific transparency &amp; causal boundary</p>
            <h2>How Prognos turns raw vibration into costed maintenance timing</h2>
          </div>
          <a href="/assumptions" className="ghost-link">Read full assumptions &amp; limits →</a>
        </div>

        <div className="pipeline-tabs" role="tablist" aria-label="Pipeline stages">
          {PIPELINE_STAGES.map(stage => (
            <button
              key={stage.id}
              type="button"
              role="tab"
              aria-selected={activeStage === stage.id}
              className={`pipeline-tab ${activeStage === stage.id ? "selected" : ""}`}
              onClick={() => setActiveStage(stage.id)}
            >
              <span className="pipe-num">{stage.step}</span>
              <strong>{stage.title}</strong>
              <small>{stage.metric}</small>
            </button>
          ))}
        </div>
        <div className="pipeline-detail" role="tabpanel">
          <p>{currentPipeline.summary}</p>
        </div>
      </section>

      <section className="panel table-wrap" aria-label="Complete fleet comparison table">
        <p className="eyebrow">Complete replay ledger · as of hour {asofHours.toFixed(0)}</p>
        <table>
          <thead>
            <tr>
              <th>Machine</th>
              <th>Status</th>
              <th>Diagnosed zone</th>
              <th><Term term="Health Index">HI</Term></th>
              <th><Term term="90% Conformal Window">90% RUL window</Term></th>
              <th>Service by</th>
              <th>Saved vs waiting</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleMachines.map(m => {
              const verdict = buildVerdict(m.state, m.name);
              const hi = m.state.health_index ?? 0;
              return (
                <tr key={m.id}>
                  <td>
                    <a href={`/machines/${m.id}?asof=${asof}`}>{m.name}</a>
                    <small>{m.source_bearing}</small>
                  </td>
                  <td>
                    <span className={`status ${m.state.status.toLowerCase()}`}>{m.state.status}</span>
                  </td>
                  <td>{formatFaultLocation(m.state.localisation?.location, true)}</td>
                  <td>
                    <div className="hi-inline">
                      <span>{m.state.health_index?.toFixed(3) ?? "—"}</span>
                      <div className="hi-mini-bar">
                        <div className={`hi-mini-fill fill-${m.state.status.toLowerCase()}`} style={{ width: `${Math.min(100, hi * 100)}%` }} />
                      </div>
                    </div>
                  </td>
                  <td>
                    {hrs(m.state.rul_lower_hours)} – {hrs(m.state.rul_upper_hours)}
                  </td>
                  <td>
                    {m.state.recommended_service_at_hours === null
                      ? "Baseline"
                      : `Hour ${m.state.recommended_service_at_hours.toFixed(1)}`}
                  </td>
                  <td>{m.state.recommended_service_at_hours === null ? "—" : rupee.format(verdict.saved)}</td>
                  <td className="table-actions">
                    <a href={`/machines/${m.id}?asof=${asof}`}>Inspect</a>
                    {" · "}
                    <a href={`${apiBase}/machines/${m.id}/export?asof=${asof}`}>CSV</a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
