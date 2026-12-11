import { formatInr, getJson, type BenchmarkPayload } from "@/lib/api";

function DataTag({ tag }: { tag: string }) {
  const color = tag.includes("FEMTO") ? "text-cool border-cool/40" : tag.includes("IMS") ? "text-amber border-amber/40" : "text-muted border-hairline";
  return (
    <span className={`inline-block border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider rounded-[2px] ${color}`}>
      {tag}
    </span>
  );
}

export default async function BenchmarkPage() {
  let payload: BenchmarkPayload;
  try {
    payload = await getJson<BenchmarkPayload>("/benchmark");
  } catch (error) {
    payload = { status: "unavailable", reason: String(error), synthetic_fixture: true };
  }

  const unavailable = payload.status !== "measured";
  const policies = payload.policy_costs;
  const maxPolicy = policies
    ? Math.max(policies.run_to_failure, policies.fixed_calendar_70pct, policies.cost_optimal, 1)
    : 1;
  const chronos = payload.methods?.foundation_chronos;
  const loc = payload.localisation;
  const imsMatched = loc?.ims_rows ? loc.ims_rows.filter(r => r.matched).length : 0;
  const imsTotal = loc?.ims_rows?.length ?? 0;

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
            Measured Benchmark &amp; Calibration · Seed {payload.seed ?? "—"} · Commit {payload.git_commit ?? "—"}
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">
            {unavailable ? "Benchmark Not Run" : `Real FEMTO & IMS Results · ${payload.dataset?.toUpperCase()}`}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {unavailable ? (payload.reason ?? "Run `make benchmark` to evaluate installed datasets.") : `Generated ${payload.generated_at}`}
          </p>
        </div>
        <span className={`border border-hairline bg-surface px-2.5 py-1 font-mono text-xs uppercase rounded-[2px] ${unavailable ? "text-amber" : "text-cool"}`}>
          {unavailable ? "NOT RUN · make benchmark" : "STATUS: MEASURED"}
        </span>
      </div>

      {/* Top Summary Metrics with Dataset Tags */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-hairline bg-surface p-4 rounded-[2px]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase text-muted">Truncation MAE (Exp vs Naive)</span>
            <DataTag tag={payload.rul_truncation?.data_source ?? "REAL FEMTO"} />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-ink">
            {payload.rul_truncation ? `${payload.rul_truncation.exponential_mae_hours.toFixed(2)}h vs ${payload.rul_truncation.naive_mae_hours.toFixed(2)}h` : "not run · make benchmark"}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-4 rounded-[2px]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase text-muted">PHM 2012 Score (Exp vs Naive)</span>
            <DataTag tag={payload.rul_truncation?.data_source ?? "REAL FEMTO"} />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-ink">
            {payload.rul_truncation ? `${payload.rul_truncation.exponential_phm_score.toFixed(3)} vs ${payload.rul_truncation.naive_phm_score.toFixed(3)}` : "not run · make benchmark"}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-4 rounded-[2px]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase text-muted">Onset Life Left / Base FA</span>
            <DataTag tag={payload.hi_onset?.data_source ?? "REAL FEMTO"} />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-ink">
            {payload.hi_onset ? `${(payload.hi_onset.mean_life_remaining_share * 100).toFixed(1)}% / ${payload.hi_onset.baseline_false_alarms_total} FA` : "not run · make benchmark"}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-4 rounded-[2px]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase text-muted">IMS Localisation Match</span>
            <DataTag tag="REAL IMS" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-ink">
            {loc?.ims_match_rate !== null && loc?.ims_match_rate !== undefined
              ? `${imsMatched} of ${imsTotal} (${(loc.ims_match_rate * 100).toFixed(0)}%)`
              : `not run · ${payload.ims_transfer?.command ?? "make benchmark"}`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Policy Cost Bars + Sensitivity */}
        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Policy Cost Comparison (illustrative costs)
            </p>
            <DataTag tag={policies?.data_source ?? "REAL FEMTO"} />
          </div>
          {!policies ? (
            <p className="mt-4 font-mono text-xs text-amber">not run · run `make benchmark`</p>
          ) : (
            <>
              <div className="mt-4 space-y-3">
                {[
                  { label: "Run-to-failure", value: policies.run_to_failure, color: "#FF5A36" },
                  { label: "Fixed-calendar (70%)", value: policies.fixed_calendar_70pct, color: "#F5B83D" },
                  { label: "Prognos cost-optimal", value: policies.cost_optimal, color: "#2DD4BF" },
                ].map(row => (
                  <div key={row.label}>
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-muted">{row.label}</span>
                      <span className="text-ink">{formatInr(row.value)}</span>
                    </div>
                    <div className="mt-1 h-2.5 w-full border border-hairline bg-bg rounded-[2px]">
                      <div className="h-full" style={{ width: `${(row.value / maxPolicy) * 100}%`, backgroundColor: row.color }} />
                    </div>
                  </div>
                ))}
              </div>
              {payload.policy_sensitivity && (
                <div className="mt-4 border-t border-hairline pt-3 font-mono text-[11px] text-muted space-y-1">
                  {Object.entries(payload.policy_sensitivity).map(([k, s]) => (
                    <div key={k} className="flex justify-between">
                      <span>{k} ({formatInr(s.c_failure)})</span>
                      <span className="text-ink">RTF {formatInr(s.run_to_failure)} · Ours {formatInr(s.cost_optimal)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Coverage Calibration Plot + Stage Breakdown */}
        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted">Conformal Coverage vs Nominal</p>
            <DataTag tag="REAL FEMTO" />
          </div>
          {!payload.coverage?.length ? (
            <p className="mt-4 font-mono text-xs text-amber">not run · run `make benchmark`</p>
          ) : (
            <>
              <svg viewBox="0 0 320 140" className="mt-4 h-36 w-full border border-hairline bg-bg">
                <line x1="30" y1="120" x2="290" y2="20" stroke="#8793A1" strokeDasharray="3 3" />
                {payload.coverage.map((pt, i) => (
                  <circle key={i} cx={30 + pt.nominal * 260} cy={120 - pt.empirical * 100} r="4" fill="#2DD4BF" />
                ))}
              </svg>
              <div className="mt-3 overflow-x-auto font-mono text-[11px]">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-hairline text-muted">
                      <th className="py-1">Nom</th>
                      <th className="py-1">Emp</th>
                      <th className="py-1">Width</th>
                      <th className="py-1">Early / Mid / Late</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {payload.coverage.map(r => (
                      <tr key={r.nominal}>
                        <td className="py-1 text-ink">{(r.nominal * 100).toFixed(0)}%</td>
                        <td className="py-1 text-cool">{(r.empirical * 100).toFixed(1)}%</td>
                        <td className="py-1">{r.mean_width_hours?.toFixed(2) ?? "—"} h</td>
                        <td className="py-1 text-muted">
                          {[r.early_coverage, r.middle_coverage, r.late_coverage].map(v => (v !== null && v !== undefined ? `${(v * 100).toFixed(0)}%` : "—")).join(" / ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Per-Bearing Table */}
      <section className="border border-hairline bg-surface p-5 rounded-[2px]">
        <div className="flex items-center justify-between">
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted">Per-Bearing Truncation Results</p>
          <DataTag tag="REAL FEMTO" />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-hairline text-muted">
                <th className="py-2 pr-4">Bearing</th>
                <th className="py-2 pr-4">Data Tag</th>
                <th className="py-2 pr-4">RUL MAE</th>
                <th className="py-2 pr-4">PHM Score</th>
                <th className="py-2">90% Target Hit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {(payload.bearings ?? []).map(b => (
                <tr key={b.bearing_id}>
                  <td className="py-2 pr-4 text-ink">{b.bearing_id}</td>
                  <td className="py-2 pr-4"><DataTag tag={b.data_source} /></td>
                  <td className="py-2 pr-4">{b.mae.toFixed(3)} h</td>
                  <td className="py-2 pr-4">{b.phm_score.toFixed(3)}</td>
                  <td className="py-2">{b.coverage > 0 ? "YES" : "NO"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Optional Extensions (separated from measured bearing rows) */}
        <div className="mt-5 border-t border-hairline pt-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted">Optional Extensions</p>
          <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2 font-mono text-xs">
            <div className="flex flex-col justify-between gap-1.5 border border-hairline bg-bg p-3 rounded-[2px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink">Chronos-T5 Tiny Challenger</span>
                <DataTag tag="EXPERIMENTAL" />
              </div>
              <div className="text-[11px] text-muted">
                <span className="text-ink">{chronos?.status === "available" ? "measured" : "not run"}</span>
                {" · "}
                <code className="break-all text-muted">
                  {chronos?.command ?? "pip install -r requirements-extra.txt"}
                </code>
              </div>
            </div>
            <div className="flex flex-col justify-between gap-1.5 border border-hairline bg-bg p-3 rounded-[2px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink">CWRU Localisation</span>
                <DataTag tag="REAL CWRU" />
              </div>
              <div className="text-[11px] text-muted">
                <span className="text-ink">{loc?.cwru_status === "measured" ? "measured" : "not run"}</span>
                {" · "}
                <code className="break-all text-muted">
                  {loc?.cwru_command ?? "python scripts/preprocess_dataset.py --source cwru"}
                </code>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-4 border-t border-hairline pt-3 font-mono text-[11px] text-muted">
          Cost accounting footnote (illustrative costs): Policies include planned service + planned downtime + wasted-life penalty (C_planned × unused_life / mean_life) when serviced before failure, or failure repair + unplanned downtime when failure occurs first.
        </p>
      </section>
    </main>
  );
}
