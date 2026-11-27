#!/usr/bin/env python3
"""Dependency-light verification for constrained hosts; CI uses pytest instead."""
from pathlib import Path
import sys, time
import numpy as np
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.domain import BearingGeometry, CostProfile, Snapshot
from app.dsp import DSPConfig, process_snapshot
from app.health import HealthIndexModel, OnsetDetector
from app.rul import fit_exponential_rul
from app.conformal import ConformalCalibrator
from app.decision import FailureDistribution, optimize_service

fs, hz, n = 12_000, 240., 24_000
x = np.zeros(n)
for p in (np.arange(0, n / fs, 1 / hz) * fs).astype(int):
    m=min(150,n-p); x[p:p+m] += np.exp(-np.arange(m)/30)*np.sin(2*np.pi*2800*np.arange(m)/fs)
out=process_snapshot(Snapshot(0,0,x,fs),BearingGeometry(bpfo=hz),DSPConfig(500,5000))
mask=(out.frequencies_hz>150)&(out.frequencies_hz<350)
assert abs(out.frequencies_hz[mask][np.argmax(out.envelope_amplitude[mask])]-hz) <= fs/n
features=np.r_[np.random.default_rng(1).normal(0,.05,(20,3)),np.tile([2,2,2],(8,1))]
model=HealthIndexModel(20).fit_baseline(features).calibrate_failure_threshold(np.array([4.,5.]))
_,hi=model.transform(features); onset,_=OnsetDetector().detect(hi,20); assert onset is not None and onset>=20
t=np.arange(40.); prediction=fit_exponential_rul(t,.1*np.exp(.06*t)+.02,30); assert prediction.reliable
cal=ConformalCalibrator(); [cal.add(p,a,30) for p,a in [(10,12),(8,7),(5,6)]]; assert cal.interval(6,30).lower>=0
d=FailureDistribution(20,30,40); a,*_=optimize_service(d,CostProfile(failure=100000),70); b,*_=optimize_service(d,CostProfile(failure=500000),70); assert b<=a
started=time.perf_counter(); optimize_service(d,CostProfile(),70); assert time.perf_counter()-started<.3
print("core verification passed: DSP, HI/onset, RUL, conformal and cost sensitivity")
