from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Mapping

import numpy as np


class Status(StrEnum):
    HEALTHY = "Healthy"
    WATCH = "Watch"
    ALERT = "Alert"
    CRITICAL = "Critical"


@dataclass(frozen=True)
class BearingGeometry:
    """Known defect frequencies in Hz. Omit geometry instead of guessing it."""

    bpfo: float | None = None
    bpfi: float | None = None
    bsf: float | None = None
    ftf: float | None = None


@dataclass(frozen=True)
class Snapshot:
    index: int
    timestamp_hours: float
    samples: np.ndarray
    sample_rate_hz: float
    channel: str = "horizontal"


@dataclass
class FeatureVector:
    index: int
    rms: float
    kurtosis: float
    crest_factor: float
    broadband_envelope_energy: float
    fault_band_energy: Mapping[str, float] = field(default_factory=dict)

    def values(self) -> np.ndarray:
        return np.array(
            [self.rms, self.kurtosis, self.crest_factor, self.broadband_envelope_energy,
             *[self.fault_band_energy[k] for k in sorted(self.fault_band_energy)]],
            dtype=float,
        )


@dataclass(frozen=True)
class CostProfile:
    planned: float = 15_000.0
    failure: float = 120_000.0
    downtime_per_hour: float = 40_000.0
    planned_hours: float = 2.0
    unplanned_hours: float = 12.0

    def validate(self) -> None:
        if any(x < 0 for x in (self.planned, self.failure, self.downtime_per_hour,
                               self.planned_hours, self.unplanned_hours)):
            raise ValueError("Cost parameters cannot be negative")
