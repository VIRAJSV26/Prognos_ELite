"use client";

import { useEffect } from "react";
import { thermalColor } from "@/lib/api";

export type FaultSandbox = {
  enabled: boolean;
  race: "bpfo" | "bpfi" | "bsf";
  severityHi: number;
  rmsMult: number;
};

export function FaultLabDrawer({
  open,
  onClose,
  sandbox,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  sandbox: FaultSandbox;
  onChange: (next: FaultSandbox) => void;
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

  const col = thermalColor(sandbox.enabled ? sandbox.severityHi : 0);
  const peakHz = sandbox.race === "bpfo" ? 240 : sandbox.race === "bpfi" ? 360 : 144;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-bg/70" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Interactive Fault Injector Lab"
        className="h-full w-full max-w-sm overflow-y-auto border-l border-hairline bg-surface p-5 text-xs text-ink"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-amber">
              Sandbox Override · Not Replay Data
            </p>
            <h2 className="text-base font-semibold">Interactive Fault Injector Lab</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink rounded-[2px]"
          >
            Close
          </button>
        </div>

        <p className="mt-3 text-muted leading-relaxed">
          Inject a synthetic race spall to test the 3D cutaway twin, bloom pulse rate, and Web Audio stethoscope live.
        </p>

        <div className="mt-4 flex items-center justify-between border border-hairline bg-bg p-3 rounded-[2px]">
          <span className="font-mono text-xs text-ink">Sandbox Mode</span>
          <button
            type="button"
            aria-pressed={sandbox.enabled}
            onClick={() => onChange({ ...sandbox, enabled: !sandbox.enabled })}
            className={`border px-3 py-1 font-mono text-xs rounded-[2px] ${
              sandbox.enabled ? "border-amber bg-amber/15 text-amber" : "border-hairline text-muted hover:text-ink"
            }`}
          >
            {sandbox.enabled ? "ACTIVE (Click to Reset)" : "OFF (Pure Replay)"}
          </button>
        </div>

        <div className="mt-4 space-y-4 border border-hairline bg-bg p-3 rounded-[2px]">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Target Bearing Race</p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "bpfo", label: "BPFO Outer" },
                  { id: "bpfi", label: "BPFI Inner" },
                  { id: "bsf", label: "BSF Ball" },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...sandbox, enabled: true, race: opt.id })}
                  className={`border px-2 py-1.5 font-mono text-[11px] rounded-[2px] ${
                    sandbox.race === opt.id && sandbox.enabled
                      ? "border-cool bg-cool/15 text-cool"
                      : "border-hairline text-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block font-mono text-[11px]">
            <span className="flex justify-between text-muted">
              <span>Injected Spall Severity (HI)</span>
              <span style={{ color: col }}>{sandbox.severityHi.toFixed(2)}</span>
            </span>
            <input
              aria-label="Injected spall severity"
              type="range"
              min="0"
              max="1.5"
              step="0.05"
              value={sandbox.severityHi}
              onChange={e => onChange({ ...sandbox, enabled: true, severityHi: Number(e.target.value) })}
              className="mt-1.5 w-full"
            />
          </label>

          <label className="block font-mono text-[11px]">
            <span className="flex justify-between text-muted">
              <span>Broadband Shake (RMS×)</span>
              <span className="text-ink">{sandbox.rmsMult.toFixed(2)}×</span>
            </span>
            <input
              aria-label="Injected RMS shake"
              type="range"
              min="1"
              max="4"
              step="0.1"
              value={sandbox.rmsMult}
              onChange={e => onChange({ ...sandbox, enabled: true, rmsMult: Number(e.target.value) })}
              className="mt-1.5 w-full"
            />
          </label>
        </div>

        {/* Live Synthetic Envelope Peak Preview */}
        <div className="mt-4 border border-hairline bg-bg p-3 rounded-[2px]">
          <div className="mb-1 flex justify-between font-mono text-[10px] text-muted">
            <span>SIMULATED ENVELOPE PEAK</span>
            <span className="text-ink">{peakHz} Hz (1× / 2×)</span>
          </div>
          <svg viewBox="0 0 300 64" className="h-16 w-full">
            <line x1="0" y1="56" x2="300" y2="56" stroke="#222A33" strokeWidth="1" />
            {[1, 2].map(harm => {
              const x = ((peakHz * harm) / 800) * 300;
              const h = sandbox.enabled ? Math.min(48, (sandbox.severityHi / harm) * 34) : 4;
              return (
                <line
                  key={harm}
                  x1={x}
                  y1={56}
                  x2={x}
                  y2={56 - h}
                  stroke={col}
                  strokeWidth="3"
                />
              );
            })}
          </svg>
        </div>
      </aside>
    </div>
  );
}
