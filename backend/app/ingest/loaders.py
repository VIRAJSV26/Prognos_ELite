from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import numpy as np


class DatasetUnavailableError(FileNotFoundError):
    pass


@dataclass(frozen=True)
class DatasetInfo:
    name: str
    sample_rate_hz: float
    samples_per_snapshot: int
    snapshot_interval_seconds: float
    channels: str
    manual_installation: str


class _BaseLoader:
    info: DatasetInfo

    def __init__(self, root: str | Path):
        self.root = Path(root)

    def require_root(self) -> Path:
        if not self.root.exists() or not any(self.root.iterdir()):
            raise DatasetUnavailableError(f"{self.info.name} files were not found at {self.root}. {self.info.manual_installation}")
        return self.root

    def waveforms(self, bearing_id: str):
        """Yield snapshot arrays after raw format is explicitly verified by its README.

        This deliberate guard prevents assumed FEMTO/IMS layouts from producing invalid
        scientific results. The preprocessing script calls this only for a verified layout.
        """
        raise NotImplementedError("Raw layout parsing requires the dataset README/version to be verified; no silent parser is provided.")


class FEMTOLoader(_BaseLoader):
    info = DatasetInfo("IEEE PHM 2012 / FEMTO-ST PRONOSTIA", 25_600, 2_560, 10, "horizontal + vertical", "Download the PHM 2012 Challenge training/test archive manually, unpack it under data/raw/femto, verify its README and pass --source femto to preprocess.")


class IMSLoader(_BaseLoader):
    info = DatasetInfo("NASA IMS Bearing", 20_000, 20_480, 600, "test 1: two channels/bearing; tests 2/3: one", "Download the IMS Bearing Data Set from NASA Prognostics Data Repository manually, unpack it under data/raw/ims, verify test/channel layout and pass --source ims to preprocess.")


class XJTUSYLoader(_BaseLoader):
    info = DatasetInfo("XJTU-SY", 25_600, 32_768, 60, "horizontal + vertical (version-dependent)", "Download XJTU-SY manually, unpack it under data/raw/xjtu_sy, verify its release README and pass --source xjtu_sy to preprocess.")
