"use client";

import { useEffect } from "react";
import { apiBase, formatInr, formatRaceLabel, thermalColor, type Spectrum, type State } from "@/lib/api";
import { Term } from "./Term";

export type MaintenanceEvent = {
  cursor: number;
  note: string;
  prevStatus: string;
};

export function EngineerDrawer({
  open,
  onClose,
  machineId,
  state,
  waveform,
  spectrum,
  rulMethod,
  onRulMethodChange,
  costs,
  onCostsChange,
  maintenanceCursor,
  maintenanceLog,
  onLogMaintenance,
  onResetMaintenance,
}: {
  open: boolean;
  onClose: () => void;
  machineId: string;
  state: State;
  waveform?: number[];
  spectrum?: Spectrum;
  rulMethod: "exponential" | "foundation";
  onRulMethodChange: (method: "exponential" | "foundation") => void;
  costs: Record<string, number>;
  onCostsChange: (next: Record<string, number>) => void;
  maintenanceCursor: number | null;
  maintenanceLog: MaintenanceEvent[];
  onLogMaintenance: () => void;
  onResetMaintenance: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const strokeColor = thermalColor(state.health_index);
  const scores = state.localisation?.scores ?? {};
  const bandKeys = ["bpfo", "bpfi", "bsf", "ftf"] as const;
  const hasGeometry = Object.keys(scores).length > 0;
  const peakBand = hasGeometry
    ? Object.entries(scores).reduce((a, b) => (b[1] > a[1] ? b : a), ["", -1])
    : null;

  // Build SVG waveform path
  const wavePath = (() => {
    if (!waveform?.length) return "";
    const maxAbs = Math.max(0.05, ...waveform.map(v => Math.abs(v)));
    return waveform
      .map((v, i) => {
        const x = (i / (waveform.length - 1)) * 380;
        const y = 32 - (v / maxAbs) * 26;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  })();

  // Build SVG envelope spectrum (0..600 Hz)
  const specData = (() => {
    if (!spectrum) return { cur: "", base: "", maxHz: 600, markers: [] as [string, number][] };
    const maxHz = 600;
    const pairs: [number, number, number][] = [];
    for (let i = 0; i < spectrum.frequencies_hz.length; i++) {
      const f = spectrum.frequencies_hz[i];
      if (f <= maxHz) pairs.push([f, spectrum.current_amplitude[i], spectrum.baseline_amplitude[i]]);
    }
    const maxAmp = Math.max(1e-4, ...pairs.map(p => Math.max(p[1], p[2])));
    const toPath = (idx: 1 | 2) =>
      pairs
        .map(([f, c, b], i) => {
          const x = (f / maxHz) * 380;
          const y = 76 - ((idx === 1 ? c : b) / maxAmp) * 66;
          return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
    const markers = Object.entries(spectrum.fault_frequency_markers_hz).filter(
      ([k, hz]) => ["bpfo", "bpfi", "bsf", "ftf"].includes(k) && hz > 0 && hz <= maxHz,
    );
    return { cur: toPath(1), base: toPath(2), maxHz, markers };
  })();

  // Build Expected Cost Trade-Off Curve ("Act Now" vs "Defer to Window")
  const curve = state.cost_curve ?? [];
  const costCurveSvg = (() => {
    if (curve.length < 2) return null;
    const minT = curve[0][0];
    const maxT = Math.max(minT + 1, curve[curve.length - 1][0]);
    const minC = Math.min(...curve.map(p => p[1]));
    const maxC = Math.max(minC + 1, ...curve.map(p => p[1]));
    const xOf = (t: number) => 8 + ((t - minT) / (maxT - minT)) * 364;
    const yOf = (c: number) => 66 - ((c - minC) / (maxC - minC)) * 54;
    const d = curve.map(([t, c], i) => `${i === 0 ? "M" : "L"}${xOf(t).toFixed(1)},${yOf(c).toFixed(1)}`).join(" ");
    const opt = curve.reduce((best, p) => (p[1] < best[1] ? p : best), curve[0]);
    const actNow = curve[0];
    const deferEnd = curve[curve.length - 1];
    const midDefer = curve[Math.floor(curve.length * 0.65)];
    return { d, opt, actNow, midDefer, deferEnd, xOpt: xOf(opt[0]), yOpt: yOf(opt[1]) };
  })();

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-bg/70" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Engineer diagnostics drawer"
        className="h-full w-full max-w-md overflow-y-auto border-l border-hairline bg-surface p-5 text-xs text-ink"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-cool">Engineer Diagnostics</p>
            <h2 className="text-base font-semibold">Spectrum, Attribution, Costs &amp; Maintenance</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink rounded-[2px]"
          >
            Close
          </button>
        </div>

        {/* 1. Envelope Spectral Peak & Fault-Band Attribution Panel */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Fault-Band Attribution (±5% Envelope)
            </span>
            {hasGeometry && peakBand ? (
              <span className="border border-cool/50 bg-cool/10 px-1.5 py-0.5 font-mono text-[10px] text-cool rounded-[2px]">
                Peak: {peakBand[0].toUpperCase()} ({peakBand[1].toFixed(2)}× excess)
              </span>
            ) : (
              <span className="border border-amber/50 bg-amber/10 px-1.5 py-0.5 font-mono text-[10px] text-amber rounded-[2px]">
                Geometry unavailable / Unresolved
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px]">
            {bandKeys.map(k => {
              const val = scores[k];
              const isPeak = peakBand?.[0] === k && (val ?? 0) > 0.05;
              return (
                <div
                  key={k}
                  className={`border px-2 py-1.5 rounded-[2px] ${
                    isPeak ? "border-ember/70 bg-ember/10" : "border-hairline bg-surface"
                  }`}
                >
                  <div className="text-[10px] text-muted">
                    <Term k={k.toUpperCase()}>{k.toUpperCase()}</Term>
                  </div>
                  <div className="mt-0.5 font-semibold text-ink">
                    {val !== undefined ? `${val.toFixed(2)}×` : "—"}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono text-[10px] text-muted">
            <div><Term k="RMS">RMS</Term>: <strong className="text-ink">{state.evidence.rms_multiple_of_baseline?.toFixed(2) ?? "—"}×</strong></div>
            <div><Term k="Kurtosis">Kurt</Term>: <strong className="text-ink">{state.evidence.kurtosis?.toFixed(2) ?? "—"}</strong></div>
            <div><Term k="Crest Factor">Crest</Term>: <strong className="text-ink">{state.evidence.crest_factor?.toFixed(2) ?? "—"}</strong></div>
            <div>Env: <strong className="text-ink">{state.evidence.envelope_energy_multiple_of_baseline?.toFixed(2) ?? "—"}×</strong></div>
          </div>
        </div>

        {/* 2. Envelope Spectrum + Waveform */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="mb-1 flex justify-between font-mono text-[10px] text-muted">
            <span>ENVELOPE SPECTRUM (0–600 Hz) · NOW vs BASELINE</span>
            <span>{formatRaceLabel(state.localisation?.location)}</span>
          </div>
          <svg viewBox="0 0 380 84" className="h-20 w-full">
            {specData.markers.map(([name, hz]) => {
              const x = (hz / specData.maxHz) * 380;
              return (
                <g key={name}>
                  <line x1={x} y1={10} x2={x} y2={76} stroke="#F5B83D" strokeOpacity="0.6" strokeDasharray="3 2" />
                  <text x={x + 2} y={10} fill="#F5B83D" fontSize="8" fontFamily="var(--font-geist-mono)">
                    {name.toUpperCase()}
                  </text>
                </g>
              );
            })}
            {specData.base && <path d={specData.base} fill="none" stroke="#8793A1" strokeWidth="1" strokeDasharray="2 2" />}
            {specData.cur && <path d={specData.cur} fill="none" stroke={strokeColor} strokeWidth="1.4" />}
          </svg>
          <div className="mt-2 border-t border-hairline pt-2 flex justify-between font-mono text-[10px] text-muted">
            <span>WAVEFORM (HOUR {state.cursor})</span>
            <span>RMS {state.evidence.rms?.toFixed(4) ?? "—"}</span>
          </div>
          <svg viewBox="0 0 380 64" className="h-14 w-full">
            <line x1="0" y1="32" x2="380" y2="32" stroke="#222A33" strokeWidth="1" />
            {wavePath && <path d={wavePath} fill="none" stroke={strokeColor} strokeWidth="1.2" />}
          </svg>
        </div>

        {/* 3. Expected Cost Trade-Off Curve ("Act Now" vs "Defer to Window") */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted">
            Expected Cost Trade-Off (Act Now vs Defer)
          </p>
          {costCurveSvg ? (
            <>
              <svg viewBox="0 0 380 74" className="mt-1.5 h-18 w-full">
                <path d={costCurveSvg.d} fill="none" stroke="#F5B83D" strokeWidth="1.8" />
                <circle cx={costCurveSvg.xOpt} cy={costCurveSvg.yOpt} r="3.5" fill="#2DD4BF" />
              </svg>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                <div className="border border-hairline bg-surface p-1.5 rounded-[2px]">
                  <span className="text-muted block">Act Now (h{costCurveSvg.actNow[0].toFixed(0)})</span>
                  <strong className="text-ink">{formatInr(costCurveSvg.actNow[1])}</strong>
                </div>
                <div className="border border-cool/50 bg-cool/10 p-1.5 rounded-[2px]">
                  <span className="text-cool block">Optimal (h{costCurveSvg.opt[0].toFixed(1)})</span>
                  <strong className="text-ink">{formatInr(costCurveSvg.opt[1])}</strong>
                </div>
                <div className="border border-ember/50 bg-ember/10 p-1.5 rounded-[2px]">
                  <span className="text-ember block">Defer (h{costCurveSvg.deferEnd[0].toFixed(1)})</span>
                  <strong className="text-ink">{formatInr(costCurveSvg.deferEnd[1])}</strong>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-1.5 font-mono text-[11px] text-muted">Cost curve unlocks after 20-hour baseline.</p>
          )}
        </div>

        {/* 4. Closed-Loop Log Maintenance / Reset Baseline */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-cool">
                Closed-Loop Overhaul Replay
              </p>
              <p className="text-[11px] text-muted">
                Preserve hours 0–{Math.max(0, state.cursor - 1)} &amp; start fresh baseline from h{state.cursor}.
              </p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={onLogMaintenance}
                className="border border-cool bg-cool/15 px-2.5 py-1 font-mono text-[10px] text-cool rounded-[2px]"
              >
                Log Maint @ h{state.cursor}
              </button>
              {maintenanceCursor !== null && (
                <button
                  type="button"
                  onClick={onResetMaintenance}
                  className="border border-hairline px-2 py-1 font-mono text-[10px] text-muted hover:text-ink rounded-[2px]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          {maintenanceLog.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-hairline pt-2 font-mono text-[10px] text-muted">
              {maintenanceLog.map((ev, i) => (
                <li key={i}>
                  [h{ev.cursor}] {ev.note} (prior: {ev.prevStatus})
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 5. RUL Model + Trajectory Exports */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px] space-y-2.5">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-muted">
            RUL Forecasting Model
            <select
              aria-label="RUL model"
              value={rulMethod}
              onChange={e => onRulMethodChange(e.target.value as "exponential" | "foundation")}
              className="mt-1 w-full border border-hairline bg-surface px-2.5 py-1.5 font-mono text-xs text-ink rounded-[2px]"
            >
              <option value="exponential">Exponential (guarded trailing fit)</option>
              <option value="foundation">Chronos-T5 Tiny (experimental)</option>
            </select>
          </label>
          <div className="flex gap-2">
            <a
              href={`${apiBase}/api/machines/${machineId}/export_trajectory?asof=${state.cursor}&format=csv${maintenanceCursor ? `&maintenance_cursor=${maintenanceCursor}` : ""}`}
              className="flex-1 border border-hairline bg-surface py-1.5 text-center font-mono text-[11px] text-ink hover:border-cool rounded-[2px]"
            >
              Export Trajectory CSV
            </a>
            <a
              href={`${apiBase}/api/machines/${machineId}/export_trajectory?asof=${state.cursor}&format=json${maintenanceCursor ? `&maintenance_cursor=${maintenanceCursor}` : ""}`}
              download={`${machineId}-trajectory-h${state.cursor}.json`}
              className="flex-1 border border-hairline bg-surface py-1.5 text-center font-mono text-[11px] text-ink hover:border-cool rounded-[2px]"
            >
              Export Trajectory JSON
            </a>
          </div>
        </div>

        {/* 6. Cost Sliders */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Cost Assumptions (Editable)
            </span>
            <button
              type="button"
              onClick={() =>
                onCostsChange({
                  planned: 15000,
                  failure: 120000,
                  downtime_per_hour: 40000,
                  planned_hours: 2,
                  unplanned_hours: 12,
                })
              }
              className="border border-hairline px-2 py-0.5 font-mono text-[10px] text-muted hover:text-ink rounded-[2px]"
            >
              Reset
            </button>
          </div>
          <div className="space-y-2">
            {Object.entries(costs).map(([key, val]) => {
              const isHours = key.includes("hours");
              return (
                <label key={key} className="block font-mono text-[11px]">
                  <span className="flex justify-between text-muted">
                    <span>{key.replaceAll("_", " ")}</span>
                    <span className="text-ink">{isHours ? `${val} h` : formatInr(val)}</span>
                  </span>
                  <input
                    aria-label={key}
                    type="range"
                    min="0"
                    max={isHours ? 24 : 500000}
                    step={isHours ? 1 : 5000}
                    value={val}
                    onChange={e => onCostsChange({ ...costs, [key]: Number(e.target.value) })}
                    className="mt-1 w-full"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
