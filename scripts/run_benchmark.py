#!/usr/bin/env python3
"""Reproducible real-dataset benchmark runner for Prognos (FEMTO + IMS).

Runs strictly causal, leave-one-bearing-out evaluation without fabricating metrics.
"""
from __future__ import annotations

import argparse
import csv
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.conformal import ConformalCalibrator
from app.decision import FailureDistribution, optimize_service
from app.domain import BearingGeometry, CostProfile, Snapshot
from app.dsp import DSPConfig, process_snapshot
from app.health import HealthIndexModel, OnsetDetector
from app.ingest.localisation import COMPONENTS, localise_fault
from app.replay import ReplayEngine
from app.rul import challenger_available, fit_exponential_rul, naive_rul

FEMTO_FS = 25_600.0
FEMTO_DT_HOURS = 10.0 / 3600.0
IMS_FS = 20_000.0
IMS_DT_HOURS = 600.0 / 3600.0
BASELINE_COUNT = 20

# Documented Rexnord ZA-2115 geometry at 2000 RPM (fr = 33.333 Hz, Qiu et al. 2006 / IMS README)
IMS_GEOMETRY = BearingGeometry(bpfo=236.4, bpfi=296.9, bsf=139.9, ftf=14.8)
IMS_FAILED_BEARINGS = [
    {"id": "IMS_1st_B3", "set": "1st_test", "cols": 8, "col": 4, "true_component": "bpfi"},
    {"id": "IMS_1st_B4", "set": "1st_test", "cols": 8, "col": 6, "true_component": "bsf"},
    {"id": "IMS_2nd_B1", "set": "2nd_test", "cols": 4, "col": 0, "true_component": "bpfo"},
    {"id": "IMS_3rd_B3", "set": "4th_test/txt", "cols": 4, "col": 2, "true_component": "bpfo"},
]


def _git_commit() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:
        return "unknown"


def _read_femto_bearing(bearing_dir: Path, cache_dir: Path, split_tag: str) -> np.ndarray:
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"{split_tag}_{bearing_dir.name}_features.npz"
    if cache_file.exists():
        with np.load(cache_file, allow_pickle=False) as d:
            return np.asarray(d["features"], dtype=float)

    files = sorted(bearing_dir.glob("acc_*.csv"))
    if not files:
        raise FileNotFoundError(f"No acc_*.csv files found in {bearing_dir}")

    feats = []
    cfg = DSPConfig(low_hz=500.0, high_hz=5000.0)
    for idx, fpath in enumerate(files):
        raw_text = fpath.read_bytes().replace(b";", b",").replace(b"\r", b"").decode("ascii")
        flat = np.fromstring(raw_text.replace("\n", ","), sep=",")
        rows = flat.reshape(-1, 6)
        horiz = rows[:, 4]
        res = process_snapshot(Snapshot(idx, idx * FEMTO_DT_HOURS, horiz, FEMTO_FS), None, cfg)
        feats.append(res.feature.values())
    mat = np.vstack(feats)
    np.savez_compressed(cache_file, features=mat)
    return mat


def _sustained_count(values: np.ndarray, threshold: float, consecutive: int = 5) -> int:
    run = 0
    alarms = 0
    for val in values:
        run = run + 1 if val > threshold else 0
        if run == consecutive:
            alarms += 1
    return alarms


def _read_ims_bearing(test_dir: Path, cols: int, col: int, bid: str, cache_dir: Path) -> tuple[np.ndarray, np.ndarray]:
    """Return (features_no_geom, fault_band_energies_with_geom) for an IMS bearing."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"{bid}_features.npz"
    if cache_file.exists():
        with np.load(cache_file, allow_pickle=False) as d:
            return np.asarray(d["features"], dtype=float), np.asarray(d["bands"], dtype=float)

    files = sorted(p for p in test_dir.iterdir() if p.is_file() and not p.name.startswith("."))
    if not files:
        raise FileNotFoundError(f"No IMS snapshot files in {test_dir}")

    feats, bands = [], []
    cfg = DSPConfig(low_hz=500.0, high_hz=5000.0)
    for idx, fpath in enumerate(files):
        txt = fpath.read_bytes().decode("ascii", errors="ignore")
        flat = np.fromstring(txt, sep=" ")
        if flat.size > 0 and flat.size % cols == 0:
            sig = flat.reshape(-1, cols)[:, col]
        else:
            rows = [
                float(parts[col])
                for line in txt.splitlines()
                if (parts := line.split()) and len(parts) > col
            ]
            if len(rows) < 1024:
                continue
            sig = np.asarray(rows, dtype=float)
        res = process_snapshot(Snapshot(len(feats), len(feats) * IMS_DT_HOURS, sig, IMS_FS), IMS_GEOMETRY, cfg)
        feats.append(np.array([res.feature.rms, res.feature.kurtosis, res.feature.crest_factor, res.feature.broadband_envelope_energy], dtype=float))
        bands.append(np.array([res.feature.fault_band_energy.get(c, 0.0) for c in COMPONENTS], dtype=float))
    fmat, bmat = np.vstack(feats), np.vstack(bands)
    np.savez_compressed(cache_file, features=fmat, bands=bmat)
    return fmat, bmat


def phm2012_score(actual_rul: float, pred_rul: float) -> float:
    if actual_rul <= 1e-9:
        return 1.0 if abs(pred_rul) <= 1e-9 else 0.0
    er = 100.0 * (actual_rul - pred_rul) / actual_rul
    if er <= 0:
        return float(np.exp(-np.log(0.5) * er / 5.0))
    return float(np.exp(np.log(0.5) * er / 20.0))


def _simulate_policies(
    features: np.ndarray,
    dt_hours: float,
    threshold_raw: float,
    mean_training_life: float,
    calibrator: ConformalCalibrator,
    costs: CostProfile,
    lead_hours: float = 0.25,
) -> dict[str, dict]:
    """Simulate Run-to-Failure, Fixed-Calendar (50-90%), and Cost-Optimal policies causally."""
    n = len(features)
    true_fail_h = (n - 1) * dt_hours
    planned_total = costs.planned + costs.planned_hours * costs.downtime_per_hour
    unplanned_total = costs.failure + costs.unplanned_hours * costs.downtime_per_hour

    # 1. Run-to-failure
    rtf_cost = unplanned_total

    # 2. Fixed calendar sweep 50%..90% of mean_training_life
    fixed_sweep: dict[str, float] = {}
    for pct in (0.50, 0.60, 0.70, 0.80, 0.90):
        sched = pct * mean_training_life
        fixed_sweep[f"{int(pct * 100)}pct"] = planned_total if sched < true_fail_h else unplanned_total

    # 3. Cost-optimal causal policy (Prognos)
    model = HealthIndexModel(baseline_count=BASELINE_COUNT).fit_baseline(features[:BASELINE_COUNT])
    model.calibrate_failure_threshold(np.array([threshold_raw]))
    _, hi = model.transform(features)
    onset, _ = OnsetDetector().detect(hi, BASELINE_COUNT)

    ours_service_h = None
    step = max(1, n // 120)
    for k in range(BASELINE_COUNT, n - 1, step):
        age = k * dt_hours
        fallback = naive_rul(mean_training_life, age)
        if onset is not None and k >= onset and hi[k] >= 1.0:
            pred = naive_rul(age, age)
        elif onset is not None and k >= onset:
            pred = fit_exponential_rul(np.arange(k + 1) * dt_hours, hi[: k + 1], age, fallback=fallback)
        else:
            pred = fallback
        iv = calibrator.interval(pred.median, mean_training_life, 0.90)
        upper_fin = iv.upper if np.isfinite(iv.upper) else max(iv.median * 2.0, 0.1)
        dist = FailureDistribution(age + iv.lower, age + iv.median, age + upper_fin)
        svc_at, _, _ = optimize_service(dist, costs, mean_training_life, min_time=age)
        # Execute planned service once recommended time falls within immediate horizon
        if svc_at - age <= max(lead_hours, step * dt_hours) or hi[k] >= 0.85:
            ours_service_h = svc_at
            break

    if ours_service_h is not None and ours_service_h < true_fail_h:
        ours_cost = planned_total
        ours_prevented = True
    else:
        ours_cost = unplanned_total
        ours_prevented = False

    return {
        "run_to_failure": float(rtf_cost),
        "fixed_calendar_70pct": float(fixed_sweep["70pct"]),
        "fixed_sweep": fixed_sweep,
        "cost_optimal": float(ours_cost),
        "ours_service_at_h": ours_service_h,
        "true_fail_h": true_fail_h,
        "ours_prevented_failure": ours_prevented,
    }


def run_leakage_sanity_check(femto_features: dict[str, np.ndarray]) -> None:
    """Verify ReplayEngine never accesses future snapshots past cursor k."""
    first_bid = next(iter(femto_features))
    sample_dir = ROOT / "data" / "raw" / "femto" / "Learning_set" / first_bid
    files = sorted(sample_dir.glob("acc_*.csv"))[:40]
    sigs = []
    for f in files:
        raw_text = f.read_bytes().replace(b";", b",").replace(b"\r", b"").decode("ascii")
        sigs.append(np.fromstring(raw_text.replace("\n", ","), sep=",").reshape(-1, 6)[:, 4])
    mat = np.vstack(sigs)
    seq = ReplayEngine(mat, FEMTO_FS, time_scale_hours=FEMTO_DT_HOURS)
    for k in range(31):
        s_seq = seq.state(k)
    direct = ReplayEngine(mat, FEMTO_FS, time_scale_hours=FEMTO_DT_HOURS).state(30)
    assert s_seq["health_index"] == direct["health_index"], "Leakage check failed: HI mismatch"
    assert s_seq["recommended_service_at_hours"] == direct["recommended_service_at_hours"], "Leakage check failed: decision mismatch"
    assert max(seq._processed) == 30, "Leakage check failed: engine touched snapshot > 30"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", choices=("femto", "ims", "all", "synthetic"), default="femto")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    np.random.seed(args.seed)
    femto_root = ROOT / "data" / "raw" / "femto"
    if not (femto_root / "Learning_set").is_dir() or not (femto_root / "Full_Test_Set").is_dir():
        raise SystemExit(
            f"FEMTO missing under {femto_root}. Place Learning_set, Test_set, and Full_Test_Set under data/raw/femto."
        )

    cache_femto = ROOT / "data" / "processed" / "femto"
    cache_ims = ROOT / "data" / "processed" / "ims"
    results_dir = ROOT / "results"
    results_dir.mkdir(parents=True, exist_ok=True)
    artifacts_dir = ROOT / "backend" / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load FEMTO Learning_set (6) & Full_Test_Set (11) + Test_set truncation lengths
    learning_feats = {
        b.name: _read_femto_bearing(b, cache_femto, "learn")
        for b in sorted((femto_root / "Learning_set").iterdir())
        if b.is_dir()
    }
    full_test_feats = {
        b.name: _read_femto_bearing(b, cache_femto, "fulltest")
        for b in sorted((femto_root / "Full_Test_Set").iterdir())
        if b.is_dir()
    }
    trunc_dir = femto_root / "Test_set" / "Test_set"
    trunc_counts = {
        b.name: sum(1 for _ in b.glob("acc_*.csv"))
        for b in sorted(trunc_dir.iterdir())
        if b.is_dir()
    }

    # Sanity leakage check on raw FEMTO waveforms
    run_leakage_sanity_check(learning_feats)

    # Precompute baseline-only raw Mahalanobis trajectories for Learning bearings
    learn_raw_curves: dict[str, np.ndarray] = {}
    learn_terminal_raw: dict[str, float] = {}
    for bid, feat in learning_feats.items():
        m = HealthIndexModel(baseline_count=BASELINE_COUNT).fit_baseline(feat[:BASELINE_COUNT])
        raw = m.raw_scores(feat)
        learn_raw_curves[bid] = raw
        learn_terminal_raw[bid] = float(np.percentile(raw[-10:], 50))

    # 2. Leave-one-bearing-out across FEMTO Learning_set (HI, onset, RUL, conformal residuals)
    lobo_rows: list[dict] = []
    femto_residuals_by_bearing: dict[str, list[tuple[float, float]]] = {}

    for held_out, feat in learning_feats.items():
        train_ids = [b for b in learning_feats if b != held_out]
        assert held_out not in train_ids
        train_thresh = float(np.median([learn_terminal_raw[b] for b in train_ids]))
        mean_life = float(np.mean([len(learning_feats[b]) * FEMTO_DT_HOURS for b in train_ids]))

        model = HealthIndexModel(baseline_count=BASELINE_COUNT).fit_baseline(feat[:BASELINE_COUNT])
        model.calibrate_failure_threshold(np.array([learn_terminal_raw[b] for b in train_ids]))
        _, hi = model.transform(feat)
        onset, thresh = OnsetDetector(consecutive=5, sigma=3.0).detect(hi, BASELINE_COUNT)
        baseline_false_alarms = _sustained_count(hi[:BASELINE_COUNT], thresh, 5)

        n = len(feat)
        life_rem_share = float((n - onset) / n) if onset is not None else 0.0

        # Evaluate RUL along post-onset trajectory (20 checkpoints)
        pairs: list[tuple[float, float]] = []
        exp_errs, naive_errs = [], []
        true_fail_h = (n - 1) * FEMTO_DT_HOURS
        step = max(1, (n - BASELINE_COUNT) // 25)
        for k in range(BASELINE_COUNT, n - 5, step):
            age = k * FEMTO_DT_HOURS
            true_rul = max(0.0, true_fail_h - age)
            nb = naive_rul(mean_life, age)
            if onset is not None and k >= onset:
                pr = fit_exponential_rul(np.arange(k + 1) * FEMTO_DT_HOURS, hi[: k + 1], age, fallback=nb)
            else:
                pr = nb
            pairs.append((pr.median, true_rul))
            exp_errs.append(abs(pr.median - true_rul))
            naive_errs.append(abs(nb.median - true_rul))

        femto_residuals_by_bearing[held_out] = pairs
        lobo_rows.append({
            "bearing_id": held_out,
            "data_source": "REAL FEMTO",
            "total_hours": round(true_fail_h, 3),
            "onset_cursor": onset,
            "life_remaining_share_at_onset": round(life_rem_share, 4),
            "baseline_false_alarms": baseline_false_alarms,
            "exp_mae_hours": round(float(np.mean(exp_errs)), 4),
            "naive_mae_hours": round(float(np.mean(naive_errs)), 4),
            "hi_curve": hi,
            "train_thresh": train_thresh,
            "mean_life": mean_life,
        })

    # 3. Conformal coverage (50, 80, 90, 95%) & life-stage breakdown via LOBO
    levels = (0.50, 0.80, 0.90, 0.95)
    stage_hits: dict[str, dict[float, list[bool]]] = {s: {lv: [] for lv in levels} for s in ("early", "middle", "late")}
    all_hits: dict[float, list[bool]] = {lv: [] for lv in levels}
    all_widths: dict[float, list[float]] = {lv: [] for lv in levels}

    for held_out in learning_feats:
        train_ids = [b for b in learning_feats if b != held_out]
        mean_life = float(np.mean([len(learning_feats[b]) * FEMTO_DT_HOURS for b in train_ids]))
        cal = ConformalCalibrator.leave_one_bearing_out(femto_residuals_by_bearing, held_out, mean_life)
        for pred, truth in femto_residuals_by_bearing[held_out]:
            st = ConformalCalibrator.stage(pred, mean_life)
            for lv in levels:
                iv = cal.interval(pred, mean_life, lv)
                hit = bool(iv.lower <= truth <= iv.upper)
                width = float(iv.upper - iv.lower) if np.isfinite(iv.upper) else float("nan")
                all_hits[lv].append(hit)
                stage_hits[st][lv].append(hit)
                if np.isfinite(width):
                    all_widths[lv].append(width)

    conformal_summary = []
    for lv in levels:
        cov = float(np.mean(all_hits[lv]))
        assert 0.0 <= cov <= 1.0, f"Coverage out of bounds: {cov}"
        row = {
            "nominal": lv,
            "empirical": round(cov, 4),
            "mean_width_hours": round(float(np.mean(all_widths[lv])), 4) if all_widths[lv] else None,
            "early_coverage": round(float(np.mean(stage_hits["early"][lv])), 4) if stage_hits["early"][lv] else None,
            "middle_coverage": round(float(np.mean(stage_hits["middle"][lv])), 4) if stage_hits["middle"][lv] else None,
            "late_coverage": round(float(np.mean(stage_hits["late"][lv])), 4) if stage_hits["late"][lv] else None,
            "data_source": "REAL FEMTO",
        }
        conformal_summary.append(row)

    # 4. FEMTO Test_set truncation evaluation (11 bearings, calibrated ONLY on Learning_set)
    learn_thresh_all = np.array(list(learn_terminal_raw.values()))
    learn_mean_life = float(np.mean([len(learning_feats[b]) * FEMTO_DT_HOURS for b in learning_feats]))
    learn_calibrator = ConformalCalibrator()
    for bid, pairs in femto_residuals_by_bearing.items():
        for pred, truth in pairs:
            learn_calibrator.add(pred, truth, learn_mean_life)

    test_trunc_rows = []
    for bid, feat in full_test_feats.items():
        k_trunc = trunc_counts[bid] - 1
        assert 20 <= k_trunc < len(feat), f"Invalid truncation index for {bid}"
        # Causal evaluation strictly on 0..k_trunc
        prefix_feat = feat[: k_trunc + 1]
        m = HealthIndexModel(baseline_count=BASELINE_COUNT).fit_baseline(prefix_feat[:BASELINE_COUNT])
        m.calibrate_failure_threshold(learn_thresh_all)
        _, hi = m.transform(prefix_feat)
        onset, _ = OnsetDetector().detect(hi, BASELINE_COUNT)
        age = k_trunc * FEMTO_DT_HOURS
        actual_rul = (len(feat) - (k_trunc + 1)) * FEMTO_DT_HOURS

        nb = naive_rul(learn_mean_life, age)
        if onset is not None and hi[-1] >= 1.0:
            from app.rul.exponential import RULPrediction
            pr = RULPrediction(0.0, age, "exponential_threshold_crossed", reliable=True)
        elif onset is not None:
            pr = fit_exponential_rul(np.arange(len(hi)) * FEMTO_DT_HOURS, hi, age, fallback=nb)
        else:
            pr = nb

        iv90 = learn_calibrator.interval(pr.median, learn_mean_life, 0.90)
        test_trunc_rows.append({
            "bearing_id": bid,
            "data_source": "REAL FEMTO",
            "trunc_snapshot": k_trunc + 1,
            "total_snapshots": len(feat),
            "actual_rul_hours": round(actual_rul, 4),
            "exp_pred_rul_hours": round(pr.median, 4),
            "naive_pred_rul_hours": round(nb.median, 4),
            "exp_abs_err_hours": round(abs(pr.median - actual_rul), 4),
            "naive_abs_err_hours": round(abs(nb.median - actual_rul), 4),
            "exp_phm_score": round(phm2012_score(actual_rul, pr.median), 4),
            "naive_phm_score": round(phm2012_score(actual_rul, nb.median), 4),
            "covered_90": bool(iv90.lower <= actual_rul <= iv90.upper),
        })

    # 5. Policy simulation + C_failure sensitivity (0.5x, 1x, 2x) across all 17 FEMTO bearings
    policy_results = {}
    for mult in (0.5, 1.0, 2.0):
        cost_prof = CostProfile(planned=15_000.0, failure=120_000.0 * mult, downtime_per_hour=40_000.0, planned_hours=2.0, unplanned_hours=12.0)
        per_bearing = []
        # Learning bearings (LOBO)
        for row in lobo_rows:
            bid = row["bearing_id"]
            train_ids = [b for b in learning_feats if b != bid]
            cal = ConformalCalibrator.leave_one_bearing_out(femto_residuals_by_bearing, bid, row["mean_life"])
            per_bearing.append(_simulate_policies(learning_feats[bid], FEMTO_DT_HOURS, row["train_thresh"], row["mean_life"], cal, cost_prof))
        # Test bearings (calibrated on Learning_set)
        thresh_med = float(np.median(learn_thresh_all))
        for bid, feat in full_test_feats.items():
            per_bearing.append(_simulate_policies(feat, FEMTO_DT_HOURS, thresh_med, learn_mean_life, learn_calibrator, cost_prof))

        rtf_tot = sum(p["run_to_failure"] for p in per_bearing)
        fix70_tot = sum(p["fixed_calendar_70pct"] for p in per_bearing)
        ours_tot = sum(p["cost_optimal"] for p in per_bearing)
        sweep_tot = {
            k: round(sum(p["fixed_sweep"][k] for p in per_bearing), 2)
            for k in per_bearing[0]["fixed_sweep"]
        }
        assert rtf_tot >= 0 and fix70_tot >= 0 and ours_tot >= 0
        policy_results[f"c_failure_{mult}x"] = {
            "c_failure": cost_prof.failure,
            "run_to_failure": round(rtf_tot, 2),
            "fixed_calendar_70pct": round(fix70_tot, 2),
            "cost_optimal": round(ours_tot, 2),
            "fixed_sweep": sweep_tot,
            "bearing_count": len(per_bearing),
            "data_source": "REAL FEMTO",
        }

    # 6. IMS Transfer & Localisation (using FEMTO-calibrated threshold!)
    ims_root = ROOT / "data" / "raw" / "ims"
    ims_rows = []
    loc_rows = []
    femto_thresh_med = float(np.median(learn_thresh_all))
    default_cost = CostProfile()
    for spec in IMS_FAILED_BEARINGS:
        tdir = ims_root / spec["set"]
        if not tdir.is_dir():
            continue
        fmat, bmat = _read_ims_bearing(tdir, spec["cols"], spec["col"], spec["id"], cache_ims)
        m = HealthIndexModel(baseline_count=BASELINE_COUNT).fit_baseline(fmat[:BASELINE_COUNT])
        m.calibrate_failure_threshold(np.array([femto_thresh_med]))
        _, hi = m.transform(fmat)
        onset, thresh = OnsetDetector().detect(hi, BASELINE_COUNT)
        fa = _sustained_count(hi[:BASELINE_COUNT], thresh, 5)
        pol = _simulate_policies(fmat, IMS_DT_HOURS, femto_thresh_med, learn_mean_life, learn_calibrator, default_cost, lead_hours=1.0)
        ims_rows.append({
            "bearing_id": spec["id"],
            "data_source": "REAL IMS",
            "total_hours": round((len(fmat) - 1) * IMS_DT_HOURS, 2),
            "onset_cursor": onset,
            "life_remaining_share_at_onset": round((len(fmat) - onset) / len(fmat), 4) if onset else 0.0,
            "baseline_false_alarms": fa,
            "run_to_failure_cost": pol["run_to_failure"],
            "cost_optimal_cost": pol["cost_optimal"],
            "prevented_failure": pol["ours_prevented_failure"],
        })

        # Localisation vote over post-baseline snapshots
        base_b = {c: float(np.mean(bmat[:BASELINE_COUNT, idx])) for idx, c in enumerate(COMPONENTS)}
        votes = {c: 0 for c in COMPONENTS}
        for k in range(BASELINE_COUNT, len(bmat)):
            cur = {c: float(bmat[k, idx]) for idx, c in enumerate(COMPONENTS)}
            res = localise_fault(cur, base_b)
            if res.location in votes:
                votes[res.location] += 1
        pred_loc = max(votes, key=votes.get) if max(votes.values()) > 0 else "unresolved"
        loc_rows.append({
            "bearing_id": spec["id"],
            "dataset": "REAL IMS",
            "true_component": spec["true_component"],
            "predicted_component": pred_loc,
            "matched": pred_loc == spec["true_component"],
        })

    # 7. Write CSVs
    def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
        with path.open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)

    write_csv(results_dir / "femto_learning_lobo.csv", lobo_rows, ["bearing_id", "data_source", "total_hours", "onset_cursor", "life_remaining_share_at_onset", "baseline_false_alarms", "exp_mae_hours", "naive_mae_hours"])
    write_csv(results_dir / "femto_test_truncation.csv", test_trunc_rows, ["bearing_id", "data_source", "trunc_snapshot", "total_snapshots", "actual_rul_hours", "exp_pred_rul_hours", "naive_pred_rul_hours", "exp_abs_err_hours", "naive_abs_err_hours", "exp_phm_score", "naive_phm_score", "covered_90"])
    write_csv(results_dir / "conformal_coverage.csv", conformal_summary, ["nominal", "empirical", "mean_width_hours", "early_coverage", "middle_coverage", "late_coverage", "data_source"])
    policy_csv_rows = [{"scenario": k, **v} for k, v in policy_results.items()]
    write_csv(results_dir / "policy_costs.csv", policy_csv_rows, ["scenario", "c_failure", "run_to_failure", "fixed_calendar_70pct", "cost_optimal", "bearing_count", "data_source"])
    if ims_rows:
        write_csv(results_dir / "ims_transfer.csv", ims_rows, ["bearing_id", "data_source", "total_hours", "onset_cursor", "life_remaining_share_at_onset", "baseline_false_alarms", "run_to_failure_cost", "cost_optimal_cost", "prevented_failure"])
    if loc_rows:
        write_csv(results_dir / "localisation.csv", loc_rows, ["bearing_id", "dataset", "true_component", "predicted_component", "matched"])

    # 8. Plots (matplotlib)
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    # Plot 1: Policy cost bars
    p1 = policy_results["c_failure_1.0x"]
    fig, ax = plt.subplots(figsize=(6.5, 4))
    labels = ["Run-to-Failure", "Fixed 70%", "Prognos Optimal"]
    vals = [p1["run_to_failure"] / 1e5, p1["fixed_calendar_70pct"] / 1e5, p1["cost_optimal"] / 1e5]
    ax.bar(labels, vals, color=["#FF5A36", "#F5B83D", "#2DD4BF"])
    ax.set_ylabel("Total Cost (INR Lakhs)")
    ax.set_title("FEMTO 17-Bearing Policy Cost (Default CostProfile)")
    fig.tight_layout()
    fig.savefig(results_dir / "policy_costs.png", dpi=140)
    plt.close(fig)

    # Plot 2: Conformal coverage vs nominal
    fig, ax = plt.subplots(figsize=(5.5, 4.5))
    noms = [r["nominal"] * 100 for r in conformal_summary]
    emps = [r["empirical"] * 100 for r in conformal_summary]
    ax.plot([45, 100], [45, 100], "--", color="#8793A1", label="Ideal")
    ax.plot(noms, emps, "o-", color="#2DD4BF", linewidth=2, label="FEMTO LOBO")
    ax.set_xlabel("Nominal Coverage (%)")
    ax.set_ylabel("Empirical Coverage (%)")
    ax.set_title("Conformal RUL Coverage (FEMTO LOBO)")
    ax.legend()
    fig.tight_layout()
    fig.savefig(results_dir / "conformal_coverage.png", dpi=140)
    plt.close(fig)

    # Plot 3: HI curves with onset
    fig, ax = plt.subplots(figsize=(7.5, 4.5))
    for row in lobo_rows:
        hi = row["hi_curve"]
        t = np.arange(len(hi)) * FEMTO_DT_HOURS
        ax.plot(t, np.clip(hi, 0, 2.5), label=row["bearing_id"], linewidth=1.2)
        if row["onset_cursor"] is not None:
            on = row["onset_cursor"]
            ax.scatter([on * FEMTO_DT_HOURS], [min(2.5, hi[on])], s=26, zorder=5)
    ax.axhline(1.0, color="#FF5A36", linestyle="--", linewidth=1, label="Threshold (HI=1.0)")
    ax.set_xlabel("Operating Hours")
    ax.set_ylabel("Health Index (clipped at 2.5)")
    ax.set_title("FEMTO Learning Bearings · Causal Health Index & Onset")
    ax.legend(fontsize=7, ncol=2)
    fig.tight_layout()
    fig.savefig(results_dir / "hi_onset_curves.png", dpi=140)
    plt.close(fig)

    # 9. Assemble benchmark.json
    exp_mae_trunc = float(np.mean([r["exp_abs_err_hours"] for r in test_trunc_rows]))
    naive_mae_trunc = float(np.mean([r["naive_abs_err_hours"] for r in test_trunc_rows]))
    exp_phm_trunc = float(np.mean([r["exp_phm_score"] for r in test_trunc_rows]))
    naive_phm_trunc = float(np.mean([r["naive_phm_score"] for r in test_trunc_rows]))
    ims_prevented_rate = float(np.mean([r["prevented_failure"] for r in ims_rows])) if ims_rows else None
    femto_prevented_rate = None
    loc_rate = float(np.mean([r["matched"] for r in loc_rows])) if loc_rows else None

    commit_hash = _git_commit()
    challenger_status = "available" if challenger_available() else "not_run"

    payload = {
        "status": "measured",
        "dataset": "femto+ims",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "seed": args.seed,
        "git_commit": commit_hash,
        "methods": {
            "exponential": {"status": "measured", "experimental": False, "data_source": "REAL FEMTO"},
            "naive": {"status": "measured", "experimental": False, "data_source": "REAL FEMTO"},
            "foundation_chronos": {
                "status": challenger_status,
                "experimental": True,
                "command": ".venv/bin/python -m pip install -r requirements-extra.txt && .venv/bin/python scripts/run_benchmark.py --dataset femto",
            },
        },
        "hi_onset": {
            "data_source": "REAL FEMTO",
            "mean_life_remaining_share": round(float(np.mean([r["life_remaining_share_at_onset"] for r in lobo_rows])), 4),
            "baseline_false_alarms_total": sum(r["baseline_false_alarms"] for r in lobo_rows),
        },
        "rul_truncation": {
            "data_source": "REAL FEMTO",
            "bearing_count": len(test_trunc_rows),
            "exponential_mae_hours": round(exp_mae_trunc, 4),
            "naive_mae_hours": round(naive_mae_trunc, 4),
            "exponential_phm_score": round(exp_phm_trunc, 4),
            "naive_phm_score": round(naive_phm_trunc, 4),
            "coverage_at_90_test": round(float(np.mean([r["covered_90"] for r in test_trunc_rows])), 4),
        },
        "coverage": conformal_summary,
        "policy_costs": policy_results["c_failure_1.0x"],
        "policy_sensitivity": policy_results,
        "ims_transfer": {
            "status": "measured" if ims_rows else "not_run",
            "data_source": "REAL IMS",
            "command": "make benchmark",
            "bearings": ims_rows,
            "prevented_failure_rate": round(ims_prevented_rate, 4) if ims_prevented_rate is not None else None,
        },
        "localisation": {
            "ims_status": "measured" if loc_rows else "not_run",
            "ims_match_rate": round(loc_rate, 4) if loc_rate is not None else None,
            "ims_rows": loc_rows,
            "cwru_status": "not_run",
            "cwru_command": "python scripts/preprocess_dataset.py --source cwru && python validation/localisation_eval.py",
        },
        "bearings": [
            {
                "bearing_id": r["bearing_id"],
                "data_source": "REAL FEMTO",
                "mae": r["exp_abs_err_hours"],
                "phm_score": r["exp_phm_score"],
                "coverage": 1.0 if r["covered_90"] else 0.0,
            }
            for r in test_trunc_rows
        ],
    }

    (artifacts_dir / "benchmark.json").write_text(json.dumps(payload, indent=2))
    (ROOT / "data" / "processed" / "benchmark_results.json").write_text(json.dumps(payload, indent=2))

    readme = f"""# Prognos Measured Benchmark Results

- **Generated:** {payload['generated_at']}
- **Git commit:** `{commit_hash}`
- **Seed:** `{args.seed}`
- **Command:** `make benchmark` (`PYTHONPATH=backend .venv/bin/python scripts/run_benchmark.py --dataset femto --seed {args.seed}`)
- **Datasets used:**
  - `REAL FEMTO`: 6 `Learning_set` bearings (leave-one-bearing-out) + 11 `Test_set` / `Full_Test_Set` bearings (evaluated at official truncation points and full run-to-failure)
  - `REAL IMS`: {len(ims_rows)} documented failed bearings (`1st_test` B3/B4, `2nd_test` B1, `3rd_test` B3) evaluated with FEMTO-calibrated thresholds
  - `XJTU-SY / CWRU`: Not installed (`not run`)
- **Key Summary:**
  - FEMTO Truncation MAE (Exp vs Naive): `{exp_mae_trunc:.3f} h` vs `{naive_mae_trunc:.3f} h`
  - FEMTO PHM 2012 Score (Exp vs Naive): `{exp_phm_trunc:.4f}` vs `{naive_phm_trunc:.4f}`
  - FEMTO 90% Conformal Coverage (LOBO): `{next(r['empirical'] for r in conformal_summary if r['nominal'] == 0.90):.1%}`
  - Policy Cost 17 Bearings (RTF / Fixed 70% / Ours): `₹{p1['run_to_failure']:,.0f}` / `₹{p1['fixed_calendar_70pct']:,.0f}` / `₹{p1['cost_optimal']:,.0f}`
  - IMS Localisation Match Rate: `{f'{loc_rate:.1%}' if loc_rate is not None else 'not run'}`
"""
    (results_dir / "README.md").write_text(readme)
    print(f"Wrote {artifacts_dir / 'benchmark.json'} and {results_dir}")


if __name__ == "__main__":
    main()
