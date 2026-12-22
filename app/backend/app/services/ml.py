"""Model training and inference for parcel-level classification (FasalFusion in the FasalVerify template).

Design choices (documented in the UI and the README):
  * Algorithm: Random Forest (scikit-learn), as named in the Agentic AI architecture. Histogram gradient boosting is
    offered as the XGBoost-style alternative without adding the xgboost dependency.
  * Validation: spatial block cross-validation. Parcels are grouped into ~1 km blocks and whole blocks are held out,
    because neighbouring fields look alike and random splits overstate accuracy.
  * Class imbalance: class_weight='balanced' (Random Forest) / balanced sample weights (boosting).
  * Nothing here labels records as right or wrong: the models estimate crop, sown status or growth stage only.
"""
from __future__ import annotations

import csv
import math
from collections import Counter

import numpy as np

ALGORITHMS = {
    "random_forest": "Random Forest",
    "gradient_boosting": "Histogram gradient boosting (XGBoost-style)",
}
DEFAULT_PARAMS = {
    "random_forest": {"n_estimators": 300, "max_depth": None, "min_samples_leaf": 2, "max_features": "sqrt"},
    "gradient_boosting": {"max_iter": 300, "learning_rate": 0.08, "max_depth": None, "l2_regularization": 0.0},
}
META_COLUMNS = {"parcel_id", "area_ha", "valid_fraction", "cloud_fraction", "pixel_count", "centroid_lon", "centroid_lat"}


def read_features(path: str) -> tuple[list[str], list[dict]]:
    with open(path, newline="", encoding="utf-8") as f:
        r = csv.DictReader(f)
        rows = list(r)
        return list(r.fieldnames or []), rows


def feature_columns(header: list[str]) -> list[str]:
    return [h for h in header if h not in META_COLUMNS and not h.startswith("ctx_")]


def _num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else np.nan
    except (TypeError, ValueError):
        return np.nan


def matrix(rows: list[dict], cols: list[str]) -> np.ndarray:
    return np.array([[_num(r.get(c)) for c in cols] for r in rows], dtype="float64")


def spatial_groups(rows: list[dict], block_m: float = 1000.0) -> np.ndarray:
    lon = np.array([_num(r.get("centroid_lon")) for r in rows]); lat = np.array([_num(r.get("centroid_lat")) for r in rows])
    lat0 = np.nanmean(lat) if len(lat) else 0.0
    gx = np.floor(lon * 111320 * math.cos(math.radians(lat0)) / block_m); gy = np.floor(lat * 110540 / block_m)
    keys = {}
    return np.array([keys.setdefault((a, b), len(keys)) for a, b in zip(gx, gy)])


def _make(algorithm: str, params: dict, seed: int = 2026):
    if algorithm == "random_forest":
        from sklearn.ensemble import RandomForestClassifier
        return RandomForestClassifier(n_jobs=-1, random_state=seed, class_weight="balanced", **params)
    if algorithm == "gradient_boosting":
        from sklearn.ensemble import HistGradientBoostingClassifier
        return HistGradientBoostingClassifier(random_state=seed, **params)
    raise ValueError(f"Unknown algorithm {algorithm}")


def _fit(model, X, y, algorithm):
    if algorithm == "gradient_boosting":
        from sklearn.utils.class_weight import compute_sample_weight
        model.fit(X, y, sample_weight=compute_sample_weight("balanced", y))
    else:
        model.fit(X, y)
    return model


def _impute(X: np.ndarray, med: np.ndarray | None = None):
    if med is None:
        med = np.nanmedian(np.where(np.isfinite(X), X, np.nan), axis=0)
        med = np.where(np.isfinite(med), med, 0.0)
    X = X.copy()
    bad = ~np.isfinite(X)
    X[bad] = np.take(med, np.nonzero(bad)[1])
    return X, med


def train(X: np.ndarray, y: np.ndarray, groups: np.ndarray, feature_names: list[str], algorithm: str, params: dict,
          progress=lambda f, msg=None: None) -> dict:
    """Spatial-block CV + final fit. Returns {model, metrics, importance, medians}."""
    from sklearn.metrics import (accuracy_score, balanced_accuracy_score, cohen_kappa_score, confusion_matrix,
                                 f1_score, precision_recall_fscore_support)
    from sklearn.model_selection import GroupKFold, StratifiedKFold

    classes = sorted(set(y.tolist()))
    counts = Counter(y.tolist())
    warnings = []
    small = [c for c, n in counts.items() if n < 5]
    if small:
        warnings.append(f"Very few labelled examples for: {', '.join(small)} (fewer than 5 each). Their metrics are unreliable.")
    n_groups = len(set(groups.tolist()))
    folds = min(5, n_groups)
    if folds >= 3:
        splitter = GroupKFold(n_splits=folds).split(X, y, groups)
        cv_kind = f"Spatial block {folds}-fold cross-validation (~1 km blocks held out together)"
    else:
        k = max(2, min(5, min(counts.values())))
        splitter = StratifiedKFold(n_splits=k, shuffle=True, random_state=2026).split(X, y)
        cv_kind = f"Stratified {k}-fold cross-validation (too few spatial blocks for a spatial split)"
        warnings.append("The labelled parcels cover too small an area for spatial cross-validation; accuracy may be optimistic.")
    pred = np.empty(len(y), dtype=object)
    prob_max = np.zeros(len(y))
    fold_scores = []
    splits = list(splitter)
    for i, (tr, te) in enumerate(splits):
        Xtr, med = _impute(X[tr]); Xte, _ = _impute(X[te], med)
        m = _fit(_make(algorithm, params), Xtr, y[tr], algorithm)
        p = m.predict(Xte); pred[te] = p
        prob_max[te] = m.predict_proba(Xte).max(axis=1)
        fold_scores.append(float(accuracy_score(y[te], p)))
        progress((i + 1) / (len(splits) + 1), f"Fold {i + 1}/{len(splits)}: accuracy {fold_scores[-1]:.3f}")
    pred = pred.astype(str)
    prec, rec, f1, sup = precision_recall_fscore_support(y, pred, labels=classes, zero_division=0)
    cm = confusion_matrix(y, pred, labels=classes)
    # calibration-style check: accuracy of CV predictions by confidence band
    bands = []
    for lo, hi in ((0, 0.5), (0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)):
        sel = (prob_max >= lo) & (prob_max < hi)
        if sel.any():
            bands.append({"range": [lo, min(hi, 1.0)], "count": int(sel.sum()), "accuracy": float((pred[sel] == y[sel]).mean())})
    metrics = {
        "cv": cv_kind, "folds": len(splits), "fold_accuracy": fold_scores,
        "accuracy": float(accuracy_score(y, pred)), "balanced_accuracy": float(balanced_accuracy_score(y, pred)),
        "macro_f1": float(f1_score(y, pred, average="macro", zero_division=0)), "kappa": float(cohen_kappa_score(y, pred)),
        "per_class": [{"class": c, "precision": float(prec[i]), "recall": float(rec[i]), "f1": float(f1[i]), "support": int(sup[i])}
                      for i, c in enumerate(classes)],
        "confusion": {"labels": classes, "matrix": cm.tolist()},
        "confidence_bands": bands,
        "samples": int(len(y)), "class_counts": dict(counts),
    }
    Xall, med = _impute(X)
    model = _fit(_make(algorithm, params), Xall, y, algorithm)
    progress(1.0, "Final model fitted on all labelled parcels")
    if hasattr(model, "feature_importances_"):
        imp = model.feature_importances_
        kind = "Mean decrease in impurity"
    else:
        from sklearn.inspection import permutation_importance
        r = permutation_importance(model, Xall, y, n_repeats=5, random_state=2026, n_jobs=1)
        imp = r.importances_mean
        kind = "Permutation importance (training data)"
    order = np.argsort(imp)[::-1]
    importance = {"kind": kind, "items": [{"feature": feature_names[i], "importance": float(imp[i])} for i in order]}
    return {"model": model, "metrics": metrics, "importance": importance, "medians": med.tolist(), "warnings": warnings, "classes": classes}


def predict(bundle: dict, X: np.ndarray):
    Xi, _ = _impute(X, np.asarray(bundle["medians"], dtype="float64"))
    m = bundle["model"]
    P = m.predict_proba(Xi)
    classes = [str(c) for c in m.classes_]
    idx = P.argmax(axis=1)
    srt = np.sort(P, axis=1)
    margin = srt[:, -1] - (srt[:, -2] if P.shape[1] > 1 else 0)
    return [classes[i] for i in idx], P.max(axis=1), margin, P, classes
