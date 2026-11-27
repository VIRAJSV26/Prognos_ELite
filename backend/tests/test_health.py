import numpy as np
from app.health import HealthIndexModel, OnsetDetector


def test_baseline_only_normalization_and_no_baseline_onset():
    rng = np.random.default_rng(1)
    healthy = rng.normal(0, .05, (20, 3))
    later = np.r_[healthy, np.tile([2, 2, 2], (10, 1))]
    model = HealthIndexModel(baseline_count=20).fit_baseline(later)
    before = model.mean_.copy()
    model.calibrate_failure_threshold(np.array([4.0, 5.0]))
    _, hi = model.transform(later)
    assert np.array_equal(before, model.mean_)
    onset, threshold = OnsetDetector(consecutive=5).detect(hi, 20)
    assert onset is not None and onset >= 20
    assert not np.any(hi[:20] > threshold)
