"""Known-answer fault localization checks using injected band-energy evidence."""
from pathlib import Path

import numpy as np
import pytest

from app.ingest.data_loader import CWRULoader, XJTUSYLoader, DatasetUnavailableError
from app.ingest.localisation import localise_fault


@pytest.mark.parametrize("fault", ["bpfo", "bpfi", "bsf"])
def test_injected_component_is_localised(fault):
    """Check localization after a simulator injects a 10x component-band energy rise."""
    baseline = {name: 1.0 for name in ("bpfo", "bpfi", "bsf")}
    current = dict(baseline)
    current[fault] = 11.0
    assert localise_fault(current, baseline).location == fault


def test_unknown_or_unincreased_component_stays_unresolved():
    """Avoid assigning a component when no band exceeds its baseline."""
    baseline = {name: 2.0 for name in ("bpfo", "bpfi", "bsf")}
    assert localise_fault(baseline, baseline).location == "unresolved"


def test_xjtu_cwru_share_snapshot_interface_and_clear_missing_data(tmp_path: Path):
    """Check both adapters yield the common Snapshot shape and explain absent files."""
    for loader_type in (XJTUSYLoader, CWRULoader):
        loader = loader_type(tmp_path)
        with pytest.raises(DatasetUnavailableError, match="data/processed"):
            list(loader.iter_snapshots("bearing_01"))


def test_canonical_npz_yields_indexed_hours_and_channel(tmp_path: Path):
    """Check timestamps use source interval and common domain snapshot metadata."""
    np.savez(tmp_path / "bearing_01.npz", samples=np.ones((3, 64)), sample_rate_hz=1000,
             snapshot_interval_seconds=60, channels=np.array(["DE"] * 3), bpfo_hz=10)
    snapshots = list(CWRULoader(tmp_path).iter_snapshots("bearing_01"))
    assert [item.index for item in snapshots] == [0, 1, 2]
    assert snapshots[1].timestamp_hours == pytest.approx(1 / 60)
    assert snapshots[0].channel == "DE"
    assert CWRULoader(tmp_path).geometry("bearing_01").bpfo == 10
