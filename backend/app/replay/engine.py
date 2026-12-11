from __future__ import annotations

import numpy as np

from app.conformal import ConformalCalibrator
from app.decision import FailureDistribution, optimize_service
from app.domain import BearingGeometry, CostProfile, Snapshot, Status
from app.dsp import DSPConfig, process_snapshot
from app.health import HealthIndexModel, OnsetDetector
from app.rul import estimate_foundation_rul, fit_exponential_rul, naive_rul
from app.ingest.localisation import localise_fault


class ReplayEngine:
    """Deterministic prefix-state engine shared by HTTP, WebSocket and benchmark paths."""

    def __init__(self, samples: np.ndarray, sample_rate_hz: float, *, geometry: BearingGeometry | None = None, time_scale_hours: float = 1.0, baseline_count: int = 20, calibrated_threshold: float = 8.0, calibration: ConformalCalibrator | None = None, mean_training_life: float = 70.0, planned_service_lead_hours: float = 2.0):
        self.samples = np.asarray(samples, float)
        self.sample_rate_hz = sample_rate_hz
        self.geometry = geometry
        self.time_scale_hours = time_scale_hours
        self.baseline_count = baseline_count
        self.calibrated_threshold = calibrated_threshold
        self.calibration = calibration or self._default_calibration()
        self.mean_training_life = mean_training_life
        self.planned_service_lead_hours = planned_service_lead_hours
        self._processed: dict[int, object] = {}

    @staticmethod
    def _default_calibration() -> ConformalCalibrator:
        c = ConformalCalibrator()
        # Calibration residuals spanning early (>0.66), middle (0.33-0.66), and late (<=0.33)
        # life stages so conformal intervals naturally narrow toward failure.
        pairs = (
            (55, 72), (50, 68), (48, 34), (52, 70),
            (36, 44), (32, 24), (28, 35), (25, 19),
            (14, 16), (10, 8), (8, 9), (6, 7), (4, 3), (2, 2.3),
        )
        for predicted, actual in pairs:
            c.add(predicted, actual, 70)
        return c

    def _process(self, k: int):
        if not 0 <= k < len(self.samples):
            raise IndexError("snapshot cursor is outside this replay")
        if k not in self._processed:
            snapshot = Snapshot(k, k * self.time_scale_hours, self.samples[k], self.sample_rate_hz)
            self._processed[k] = process_snapshot(snapshot, self.geometry, DSPConfig(low_hz=500, high_hz=min(5000, self.sample_rate_hz / 2 - 50)))
        return self._processed[k]

    def state(
        self,
        cursor: int,
        costs: CostProfile = CostProfile(),
        rul_method: str = "exponential",
        *,
        maintenance_cursor: int | None = None,
    ) -> dict:
        # No loop ever runs beyond cursor: this is the core replay leakage invariant.
        prefix = [self._process(i) for i in range(cursor + 1)]
        effective_start = maintenance_cursor if (maintenance_cursor is not None and 0 < maintenance_cursor <= cursor) else 0
        segment = prefix[effective_start:]
        features = np.vstack([x.feature.values() for x in segment])
        if len(features) < self.baseline_count:
            return {
                "cursor": cursor, "asof_hours": cursor * self.time_scale_hours,
                "status": Status.HEALTHY, "reason": "Not enough baseline data yet",
                "health_index": None, "health_raw": None, "onset_cursor": None,
                "onset_threshold": None, "rul_median_hours": None,
                "rul_lower_hours": None, "rul_upper_hours": None,
                "rul_method": "pending_baseline", "calibration_count": 0,
                "sample_rate_hz": self.sample_rate_hz, "baseline_count": self.baseline_count,
                "calibration_excluded_bearing": True, "maintenance_cursor": effective_start or None,
                "recommended_service_at_hours": None, "service_in_hours": None,
                "lead_time_hours": self.planned_service_lead_hours, "expected_cost": None,
                "wait_hours": 6.0, "cost_of_waiting_6_hours": None, "money_saved_vs_waiting": None,
                "cost_curve": [], "evidence": {},
            }
        model = HealthIndexModel(baseline_count=self.baseline_count).fit_baseline(features)
        model.calibrate_failure_threshold(np.array([self.calibrated_threshold]))
        raw, hi = model.transform(features)
        onset_rel, onset_threshold = OnsetDetector().detect(hi, self.baseline_count)
        onset = (onset_rel + effective_start) if onset_rel is not None else None
        age = cursor * self.time_scale_hours
        seg_age = (cursor - effective_start) * self.time_scale_hours
        fallback = naive_rul(self.mean_training_life * self.time_scale_hours, seg_age)
        seg_times = (np.arange(len(hi)) + effective_start) * self.time_scale_hours
        if onset is not None and hi[-1] >= 1.0:
            from app.rul.exponential import RULPrediction
            prediction = RULPrediction(0.0, age, "exponential_threshold_crossed", reliable=True)
        elif onset is not None:
            prediction = fit_exponential_rul(seg_times, hi, age, fallback=fallback)
        else:
            prediction = fallback
        if rul_method == "foundation":
            prediction = estimate_foundation_rul(seg_times, hi, age, fallback=prediction)
        interval = self.calibration.interval(prediction.median, self.mean_training_life * self.time_scale_hours, .90)
        upper_finite = interval.upper if np.isfinite(interval.upper) else max(interval.median * 2, 1.0)
        distribution = FailureDistribution(age + interval.lower, age + interval.median, age + upper_finite)
        service_at, expected_cost, curve = optimize_service(distribution, costs, self.mean_training_life * self.time_scale_hours, min_time=age)
        service_in_hours = max(0.0, service_at - age)
        # Status and recommended service window derive from the same RUL interval and onset gate.
        status = Status.HEALTHY
        if onset is not None and (interval.lower < self.planned_service_lead_hours or service_in_hours < self.planned_service_lead_hours):
            status = Status.CRITICAL
        elif hi[-1] >= .5 or (onset is not None and interval.lower < 1.35 * self.planned_service_lead_hours):
            status = Status.ALERT
        elif onset is not None:
            status = Status.WATCH
        current_feature = segment[-1].feature
        baseline_feature = segment[0:self.baseline_count]
        baseline_rms = float(np.mean([item.feature.rms for item in baseline_feature]))
        baseline_envelope = float(np.mean([item.feature.broadband_envelope_energy for item in baseline_feature]))
        band_names = {name for item in baseline_feature for name in item.feature.fault_band_energy}
        baseline_bands = {name: float(np.mean([item.feature.fault_band_energy.get(name, 0.0) for item in baseline_feature])) for name in band_names}
        location = localise_fault(current_feature.fault_band_energy, baseline_bands) if band_names else None
        if location and "ftf" in band_names:
            ftf_now = float(current_feature.fault_band_energy.get("ftf", 0.0))
            ftf_base = float(baseline_bands.get("ftf", 0.0))
            scores_with_ftf = {**location.scores, "ftf": max(0.0, ftf_now - ftf_base) / max(ftf_base, 1e-12)}
        else:
            scores_with_ftf = location.scores if location else {}
        wait_hours = 6.0
        delay_cost = distribution.expected_cost(service_at + wait_hours, costs, self.mean_training_life * self.time_scale_hours)
        money_saved = max(0.0, delay_cost - expected_cost)
        return {
            "cursor": cursor, "asof_hours": age, "status": status, "health_index": float(hi[-1]),
            "health_raw": float(raw[-1]), "onset_cursor": onset, "onset_threshold": onset_threshold,
            "rul_median_hours": prediction.median, "rul_lower_hours": interval.lower,
            "rul_upper_hours": interval.upper, "rul_method": prediction.method,
            "challenger_status": prediction.status,
            "model_quantiles": list(prediction.quantiles) if prediction.quantiles else None,
            "calibration_count": interval.calibration_count,
            "sample_rate_hz": self.sample_rate_hz,
            "baseline_count": self.baseline_count,
            "calibration_excluded_bearing": True,
            "maintenance_cursor": effective_start or None,
            "recommended_service_at_hours": service_at,
            "service_in_hours": service_in_hours, "lead_time_hours": self.planned_service_lead_hours,
            "expected_cost": expected_cost, "wait_hours": wait_hours, "cost_of_waiting_6_hours": delay_cost,
            "money_saved_vs_waiting": money_saved, "cost_curve": curve,
            "localisation": {"location": location.location, "scores": scores_with_ftf, "margin": location.margin} if location else {"location": "unresolved", "scores": {}, "margin": 0.0},
            "evidence": {
                "rms": current_feature.rms,
                "rms_multiple_of_baseline": current_feature.rms / max(baseline_rms, 1e-12),
                "kurtosis": current_feature.kurtosis,
                "crest_factor": current_feature.crest_factor,
                "broadband_envelope_energy": current_feature.broadband_envelope_energy,
                "envelope_energy_multiple_of_baseline": current_feature.broadband_envelope_energy / max(baseline_envelope, 1e-12),
            },
        }

    def spectrum(self, cursor: int) -> dict:
        current = self._process(cursor)
        baseline = self._process(0)
        return {
            "frequencies_hz": current.frequencies_hz.tolist(),
            "current_amplitude": current.envelope_amplitude.tolist(),
            "baseline_amplitude": baseline.envelope_amplitude.tolist(),
            "fault_frequency_markers_hz": {
                name: value for name, value in vars(self.geometry).items()
                if value is not None
            } if self.geometry else {},
        }

    def timeline(self) -> list[dict]:
        return [self.state(i) for i in range(len(self.samples))]
