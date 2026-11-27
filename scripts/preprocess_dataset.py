#!/usr/bin/env python3
"""Validate raw-data availability before any dataset-specific preprocessing."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.ingest import CWRULoader, FEMTOLoader, IMSLoader, XJTUSYLoader, DatasetUnavailableError

PARSERS = {"femto": FEMTOLoader, "ims": IMSLoader, "xjtu_sy": XJTUSYLoader, "cwru": CWRULoader}
parser = argparse.ArgumentParser()
parser.add_argument("--source", choices=PARSERS, required=True)
parser.add_argument("--raw-root", type=Path)
args = parser.parse_args()
loader = PARSERS[args.source](args.raw_root or ROOT / "data" / "raw" / args.source)
try:
    print(loader.require_root())
    raise SystemExit("Files found, but parser intentionally requires documented raw layout verification before implementation.")
except DatasetUnavailableError as exc:
    raise SystemExit(str(exc))
