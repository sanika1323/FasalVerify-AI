"""Leaf area and canopy chlorophyll from Sentinel-2 reflectance.

PROSAIL, a published physics model, simulates how plant canopies with known leaf area and chlorophyll reflect light.
A Gaussian Process Regression (GPR) model learns the reverse: from reflectance to leaf area and chlorophyll.
No crop labels are needed. The results are model estimates and are not checked against field measurements.
"""
from __future__ import annotations

import math
from datetime import date
from typing import Callable, NamedTuple

import numpy as np

# Sentinel-2 band: (centre, width) in nanometres, nominal values
BANDS = {"B03": (559.8, 36), "B04": (664.6, 31), "B05": (704.1, 15), "B06": (740.5, 15), "B07": (782.8, 20),
         "B8A": (864.7, 21), "B11": (1613.7, 91), "B12": (2202.4, 175)}
TARGETS = ("lai", "chlorophyll")
MAX_LAI = 7.0
SAMPLES, TEST_SHARE, SEED = 1600, 0.25, 42
NOISE_RELATIVE, NOISE_ABSOLUTE = 0.04, 0.004
CHUNK = 4000
# PROSAIL inputs, sampled evenly. Generic crop ranges, not calibrated for one crop or region.
RANGES = {"lai": (0.0, MAX_LAI), "n": (1.2, 2.0), "cab": (15.0, 75.0), "cbrown": (0.0, 0.6), "cw": (0.005, 0.03), "cm": (0.003, 0.012),
          "lidfa": (35.0, 70.0), "hspot": (0.05, 0.4), "soil_gain": (0.8, 1.2), "tto": (0.0, 12.0), "psi": (0.0, 180.0)}
WAVELENGTHS = np.arange(400, 2501)
CENTRES = np.array([c for c, _ in BANDS.values()])
WINDOWS = {b: np.abs(WAVELENGTHS - c) <= w / 2 for b, (c, w) in BANDS.items()}

Predictor = Callable[[np.ndarray], "tuple[np.ndarray, np.ndarray]"]


class CanopyModel(NamedTuple):
    predictors: dict[str, Predictor]
    familiar: Callable[[np.ndarray], np.ndarray]
    scores: dict[str, dict[str, float]]


def solar_zenith(day: date, latitude: float) -> float:
    """Sun angle from overhead, in degrees, at Sentinel-2's usual pass of about 10:30 local solar time."""
    declination = math.radians(-23.44 * math.cos(2 * math.pi * (day.timetuple().tm_yday + 10) / 365.25))
    lat, hour_angle = math.radians(latitude), math.radians(15 * (10.5 - 12))
    cosine = math.sin(lat) * math.sin(declination) + math.cos(lat) * math.cos(declination) * math.cos(hour_angle)
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine))))


def _ratio(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    total = a + b
    return np.divide(a - b, total, out=np.zeros_like(total, dtype=float), where=total != 0)


def feature_matrix(bands: dict[str, np.ndarray]) -> np.ndarray:
    """One row per pixel or simulated canopy: the eight bands, then NDRE and NDMI."""
    return np.column_stack([*(bands[b] for b in BANDS), _ratio(bands["B8A"], bands["B05"]), _ratio(bands["B8A"], bands["B11"])])


def default_soil() -> np.ndarray:
    """PROSAIL's standard dry soil, for images that contain no bare fields."""
    import prosail
    return np.array([[prosail.spectral_lib.soil.rsoil1[w].mean() for w in WINDOWS.values()]])


def _simulate(soils: np.ndarray, sun: float, progress: Callable[[float], None]):
    import prosail
    from scipy.stats import qmc
    rng = np.random.default_rng(SEED)
    low, high = zip(*RANGES.values())
    draws = qmc.scale(qmc.LatinHypercube(d=len(RANGES), seed=SEED).random(SAMPLES), low, high)
    chosen = soils[rng.integers(len(soils), size=SAMPLES)]
    spectra = np.empty((SAMPLES, len(BANDS)))
    for k, (row, soil) in enumerate(zip(draws, chosen)):
        c = dict(zip(RANGES, row.tolist()))
        spectrum = prosail.run_prosail(n=c["n"], cab=c["cab"], car=c["cab"] / 5, cbrown=c["cbrown"], cw=c["cw"], cm=c["cm"], lai=c["lai"], lidfa=c["lidfa"],
                                       hspot=c["hspot"], tts=sun, tto=c["tto"], psi=c["psi"], rsoil0=np.interp(WAVELENGTHS, CENTRES, soil) * c["soil_gain"])
        spectra[k] = [spectrum[w].mean() for w in WINDOWS.values()]
        if k % 200 == 0:
            progress(k / SAMPLES)
    noisy = spectra * (1 + rng.normal(0, NOISE_RELATIVE, spectra.shape)) + rng.normal(0, NOISE_ABSOLUTE, spectra.shape)
    values = dict(zip(RANGES, draws.T))
    bands = dict(zip(BANDS, np.clip(noisy, 1e-4, 1).T))
    return feature_matrix(bands), {"lai": values["lai"], "chlorophyll": values["lai"] * values["cab"] / 100}  # ug/cm2 of leaf -> g/m2 of ground


def _fit(x: np.ndarray, y: np.ndarray) -> Predictor:
    import warnings
    from sklearn.exceptions import ConvergenceWarning
    from sklearn.gaussian_process import GaussianProcessRegressor
    from sklearn.gaussian_process.kernels import RBF, ConstantKernel, WhiteKernel
    from sklearn.preprocessing import StandardScaler
    scaler = StandardScaler().fit(x)
    gpr = GaussianProcessRegressor(ConstantKernel(1.0) * RBF(np.full(x.shape[1], 3.0), (0.1, 1e3)) + WhiteKernel(0.05), normalize_y=True, random_state=SEED)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)  # only says that some inputs are redundant
        gpr.fit(scaler.transform(x), np.sqrt(y))

    def predict(rows: np.ndarray):
        parts = [gpr.predict(scaler.transform(p), return_std=True) for p in np.array_split(rows, max(1, math.ceil(len(rows) / CHUNK)))]
        root, sd = (np.concatenate(v) for v in zip(*parts))
        return root ** 2 + sd ** 2, np.sqrt(4 * root ** 2 * sd ** 2 + 2 * sd ** 4)  # mean and spread of the squared value
    return predict


def _familiarity(x: np.ndarray):
    """Tells whether pixels resemble anything that was simulated."""
    from sklearn.neighbors import NearestNeighbors
    from sklearn.preprocessing import StandardScaler
    scaler = StandardScaler().fit(x); scaled = scaler.transform(x)
    neighbours = NearestNeighbors(n_neighbors=5).fit(scaled)
    limit = float(np.quantile(NearestNeighbors(n_neighbors=6).fit(scaled).kneighbors(scaled)[0][:, -1], 0.99))
    return lambda rows: neighbours.kneighbors(scaler.transform(rows))[0][:, -1] <= limit


def build_model(soils: np.ndarray, sun: float, progress: Callable[[float], None] = lambda f: None) -> CanopyModel:
    """Simulate canopies over the image's own bare soil, train on 75 % and test on the rest."""
    x, targets = _simulate(soils, sun, lambda f: progress(0.2 * f))
    order = np.random.default_rng(SEED).permutation(len(x)); cut = int(len(x) * (1 - TEST_SHARE)); fit, test = order[:cut], order[cut:]
    predictors, scores = {}, {}
    for k, name in enumerate(TARGETS):
        progress(0.2 + 0.4 * k)
        y = targets[name]
        predictors[name] = _fit(x[fit], y[fit])
        mean, sd = predictors[name](x[test]); err = y[test] - mean
        scores[name] = {"rmse": round(float(np.sqrt(np.mean(err ** 2))), 3), "r2": round(float(1 - np.sum(err ** 2) / np.sum((y[test] - y[test].mean()) ** 2)), 3),
                        "within_2sd": round(float(np.mean(np.abs(err) <= 2 * sd)), 3)}
    progress(1.0)
    return CanopyModel(predictors, _familiarity(x[fit]), scores)
