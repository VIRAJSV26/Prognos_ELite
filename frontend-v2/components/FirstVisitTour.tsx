"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const TOUR_KEY = "prognos-v2-tour-done";

const STEPS = [
  {
    title: "1 / 3 · Verdict",
    body: "Top-left states the worn race, 90% target window, and savings from timely service. Right rail shows the exact service-by hour.",
  },
  {
    title: "2 / 3 · Thermal Runway",
    body: "Drag the bottom runway to scrub operating hours. Space plays/pauses, Left/Right steps, [ ] changes speed.",
  },
  {
    title: "3 / 3 · 3D Bearing Twin",
    body: "Metal tint tracks Health Index from teal to ember. Use Cutaway or Explode to inspect the defect pit and slowed roller pulses.",
  },
];

export function FirstVisitTour() {
  const [step, setStep] = useState<number | null>(null);

  useEffect(() => {
    try {
      if (!localStorage.getItem(TOUR_KEY)) setStep(0);
    } catch {
      setStep(0);
    }
  }, []);

  const dismiss = () => {
    setStep(null);
    try {
      localStorage.setItem(TOUR_KEY, "1");
    } catch {}
  };

  if (step === null) {
    return (
      <button
        type="button"
        onClick={() => setStep(0)}
        className="border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-muted hover:text-ink rounded-[2px]"
      >
        3-step tour
      </button>
    );
  }

  const current = STEPS[step];
  const popover =
    typeof document !== "undefined"
      ? createPortal(
          <div
            role="region"
            aria-label="First-visit tour"
            className="fixed bottom-44 right-72 z-[85] w-80 border border-hairline border-l-2 border-l-cool bg-surface p-4 text-xs rounded-[2px]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-cool">{current.title}</p>
            <p className="mt-1.5 leading-relaxed text-ink">{current.body}</p>
            <div className="mt-3 flex items-center justify-between gap-2">
              <button type="button" onClick={dismiss} className="text-muted hover:text-ink">
                Skip
              </button>
              <div className="flex gap-1.5">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep(step - 1)}
                    className="border border-hairline px-2 py-1 text-ink rounded-[2px]"
                  >
                    Back
                  </button>
                )}
                {step < STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setStep(step + 1)}
                    className="border border-cool bg-cool/15 px-2.5 py-1 font-medium text-cool rounded-[2px]"
                  >
                    Next
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={dismiss}
                    className="border border-cool bg-cool/15 px-2.5 py-1 font-medium text-cool rounded-[2px]"
                  >
                    Finish
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={dismiss}
        className="border border-cool bg-cool/15 px-2.5 py-1 text-xs font-medium text-cool rounded-[2px]"
      >
        3-step tour
      </button>
      {popover}
    </>
  );
}
