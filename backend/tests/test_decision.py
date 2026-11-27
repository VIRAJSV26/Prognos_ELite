import time
from app.decision import FailureDistribution, optimize_service
from app.domain import CostProfile


def test_higher_failure_cost_does_not_move_optimum_later_for_fixed_distribution():
    distribution = FailureDistribution(20, 30, 40)
    early, _, _ = optimize_service(distribution, CostProfile(failure=100_000), 70)
    later_penalty, _, _ = optimize_service(distribution, CostProfile(failure=500_000), 70)
    assert later_penalty <= early


def test_cost_calculation_is_fast_after_model_outputs_are_available():
    start = time.perf_counter()
    optimize_service(FailureDistribution(20, 30, 40), CostProfile(), 70)
    assert time.perf_counter() - start < .3
