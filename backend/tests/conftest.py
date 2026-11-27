from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))


def impact_signal(fs: int = 12_000, seconds: float = 2.0, impact_hz: float = 240.0) -> np.ndarray:
    n = int(fs * seconds)
    x = np.zeros(n)
    for pos in (np.arange(0, seconds, 1 / impact_hz) * fs).astype(int):
        m = min(180, n - pos)
        x[pos:pos + m] += np.exp(-np.arange(m) / 35) * np.sin(2 * np.pi * 2_800 * np.arange(m) / fs)
    return x
