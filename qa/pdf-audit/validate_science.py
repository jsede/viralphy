#!/usr/bin/env python3
"""
Independent Python/NumPy scientific validation oracle for viralphy.

Cross-checks Temporal root-to-tip OLS regression (slope, intercept, Pearson r,
R^2, tMRCA x-intercept, RMSE, robust MAD outlier z-scores, and flagged outlier
tip names) using closed-form NumPy linear algebra so every numerical invariant
is verified independently of TypeScript code to <= 1e-9 tolerance.
"""

from __future__ import annotations

import json
import sys
from typing import Any, Dict, List

import numpy as np


def compute_reference_ols(points: List[Dict[str, Any]], outlier_z: float = 2.2) -> Dict[str, Any]:
    m = len(points)
    if m < 2:
        return {
            "validPointCount": m,
            "slope": 0.0,
            "intercept": 0.0,
            "correlationR": 0.0,
            "rSquared": 0.0,
            "tmrca": None,
            "rmse": 0.0,
            "outliers": [],
        }

    x = np.array([float(p["date"]) for p in points], dtype=np.float64)
    y = np.array([float(p["dist"]) for p in points], dtype=np.float64)

    # Independent closed-form OLS via design matrix X = [x, 1] and np.linalg.lstsq
    design = np.column_stack([x, np.ones(m, dtype=np.float64)])
    beta, _, _, _ = np.linalg.lstsq(design, y, rcond=None)
    slope = float(beta[0])
    intercept = float(beta[1])

    # Independent Pearson correlation via centered dot products
    xc = x - np.mean(x)
    yc = y - np.mean(y)
    denom = float(np.sqrt(np.dot(xc, xc) * np.dot(yc, yc)))
    r = float(np.clip(np.dot(xc, yc) / denom, -1.0, 1.0)) if denom > 1e-18 else 0.0
    r_squared = float(r * r)
    tmrca = float(-intercept / slope) if abs(slope) > 1e-15 else None

    pred = slope * x + intercept
    residuals = y - pred
    rmse = float(np.sqrt(np.mean(residuals ** 2)))

    median_res = float(np.median(residuals))
    mad = float(np.median(np.abs(residuals - median_res)))
    robust_scale = 1.4826 * mad if mad > 1e-12 else rmse

    outliers: List[str] = []
    for i, p in enumerate(points):
        res = float(residuals[i])
        z_std = res / rmse if rmse > 1e-15 else 0.0
        z_rob = (res - median_res) / robust_scale if robust_scale > 1e-15 else z_std
        eff_z = z_rob if abs(z_rob) > abs(z_std) else z_std
        if abs(eff_z) >= outlier_z:
            outliers.append(str(p["tipName"]))

    return {
        "validPointCount": m,
        "slope": slope,
        "intercept": intercept,
        "correlationR": r,
        "rSquared": r_squared,
        "tmrca": tmrca,
        "rmse": rmse,
        "outliers": sorted(outliers),
    }


def main() -> None:
    payload = json.load(sys.stdin)
    points = payload.get("points", [])
    z_thresh = float(payload.get("outlierZThreshold", 2.2))
    result = compute_reference_ols(points, z_thresh)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
