from __future__ import annotations

import numpy as np

from app.conformal import ConformalCalibrator
from app.decision import FailureDistribution, optimize_service
from app.domain import BearingGeometry, CostProfile, Snapshot, Status
from app.dsp import DSPConfig, process_snapshot
from app.health import HealthIndexModel, OnsetDetector
from app.rul import fit_exponential_rul, naive_rul
from app.ingest.localisation import localise_fault


class ReplayEngine:
    """Deterministic prefix-state engine shared by HTTP, WebSocket and benchmark paths."""

    def __init__(self, samples: np.ndarray, sample_rate_hz: float, *, geometry: BearingGeometry | None = None, time_scale_hours: float = 1.0, baseline_count: int = 20, calibrated_threshold: float = 8.0, calibration: ConformalCalibrator | None = None, mean_training_life: float = 70.0, planned_service_lead_hours: float = 48.0):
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
        for predicted, actual in ((12, 15), (10, 8), (8, 12), (6, 7), (4, 3), (2, 3)):
            c.add(predicted, actual, 70)
        return c

    def _process(self, k: int):
        if not 0 <= k < len(self.samples):
            raise IndexError("snapshot cursor is outside this replay")
        if k not in self._processed:
            snapshot = Snapshot(k, k * self.time_scale_hours, self.samples[k], self.sample_rate_hz)
            self._processed[k] = process_snapshot(snapshot, self.geometry, DSPConfig(low_hz=500, high_hz=min(5000, self.sample_rate_hz / 2 - 50)))
        return self._processed[k]

    def state(self, cursor: int, costs: CostProfile = CostProfile()) -> dict:
        # No loop ever runs beyond cursor: this is the core replay leakage invariant.
        prefix = [self._process(i) for i in range(cursor + 1)]
        features = np.vstack([x.feature.values() for x in prefix])
        if len(features) < self.baseline_count:
            return {
                "cursor": cursor, "asof_hours": cursor * self.time_scale_hours,
                "status": Status.HEALTHY, "reason": "Not enough baseline data yet",
                "health_index": None, "health_raw": None, "onset_cursor": None,
                "onset_threshold": None, "rul_median_hours": None,
                "rul_lower_hours": None, "rul_upper_hours": None,
                "rul_method": "pending_baseline", "calibration_count": 0,
                "recommended_service_at_hours": None, "expected_cost": None,
                "cost_of_waiting_3_days": None, "cost_curve": [], "evidence": {},
            }
        model = HealthIndexModel(baseline_count=self.baseline_count).fit_baseline(features)
        model.calibrate_failure_threshold(np.array([self.calibrated_threshold]))
        raw, hi = model.transform(features)
        onset, onset_threshold = OnsetDetector().detect(hi, self.baseline_count)
        age = cursor * self.time_scale_hours
        fallback = naive_rul(self.mean_training_life * self.time_scale_hours, age)
        prediction = fit_exponential_rul(np.arange(len(hi)) * self.time_scale_hours, hi, age, fallback=fallback)
        interval = self.calibration.interval(prediction.median, self.mean_training_life * self.time_scale_hours, .90)
        status = Status.HEALTHY
        if onset is not None:
            status = Status.WATCH
        if hi[-1] >= .5:
            status = Status.ALERT
        # A wide early-life interval can legitimately have a zero lower bound. It must
        # not become a Critical alert until degradation has actually been sustained.
        if onset is not None and interval.lower < self.planned_service_lead_hours:
            status = Status.CRITICAL
        distribution = FailureDistribution(age + interval.lower, age + interval.median, age + interval.upper if np.isfinite(interval.upper) else age + max(interval.median * 2, 1))
        service_at, expected_cost, curve = optimize_service(distribution, costs, self.mean_training_life * self.time_scale_hours)
        current_feature = prefix[-1].feature
        baseline_feature = prefix[0:self.baseline_count]
        baseline_rms = float(np.mean([item.feature.rms for item in baseline_feature]))
        baseline_envelope = float(np.mean([item.feature.broadband_envelope_energy for item in baseline_feature]))
        band_names = {name for item in baseline_feature for name in item.feature.fault_band_energy}
        baseline_bands = {name: float(np.mean([item.feature.fault_band_energy.get(name, 0.0) for item in baseline_feature])) for name in band_names}
        location = localise_fault(current_feature.fault_band_energy, baseline_bands) if band_names else None
        delay_cost = distribution.expected_cost(service_at + 72.0, costs, self.mean_training_life * self.time_scale_hours)
        return {
            "cursor": cursor, "asof_hours": age, "status": status, "health_index": float(hi[-1]),
            "health_raw": float(raw[-1]), "onset_cursor": onset, "onset_threshold": onset_threshold,
            "rul_median_hours": prediction.median, "rul_lower_hours": interval.lower,
            "rul_upper_hours": interval.upper, "rul_method": prediction.method,
            "calibration_count": interval.calibration_count, "recommended_service_at_hours": service_at,
            "expected_cost": expected_cost, "cost_of_waiting_3_days": delay_cost,
            "cost_curve": curve,
            "localisation": {"location": location.location, "scores": location.scores, "margin": location.margin} if location else {"location": "unresolved", "scores": {}, "margin": 0.0},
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
