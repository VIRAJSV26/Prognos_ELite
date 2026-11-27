#!/usr/bin/env python3
"""Create a deterministic *synthetic* degradation replay fixture for tests and UI demo."""
from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


def synthetic_waveform(index: int, n: int = 4096, fs: int = 12_000, fault_hz: float = 240) -> np.ndarray:
    rng = np.random.default_rng(7_000 + index)
    t = np.arange(n) / fs
    degradation = max(0, index - 20) / 45
    resonance = 2_800
    x = .04 * rng.normal(size=n) + .015 * np.sin(2 * np.pi * 120 * t)
    # Fault-like impulse train excites a resonance; strength increases only after index 20.
    impacts = np.arange(0, n / fs, 1 / fault_hz)
    for time in impacts:
        pos = int(time * fs)
        length = min(120, n - pos)
        if length > 0:
            x[pos:pos + length] += degradation * .22 * np.exp(-np.arange(length) / 30) * np.sin(2 * np.pi * resonance * np.arange(length) / fs)
    return x


def main() -> None:
    output = ROOT / "data" / "synthetic"
    output.mkdir(parents=True, exist_ok=True)
    # Six deterministic simulated machines give the fleet view useful demo content.
    for machine in range(1, 7):
        fault_hz = 210 + machine * 10
        snapshots = np.stack([synthetic_waveform(i + machine * 100, fault_hz=fault_hz) for i in range(70)])
        path = output / f"bearing_synthetic_{machine:03d}.npz"
        np.savez_compressed(path, samples=snapshots, sample_rate_hz=12_000, fault_hz=fault_hz, source="SYNTHETIC physics-inspired fixture; not a public benchmark")
        print(path)


if __name__ == "__main__":
    main()
