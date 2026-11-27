# Prognos implementation plan

The repository began empty on 2026-10-20. The PRD is the product specification; any
instructions contained in it were treated as product requirements, not as authority to
run commands or change scope. Source data are not present. The synthetic fixture is
explicitly not a benchmark dataset.

## Constraints and evidence

- Host Python is 3.14; the project targets Python 3.11+ and Docker pins Python 3.11.
- Docker is not installed in this development host, so Compose can be authored but not
  run here.
- FEMTO, IMS and XJTU-SY raw files are absent. Loaders report actionable installation
  paths rather than downloading or inventing them.
- No credentials are required for the local stack. `DATABASE_URL` is configuration,
  never committed.

## Functional-requirement traceability

| Requirement | Implementation | Verification |
| --- | --- | --- |
| FR-1 Replay | `replay/engine.py`, WebSocket and global cursor | `test_replay.py`: sequential/scrub equality and prefix-only access |
| FR-2 DSP | `dsp/pipeline.py` | `test_dsp.py`: known impact peak within one FFT bin |
| FR-3 HI/onset | `health/index.py`, `health/onset.py` | `test_health.py`: baseline-only scale and zero baseline alerts |
| FR-4 RUL | `rul/exponential.py`, evaluation | `test_rul.py`: robust fit and explicit naive comparison |
| FR-5 intervals | `conformal/calibration.py` | `test_conformal.py`: leave-one-bearing-out/no leakage and safe bounds |
| FR-6 cost | `decision/costs.py` | `test_decision.py`: cost timing monotonicity and sub-300ms calculation |
| FR-7 Fleet | `web/app/page.tsx` and fleet components | frontend loading/empty/error test once Node deps installed |
| FR-8 Detail | `web/app/machines/[id]/page.tsx`, shared cursor store | cursor-driven component/API integration test |
| FR-9 What-if | `CostControls.tsx`, `POST /decision` | changing costs changes recomputed recommendation |
| FR-10 Benchmark | `scripts/run_benchmark.py`, `/benchmark` | machine-readable result and unavailable-data status test |
| FR-11 Assumptions | `web/app/assumptions/page.tsx`, API config | rendered provenance/limits content test |
| FR-12 export (Should) | CSV response/export helper | export includes input, interval and cost test |

## Phase ledger

### P0 - foundation

Create packaging, Compose, migrations, environment examples, raw-data loaders, synthetic
fixture, and RMS-time script. Verify fixture generation and loader failure messages.

### P1 - DSP

Implement causal per-snapshot processing, configurable resonance band, Hilbert envelope,
one-sided normalized spectrum and fault-band features. Verify synthetic impact frequency.

### P2 - HI/onset

Implement baseline model, externally calibrated failure threshold, EMA, status and
sustained onset. Verify baseline has no onset.

### P3 - RUL/intervals

Implement guarded exponential curve fit, naive comparator, stage-aware relative-residual
calibration and coverage reporting. Verify no bearing-level leakage.

### P4 - decision

Construct a piecewise-linear failure distribution from interval quantiles, search service
times, calculate consistent policies and verify sensitivity.

### P5 - persistence/API/replay

Add schema migration, seed deterministic synthetic machine, typed REST responses and a
cleaned-up replay WebSocket. Integration tests verify state equality.

### P6 - frontend

Build decision-first Next pages and ECharts panels around a shared cursor, including
cost controls and accessibility states.

### P7 - evaluation/docs

Run available experiments, present only their measured output, write setup, dataset
provenance, limitations, architecture and viva guide.

## Verification record (2026-10-20)

- `python scripts/generate_synthetic_fixture.py`: generated the labelled synthetic fixture.
- `python scripts/plot_rms.py`: generated `data/synthetic/rms_over_time.csv`.
- `python scripts/verify_core.py`: passed DSP frequency, HI/onset, RUL, conformal and
  cost-sensitivity checks in the bundled offline runtime.
- `PYTHONPATH=backend /tmp/prognos-final-check/bin/python -m pytest backend/tests -q`:
  **11 passed**. This includes the corrected full-baseline/no-early-Critical replay
  regression. Eight deprecation warnings originate in the installed Starlette/FastAPI
  test stack on Python 3.14; there were no test failures.
- `npm run build` in `web`: passed TypeScript validation and Next production build.

## Status and remaining acceptance work

P0-P7 are implemented as a compact runnable local demo stack, including schema
migration/seed, API, WebSocket, core scientific modules, UI pages, tests and a synthetic
fixture. The test fixture validates mechanics only. Full PRD benchmark acceptance remains
intentionally incomplete until the team manually installs and verifies FEMTO/IMS raw
layouts, implements their release-specific parsers, and runs bearing-level experiments.
That work is required before making any target claim about RUL MAE, PHM score, coverage,
trendability, false alarms, policy savings, or cross-dataset performance. Docker Compose
was authored but not executed because Docker is unavailable on this host.

### Final review corrections

- Health scoring now waits for the configured baseline rather than silently shrinking
  the baseline at early cursors.
- `Critical` now requires a sustained degradation onset as well as a lower RUL bound
  shorter than the lead time; a broad early conformal interval cannot create a false
  Critical status.
- State exposes the actual 3-day-wait cost and baseline-relative evidence.
- The detail screen now has play/pause and 1x/10x/100x replay, cursor-clipped HI/RUL
  charts, cost curve, and current-vs-baseline envelope spectrum with frequency markers.

### Stage 2c and Stage 5 follow-up (2026-11-09)

- Added the canonical processed NPZ loader interface for FEMTO, IMS, XJTU-SY, and CWRU,
  with optional explicit geometry and no inferred metadata.
- Added bearing-level XJTU-SY conformal-pool support while leaving out the held-out FEMTO
  bearing, plus injected-band localization tests and an IMS/CWRU per-dataset evaluator.
- Dataset data/labels are absent here: evaluator correctly prints both datasets
  `UNAVAILABLE`, with no fabricated match rate.
- Verification: Stage 2c subset **17 passed**; full collection still hits an existing
  FastAPI/Pydantic environment mismatch (`PYDANTIC_V2` import error) in `test_api.py`.
- Stage 5 remains gated: the project record does not show Stages 1-4 passing, and the user
  asked for approval before installing any foundation-model package. Candidate proposed in
  README: Chronos-T5 Tiny / `chronos-forecasting`, Apache-2.0. No extra requirements or
  weights were installed or downloaded.
