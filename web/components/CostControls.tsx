"use client";

import { useState } from "react";
import { rupee } from "../lib/api";

const DEFAULTS = {
  planned: 15000,
  failure: 120000,
  downtime_per_hour: 40000,
  planned_hours: 2,
  unplanned_hours: 12,
};

export function CostControls({ onChange }: { onChange: (costs: typeof DEFAULTS) => void }) {
  const [costs, setCosts] = useState(DEFAULTS);

  return (
    <section className="panel controls-card">
      <div className="controls-head">
        <p className="eyebrow">What-if costs (illustrative)</p>
        <button
          type="button"
          className="mini-reset"
          onClick={() => {
            setCosts(DEFAULTS);
            onChange(DEFAULTS);
          }}
        >
          Reset
        </button>
      </div>
      {Object.entries(costs).map(([key, value]) => {
        const isHours = key.includes("hours");
        return (
          <label key={key}>
            {key.replaceAll("_", " ")}{" "}
            <output>{isHours ? `${value} h` : rupee.format(value)}</output>
            <input
              aria-label={key}
              type="range"
              min="0"
              max={isHours ? 24 : 500000}
              step={isHours ? 1 : 5000}
              value={value}
              onChange={e => {
                const next = { ...costs, [key]: Number(e.target.value) };
                setCosts(next);
                onChange(next);
              }}
            />
          </label>
        );
      })}
    </section>
  );
}
