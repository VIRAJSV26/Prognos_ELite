"""Compare fault-frequency evidence with a bearing's healthy baseline.

The output is evidence ranking, not a diagnosis or unconditional fault label.
Only explicit, documented fault-frequency bands are accepted as inputs.
No bearing geometry or defect frequency is generated in this module.
If none of the bands is stronger than baseline, location is unresolved.
Evaluation reports a match only where a documented label is available.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping


COMPONENTS = ("bpfo", "bpfi", "bsf")


@dataclass(frozen=True)
class LocalisationEvidence:
    """Normalized positive excess energy for fault components and winning location."""

    scores: dict[str, float]
    location: str
    margin: float


def localise_fault(current: Mapping[str, float], baseline: Mapping[str, float], *, threshold: float = 0.05) -> LocalisationEvidence:
    """Rank normalized excess envelope energy using dimensionless band energies."""
    if not 0 <= threshold:
        raise ValueError("threshold must be non-negative")
    scores: dict[str, float] = {}
    for component in COMPONENTS:
        now = float(current.get(component, 0.0))
        then = float(baseline.get(component, 0.0))
        if now < 0 or then < 0:
            raise ValueError("band energies must be non-negative")
        scores[component] = max(0.0, now - then) / max(then, 1e-12)
    ordered = sorted(scores.items(), key=lambda item: item[1], reverse=True)
    location = ordered[0][0] if ordered[0][1] > threshold else "unresolved"
    margin = ordered[0][1] - ordered[1][1]
    return LocalisationEvidence(scores, location, margin)
