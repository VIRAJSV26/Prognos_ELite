#!/usr/bin/env python3
"""Reproducible benchmark entry point that refuses to manufacture public results."""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--dataset", choices=("femto", "ims", "xjtu_sy", "synthetic"), required=True)
parser.add_argument("--output", type=Path, default=ROOT / "data" / "processed" / "benchmark_results.json")
args = parser.parse_args()

if args.dataset != "synthetic":
    source = ROOT / "data" / "raw" / args.dataset
    if not source.exists() or not any(source.iterdir()):
        raise SystemExit(f"Benchmark not run: {args.dataset} raw files are unavailable at {source}. See README.md for manual installation; no metrics were created.")
    raise SystemExit("Benchmark parser is deliberately pending raw-layout verification against the installed dataset README.")

args.output.parent.mkdir(parents=True, exist_ok=True)
payload = {
    "status": "not_a_benchmark",
    "dataset": "synthetic",
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "reason": "Synthetic fixture validates software mechanics only; it cannot report FEMTO/IMS/XJTU-SY accuracy, coverage, or cost results.",
    "methods": {
        "exponential": {"status": "not_measured", "experimental": False},
        "foundation_chronos": {"status": "challenger_not_installed", "experimental": True},
    },
}
args.output.write_text(json.dumps(payload, indent=2))
print(args.output)
