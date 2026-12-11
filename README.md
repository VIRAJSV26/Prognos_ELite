# Prognos - Predictive Maintenance Analytics

Prognos is a KLE Institute of Technology CSE (Group C11) software-only predictive
maintenance project. It replays recorded bearing vibration snapshots through a causal
signal-processing, health, RUL, uncertainty and cost-decision pipeline. It does **not**
connect to live sensors or claim real-factory validation.

## Fast local start

The simplest demo path uses deterministic physics-inspired synthetic data (never
benchmark measurements) and does not require PostgreSQL or Docker:

```sh
make seed && make dev
```

Open `http://127.0.0.1:3000`. The API listens on `http://127.0.0.1:8000` and docs are at
`/docs`. Stop both development servers with Ctrl-C. If you already created the virtual
environment and installed web dependencies, the five commands that matter are:
`make seed`, `make dev`, `pytest backend/tests -q`, `npm run build` (from `frontend-v2/`), and
`python scripts/run_benchmark.py --dataset femto` (after installing verified raw data).
`make seed` creates six machine fixtures labeled **SYNTHETIC**.

```sh
cp .env.example .env
docker compose up --build
```

Then open `http://localhost:3000`; FastAPI documentation is at
`http://localhost:8000/docs`. Docker is not installed on the development host that
created this repository, so this command has not been executed here.

For backend-only development:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -e 'backend[dev]'
.venv/bin/python scripts/generate_synthetic_fixture.py
.venv/bin/python -m pytest backend/tests -q
PYTHONPATH=backend .venv/bin/python -m uvicorn app.api.main:app --reload
```

## Dataset installation and provenance

Raw source data are intentionally absent from Git (`data/raw/` is ignored). Manually
download and retain the original README/license before preprocessing:

- **IEEE PHM 2012 / FEMTO-ST PRONOSTIA**: challenge training/test archives, expected
  25.6 kHz, 2,560 samples/snapshot, horizontal/vertical channels, 10-second cadence.
- **NASA IMS Bearing**: NASA Prognostics Data Repository release, expected 20 kHz,
  20,480 samples/snapshot and roughly 10-minute cadence; channel layout differs by test.
- **XJTU-SY**: optional calibration extension. Verify release-specific channel layout.
- **CWRU**: Case Western Reserve University Bearing Data Center recordings and original
  download documentation (normal and single-point drive-end/fan-end files). Keep the
  source data and RPM metadata together.

Place verified files under `data/raw/femto`, `data/raw/ims`, or `data/raw/xjtu_sy`, then
run `python scripts/preprocess_dataset.py --source femto`. The parser stops rather than
assume a layout because a wrong channel, sampling frequency or bearing geometry would
invalidate the science. Dataset-specific references belong in the final report alongside
the exact release used.

Official/source pages: [NASA IMS download record](https://catalog.data.gov/dataset/ims-bearings),
[XJTU-SY dataset release](https://github.com/WangBiaoXJTU/xjtu-sy-bearing-datasets),
[CWRU Bearing Data Center downloads](https://engineering.case.edu/bearingdatacenter/download-data-file),
and the [NASA Prognostics Data Repository](https://www.nasa.gov/intelligent-systems-division/discovery-and-systems-health/pcoe/pcoe-data-set-repository/)
for FEMTO/PRONOSTIA access information.

For the Stage 2c adapters, keep source archives in `data/raw/{xjtu_sy,cwru}/`. The
loaders read validated intermediate files from `data/processed/{xjtu_sy,cwru}/`; each
`<bearing_id>.npz` must contain `samples` with shape `[snapshot, sample]` and
`sample_rate_hz`, and may contain `snapshot_interval_seconds`, `channels`, and explicit
`bpfo_hz`, `bpfi_hz`, `bsf_hz`, `ftf_hz`. Geometry values are never inferred. Put the
source-documentation labels for localization in `data/processed/{ims,cwru}/labels.csv`
with columns `bearing_id,true_component` and values `bpfo`, `bpfi`, `bsf`, or `unresolved`.
For IMS, use the failed component documented for that test; for CWRU, use the component
identified in its bearing/fault metadata. Run:

```sh
PYTHONPATH=backend .venv/bin/python validation/localisation_eval.py
```

The script prints `UNAVAILABLE` until the respective NPZs and label files exist. It scores
at bearing level, uses the first 20 snapshots as baseline, and excludes bearings without
explicit frequency geometry from the match-rate denominator.

The checked-in `data/synthetic/bearing_synthetic_001.npz` is a deterministic fault-like
fixture. It is for offline UI/tests only and produces no published benchmark metrics.

## Algorithms and assumptions

Each snapshot is band-pass filtered, Hilbert-enveloped and envelope-FFT transformed. It
extracts RMS, kurtosis, crest factor, broadband energy and (when geometry is known) ±5%
fault bands. The Health Index uses only that bearing's initial baseline; its terminal
threshold comes from other training bearings. RUL is a guarded trailing-window
exponential fit with explicit naive fallback. Relative-residual conformal intervals are
stage aware and bearing-level. Cost optimisation uses a documented piecewise-linear
failure-time distribution.

XJTU-SY snapshots are an optional extra bearing pool for conformal calibration. They do
not replace leave-one-bearing-out calibration. CWRU is used for labelled localization
validation only; its seeded defects are not used to claim natural-wear generalization.

Time conversion is currently one snapshot = one simulated operating hour, a visible
assumption. The ₹15,000 / ₹1,20,000 / ₹40,000 per hour cost defaults and 2/12 hour
downtime are illustrative, user-editable values, not measured factory costs.

## Reproducible evaluation

```sh
.venv/bin/python scripts/run_benchmark.py --dataset synthetic
.venv/bin/python scripts/run_benchmark.py --dataset femto
```

The second command deliberately fails cleanly until verified source files and their raw
parser are installed. Once data adapters are completed, evaluate bearing-level splits,
leave-one-bearing-out calibration and write actual MAE, PHM score, coverage, trendability,
false alarms, lead time, policy cost and IMS-transfer results. The UI keeps unavailable
results unavailable rather than fabricating targets.

## Viva guide

1. Explain why the UI says replay: public recorded snapshots are streamed deterministically.
2. Trace `waveform -> envelope -> features -> baseline-only HI -> onset -> RUL -> interval -> cost`.
3. Defend leakage prevention: cursor `k` processes only `0..k`; calibration excludes the
   evaluated bearing.
4. Explain the 90% interval as empirical marginal calibration with limited bearing data,
   not a guarantee.
5. Explain the recommendation as optimal only under visible illustrative costs and the
   specified failure distribution.
6. State limitations: missing verified benchmark raw data, synthetic demo, arbitrary
   time scale, small conformal sample and no live-factory validation.

## Dependency licenses and optional model

No code was copied from third-party repositories. The direct runtime dependencies in
`backend/pyproject.toml` are FastAPI (MIT), Uvicorn (BSD-3-Clause), Pydantic (MIT), NumPy
(BSD-3-Clause), SciPy (BSD-3-Clause), pandas (BSD-3-Clause), and scikit-learn (BSD-3-Clause). Backend
development dependencies are pytest (MIT), pytest-cov (MIT), HTTPX (BSD-3-Clause), Ruff
(MIT), and mypy (MIT). The direct web dependencies in `web/package.json` are Next.js,
React, React DOM, TanStack Query, TanStack Table, and echarts-for-react (MIT); ECharts
(Apache-2.0); Lucide React (ISC); TypeScript and its type packages are Apache-2.0 or MIT
as declared in their package metadata. Transitive notices are retained by the package
lockfiles and package distributions; check the installed package metadata for the exact
version license before redistribution.

The base app has no pretrained model dependency and downloads no model weights. A
possible optional challenger is Amazon Chronos-T5 Tiny: 8M parameters, `chronos-forecasting`
inference package and model card list Apache-2.0. It would still require PyTorch and
Transformers, and its checkpoint must be placed/downloaded separately under
`data/models/chronos-t5-tiny/` (ignored by Git). Stage 5 is not activated or installed:
first complete and pass Stages 1-4, then approve adding the optional dependency and
obtaining model weights. [Chronos project and license](https://github.com/amazon-science/chronos-forecasting),
[Chronos-T5 Tiny model card](https://huggingface.co/amazon/chronos-t5-tiny).

### Optional Stage 5 challenger

The experimental Chronos-T5 Tiny challenger is now wired through the same conformal
interval and cost-decision path as the exponential method. It is intentionally absent
from the core environment. Its API status is `challenger_not_installed` until both the
optional package and a local checkpoint exist:

```sh
.venv/bin/python -m pip install -r requirements-extra.txt
# Copy a separately obtained Chronos-T5 Tiny checkpoint to:
# data/models/chronos-t5-tiny/
```

The application never downloads weights. The benchmark labels this method
**experimental** and reports no model comparison values until the same bearing-level
experiment has measured both methods.
