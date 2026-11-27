"""Load verified, preprocessed bearing snapshots through one small interface.

Dataset archives are not redistributed by Prognos and remain outside Git.
Raw format parsing stays dataset-specific and must follow the source README.
This module accepts a documented intermediate NPZ format after validation.
One yielded object always represents one sampled vibration snapshot.
Missing data raises an actionable error instead of creating observations.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Iterator

import numpy as np

from app.domain import BearingGeometry, Snapshot


class DatasetUnavailableError(FileNotFoundError):
    """Raised when a requested public dataset or processed bearing is absent."""


@dataclass(frozen=True)
class DatasetInfo:
    """Document source metadata and the expected manual installation directory."""

    name: str
    default_sample_rate_hz: float | None
    manual_installation: str


class SnapshotDataset:
    """Read one bearing NPZ file as indexed, time-stamped vibration snapshots.

    The NPZ schema is `samples` (snapshots x samples), `sample_rate_hz`, optional
    `snapshot_interval_seconds`, optional `channels`, and optional geometry fields
    `bpfo_hz`, `bpfi_hz`, `bsf_hz`, and `ftf_hz`. No frequency is inferred here.
    """

    dataset_name = "dataset"
    info: DatasetInfo

    def __init__(self, root: str | Path):
        """Create a loader rooted at a dataset directory."""
        self.root = Path(root)

    def bearing_path(self, bearing_id: str) -> Path:
        """Return the canonical processed path for a bearing identifier."""
        safe_id = Path(bearing_id).name
        if safe_id != bearing_id:
            raise ValueError("bearing_id must not contain path components")
        path = self.root / f"{safe_id}.npz"
        if not path.is_file():
            raise DatasetUnavailableError(
                f"{self.info.name} bearing {bearing_id!r} is not processed at {path}. "
                f"{self.info.manual_installation}"
            )
        return path

    def geometry(self, bearing_id: str) -> BearingGeometry | None:
        """Read explicit defect frequencies from processed metadata, in Hz."""
        path = self.bearing_path(bearing_id)
        with np.load(path, allow_pickle=False) as data:
            keys = ("bpfo_hz", "bpfi_hz", "bsf_hz", "ftf_hz")
            values = [float(data[k]) if k in data and np.isfinite(data[k]).all() else None for k in keys]
        if not any(value is not None for value in values):
            return None
        return BearingGeometry(*values)

    def iter_snapshots(self, bearing_id: str) -> Iterator[Snapshot]:
        """Yield snapshots in source order with timestamps converted to hours."""
        path = self.bearing_path(bearing_id)
        with np.load(path, allow_pickle=False) as data:
            if "samples" not in data or "sample_rate_hz" not in data:
                raise ValueError(f"{path} lacks required samples and sample_rate_hz fields")
            samples = np.asarray(data["samples"], dtype=float)
            sample_rate = float(np.asarray(data["sample_rate_hz"]).item())
            if samples.ndim != 2:
                raise ValueError("samples must have shape (snapshots, samples_per_snapshot)")
            if sample_rate <= 0 or not np.isfinite(sample_rate):
                raise ValueError("sample_rate_hz must be finite and positive")
            interval = float(np.asarray(data.get("snapshot_interval_seconds", 1.0)).item())
            channels = data.get("channels", np.array(["horizontal"] * len(samples)))
            channels = np.asarray(channels).astype(str)
            if len(channels) != len(samples) or interval <= 0:
                raise ValueError("channels and snapshot interval must match valid snapshots")
            for index, waveform in enumerate(samples):
                if not np.all(np.isfinite(waveform)):
                    raise ValueError(f"snapshot {index} contains non-finite samples")
                yield Snapshot(index, index * interval / 3600.0, waveform.copy(), sample_rate, channels[index])


class Femtoloader(SnapshotDataset):
    """Load preprocessed FEMTO bearings; geometry remains unresolved unless supplied."""

    dataset_name = "femto"
    info = DatasetInfo("IEEE PHM 2012 / FEMTO-ST PRONOSTIA", 25_600,
                       "Download the official PHM 2012 Challenge archive; keep raw files under data/raw/femto and preprocessed bearing NPZ files under data/processed/femto.")


class IMSLoader(SnapshotDataset):
    """Load preprocessed NASA IMS bearing snapshots."""

    dataset_name = "ims"
    info = DatasetInfo("NASA IMS Bearing", 20_000,
                       "Download NASA's IMS Bearing Data Set from the Prognostics Data Repository; keep raw files under data/raw/ims and preprocessed bearing NPZ files under data/processed/ims.")


class XJTUSYLoader(SnapshotDataset):
    """Load preprocessed XJTU-SY snapshots for conformal calibration only."""

    dataset_name = "xjtu_sy"
    info = DatasetInfo("XJTU-SY", 25_600,
                       "Download the XJTU-SY dataset from its authors' official repository; keep raw files under data/raw/xjtu_sy and preprocessed bearing NPZ files under data/processed/xjtu_sy.")


class CWRULoader(SnapshotDataset):
    """Load preprocessed Case Western Reserve bearing snapshots."""

    dataset_name = "cwru"
    info = DatasetInfo("Case Western Reserve University Bearing Data Center", None,
                       "Download the CWRU Bearing Data Center files and documentation; keep raw files under data/raw/cwru and preprocessed bearing NPZ files under data/processed/cwru. Preserve each file's recorded sample rate and load/fault labels.")


DATASET_LOADERS = {
    "femto": Femtoloader,
    "ims": IMSLoader,
    "xjtu_sy": XJTUSYLoader,
    "cwru": CWRULoader,
}


def loader_for(dataset: str, data_root: str | Path = "data/processed") -> SnapshotDataset:
    """Create a known dataset loader rooted under the processed-data directory."""
    try:
        cls = DATASET_LOADERS[dataset.lower()]
    except KeyError as exc:
        raise ValueError(f"unsupported dataset {dataset!r}; choose {sorted(DATASET_LOADERS)}") from exc
    return cls(Path(data_root) / dataset.lower())
