"use client";

import { useEffect } from "react";
import { formatInr, formatRaceLabel, thermalColor, type Spectrum, type State } from "@/lib/api";
import { Term } from "./Term";

export function EngineerDrawer({
  open,
  onClose,
  state,
  waveform,
  spectrum,
  costs,
  onCostsChange,
}: {
  open: boolean;
  onClose: () => void;
  state: State;
  waveform?: number[];
  spectrum?: Spectrum;
  costs: Record<string, number>;
  onCostsChange: (next: Record<string, number>) => void;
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

  return (
    <div className="fixed inset-0 z-[90] flex justify-end bg-bg/70" onClick={onClose}>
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
            <h2 className="text-base font-semibold">Waveform, Spectrum, Attribution &amp; Costs</h2>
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

        {/* 3. Automated Cost Presets + Optional Manual Sliders */}
        <div className="mt-3 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Cost Assumptions (illustrative costs)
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
              className="border border-hairline px-2 py-0.5 font-mono text-[10px] text-cool hover:border-cool rounded-[2px]"
            >
              Auto Default
            </button>
          </div>

          <p className="mb-2 text-[11px] leading-snug text-muted">
            Don&apos;t know bearing or labor costs? Pick an illustrative machine profile below—the service-by hour updates automatically:
          </p>

          <div className="mb-3 grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            {[
              {
                label: "Light Pump",
                preset: { planned: 10000, failure: 50000, downtime_per_hour: 15000, planned_hours: 1, unplanned_hours: 6 },
              },
              {
                label: "Standard (Auto)",
                preset: { planned: 15000, failure: 120000, downtime_per_hour: 40000, planned_hours: 2, unplanned_hours: 12 },
              },
              {
                label: "Critical Line",
                preset: { planned: 25000, failure: 250000, downtime_per_hour: 100000, planned_hours: 3, unplanned_hours: 18 },
              },
            ].map(item => {
              const active =
                costs.planned === item.preset.planned &&
                costs.failure === item.preset.failure &&
                costs.downtime_per_hour === item.preset.downtime_per_hour &&
                costs.planned_hours === item.preset.planned_hours &&
                costs.unplanned_hours === item.preset.unplanned_hours;
              return (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onCostsChange(item.preset)}
                  className={`border px-2 py-1.5 text-center rounded-[2px] ${
                    active ? "border-cool bg-cool/15 text-ink" : "border-hairline bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mb-3 border border-hairline bg-surface px-2.5 py-2 font-mono text-[10px] text-muted rounded-[2px]">
            Planned stop ≈{" "}
            <strong className="text-cool">
              {formatInr(costs.planned + costs.downtime_per_hour * costs.planned_hours)}
            </strong>{" "}
            vs Emergency failure ≈{" "}
            <strong className="text-ember">
              {formatInr(costs.failure + costs.downtime_per_hour * costs.unplanned_hours)}
            </strong>
          </div>

          <div className="space-y-2">
            {Object.entries(costs).map(([key, val]) => {
              const isHours = key.includes("hours");
              const hints: Record<string, string> = {
                planned: "bearing + labor during planned stop",
                failure: "emergency repair + secondary damage",
                downtime_per_hour: "lost output per stopped hour",
                planned_hours: "scheduled swap duration",
                unplanned_hours: "breakdown repair duration",
              };
              return (
                <label key={key} className="block font-mono text-[11px]">
                  <span className="flex justify-between text-muted">
                    <span>
                      {key.replaceAll("_", " ")}
                      {hints[key] ? <span className="text-[9px] opacity-75"> · {hints[key]}</span> : null}
                    </span>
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
