from __future__ import annotations

from dataclasses import dataclass
import numpy as np


@dataclass(frozen=True)
class OnsetDetector:
    consecutive: int = 5
    sigma: float = 3.0

    def detect(self, normalized_health: np.ndarray, baseline_count: int) -> tuple[int | None, float]:
        baseline = np.asarray(normalized_health[:baseline_count], dtype=float)
        threshold = float(baseline.mean() + self.sigma * baseline.std(ddof=0))
        # The baseline cannot produce an onset by definition; check only the future prefix.
        run = 0
        for i in range(baseline_count, len(normalized_health)):
            run = run + 1 if normalized_health[i] > threshold else 0
            if run >= self.consecutive:
                return i - self.consecutive + 1, threshold
        return None, threshold
