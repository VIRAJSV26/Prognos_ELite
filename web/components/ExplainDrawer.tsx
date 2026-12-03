"use client";

import { useEffect, useState } from "react";

export function ExplainDrawer({ mode }: { mode: "fleet" | "machine" }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className="ghost-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        Explain this screen
      </button>
      {open && (
        <div className="drawer-backdrop" onClick={() => setOpen(false)}>
          <aside
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Plain-English explanation of this screen"
            onClick={e => e.stopPropagation()}
          >
            <div className="drawer-head">
              <div>
                <p className="eyebrow">Plain-English guide</p>
                <h2>{mode === "fleet" ? "How to read the Fleet Overview" : "How to read this Machine Page"}</h2>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close explanation drawer">
                Close
              </button>
            </div>
            <div className="drawer-body">
              {mode === "fleet" ? (
                <>
                  <p><strong>1. Shared replay clock:</strong> All six demo pumps are evaluated at the same simulated operating hour so you can compare which machine needs attention first.</p>
                  <p><strong>2. Status levels:</strong> <em>Critical</em> means estimated time left is under the service lead time; <em>Alert</em> means wear has passed 50% of the failure scale; <em>Watch</em> means early wear has started; <em>Healthy</em> means vibration matches the clean baseline.</p>
                  <p><strong>3. Delay exposure:</strong> Shows the extra expected cost if maintenance is postponed by 3 days past the optimal window under the illustrative cost assumptions.</p>
                </>
              ) : (
                <>
                  <p><strong>Layer 1 — Verdict & Runway:</strong> Gives the plain-English recommendation immediately: what status the bearing is in, when to service it, how much life remains (90% window), and how much money timely service saves compared with waiting 3 days.</p>
                  <p><strong>Layer 2 — 3D Digital Twin & Time Scrubber:</strong> Lets you scrub through recorded snapshots (hour 0 to 69). Everything updates causally using only data up to that hour. Use the cutaway slider and exploded view to inspect the diagnosed race, wear pit, roller pass pulses, and RMS vibration.</p>
                  <p><strong>Layer 3 — Engineer Mode:</strong> Toggle Engineer Mode to inspect the Health Index trajectory, 90% conformal RUL fan chart, cost optimization curve, Hilbert envelope spectrum, and RUL model selector.</p>
                </>
              )}
              <p className="muted">Note: Demo pumps use deterministic <strong>SYNTHETIC</strong> vibration data (1 snapshot = 1 simulated hour) and editable illustrative INR costs.</p>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
