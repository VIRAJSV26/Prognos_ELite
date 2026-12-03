"use client";

import { buildVerdict, rupee, type State } from "../lib/api";
import { Term } from "./Term";

const hours = (value: number | null) => (value === null ? "Pending baseline" : `${value.toFixed(1)} h`);

export function StateCard({ state, machineName }: { state: State; machineName: string }) {
  const verdict = buildVerdict(state, machineName);
  const asof = state.asof_hours ?? state.cursor;
  const svcIn =
    state.recommended_service_at_hours === null
      ? null
      : Math.max(0, state.service_in_hours ?? state.recommended_service_at_hours - asof);

  return (
    <section className={`decision panel status-border-${state.status.toLowerCase()}`} aria-live="polite">
      <div className="verdict-head">
        <p className="eyebrow">Layer 1 · Verdict & immediate action</p>
        <span className={`status ${state.status.toLowerCase()}`}>{state.status}</span>
      </div>
      <h1 className="verdict-title">{verdict.headline}</h1>
      <p className="verdict-detail">{verdict.detail}</p>
      <div className="metric-grid">
        <div>
          <span><Term term="90% Conformal Window">90% RUL window</Term></span>
          <strong>
            {state.rul_lower_hours === null
              ? "Pending baseline"
              : `${hours(state.rul_lower_hours)} – ${hours(state.rul_upper_hours)}`}
          </strong>
        </div>
        <div>
          <span>Service-by time</span>
          <strong>
            {state.recommended_service_at_hours === null
              ? "Pending baseline"
              : `Hour ${state.recommended_service_at_hours.toFixed(1)} (${svcIn?.toFixed(1)} h left)`}
          </strong>
        </div>
        <div>
          <span>Money saved vs waiting</span>
          <strong>{state.recommended_service_at_hours === null ? "Pending baseline" : rupee.format(verdict.saved)}</strong>
        </div>
        <div>
          <span><Term term="Health Index">Health Index</Term></span>
          <strong>{state.health_index?.toFixed(3) ?? "Pending baseline"}</strong>
        </div>
      </div>
    </section>
  );
}
