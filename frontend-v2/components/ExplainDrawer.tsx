"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export function ExplainDrawer({ mode }: { mode: "triage" | "machine" }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const drawer = open && typeof document !== "undefined"
    ? createPortal(
        <div
          className="fixed inset-0 z-[90] flex justify-end bg-bg/80"
          onClick={() => setOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Plain-English explanation"
            className="h-full w-full max-w-md overflow-y-auto border-l border-hairline bg-surface p-6 text-sm text-ink"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-cool">Plain-English Guide</p>
                <h2 className="mt-1 text-lg font-semibold">
                  {mode === "triage" ? "Reading the Triage Board" : "Reading the Machine Cockpit"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink rounded-[2px]"
              >
                Close
              </button>
            </div>
            <div className="mt-5 space-y-4 leading-relaxed text-muted">
              {mode === "triage" ? (
                <>
                  <p>
                    <strong className="text-ink">1. Thermal language:</strong> Cool teal means healthy baseline vibration. Amber means early wear onset. Ember red means urgent action is required before the service lead window closes.
                  </p>
                  <p>
                    <strong className="text-ink">2. Three triage bands:</strong> Pumps are ranked most urgent first across <em>Act now</em> (Critical &amp; Alert), <em>Watch</em>, and <em>Healthy</em> at a shared fleet clock.
                  </p>
                  <p>
                    <strong className="text-ink">3. Cost if we wait 6 h:</strong> Shows the extra expected failure risk if maintenance waits 6 h past the recommended service window (illustrative costs).
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong className="text-ink">1. Verdict &amp; Right Rail:</strong> Summarizes which bearing race is wearing out, the 90% target window, when to service it, and the money saved if we act now instead of waiting 6 h (illustrative costs).
                  </p>
                  <p>
                    <strong className="text-ink">2. Thermal Runway (bottom):</strong> Drag anywhere on the runway to scrub the replay clock. The 3D bearing, verdict, and costs update using only past snapshots (zero future leakage).
                  </p>
                  <p>
                    <strong className="text-ink">3. 3D Cutaway &amp; Engineer Drawer:</strong> Metal colour follows Health Index along the thermal ramp. Use Cutaway or Explode to inspect the wear pit and slowed defect pulses, or open Engineer for waveform, envelope spectrum, and cost sliders.
                  </p>
                </>
              )}
              <p className="border-t border-hairline pt-4 font-mono text-xs text-muted">
                Synthetic simulator fixture (70 snapshots, h0 to h69, 1 h each). Real FEMTO and IMS benchmark results are on the Benchmark page.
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
        Explain this screen
      </button>
      {drawer}
    </>
  );
}
