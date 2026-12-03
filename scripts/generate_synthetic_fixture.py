#!/usr/bin/env python3
"""Create deterministic *synthetic* degradation replay fixtures staggered across life stages."""
from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

# Named synthetic preset: SKF 6205-2RS class @ 3600 RPM (fr = 60 Hz, N=10, d=7.5, D=37.5)
PRESET_NAME = "SKF 6205-2RS · 3600 RPM (SYNTHETIC)"
RPM = 3600.0
BPFO_HZ = 240.0
BPFI_HZ = 360.0
BSF_HZ = 144.0
FTF_HZ = 24.0

# Staggered trajectories across 70 snapshots (0..69) so at a shared fleet clock (asof=48)
# the fleet displays Critical, Alert, Watch, and Healthy machines simultaneously.
MACHINE_PROFILES = [
    {"machine": 1, "fault_type": "bpfo", "fault_hz": BPFO_HZ, "onset": 20, "rate": 0.070, "scale": 0.019},  # Critical at 48
    {"machine": 2, "fault_type": "bpfi", "fault_hz": BPFI_HZ, "onset": 22, "rate": 0.056, "scale": 0.019},  # Critical/Alert at 48
    {"machine": 3, "fault_type": "bpfo", "fault_hz": BPFO_HZ, "onset": 20, "rate": 0.0085, "scale": 0.27},  # Alert at 48
    {"machine": 4, "fault_type": "bsf",  "fault_hz": BSF_HZ,  "onset": 32, "rate": 0.062, "scale": 0.016},  # Watch at 48
    {"machine": 5, "fault_type": "bpfo", "fault_hz": BPFO_HZ, "onset": 54, "rate": 0.065, "scale": 0.018},  # Healthy at 48
    {"machine": 6, "fault_type": "bpfi", "fault_hz": BPFI_HZ, "onset": 59, "rate": 0.065, "scale": 0.018},  # Healthy at 48
]


def synthetic_waveform(
    snapshot_index: int,
    *,
    seed_offset: int = 0,
    onset: int = 20,
    rate: float = 0.06,
    scale: float = 0.008,
    n: int = 4096,
    fs: int = 12_000,
    fault_hz: float = BPFO_HZ,
) -> np.ndarray:
    rng = np.random.default_rng(17_000 + seed_offset * 1_000 + snapshot_index)
    t = np.arange(n) / fs
    elapsed = max(0, snapshot_index - onset)
    degradation = 0.0 if elapsed == 0 else scale * (np.exp(rate * elapsed) - 1.0)
    resonance = 2_800
    x = 0.04 * rng.normal(size=n) + 0.015 * np.sin(2 * np.pi * 120 * t)
    if degradation > 0:
        impacts = np.arange(0, n / fs, 1 / fault_hz)
        for time in impacts:
            pos = int(time * fs)
            length = min(120, n - pos)
            if length > 0:
                x[pos:pos + length] += (
                    degradation
                    * np.exp(-np.arange(length) / 30)
                    * np.sin(2 * np.pi * resonance * np.arange(length) / fs)
                )
    return x


def main() -> None:
    output = ROOT / "data" / "synthetic"
    output.mkdir(parents=True, exist_ok=True)
    for prof in MACHINE_PROFILES:
        machine = prof["machine"]
        snapshots = np.stack([
            synthetic_waveform(
                i,
                seed_offset=machine,
                onset=prof["onset"],
                rate=prof["rate"],
                scale=prof["scale"],
                fault_hz=prof["fault_hz"],
            )
            for i in range(70)
        ])
        path = output / f"bearing_synthetic_{machine:03d}.npz"
        np.savez_compressed(
            path,
            samples=snapshots,
            sample_rate_hz=12_000,
            fault_hz=prof["fault_hz"],
            fault_type=prof["fault_type"],
            preset_name=PRESET_NAME,
            rpm=RPM,
            bpfo_hz=BPFO_HZ,
            bpfi_hz=BPFI_HZ,
            bsf_hz=BSF_HZ,
            ftf_hz=FTF_HZ,
            source="SYNTHETIC physics-inspired fixture; not a public benchmark",
        )
        print(path)


if __name__ == "__main__":
    main()
