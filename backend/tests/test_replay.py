from pathlib import Path
import numpy as np
from app.domain import BearingGeometry
from app.replay import ReplayEngine


def _engine():
    root = Path(__file__).resolve().parents[2]
    data = np.load(root / "data" / "synthetic" / "bearing_synthetic_001.npz")
    return ReplayEngine(data["samples"], float(data["sample_rate_hz"]), geometry=BearingGeometry(bpfo=240))


def test_scrub_state_equals_sequential_state_and_never_processes_future():
    sequential = _engine()
    for k in range(31):
        result = sequential.state(k)
    direct = _engine().state(30)
    assert result["health_index"] == direct["health_index"]
    assert result["recommended_service_at_hours"] == direct["recommended_service_at_hours"]
    assert max(sequential._processed) == 30


def test_baseline_is_complete_before_health_or_critical_status_is_issued():
    state = _engine().state(10)
    assert state["health_index"] is None
    assert state["status"] == "Healthy"
