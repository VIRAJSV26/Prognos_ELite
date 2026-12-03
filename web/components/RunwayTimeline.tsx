"use client";

import { rupee, type State } from "../lib/api";
import { Term } from "./Term";

export function RunwayTimeline({ state }: { state: State }) {
  if (
    state.recommended_service_at_hours === null ||
    state.rul_lower_hours === null ||
    state.rul_upper_hours === null ||
    state.expected_cost === null ||
    state.cost_of_waiting_3_days === null
  ) {
    return (
      <section className="panel" aria-label="Runway timeline">
        <p className="eyebrow">Runway & cost of waiting</p>
        <p className="muted">
          Runway and cost comparison unlock at hour 20 once the initial healthy baseline is complete ({state.cursor + 1}/20).
        </p>
      </section>
    );
  }

  const now = state.asof_hours ?? state.cursor;
  const svc = state.recommended_service_at_hours;
  const failLo = now + state.rul_lower_hours;
  const failHi = now + state.rul_upper_hours;
  const waitEnd = svc + 72;
  const span = Math.max(waitEnd - now, 24);
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - now) / span) * 100));

  const plannedCost = state.expected_cost;
  const waitCost = state.cost_of_waiting_3_days;
  const saved = Math.max(0, state.money_saved_vs_waiting ?? waitCost - plannedCost);
  const maxCost = Math.max(waitCost, plannedCost, 1);

  return (
    <section className="panel runway-panel" aria-label="Runway timeline and cost-of-waiting meter">
      <div className="two-col">
        <div>
          <p className="eyebrow">
            Runway timeline · <Term term="90% Conformal Window">90% failure band</Term>
          </p>
          <div className="runway-track" role="img" aria-label={`Now at hour ${now.toFixed(1)}, recommended service at hour ${svc.toFixed(1)}, failure window hour ${failLo.toFixed(1)} to ${failHi.toFixed(1)}`}>
            <div
              className="runway-wait-zone"
              style={{ left: `${pct(svc)}%`, width: `${Math.max(0, 100 - pct(svc))}%` }}
              title="Shaded cost-of-waiting zone (+72 h)"
            />
            <div
              className="runway-band"
              style={{ left: `${pct(failLo)}%`, width: `${Math.max(2, pct(failHi) - pct(failLo))}%` }}
              title={`90% failure band: ${failLo.toFixed(1)}–${failHi.toFixed(1)} h`}
            />
            <div className="runway-pin now-pin" style={{ left: `${pct(now)}%` }}>
              <span>Now {now.toFixed(0)}h</span>
            </div>
            <div className="runway-pin svc-pin" style={{ left: `${pct(svc)}%` }}>
              <span>Service {svc.toFixed(1)}h</span>
            </div>
          </div>
          <div className="runway-legend">
            <span><strong>Now:</strong> hour {now.toFixed(1)}</span>
            <span><strong>Service by:</strong> hour {svc.toFixed(1)}</span>
            <span><strong>90% band:</strong> {failLo.toFixed(1)}–{failHi.toFixed(1)} h</span>
            <span><strong>Shaded:</strong> +72h delay exposure</span>
          </div>
        </div>

        <div>
          <p className="eyebrow">Cost-of-waiting meter (illustrative)</p>
          <div className="meter-rows">
            <div className="meter-row">
              <span>Act at hour {svc.toFixed(1)}</span>
              <div className="meter-bar-bg">
                <div className="meter-bar-fill meter-good" style={{ width: `${(plannedCost / maxCost) * 100}%` }} />
              </div>
              <strong>{rupee.format(plannedCost)}</strong>
            </div>
            <div className="meter-row">
              <span>Wait 3 days (+72h)</span>
              <div className="meter-bar-bg">
                <div className="meter-bar-fill meter-bad" style={{ width: `${(waitCost / maxCost) * 100}%` }} />
              </div>
              <strong>{rupee.format(waitCost)}</strong>
            </div>
          </div>
          <p className="meter-savings">
            Money saved vs waiting 3 days: <strong>{rupee.format(saved)}</strong>
          </p>
        </div>
      </div>
    </section>
  );
}
