export default function AssumptionsPage() {
  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 space-y-6">
      <div className="border-b border-hairline pb-4">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
          Scientific Boundaries &amp; Operating Assumptions
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">
          Assumptions, Provenance &amp; Limits
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="border border-hairline bg-surface p-5 rounded-[2px] md:col-span-2">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">01 · Data Provenance</p>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="border border-hairline bg-bg p-4 rounded-[2px]">
              <span className="inline-block border border-cool/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-cool rounded-[2px]">
                REAL BENCHMARK DATA
              </span>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Results come from replaying public run-to-failure bearing benchmarks: IEEE PHM 2012 (FEMTO/PRONOSTIA),
                NASA IMS, and XJTU-SY. They are lab test-rig recordings, not factory data.{" "}
                <span className="text-ink">(FEMTO &amp; IMS installed and measured; XJTU-SY not installed.)</span>
              </p>
            </div>
            <div className="border border-hairline bg-bg p-4 rounded-[2px]">
              <span className="inline-block border border-amber/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber rounded-[2px]">
                SYNTHETIC ONLY · LIVE REPLAY DEMO
              </span>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The demo uses a simulator that generates bearing-like vibration with a growing fault. It is not FEMTO,
                IMS or XJTU-SY data, and results on it show the pipeline working, not real-world accuracy.
              </p>
            </div>
          </div>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">02 · Replay</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Data is replayed in order as if it were a live sensor. At any moment, the system uses only snapshots up to
            the cursor, never future data.
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">03 · Time Scale</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Benchmark snapshots are mapped to simulated operating hours using a configurable factor (default:{" "}
            <span className="font-mono text-ink">1 snapshot = 1 hour</span> in demo replay; real dataset cadences in{" "}
            <a href="/benchmark" className="text-cool underline underline-offset-4">Benchmark</a>). This is an
            assumption chosen to make costs readable, not a measured property of the data.
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">04 · Costs</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Defaults (<span className="font-mono text-ink">₹15,000</span> planned service,{" "}
            <span className="font-mono text-ink">₹1,20,000</span> failure repair,{" "}
            <span className="font-mono text-ink">₹40,000</span> per hour downtime,{" "}
            <span className="font-mono text-ink">2 h</span> planned and{" "}
            <span className="font-mono text-ink">12 h</span> unplanned downtime) are illustrative costs, not
            measurements from any factory. Change them in the right rail or Engineer drawer to see how the recommended date moves.
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">05 · Health Index</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Each machine is scored against its own healthy baseline (its first snapshots), without failure labels. The
            failure threshold is calibrated on other machines (training bearings), never on the machine being scored.
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">06 · Uncertainty</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The 90% target window uses conformal calibration on held-out bearings. Coverage is approximate and assumes new
            bearings behave like the calibration bearings. With few calibration bearings it is not a guarantee;{" "}
            <strong className="text-ink">measured coverage is below nominal</strong> (shown on the{" "}
            <a href="/benchmark" className="text-cool underline underline-offset-4">Benchmark</a> page).
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cool">07 · Digital Twin</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The 3D view is a model-based visualisation of the analysed state, not a camera view of a real machine. Fault
            location is highlighted only when the evidence supports it. Pulse rates are visually slowed.
          </p>
        </section>

        <section className="border border-hairline bg-surface p-5 rounded-[2px] md:col-span-2">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ember">08 · Limits</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            No live sensors, no factory validation, and cost and time-scale values are assumed. Results on one benchmark
            may not transfer to other machines, speeds or loads.
          </p>
        </section>
      </div>
    </main>
  );
}
