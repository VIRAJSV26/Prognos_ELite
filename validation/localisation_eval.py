#!/usr/bin/env python3
"""Evaluate fault-frequency localization on installed, labelled IMS and CWRU bearings.

Each dataset needs preprocessed NPZ files under data/processed/<dataset>/ and a
labels.csv with bearing_id,true_component; components are bpfo, bpfi, bsf, unresolved.
IMS label rows must record the documented failed component from its test README.
CWRU label rows must record the fault-location label from the source file metadata.
This script never infers a label or geometry and prints unavailable rows explicitly.
"""
from __future__ import annotations

import csv
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.dsp import process_snapshot
from app.ingest.data_loader import CWRULoader, IMSLoader, DatasetUnavailableError
from app.ingest.localisation import COMPONENTS, localise_fault


def bearing_match(loader, bearing_id: str, expected: str) -> tuple[str, int]:
    """Return best documented component and number of usable post-baseline windows."""
    geometry = loader.geometry(bearing_id)
    if geometry is None:
        return "unresolved", 0
    snapshots = list(loader.iter_snapshots(bearing_id))
    if len(snapshots) < 3:
        return "unresolved", 0
    processed = [process_snapshot(s, geometry) for s in snapshots]
    base = processed[:min(20, len(processed) - 1)]
    baseline = {
        name: float(np.mean([item.feature.fault_band_energy.get(name, 0.0) for item in base]))
        for name in COMPONENTS
    }
    evidence = []
    for item in processed[len(base):]:
        current = {name: item.feature.fault_band_energy.get(name, 0.0) for name in COMPONENTS}
        evidence.append(localise_fault(current, baseline))
    if not evidence:
        return "unresolved", 0
    # Bearing-level vote prevents thousands of adjacent windows counting as independent tests.
    votes = {name: sum(result.location == name for result in evidence) for name in COMPONENTS}
    best = max(votes, key=votes.get)
    return (best if votes[best] > 0 else "unresolved"), len(evidence)


def evaluate(dataset: str, loader_type) -> tuple[str, int, int, float | None]:
    """Evaluate labelled bearings and return status, matches, labelled count and rate."""
    root = ROOT / "data" / "processed" / dataset
    labels = root / "labels.csv"
    if not root.is_dir() or not labels.is_file():
        return "UNAVAILABLE", 0, 0, None
    loader = loader_type(root)
    matches = labelled = 0
    with labels.open(newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream):
            bearing_id, expected = row.get("bearing_id", "").strip(), row.get("true_component", "").strip().lower()
            if not bearing_id or expected not in (*COMPONENTS, "unresolved"):
                continue
            try:
                predicted, usable = bearing_match(loader, bearing_id, expected)
            except (DatasetUnavailableError, ValueError, OSError):
                predicted, usable = "unresolved", 0
            if usable == 0:
                continue
            labelled += 1
            matches += predicted == expected
    return ("OK" if labelled else "NO LABELLED BEARINGS"), matches, labelled, matches / labelled if labelled else None


def main() -> None:
    """Print an honest per-dataset component-match summary."""
    print("Dataset | Status | Matched / labelled bearings | Match rate")
    print("--- | --- | ---: | ---:")
    for name, cls in (("IMS", IMSLoader), ("CWRU", CWRULoader)):
        status, matched, count, rate = evaluate(name.lower(), cls)
        rate_text = "unavailable" if rate is None else f"{rate:.1%}"
        print(f"{name} | {status} | {matched} / {count} | {rate_text}")
    print("Evidence uses supplied geometry and labels.csv source labels; unknown geometry or weak evidence is unresolved.")


if __name__ == "__main__":
    main()
