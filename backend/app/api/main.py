from __future__ import annotations
import asyncio
import json
from pathlib import Path
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse

from app.domain import BearingGeometry, CostProfile
from app.replay import ReplayEngine
from app.schemas.api import CostInput, DecisionRequest

ROOT = Path(__file__).resolve().parents[3]
FIXTURE_DIR = ROOT / "data" / "synthetic"
app = FastAPI(title="Prognos API", version="0.1.0", description="Replay-only public-benchmark predictive-maintenance analytics.")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"], allow_methods=["*"], allow_headers=["*"])

MACHINES = {f"synthetic-{i:03d}": f"Demo Pump P-{102+i}" for i in range(1, 7)}
_ENGINES: dict[str, ReplayEngine] = {}


def engine(machine_id: str = "synthetic-001") -> ReplayEngine:
    if machine_id not in MACHINES:
        raise HTTPException(404, "Machine not found")
    if machine_id in _ENGINES:
        return _ENGINES[machine_id]
    fixture = FIXTURE_DIR / f"bearing_{machine_id.replace('-', '_')}.npz"
    if not fixture.exists():
        raise HTTPException(503, "Synthetic fixture missing. Run scripts/generate_synthetic_fixture.py. No public benchmark data is installed.")
    import numpy as np
    data = np.load(fixture)
    _ENGINES[machine_id] = ReplayEngine(data["samples"], float(data["sample_rate_hz"]), geometry=BearingGeometry(bpfo=float(data["fault_hz"])), time_scale_hours=1)
    return _ENGINES[machine_id]


def profile(c: CostInput) -> CostProfile:
    return CostProfile(c.planned, c.failure, c.downtime_per_hour, c.planned_hours, c.unplanned_hours)


@app.get("/machines")
def machines():
    return [{"id": mid, "name": name, "source_bearing": "SYNTHETIC simulator fixture - not benchmark", "snapshot_count": len(engine(mid).samples), "state": engine(mid).state(len(engine(mid).samples) - 1)} for mid, name in MACHINES.items()]


@app.get("/machines/{machine_id}/state")
def machine_state(machine_id: str, asof: int = 0):
    e = engine(machine_id)
    try:
        return e.state(asof)
    except IndexError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/machines/{machine_id}/timeline")
def timeline(machine_id: str):
    return engine(machine_id).timeline()


@app.get("/machines/{machine_id}/snapshots/{cursor}/spectrum")
def spectrum(machine_id: str, cursor: int):
    try:
        return engine(machine_id).spectrum(cursor)
    except IndexError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/decision")
def decision(request: DecisionRequest):
    state = engine(request.machine_id).state(request.asof, profile(request))
    return {"machine_id": request.machine_id, **state}


@app.get("/benchmark")
def benchmark():
    return {"status": "unavailable", "reason": "FEMTO/IMS/XJTU-SY raw data are not installed. This API will not fabricate benchmark metrics.", "synthetic_fixture": True}


@app.get("/api/health")
def api_health():
    """Return API readiness and synthetic fixture availability."""
    return {"status": "ok", "machine_count": len(MACHINES), "source": "SYNTHETIC"}


@app.get("/api/machines")
def api_machines():
    """Return current causal states for seeded demo machines."""
    return machines()


@app.get("/api/machines/{machine_id}/timeline")
def api_timeline(machine_id: str):
    """Return deterministic cursor states for one bearing."""
    return timeline(machine_id)


@app.get("/api/machines/{machine_id}/snapshot/{cursor}")
def api_snapshot(machine_id: str, cursor: int):
    """Return waveform and spectrum at a selected cursor."""
    e = engine(machine_id)
    try:
        state = e.state(cursor)
        data = __import__("numpy").load(FIXTURE_DIR / f"bearing_{machine_id.replace('-', '_')}.npz")
        spectrum_data = e.spectrum(cursor)
        return {"state": state, "waveform": data["samples"][cursor].tolist(), "envelope_spectrum": spectrum_data}
    except IndexError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/decision")
def api_decision(request: DecisionRequest):
    """Recompute a decision at the requested causal cursor and costs."""
    return decision(request)


@app.get("/api/benchmark")
def api_benchmark():
    """Report benchmark availability without inventing measurements."""
    return benchmark()


@app.get("/machines/{machine_id}/export", response_class=PlainTextResponse)
def export_recommendation(machine_id: str, asof: int = 0):
    """CSV export tied to the supplied causal cursor (FR-12)."""
    state = engine(machine_id).state(asof)
    fields = ("cursor", "status", "rul_lower_hours", "rul_median_hours", "rul_upper_hours", "recommended_service_at_hours", "expected_cost")
    return PlainTextResponse(",".join(fields) + "\n" + ",".join(str(state[name]) for name in fields), headers={"Content-Disposition": f'attachment; filename="{machine_id}-recommendation.csv"'})


@app.websocket("/replay/{machine_id}")
async def replay(websocket: WebSocket, machine_id: str):
    await websocket.accept()
    if machine_id not in MACHINES:
        await websocket.send_json({"error": "Machine not found"})
        await websocket.close(code=1008)
        return
    e, cursor, paused, speed = engine(), 0, False, 1
    try:
        while True:
            await websocket.send_json(e.state(cursor))
            try:
                command = await asyncio.wait_for(websocket.receive_json(), timeout=.25 / speed)
                paused = command.get("action") == "pause" if command.get("action") in {"pause", "play"} else paused
                if command.get("action") == "play": paused = False
                if command.get("action") == "seek": cursor = max(0, min(int(command.get("cursor", cursor)), len(e.samples) - 1))
                if command.get("action") == "speed": speed = int(command.get("speed", 1)) if int(command.get("speed", 1)) in {1, 10, 100} else speed
            except TimeoutError:
                if not paused: cursor = min(cursor + 1, len(e.samples) - 1)
    except WebSocketDisconnect:
        return
