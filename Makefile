.PHONY: seed dev benchmark

seed:
	@test -x .venv/bin/python || (python3 -m venv .venv && .venv/bin/python -m pip install -e 'backend[dev]')
	.venv/bin/python scripts/generate_synthetic_fixture.py

benchmark:
	PYTHONPATH=backend .venv/bin/python scripts/run_benchmark.py --dataset femto --seed 42

dev:
	@test -x .venv/bin/uvicorn || (echo "Run make seed first to create the Python environment."; exit 1)
	@test -d frontend-v2/node_modules || (cd frontend-v2 && npm install)
	@set -m; PYTHONPATH=backend .venv/bin/python -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000 & api=$$!; \
	  (cd frontend-v2 && NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 npm run dev -- --hostname 127.0.0.1 --port 3000) & web=$$!; \
	  trap 'kill $$api $$web 2>/dev/null || true' INT TERM EXIT; wait
