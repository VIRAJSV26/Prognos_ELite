# Prognos repository audit

**Scope:** read-only architecture and failure audit, 2026-11-09. This document is the only file added for Stage 1. No application code or existing files were changed.

## Assumptions and interpretation

1. The pasted request is the active specification. Stage 1 says to write this audit and then stop; I will wait for explicit approval before Stage 2.
2. The file tree below covers source/config/data artifacts while excluding generated caches, `.venv`, `node_modules`, `.next`, and Git internals. The checked-in NumPy fixture is synthetic, not benchmark data.
3. The earlier “Fleet unavailable” screenshot refers to a prior observed state. After the environment was repaired and API became reachable, the fleet rendered a synthetic machine.
4. This checkout has no `docs/PRD.md`; available guidance is `docs/IMPLEMENTATION_PLAN.md`, `AGENTS.md`, and `README.md`. The PRD referenced by the pasted request cannot be compared until supplied.

## File tree, approximate lines, and purpose

Counts are physical lines, excluding generated files. The `.npz` fixture is binary, so its newline count has no source-code meaning.

```text
.env.example (5)                         environment defaults
.gitignore (15)                           ignored data/build/environment paths
AGENTS.md (49)                            repository engineering instructions
README.md (141)                           setup, architecture and limitations
docs/IMPLEMENTATION_PLAN.md (124)          current phase plan and requirement mapping

backend/
  Dockerfile (8)                           API container build
  pyproject.toml (29)                      Python dependencies/tooling
  migrations/001_initial.sql (38)          PostgreSQL schema
  app/__init__.py (1)                      package marker
  app/domain.py (64)                       shared domain types/defaults
  app/api/__init__.py (3)                  API package import
  app/api/main.py (108)                    FastAPI routes and replay transport
  app/conformal/__init__.py (3)             calibration package export
  app/conformal/calibration.py (80)         residual calibration and intervals
  app/db/__init__.py (1)                   database package marker
  app/db/models.py (25)                    SQLAlchemy entities
  app/decision/__init__.py (3)              decision package export
  app/decision/costs.py (64)                cost optimization and policy calculation
  app/dsp/__init__.py (3)                   DSP package export
  app/dsp/pipeline.py (87)                 filtering, envelope, spectrum and features
  app/health/__init__.py (4)                health package exports
  app/health/index.py (55)                 baseline-normalized Health Index
  app/health/onset.py (21)                 sustained onset detection
  app/ingest/__init__.py (4)                ingest package exports
  app/ingest/data_loader.py (140)           dataset discovery/format adapters
  app/ingest/loaders.py (51)                dataset loader interfaces
  app/ingest/localisation.py (41)           fault-frequency evidence mapping
  app/replay/__init__.py (3)                replay package export
  app/replay/engine.py (114)                causal per-bearing replay state
  app/rul/__init__.py (3)                   RUL fit and fallback
  app/rul/exponential.py (59)              exponential RUL model
  app/schemas/__init__.py (3)                API schema exports
  app/schemas/api.py (27)                   request schemas
  tests/conftest.py (15)                    shared fixtures
  tests/test_api.py (16)                    API route tests
  tests/test_conformal.py (20)              conformal tests
  tests/test_decision.py (16)               cost tests
  tests/test_dsp.py (23)                    signal-processing tests
  tests/test_health.py (16)                 HI/onset tests
  tests/test_localisation.py (42)           localisation tests
  tests/test_replay.py (26)                 causal replay tests
  tests/test_rul.py (17)                   RUL tests

data/
  raw/.gitkeep (1)                          no public raw dataset installed
  processed/.gitkeep (1)                    processed-data placeholder
  processed/benchmark_results.json (6)       unavailable/placeholder benchmark metadata
  synthetic/bearing_synthetic_001.npz       deterministic synthetic fixture
  synthetic/rms_over_time.csv (71)           synthetic RMS plot input

scripts/
  generate_synthetic_fixture.py (36)         labeled synthetic fixture generator
  migrate.py (16)                            apply SQL migration
  plot_rms.py (14)                           RMS plotting command
  preprocess_dataset.py (21)                 preprocessing entry point
  run_benchmark.py (23)                      benchmark command entry point
  verify_core.py (29)                        direct core checks
validation/localisation_eval.py (87)         dataset evidence evaluation/report
docker-compose.yml (32)                      PostgreSQL + API + web orchestration

web/
  Dockerfile (8)                             Next.js container build
  package.json (7)                           frontend scripts/dependencies
  package-lock.json (627)                    locked frontend dependency graph
  next.config.mjs (2)                         Next.js configuration
  next-env.d.ts (5)                           generated TypeScript declarations
  tsconfig.json (35)                          TypeScript configuration
  app/layout.tsx (6)                          global app shell
  app/styles.css (2)                          global styles
  app/page.tsx (13)                           fleet and fetch-error fallback
  app/benchmark/page.tsx (2)                  benchmark unavailable/error view
  app/assumptions/page.tsx (1)                static assumptions content
  app/machines/[id]/page.tsx (70)              machine detail and cursor controls
  components/CostControls.tsx (4)             cost input controls
  components/RulChart.tsx (12)                RUL chart
  components/ScientificChart.tsx (5)          shared chart wrapper
  components/SpectrumChart.tsx (11)           envelope-spectrum chart
  components/StateCard.tsx (4)                state summary card
  lib/api.ts (14)                              API URL and fetch helper/types
```

## Runtime error audit

### `/` and `/benchmark`: `TypeError: fetch failed`

**Root cause confirmed:** `getJson()` in `web/lib/api.ts:1-4` defaults to `http://localhost:8000`; `web/app/page.tsx` and `web/app/benchmark/page.tsx` call it during server rendering. If the API is not listening at that address, fetch rejects and the pages render their error state. Starting only the frontend cannot populate these pages.

**Observed environment evidence:** API startup initially failed with `ImportError: cannot import name 'PYDANTIC_V2' from fastapi._compat`; Docker was unavailable (`docker: command not found`). Recreating the local `.venv` repaired the Python imports. Uvicorn then reported port 8000 occupied, while shell `curl` could not connect to it or to the API process launched at 8001. The in-app browser subsequently rendered a synthetic machine, so browser and shell network observations did not consistently agree. Conclusion: API reachability from the Next server is the confirmed proximate cause; the process occupying port 8000 and exact OS networking cause are unresolved and must not be asserted.

**URL/config defect confirmed:** `web/lib/api.ts` reads `NEXT_PUBLIC_API_BASE`; the target specifies one `NEXT_PUBLIC_API_URL`. `docker-compose.yml` sets the former to `http://localhost:8000`. In a web container, `localhost` refers to that container, not the `api` service. This configuration is therefore host-layout dependent. Use service DNS for server-side fetches or a same-origin proxy.

**CORS is a secondary risk, not the server-render root cause:** `backend/app/api/main.py:15` allows only `http://localhost:3000`, while the observed origin is `http://127.0.0.1:3000`. Server-component fetches are not governed by browser CORS, so this does not explain the fleet SSR failure; browser-side machine requests may be blocked.

**Fixture/benchmark:** API `engine()` returns 503 if `data/synthetic/bearing_synthetic_001.npz` is missing (`backend/app/api/main.py:18-21`). It was present after the fixture generation command, so missing fixture was not the observed cause. `/benchmark` intentionally says unavailable when public raw data are absent; that is truthful, distinct from `fetch failed`.

### `/assumptions`: plain text card

This is expected from `web/app/assumptions/page.tsx`: a static component puts its content in one panel and has no API call. It is not a runtime exception; it does not yet implement the requested grouped, scannable provenance experience.

## Simplification/deletion candidates (approval required)

No files have been deleted. These candidates require confirmation before removal:

1. **Database infrastructure:** `backend/app/db/`, `backend/migrations/`, `scripts/migrate.py`, the PostgreSQL service in `docker-compose.yml`, and DB dependencies in `backend/pyproject.toml`. Routes do not use the ORM and target architecture removes the DB server. Check external reliance first.
2. **Duplicate loader surfaces:** `backend/app/ingest/loaders.py` overlaps `backend/app/ingest/data_loader.py`. Consolidate only after reviewing imports/tests; target retains one flat `data_loader.py`.
3. **Package shims and nested layout:** `__init__.py` files under `backend/app/{api,conformal,decision,dsp,health,ingest,replay,rul,schemas}` are candidates as part of a flat-module migration, but removal requires updating imports and tests.
4. **Small command wrappers:** `scripts/preprocess_dataset.py`, `scripts/run_benchmark.py`, and `scripts/verify_core.py` may be consolidated only after checking their functions and documentation. Keep reproducible commands.
5. **Database configuration:** `.env.example` DB URL, ORM models and SQL migration become unnecessary only if DB removal is approved.
6. **Generated state:** `.pytest_cache`, Python `__pycache__`, `backend/prognos.egg-info`, `web/.next`, and `web/node_modules` are generated local files, not source deletion candidates. They were excluded from the tree.

## Migration plan

1. Define `make seed && make dev`, deterministic API startup and health endpoint. Seed at least six explicitly labeled simulator bearings when no real raw dataset exists. **Verify:** clean setup runs the command; `/api/health` responds; `/api/machines` returns 6+ SYNTHETIC machines.
2. With approval, consolidate Python modules into the requested flat layout and generate one JSON timeline artifact per bearing. Preserve cursor causality. **Verify:** direct seek to k equals replay through k; known-answer simulator DSP/HI/RUL/cost tests; no future sample influence.
3. Adopt the `/api/*` contract; frontend loads each timeline once and replays locally. Centralize `NEXT_PUBLIC_API_URL`; add retry and exact API-start command to error state; label all synthetic/real sources. **Verify:** API schema checks, frontend build, browser evidence for fleet/detail/benchmark and no console errors.
4. Remove unused PostgreSQL support only after explicit approval and import/test review. Update README to five essential commands and enumerate removed files. **Verify:** no stale imports/config; relevant tests and build pass.
5. Implement the precision-instrument UI and accessible grouped assumptions. Add the parametric twin after causal pipeline and UI stabilize. **Verify:** 1440px/1024px captures, accessibility audit, cursor-linked twin; simulator injected fault tests localize outer race, inner race and roller, while unknown geometry remains unresolved.

## Approval boundary

Stage 1 is complete. No implementation refactor or deletion was performed. Please approve the migration plan and specify which deletion candidates to include; then I can proceed to Stage 2. EOF
