from __future__ import annotations

from dataclasses import dataclass
import numpy as np


@dataclass
class HealthIndexModel:
    baseline_count: int = 20
    alpha: float = 0.2
    threshold_raw: float | None = None
    mean_: np.ndarray | None = None
    precision_: np.ndarray | None = None
    baseline_mean_: float = 0.0
    baseline_std_: float = 0.0

    def fit_baseline(self, features: np.ndarray) -> "HealthIndexModel":
        """Fit only the bearing's initial healthy prefix, never a full trajectory."""
        if len(features) < self.baseline_count:
            raise ValueError("not enough baseline snapshots")
        baseline = np.asarray(features[:self.baseline_count], dtype=float)
        if not np.all(np.isfinite(baseline)):
            raise ValueError("baseline features must be finite")
        self.mean_ = baseline.mean(axis=0)
        covariance = np.cov(baseline, rowvar=False)
        covariance = np.atleast_2d(covariance) + np.eye(baseline.shape[1]) * 1e-6
        self.precision_ = np.linalg.pinv(covariance)
        raw = self.raw_scores(baseline)
        self.baseline_mean_, self.baseline_std_ = float(raw.mean()), float(raw.std(ddof=0))
        return self

    def calibrate_failure_threshold(self, training_terminal_scores: np.ndarray) -> "HealthIndexModel":
        values = np.asarray(training_terminal_scores, dtype=float)
        if values.size == 0 or not np.all(np.isfinite(values)):
            raise ValueError("training terminal scores are required for threshold calibration")
        self.threshold_raw = float(np.median(values))
        if self.threshold_raw <= self.baseline_mean_:
            self.threshold_raw = self.baseline_mean_ + max(3 * self.baseline_std_, 1e-6)
        return self

    def raw_scores(self, features: np.ndarray) -> np.ndarray:
        if self.mean_ is None or self.precision_ is None:
            raise RuntimeError("fit_baseline must be called first")
        delta = np.asarray(features, dtype=float) - self.mean_
        return np.sqrt(np.maximum(np.einsum("...i,ij,...j->...", delta, self.precision_, delta), 0))

    def transform(self, features: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        if self.threshold_raw is None:
            raise RuntimeError("calibrate_failure_threshold must be called with other training bearings")
        raw = self.raw_scores(features)
        smooth = np.empty_like(raw)
        for i, score in enumerate(raw):
            smooth[i] = score if i == 0 else self.alpha * score + (1 - self.alpha) * smooth[i - 1]
        denom = max(self.threshold_raw - self.baseline_mean_, 1e-9)
        return raw, np.maximum(0.0, (smooth - self.baseline_mean_) / denom)
