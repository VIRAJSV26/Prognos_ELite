import numpy as np
from app.domain import BearingGeometry, Snapshot
from app.dsp import DSPConfig, process_snapshot
from conftest import impact_signal


def test_envelope_peak_recovers_known_impact_frequency_within_fft_bin():
    fs, expected = 12_000, 240.0
    result = process_snapshot(Snapshot(0, 0, impact_signal(fs=fs, impact_hz=expected), fs), BearingGeometry(bpfo=expected), DSPConfig(500, 5_000))
    band = (result.frequencies_hz > 150) & (result.frequencies_hz < 350)
    peak = result.frequencies_hz[band][np.argmax(result.envelope_amplitude[band])]
    assert abs(peak - expected) <= fs / len(result.envelope_amplitude) / 2
    assert result.feature.fault_band_energy["bpfo"] > 0


def test_invalid_samples_are_rejected():
    bad = np.full(256, np.nan)
    try:
        process_snapshot(Snapshot(0, 0, bad, 12_000), None)
    except ValueError as exc:
        assert "invalid" in str(exc)
    else:
        assert False
