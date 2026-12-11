# Prognos Measured Benchmark Results

- **Generated:** 2026-12-11T05:31:35.963999+00:00
- **Git commit:** `b2c97b2f`
- **Seed:** `42`
- **Command:** `make benchmark` (`PYTHONPATH=backend .venv/bin/python scripts/run_benchmark.py --dataset femto --seed 42`)
- **Datasets used:**
  - `REAL FEMTO`: 6 `Learning_set` bearings (leave-one-bearing-out) + 11 `Test_set` / `Full_Test_Set` bearings (evaluated at official truncation points and full run-to-failure)
  - `REAL IMS`: 4 documented failed bearings (`1st_test` B3/B4, `2nd_test` B1, `3rd_test` B3) evaluated with FEMTO-calibrated thresholds
  - `XJTU-SY / CWRU`: Not installed (`not run`)
- **Key Summary:**
  - FEMTO Truncation MAE (Exp vs Naive): `10.209 h` vs `1.446 h`
  - FEMTO PHM 2012 Score (Exp vs Naive): `0.0515` vs `0.0295`
  - FEMTO 90% Conformal Coverage (LOBO): `83.1%`
  - Policy Cost 17 Bearings (RTF / Fixed 70% / Ours): `₹10,200,000` / `₹5,655,000` / `₹1,615,000`
  - IMS Localisation Match Rate: `75.0%`
