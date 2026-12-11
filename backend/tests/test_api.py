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
    assert first.json()["cost_of_waiting_6_hours"] >= 0
    assert client.get("/benchmark").json()["status"] in ("unavailable", "measured")
    assert "recommended_service_at_hours" in client.get("/machines/synthetic-001/export", params={"asof": 30}).text


def test_optional_foundation_method_uses_cost_route_without_extra_dependencies():
    """Return a costed fallback state when the optional Chronos package is absent."""
    response = TestClient(app).post("/decision", json={"machine_id": "synthetic-001", "asof": 30, "rul_method": "foundation"})
    assert response.status_code == 200
    assert response.json()["rul_method"] == "foundation_unavailable"
    assert response.json()["challenger_status"] == "challenger_not_installed"
    assert response.json()["expected_cost"] >= 0


def test_fleet_staggered_at_shared_clock_and_named_preset():
    client = TestClient(app)
    fleet = client.get("/machines").json()
    assert len(fleet) == 6
    statuses = {m["state"]["status"] for m in fleet}
    assert statuses == {"Healthy", "Watch", "Alert", "Critical"}
    asofs = {m["state"]["asof_hours"] for m in fleet}
    assert len(asofs) == 1
    for m in fleet:
        assert m["data_source"] == "SYNTHETIC"
        assert "unresolved" not in m["preset_name"].lower()
        detail = client.get(f"/machines/{m['id']}/state", params={"asof": m["fleet_asof"]}).json()
        assert detail["name"] == m["name"]
        assert detail["status"] == m["state"]["status"]


def test_batch_timeline_decision_and_spectra_match_single_cursor():
    client = TestClient(app)
    batch = client.post("/api/machines/synthetic-001/timeline_decision", json={"planned": 20000, "failure": 150000}).json()
    assert len(batch) == 70
    single = client.post("/decision", json={"machine_id": "synthetic-001", "asof": 48, "planned": 20000, "failure": 150000}).json()
    assert batch[48]["expected_cost"] == single["expected_cost"]
    spectra = client.get("/api/machines/synthetic-001/spectra").json()
    assert len(spectra) == 70


def test_fleet_timeline_matches_shared_clock_endpoint():
    client = TestClient(app)
    frames = client.get("/api/fleet_timeline").json()
    assert "48" in frames and len(frames["48"]) == 6
    direct_48 = client.get("/machines", params={"asof": 48}).json()
    assert [m["state"]["status"] for m in frames["48"]] == [m["state"]["status"] for m in direct_48]


def test_maintenance_reset_preserves_history_and_trajectory_export_respects_cursor():
    client = TestClient(app)
    base = client.post("/api/machines/synthetic-001/timeline_decision", json={}).json()
    maint = client.post("/api/machines/synthetic-001/timeline_decision?maintenance_cursor=35", json={}).json()
    assert maint[30]["health_index"] == base[30]["health_index"]
    assert maint[40]["rul_method"] == "pending_baseline"
    traj = client.get("/api/machines/synthetic-001/export_trajectory", params={"asof": 25, "format": "json"}).json()
    assert len(traj["trajectory"]) == 26
    csv_text = client.get("/api/machines/synthetic-001/export_trajectory", params={"asof": 25, "format": "csv"}).text
    assert "recommended_action" in csv_text and len(csv_text.strip().splitlines()) == 27
