from __future__ import annotations

from dataclasses import dataclass

import numpy as np
try:  # Production dependency; the fallback permits offline scientific smoke checks.
    from scipy.signal import butter, hilbert, sosfiltfilt
    from scipy.stats import kurtosis
except ImportError:  # pragma: no cover - exercised only in constrained development hosts
    def hilbert(x: np.ndarray) -> np.ndarray:
        spectrum = np.fft.fft(x)
        h = np.zeros(len(x))
        h[0] = 1
        h[1:(len(x) + 1) // 2] = 2
        if len(x) % 2 == 0:
            h[len(x) // 2] = 1
        return np.fft.ifft(spectrum * h)
    def kurtosis(x: np.ndarray, fisher: bool = False, bias: bool = False) -> float:
        z = (x - x.mean()) / max(x.std(), np.finfo(float).eps)
        return float(np.mean(z**4) - (3 if fisher else 0))

from app.domain import BearingGeometry, FeatureVector, Snapshot


@dataclass(frozen=True)
class DSPConfig:
    low_hz: float = 500.0
    high_hz: float = 8_000.0
    order: int = 4
    fault_band_fraction: float = 0.05


@dataclass(frozen=True)
class ProcessedSnapshot:
    feature: FeatureVector
    frequencies_hz: np.ndarray
    envelope_amplitude: np.ndarray


def _validate(snapshot: Snapshot, cfg: DSPConfig) -> np.ndarray:
    x = np.asarray(snapshot.samples, dtype=float).reshape(-1)
    if x.size < 32:
        raise ValueError("insufficient data: at least 32 samples are required")
    if not np.all(np.isfinite(x)):
        raise ValueError("invalid samples: waveform contains NaN or infinity")
    nyquist = snapshot.sample_rate_hz / 2
    if not (0 < cfg.low_hz < cfg.high_hz < nyquist):
        raise ValueError("band-pass must lie strictly below the Nyquist frequency")
    return x


def _band_energy(freq: np.ndarray, amp: np.ndarray, center: float, fraction: float) -> float:
    lo, hi = center * (1 - fraction), center * (1 + fraction)
    mask = (freq >= lo) & (freq <= hi)
    return float(np.sum(amp[mask] ** 2)) if mask.any() else 0.0


def process_snapshot(snapshot: Snapshot, geometry: BearingGeometry | None, cfg: DSPConfig = DSPConfig()) -> ProcessedSnapshot:
    """Compute a per-snapshot feature vector without consulting any later observation."""
    x = _validate(snapshot, cfg)
    try:
        sos = butter(cfg.order, [cfg.low_hz, cfg.high_hz], btype="bandpass", fs=snapshot.sample_rate_hz, output="sos")
        filtered = sosfiltfilt(sos, x)
    except NameError:  # FFT ideal band-pass fallback when SciPy is unavailable locally.
        f = np.fft.rfftfreq(x.size, 1 / snapshot.sample_rate_hz)
        spectrum = np.fft.rfft(x)
        spectrum[(f < cfg.low_hz) | (f > cfg.high_hz)] = 0
        filtered = np.fft.irfft(spectrum, n=x.size)
    envelope = np.abs(hilbert(filtered))
    envelope = envelope - np.mean(envelope)
    amplitude = np.abs(np.fft.rfft(envelope)) * 2.0 / envelope.size
    amplitude[0] /= 2.0
    frequencies = np.fft.rfftfreq(envelope.size, 1.0 / snapshot.sample_rate_hz)
    rms = float(np.sqrt(np.mean(x**2)))
    peak = float(np.max(np.abs(x)))
    fault: dict[str, float] = {}
    if geometry:
        for name, value in vars(geometry).items():
            if value and value > 0:
                fault[name] = _band_energy(frequencies, amplitude, value, cfg.fault_band_fraction)
                fault[f"{name}_2x"] = _band_energy(frequencies, amplitude, 2 * value, cfg.fault_band_fraction)
    feature = FeatureVector(
        index=snapshot.index, rms=rms, kurtosis=float(kurtosis(x, fisher=False, bias=False)),
        crest_factor=peak / max(rms, np.finfo(float).eps),
        broadband_envelope_energy=float(np.sum(amplitude**2)), fault_band_energy=fault,
    )
    return ProcessedSnapshot(feature, frequencies, amplitude)
