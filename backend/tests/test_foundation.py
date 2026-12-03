"""Checks for the optional foundation-model challenger boundary.
The core prediction path must operate when no optional ML package is present.
This test deliberately passes a missing local checkpoint directory.
All values in this module use operating hours as the time unit.
"""
from pathlib import Path
import sys
from types import SimpleNamespace

import numpy as np

from app.rul import estimate_foundation_rul, naive_rul


def test_foundation_challenger_is_safe_when_package_or_weights_are_missing(tmp_path: Path):
    """Return a causal fallback RUL in hours with a clear unavailable status."""
    result = estimate_foundation_rul(
        np.arange(12, dtype=float), np.linspace(.1, .5, 12), 11.0,
        fallback=naive_rul(70.0, 11.0), model_dir=tmp_path / "missing",
    )
    assert result.method == "foundation_unavailable"
    assert result.status == "challenger_not_installed"
    assert result.median == 59.0


def test_foundation_challenger_forecasts_causally_with_mocked_chronos(tmp_path: Path, monkeypatch):
    """Use only observations <= current_time and extract threshold-crossing quantiles."""
    model_dir = tmp_path / "chronos-t5-tiny"
    model_dir.mkdir()
    captured_contexts = []

    class _FakeForecast:
        def __init__(self, arr: np.ndarray):
            self._arr = arr

        def detach(self):
            return self

        def cpu(self):
            return self

        def numpy(self):
            return self._arr

    class _FakePipeline:
        @classmethod
        def from_pretrained(cls, path: str, device_map: str = "cpu"):
            return cls()

        def predict(self, context, prediction_length: int, num_samples: int = 32):
            captured_contexts.append(np.asarray(context.data, dtype=float))
            # Sample 0 crosses at step 3 (4h), sample 1 at step 5 (6h), sample 2 at step 7 (8h)
            samples = np.zeros((3, prediction_length), dtype=float)
            samples[0, 3:] = 1.05
            samples[1, 5:] = 1.05
            samples[2, 7:] = 1.05
            return _FakeForecast(samples)

    fake_torch = SimpleNamespace(
        float32="float32",
        tensor=lambda arr, dtype=None: SimpleNamespace(data=arr),
    )
    fake_chronos = SimpleNamespace(ChronosPipeline=_FakePipeline)
    monkeypatch.setitem(sys.modules, "torch", fake_torch)
    monkeypatch.setitem(sys.modules, "chronos", fake_chronos)

    times = np.arange(15, dtype=float)
    health = np.linspace(0.1, 0.9, 15)
    result = estimate_foundation_rul(
        times, health, 9.0, fallback=naive_rul(70.0, 9.0), model_dir=model_dir, horizon=12,
    )
    assert len(captured_contexts[0]) == 10  # strictly times <= 9.0
    assert result.method == "foundation_chronos"
    assert result.status == "available"
    assert result.reliable is True
    assert result.median == 6.0
    assert result.failure_time == 15.0
    assert result.quantiles is not None and len(result.quantiles) == 3


def test_foundation_challenger_handles_no_threshold_crossing(tmp_path: Path, monkeypatch):
    """Fall back cleanly when no forecasted sample reaches HI >= 1.0."""
    model_dir = tmp_path / "chronos-t5-tiny"
    model_dir.mkdir()

    class _FakeForecast:
        def detach(self): return self
        def cpu(self): return self
        def numpy(self): return np.full((2, 10), 0.4, dtype=float)

    class _FakePipeline:
        @classmethod
        def from_pretrained(cls, path: str, device_map: str = "cpu"): return cls()
        def predict(self, context, prediction_length: int, num_samples: int = 32): return _FakeForecast()

    monkeypatch.setitem(sys.modules, "torch", SimpleNamespace(float32="float32", tensor=lambda a, dtype=None: a))
    monkeypatch.setitem(sys.modules, "chronos", SimpleNamespace(ChronosPipeline=_FakePipeline))

    result = estimate_foundation_rul(
        np.arange(10, dtype=float), np.linspace(0.1, 0.3, 10), 9.0,
        fallback=naive_rul(70.0, 9.0), model_dir=model_dir, horizon=10,
    )
    assert result.method == "foundation_unavailable"
    assert result.status == "challenger_no_threshold_crossing"
    assert result.median == 61.0
