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


def test_status_and_decision_derive_from_same_rul_window_and_stay_consistent():
    engine = _engine()
    for cursor in range(20, 70):
        state = engine.state(cursor)
        age = state["asof_hours"]
        service_at = state["recommended_service_at_hours"]
        lower = state["rul_lower_hours"]
        upper = state["rul_upper_hours"]
        assert service_at is not None
        assert service_at >= age + lower - 1e-6
        assert lower <= state["rul_median_hours"] <= upper
        if state["status"] == "Healthy":
            assert service_at > age
            assert service_at > 0.0
            assert state["onset_cursor"] is None
        if state["status"] == "Critical":
            assert state["onset_cursor"] is not None
            assert lower < state["lead_time_hours"] or state["service_in_hours"] < state["lead_time_hours"]
        if state["status"] in ("Watch", "Alert"):
            assert lower >= state["lead_time_hours"]


def test_higher_failure_cost_never_moves_service_later():
    from app.domain import CostProfile
    eng = _engine()
    for cursor in (25, 38, 44, 48):
        s_half = eng.state(cursor, CostProfile(failure=60_000))["recommended_service_at_hours"]
        s_one = eng.state(cursor, CostProfile(failure=120_000))["recommended_service_at_hours"]
        s_two = eng.state(cursor, CostProfile(failure=240_000))["recommended_service_at_hours"]
        assert s_two <= s_one <= s_half
