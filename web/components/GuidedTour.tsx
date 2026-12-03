"use client";

import { useState } from "react";

const STEPS = [
  {
    title: "1/4 · Plain-English Verdict",
    body: "Start here: status, recommended service hour, 90% remaining-life window, and money saved by acting before failure.",
  },
  {
    title: "2/4 · Runway & Cost-of-Waiting",
    body: "Visualizes Now, the optimal service hour, the 90% failure window, and the shaded 3-day delay risk zone.",
  },
  {
    title: "3/4 · 3D Digital Twin & Tape Deck",
    body: "Scrub smoothly like video tape. Toggle Exploded View or Cutaway to inspect the wear pit, defect pulse, and revolving bearings.",
  },
  {
    title: "4/4 · Engineer Mode",
    body: "Toggle Engineer Mode to inspect Health Index, narrowing RUL fan chart, expected cost curve, envelope spectrum, and fault evidence.",
  },
];

export function GuidedTour({ onOpenEngineer }: { onOpenEngineer?: () => void }) {
  const [step, setStep] = useState<number | null>(null);
  if (step === null) {
    return (
      <button type="button" className="ghost-btn" onClick={() => setStep(0)}>
        4-step tour
      </button>
    );
  }
  const current = STEPS[step];
  return (
    <div className="tour-popover" role="region" aria-label="Guided tour">
      <div className="tour-copy">
        <p className="eyebrow">{current.title}</p>
        <p>{current.body}</p>
      </div>
      <div className="tour-actions">
        <button type="button" onClick={() => setStep(null)}>
          Skip
        </button>
        {step > 0 && (
          <button type="button" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button
            type="button"
            className="selected"
            onClick={() => {
              const next = step + 1;
              if (next === 3 && onOpenEngineer) onOpenEngineer();
              setStep(next);
            }}
          >
            Next
          </button>
        ) : (
          <button type="button" className="selected" onClick={() => setStep(null)}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}
