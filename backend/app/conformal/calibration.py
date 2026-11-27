from __future__ import annotations

from dataclasses import dataclass, field
from collections import defaultdict
from collections.abc import Mapping
import numpy as np


@dataclass(frozen=True)
class Interval:
    lower: float
    median: float
    upper: float
    level: float
    quantile: float
    calibration_count: int


@dataclass
class ConformalCalibrator:
    """Relative-residual conformal calibration keyed by life stage."""
    residuals: dict[str, list[float]] = field(default_factory=lambda: defaultdict(list))

    @classmethod
    def leave_one_bearing_out(
        cls,
        femto_residuals: Mapping[str, list[tuple[float, float]]],
        held_out_bearing: str,
        mean_life: float,
        *,
        xjtu_residuals: Mapping[str, list[tuple[float, float]]] | None = None,
    ) -> "ConformalCalibrator":
        """Fit relative residual calibration excluding one FEMTO bearing.

        The FEMTO mapping contains bearing_id -> (predicted RUL, true RUL) pairs;
        optional XJTU-SY records join calibration only and never become evaluation labels.
        All RUL inputs use the same operating-time unit, normally hours.
        """
        if held_out_bearing not in femto_residuals:
            raise KeyError(f"held-out bearing {held_out_bearing!r} is not in FEMTO training data")
        calibrator = cls()
        for bearing_id, pairs in femto_residuals.items():
            if bearing_id == held_out_bearing:
                continue
            for predicted, truth in pairs:
                calibrator.add(predicted, truth, mean_life)
        for pairs in (xjtu_residuals or {}).values():
            for predicted, truth in pairs:
                calibrator.add(predicted, truth, mean_life)
        return calibrator

    @staticmethod
    def stage(predicted_rul: float, mean_life: float) -> str:
        ratio = predicted_rul / max(mean_life, 1e-9)
        return "early" if ratio > .66 else "middle" if ratio > .33 else "late"

    def add(self, predicted_rul: float, true_rul: float, mean_life: float) -> None:
        if predicted_rul <= 1e-9 or not np.isfinite(predicted_rul) or not np.isfinite(true_rul):
            return
        self.residuals[self.stage(predicted_rul, mean_life)].append(abs(true_rul - predicted_rul) / predicted_rul)

    def interval(self, predicted_rul: float, mean_life: float, level: float = .90) -> Interval:
        stage = self.stage(predicted_rul, mean_life)
        values = self.residuals.get(stage) or [x for v in self.residuals.values() for x in v]
        if not values:
            return Interval(0.0, predicted_rul, float("inf"), level, float("inf"), 0)
        # finite sample, conservative empirical rank
        ordered = np.sort(np.asarray(values, float))
        rank = min(len(ordered) - 1, int(np.ceil((len(ordered) + 1) * level)) - 1)
        q = float(ordered[max(rank, 0)])
        return Interval(max(0.0, predicted_rul * (1 - q)), predicted_rul, predicted_rul * (1 + q), level, q, len(ordered))

    def coverage(self, predictions: list[tuple[float, float]], mean_life: float, level: float) -> float | None:
        if not predictions:
            return None
        hits = []
        for pred, truth in predictions:
            interval = self.interval(pred, mean_life, level)
            hits.append(interval.lower <= truth <= interval.upper)
        return float(np.mean(hits))
