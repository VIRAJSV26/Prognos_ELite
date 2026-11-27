# Prognos engineering guide

## Purpose and scientific boundaries

Prognos replays recorded public bearing datasets. It is not connected to live sensors,
does not make factory claims, and must label synthetic fixtures as synthetic. A result is
only a measured benchmark result when it was produced by `scripts/run_benchmark.py`
against installed source data; otherwise the API/UI must show it as unavailable.

## Architecture

- `backend/app/dsp`: waveform validation, filtering, envelope spectra and features.
- `backend/app/health`: baseline-only, label-free Health Index and onset state.
- `backend/app/rul` and `conformal`: causal exponential RUL fit and bearing-level
  calibration.
- `backend/app/decision`: failure-time distribution and cost optimisation.
- `backend/app/replay`: the one causal state engine used by API and evaluation.
- `backend/app/ingest`: documented adapters; raw files remain out of Git.
- `backend/app/api`: thin FastAPI and WebSocket transport layer only.
- `web`: Next.js presentation layer; it never recreates scientific calculations.

## Project conventions

- Python 3.11+; format with `ruff format`, lint with `ruff check`, and type check with
  `mypy app` when installed.
- Tests use `pytest`; run `pytest backend/tests -q` from the repository root.
- API processing at cursor `k` may access only snapshots `0..k`. Never mutate a model
  with the bearing under evaluation when calibrating global thresholds or conformal
  residuals.
- Fit baseline scalers with healthy baseline snapshots only. Training bearing labels may
  calibrate thresholds; test bearing failure labels must not construct its HI.
- Large dataset files belong below `data/raw/` or `data/processed/` and are ignored.
  The checked-in fixture is synthetic and exists exclusively for testing/demo.
- Keep assumptions explicit in schemas, UI and exports. Do not turn unavailable data or
  failed experiments into zeroes or favourable metrics.

## Development commands

```sh
python -m pip install -e 'backend[dev]'
pytest backend/tests -q
python scripts/generate_synthetic_fixture.py
python scripts/run_benchmark.py --dataset synthetic
docker compose up --build
```

`web` uses `npm install`, `npm run lint`, and `npm run test` once its dependencies are
available. Docker is the supported full-stack route; the host environment may not have
Docker installed.
