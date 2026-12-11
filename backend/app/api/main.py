from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse

from app.domain import BearingGeometry, CostProfile
from app.replay import ReplayEngine
from app.schemas.api import CostInput, DecisionRequest

ROOT = Path(__file__).resolve().parents[3]
FIXTURE_DIR = ROOT / "data" / "synthetic"
app = FastAPI(title="Prognos API", version="0.1.0", description="Replay-only public-benchmark predictive-maintenance analytics.")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"], allow_methods=["*"], allow_headers=["*"])

DEFAULT_FLEET_ASOF = 48
MACHINES = {f"synthetic-{i:03d}": f"Demo Pump P-{102+i}" for i in range(1, 7)}
PRESET_METADATA = {
    "preset_name": "SKF 6205-2RS · 3600 RPM (SYNTHETIC)",
    "data_source": "SYNTHETIC",
    "rpm": 3600.0,
    "bore_mm": 25.0,
    "outer_diameter_mm": 52.0,
    "pitch_diameter_mm": 37.5,
    "roller_diameter_mm": 7.5,
    "roller_count": 10,
    "contact_angle_deg": 0.0,
}
_ENGINES: dict[str, ReplayEngine] = {}


def _machine_meta(machine_id: str) -> dict:
    return {
        "machine_id": machine_id,
        "name": MACHINES[machine_id],
        "source_bearing": f"SYNTHETIC · {PRESET_METADATA['preset_name']}",
        **PRESET_METADATA,
    }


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
    bpfo = float(data["bpfo_hz"]) if "bpfo_hz" in data else float(data["fault_hz"])
    bpfi = float(data["bpfi_hz"]) if "bpfi_hz" in data else None
    bsf = float(data["bsf_hz"]) if "bsf_hz" in data else None
    ftf = float(data["ftf_hz"]) if "ftf_hz" in data else None
    _ENGINES[machine_id] = ReplayEngine(
        data["samples"],
        float(data["sample_rate_hz"]),
        geometry=BearingGeometry(bpfo=bpfo, bpfi=bpfi, bsf=bsf, ftf=ftf),
        time_scale_hours=1,
    )
    return _ENGINES[machine_id]


def profile(c: CostInput) -> CostProfile:
    return CostProfile(c.planned, c.failure, c.downtime_per_hour, c.planned_hours, c.unplanned_hours)


@app.get("/machines")
def machines(asof: int = DEFAULT_FLEET_ASOF):
    return [
        {
            "id": mid,
            "name": name,
            "source_bearing": f"SYNTHETIC · {PRESET_METADATA['preset_name']}",
            "preset_name": PRESET_METADATA["preset_name"],
            "data_source": PRESET_METADATA["data_source"],
            "fleet_asof": asof,
            "snapshot_count": len(engine(mid).samples),
            "state": {**_machine_meta(mid), **engine(mid).state(asof)},
        }
        for mid, name in MACHINES.items()
    ]


@app.get("/machines/{machine_id}/state")
def machine_state(machine_id: str, asof: int = 0):
    e = engine(machine_id)
    try:
        return {**_machine_meta(machine_id), **e.state(asof)}
    except IndexError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/machines/{machine_id}/timeline")
def timeline(machine_id: str):
    meta = _machine_meta(machine_id)
    return [{**meta, **s} for s in engine(machine_id).timeline()]


@app.get("/machines/{machine_id}/snapshots/{cursor}/spectrum")
def spectrum(machine_id: str, cursor: int):
    try:
        return engine(machine_id).spectrum(cursor)
    except IndexError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/decision")
def decision(request: DecisionRequest):
    state = engine(request.machine_id).state(request.asof, profile(request), request.rul_method)
    return {**_machine_meta(request.machine_id), **state}


@app.post("/api/machines/{machine_id}/timeline_decision")
def api_timeline_decision(
    machine_id: str,
    costs: CostInput,
    rul_method: str = "exponential",
    maintenance_cursor: int | None = None,
):
    """Compute all replay cursor states in one batch (preserving pre-maintenance history)."""
    e = engine(machine_id)
    meta = _machine_meta(machine_id)
    cost_profile = profile(costs)
    return [
        {
            **meta,
            **e.state(
                i,
                cost_profile,
                rul_method,
                maintenance_cursor=maintenance_cursor if (maintenance_cursor is not None and i >= maintenance_cursor) else None,
            ),
        }
        for i in range(len(e.samples))
    ]


@app.get("/api/machines/{machine_id}/export_trajectory")
def export_trajectory(machine_id: str, asof: int = 48, format: str = "csv", maintenance_cursor: int | None = None):
    """Export causal trajectory table (snapshots 0..asof only) with bounds, actions, and cost inputs."""
    e = engine(machine_id)
    if not 0 <= asof < len(e.samples):
        raise HTTPException(422, "asof outside replay range")
    meta = _machine_meta(machine_id)
    cost_profile = CostProfile()
    rows = []
    for k in range(asof + 1):
        st = e.state(
            k,
            cost_profile,
            maintenance_cursor=maintenance_cursor if (maintenance_cursor is not None and k >= maintenance_cursor) else None,
        )
        action = (
            "Continue baseline"
            if st["recommended_service_at_hours"] is None
            else f"Service at hour {st['recommended_service_at_hours']:.1f}"
        )
        rows.append({
            "snapshot_k": k,
            "asof_hours": st["asof_hours"],
            "status": st["status"],
            "health_index": st["health_index"],
            "rul_lower_hours": st["rul_lower_hours"],
            "rul_median_hours": st["rul_median_hours"],
            "rul_upper_hours": st["rul_upper_hours"],
            "recommended_service_at_hours": st["recommended_service_at_hours"],
            "expected_cost_inr": st["expected_cost"],
            "cost_of_waiting_6h_inr": st["cost_of_waiting_6_hours"],
            "recommended_action": action,
            "planned_cost_inr": cost_profile.planned,
            "failure_cost_inr": cost_profile.failure,
            "downtime_per_hour_inr": cost_profile.downtime_per_hour,
            "planned_hours": cost_profile.planned_hours,
            "unplanned_hours": cost_profile.unplanned_hours,
        })
    if format.lower() == "json":
        return {"machine": meta, "asof": asof, "trajectory": rows}
    cols = list(rows[0].keys())
    lines = [",".join(cols)] + [",".join("" if r[c] is None else str(r[c]) for c in cols) for r in rows]
    return PlainTextResponse(
        "\n".join(lines),
        headers={"Content-Disposition": f'attachment; filename="{machine_id}-trajectory-h{asof}.csv"'},
    )


@app.get("/api/machines/{machine_id}/spectra")
def api_all_spectra(machine_id: str):
    """Return envelope spectra across all snapshots in one call for lag-free scrubbing."""
    e = engine(machine_id)
    return [e.spectrum(i) for i in range(len(e.samples))]


@app.get("/api/machines/{machine_id}/waveforms")
def api_all_waveforms(machine_id: str):
    """Return downsampled waveforms (512 pts/snapshot) across all snapshots for lag-free scrubbing."""
    e = engine(machine_id)
    step = max(1, e.samples.shape[1] // 512)
    return [e.samples[i, ::step][:512].tolist() for i in range(len(e.samples))]


_FLEET_TIMELINE_CACHE: dict[int, list[dict]] | None = None


@app.get("/api/fleet_timeline")
def api_fleet_timeline():
    """Return fleet snapshots indexed by cursor 0..N-1 for 60fps tape-smooth fleet scrubbing."""
    global _FLEET_TIMELINE_CACHE
    if _FLEET_TIMELINE_CACHE is None:
        per_machine = {mid: timeline(mid) for mid in MACHINES}
        n_steps = min(len(tl) for tl in per_machine.values())
        frames: dict[int, list[dict]] = {}
        for k in range(n_steps):
            frames[k] = [
                {
                    "id": mid,
                    "name": name,
                    "source_bearing": f"SYNTHETIC · {PRESET_METADATA['preset_name']}",
                    "preset_name": PRESET_METADATA["preset_name"],
                    "data_source": PRESET_METADATA["data_source"],
                    "fleet_asof": k,
                    "snapshot_count": len(per_machine[mid]),
                    "state": per_machine[mid][k],
                }
                for mid, name in MACHINES.items()
            ]
        _FLEET_TIMELINE_CACHE = frames
    return _FLEET_TIMELINE_CACHE


@app.get("/benchmark")
def benchmark():
    for benchmark_path in (
        ROOT / "backend" / "artifacts" / "benchmark.json",
        ROOT / "data" / "processed" / "benchmark_results.json",
    ):
        if benchmark_path.exists():
            try:
                payload = json.loads(benchmark_path.read_text())
                status = "unavailable" if payload.get("status") == "not_a_benchmark" else payload.get("status", "unavailable")
                return {
                    **payload,
                    "status": status,
                    "synthetic_fixture": payload.get("dataset") == "synthetic",
                }
            except (OSError, json.JSONDecodeError):
                pass
    return {
        "status": "unavailable",
        "reason": "FEMTO/IMS/XJTU-SY experiments have not been run. Run `make benchmark`.",
        "synthetic_fixture": True,
        "methods": {
            "exponential": {"status": "not_run", "experimental": False},
            "foundation_chronos": {"status": "not_run", "experimental": True},
        },
    }


@app.get("/api/health")
def api_health():
    """Return API readiness and synthetic fixture availability."""
    return {"status": "ok", "machine_count": len(MACHINES), "source": "SYNTHETIC"}


@app.get("/api/machines")
def api_machines(asof: int = DEFAULT_FLEET_ASOF):
    """Return current causal states for seeded demo machines at shared as-of clock."""
    return machines(asof=asof)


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
