"""Optional Chronos challenger for causal Health Index forecasting.
It loads a checkpoint only from the local ignored models directory.
It never downloads weights and never prevents the exponential RUL method from running.
Chronos is imported only when a caller requests this challenger.
The returned prediction uses operating-time units supplied by the caller.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

from .exponential import RULPrediction


DEFAULT_MODEL_DIR = Path(__file__).resolve().parents[3] / "data" / "models" / "chronos-t5-tiny"


def challenger_available(model_dir: Path = DEFAULT_MODEL_DIR) -> bool:
    """Return True only when optional Chronos dependencies and local weights exist."""
    if not model_dir.is_dir():
        return False
    try:
        import torch  # noqa: F401
        from chronos import ChronosPipeline  # noqa: F401
    except ImportError:
        return False
    return True


def estimate_foundation_rul(
    times: np.ndarray,
    health: np.ndarray,
    current_time: float,
    *,
    fallback: RULPrediction,
    model_dir: Path = DEFAULT_MODEL_DIR,
    horizon: int = 100,
) -> RULPrediction:
    """Forecast Health Index after ``current_time`` and return RUL in time units.

    The local Chronos checkpoint must exist at ``model_dir``.  The function consumes
    only samples with timestamps less than or equal to ``current_time``.
    """
    if not model_dir.is_dir():
        return _unavailable(fallback, "challenger_not_installed")
    try:
        import torch
        from chronos import ChronosPipeline
    except ImportError:
        return _unavailable(fallback, "challenger_not_installed")
    times = np.asarray(times, dtype=float)
    health = np.asarray(health, dtype=float)
    valid = np.isfinite(times) & np.isfinite(health) & (times <= current_time)
    observed_times, observed_health = times[valid], health[valid]
    if len(observed_health) < 8:
        return _unavailable(fallback, "insufficient_context")
    try:
        interval = float(np.median(np.diff(observed_times)))
        if not np.isfinite(interval) or interval <= 0:
            raise ValueError("invalid health time interval")
        pipeline = ChronosPipeline.from_pretrained(str(model_dir), device_map="cpu")
        context = torch.tensor(observed_health, dtype=torch.float32)
        try:
            forecast = pipeline.predict(context, prediction_length=horizon, num_samples=32)
        except TypeError:
            forecast = pipeline.predict(context, prediction_length=horizon)
        arr = forecast.detach().cpu().numpy() if hasattr(forecast, "detach") else np.asarray(forecast)
        samples = np.asarray(arr, dtype=float).reshape(-1, horizon)
        crossings = []
        for sample in samples:
            hit = np.flatnonzero(sample >= 1.0)
            if len(hit):
                crossings.append((int(hit[0]) + 1) * interval)
        if not crossings:
            return _unavailable(fallback, "challenger_no_threshold_crossing")
        q10, median, q90 = (float(v) for v in np.quantile(crossings, [0.10, 0.50, 0.90]))
        return RULPrediction(
            median,
            current_time + median,
            "foundation_chronos",
            reliable=True,
            status="available",
            quantiles=(q10, median, q90),
        )
    except (RuntimeError, ValueError, TypeError, OSError):
        return _unavailable(fallback, "challenger_error")


def _unavailable(fallback: RULPrediction, status: str) -> RULPrediction:
    """Preserve a causal fallback prediction while exposing challenger availability."""
    return RULPrediction(
        fallback.median,
        fallback.failure_time,
        "foundation_unavailable",
        fallback.parameters,
        fallback.reliable,
        status,
    )
