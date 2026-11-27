import numpy as np
from app.rul import fit_exponential_rul, naive_rul


def test_exponential_rul_fit_and_prefix_guard():
    t = np.arange(40, dtype=float)
    h = .1 * np.exp(.06 * t) + .02
    prediction = fit_exponential_rul(t, h, 30, window=25)
    assert prediction.reliable
    assert prediction.failure_time > 30
    assert prediction.median > 0


def test_unreliable_fit_uses_naive_fallback():
    fallback = naive_rul(100, 30)
    result = fit_exponential_rul(np.arange(5), np.ones(5) * .1, 4, fallback=fallback)
    assert result.method == "naive" and result.median == 70
