from app.conformal import ConformalCalibrator


def test_relative_residual_interval_is_safe_and_has_no_test_label_input():
    calibration = ConformalCalibrator()
    for pred, truth in [(10, 12), (8, 6), (4, 5)]:
        calibration.add(pred, truth, 30)
    before = {k: list(v) for k, v in calibration.residuals.items()}
    interval = calibration.interval(6, 30, .9)
    assert interval.lower >= 0 and interval.upper >= interval.median
    assert before == {k: list(v) for k, v in calibration.residuals.items()}


def test_leave_one_bearing_out_excludes_heldout_and_adds_xjtu_calibration_only():
    training = {"F1": [(10, 12)], "F2": [(10, 11)], "F3": [(10, 20)]}
    auxiliary = {"X1": [(10, 15)]}
    calibration = ConformalCalibrator.leave_one_bearing_out(training, "F2", 30, xjtu_residuals=auxiliary)
    residuals = [value for values in calibration.residuals.values() for value in values]
    assert sorted(residuals) == sorted([.2, 1.0, .5])
    assert .1 not in residuals  # held-out F2 residual is excluded
