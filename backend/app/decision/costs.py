from __future__ import annotations

from dataclasses import dataclass
import numpy as np

from app.domain import CostProfile


@dataclass(frozen=True)
class FailureDistribution:
    """Piecewise-uniform failure time distribution derived from a prediction interval."""
    lower: float
    median: float
    upper: float

    def __post_init__(self) -> None:
        if not (0 <= self.lower <= self.median <= self.upper):
            raise ValueError("failure-time quantiles must be ordered and non-negative")

    def cdf(self, t: float) -> float:
        if t <= self.lower:
            return 0.0
        if t >= self.upper:
            return 1.0
        # Equal probability in each quantile half; this is a documented piecewise-linear CDF.
        if t <= self.median:
            return .5 * (t - self.lower) / max(self.median - self.lower, 1e-9)
        return .5 + .5 * (t - self.median) / max(self.upper - self.median, 1e-9)

    def expected_positive_part(self, service_time: float) -> float:
        # Exact integral of survival for two uniform pieces, using a dense-free analytic form.
        points = (self.lower, self.median, self.upper)
        total = 0.0
        for lo, hi, mass in ((points[0], points[1], .5), (points[1], points[2], .5)):
            if hi <= service_time:
                continue
            start = max(lo, service_time)
            width = max(hi - lo, 1e-9)
            # integral from start to hi of (hi-x)/width * mass
            total += mass * (hi - start) ** 2 / (2 * width)
        return float(total)

    def expected_cost(self, service_time: float, costs: CostProfile, mean_life: float) -> float:
        costs.validate()
        failed = self.cdf(service_time)
        planned = costs.planned + costs.planned_hours * costs.downtime_per_hour
        unplanned = costs.failure + costs.unplanned_hours * costs.downtime_per_hour
        return float(planned * (1 - failed) + unplanned * failed + costs.planned * self.expected_positive_part(service_time) / max(mean_life, 1e-9))


def optimize_service(distribution: FailureDistribution, costs: CostProfile, mean_life: float, *, candidates: np.ndarray | None = None) -> tuple[float, float, list[tuple[float, float]]]:
    candidates = np.asarray(candidates if candidates is not None else np.linspace(0, distribution.upper, 121), float)
    curve = [(float(t), distribution.expected_cost(float(t), costs, mean_life)) for t in candidates]
    optimum = min(curve, key=lambda p: p[1])
    return optimum[0], optimum[1], curve


def policy_costs(distribution: FailureDistribution, costs: CostProfile, mean_life: float) -> dict[str, float]:
    _, optimal, _ = optimize_service(distribution, costs, mean_life)
    return {
        "run_to_failure": distribution.expected_cost(distribution.upper, costs, mean_life),
        "fixed_calendar_70pct": distribution.expected_cost(.7 * mean_life, costs, mean_life),
        "cost_optimal": optimal,
    }
