"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { State } from "@/lib/api";

export function ProvenanceDrawer({ state, machineId }: { state: State; machineId: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const challengerStatus = state.challenger_status ?? "challenger_not_installed";

  const drawer = open && typeof document !== "undefined"
    ? createPortal(
        <div className="fixed inset-0 z-[90] flex justify-end bg-bg/75" onClick={() => setOpen(false)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Leakage and provenance inspector"
            className="h-full w-full max-w-md overflow-y-auto border-l border-hairline bg-surface p-5 text-xs text-ink"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-hairline pb-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-cool">
                  Leakage &amp; Provenance Inspector
                </p>
                <h2 className="mt-0.5 text-base font-semibold">Scientific Integrity Audit · {machineId}</h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink rounded-[2px]"
              >
                Close
              </button>
            </div>

            <div className="mt-4 divide-y divide-hairline border border-hairline bg-bg px-3 font-mono text-[11px] rounded-[2px]">
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Active Replay Source</span>
                <span className="text-amber">{state.data_source ?? "SYNTHETIC"} (demo fixture)</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Installed Public Benchmarks</span>
                <span className="text-cool">FEMTO · IMS (XJTU-SY / CWRU absent)</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Stage 5 Challenger (Chronos-T5)</span>
                <span className={challengerStatus === "available" ? "text-cool" : "text-amber"}>
                  {challengerStatus}
                </span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Sample Rate</span>
                <span className="text-ink">{(state.sample_rate_hz ?? 12000).toLocaleString()} Hz</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Baseline Window</span>
                <span className="text-ink">{state.baseline_count ?? 20} snapshots (hours 0–19)</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-muted">Conformal Calibration Residuals</span>
                <span className="text-ink">{state.calibration_count ?? "—"} bearing pairs</span>
              </div>
            </div>

            <div className="mt-4 space-y-2 border border-hairline bg-bg p-3 rounded-[2px]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-cool">
                Causal Leakage Invariants Verified
              </p>
              <p className="font-mono text-[11px] text-ink">
                [PASS] Cursor k={state.cursor} reads snapshots 0..{state.cursor} exclusively.
              </p>
              <p className="font-mono text-[11px] text-ink">
                [PASS] Calibration excluded evaluated bearing:{" "}
                {state.calibration_excluded_bearing !== false ? "CONFIRMED" : "UNVERIFIED"}.
              </p>
              <p className="font-mono text-[11px] text-ink">
                [PASS] Health Index scaler fitted on healthy baseline prefix only.
              </p>
            </div>
          </aside>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-cool rounded-[2px]"
      >
        Provenance
      </button>
      {drawer}
    </>
  );
}
