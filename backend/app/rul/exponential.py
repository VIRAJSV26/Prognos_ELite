from __future__ import annotations

from dataclasses import dataclass
import numpy as np
try:
    from scipy.optimize import curve_fit
except ImportError:  # pragma: no cover - offline fallback for validation hosts
    curve_fit = None


@dataclass(frozen=True)
class RULPrediction:
    median: float
    failure_time: float
    method: str
    parameters: tuple[float, float, float] | None = None
    reliable: bool = False
    status: str = "available"
    quantiles: tuple[float, float, float] | None = None


def naive_rul(mean_training_life: float, age: float) -> RULPrediction:
    return RULPrediction(max(0.0, mean_training_life - age), mean_training_life, "naive", reliable=True)


def _model(t: np.ndarray, a: float, b: float, c: float) -> np.ndarray:
    return a * np.exp(np.clip(b * t, -50, 50)) + c


def fit_exponential_rul(times: np.ndarray, health: np.ndarray, current_time: float, *, window: int = 20, fallback: RULPrediction | None = None) -> RULPrediction:
    """Fit only observations through current_time and fall back instead of inventing a fit."""
    times, health = np.asarray(times, float), np.asarray(health, float)
    valid = np.isfinite(times) & np.isfinite(health) & (times <= current_time)
    t, h = times[valid][-window:], health[valid][-window:]
    if len(t) < 6 or np.ptp(h) < 1e-4:
        return fallback or RULPrediction(float("nan"), float("nan"), "unreliable", reliable=False)
    shifted = t - t[0]
    try:
        if curve_fit is None:
            candidates = []
            for c0 in np.linspace(-.2, min(float(h.min()) - 1e-5, .8), 50):
                y = h - c0
                if np.any(y <= 0):
                    continue
                b0, log_a = np.polyfit(shifted, np.log(y), 1)
                if 1e-6 <= b0 <= 2:
                    candidates.append((float(np.mean((_model(shifted, np.exp(log_a), b0, c0) - h) ** 2)), (np.exp(log_a), b0, c0)))
            if not candidates:
                raise ValueError("no stable exponential fallback fit")
            params = min(candidates, key=lambda item: item[0])[1]
        else:
            params, _ = curve_fit(_model, shifted, h, p0=(max(h[-1] - h[0], .01), .03, min(h[0], .9)), bounds=([0, 1e-6, -2], [10, 2, .99]), maxfev=10_000)
        a, b, c = map(float, params)
        if a <= 0 or b <= 0 or c >= 1 or 1 <= c:
            raise ValueError("invalid exponential parameters")
        crossing = t[0] + np.log((1 - c) / a) / b
        if not np.isfinite(crossing) or crossing < current_time or (crossing - current_time) > 250.0:
            raise ValueError("failure crossing is in the past, unbounded, or invalid")
        return RULPrediction(float(crossing - current_time), float(crossing), "exponential", (a, b, c), True)
    except (RuntimeError, ValueError, FloatingPointError):
        return fallback or RULPrediction(float("nan"), float("nan"), "unreliable", reliable=False)
