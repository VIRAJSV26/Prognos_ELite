#!/usr/bin/env python3
from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
fixture = ROOT / "data" / "synthetic" / "bearing_synthetic_001.npz"
if not fixture.exists():
    raise SystemExit("Run scripts/generate_synthetic_fixture.py first.")
data = np.load(fixture)
rms = np.sqrt(np.mean(data["samples"] ** 2, axis=1))
out = ROOT / "data" / "synthetic" / "rms_over_time.csv"
np.savetxt(out, np.c_[np.arange(len(rms)), rms], delimiter=",", header="snapshot,rms", comments="")
print(out)
