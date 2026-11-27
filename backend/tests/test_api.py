from pathlib import Path
from fastapi.testclient import TestClient
from app.api.main import app


def test_api_state_is_consistent_and_benchmark_is_honest():
    root = Path(__file__).resolve().parents[2]
    assert (root / "data" / "synthetic" / "bearing_synthetic_001.npz").exists()
    client = TestClient(app)
    first = client.get("/machines/synthetic-001/state", params={"asof": 30})
    second = client.get("/machines/synthetic-001/state", params={"asof": 30})
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert first.json()["cost_of_waiting_3_days"] >= 0
    assert client.get("/benchmark").json()["status"] == "unavailable"
    assert "recommended_service_at_hours" in client.get("/machines/synthetic-001/export", params={"asof": 30}).text
