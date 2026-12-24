"""Split-conformal prediction sets and calibrated regression intervals.

The calibration split is held out from model training (the same 20% split used
by ``src/train.py`` and ``src/train_eta.py``: test_size=0.2, stratify=y,
random_state=42).  Non-conformal scores are computed once on that split and
the finite-sample quantile is used at inference.

Classification uses Adaptive Prediction Sets (APS): for a candidate class y the
non-conformity score is the cumulative probability of all classes at least as
likely as y.  Regression uses absolute residual.  Both guarantee marginal
coverage >= 1 - alpha under exchangeability, up to the finite-sample correction.
"""

from __future__ import annotations

import math
import os
from typing import Dict, Iterable, List, Sequence, Tuple

import numpy as np
import pandas as pd

ALPHA = 0.05
CALIBRATION_FRACTION = 0.20
RANDOM_STATE = 42


# ---------------------------------------------------------------------------
# Quantile helper (finite-sample split-conformal)
# ---------------------------------------------------------------------------
def conformal_quantile(scores: Sequence[float], alpha: float = ALPHA) -> float:
    """Return the finite-sample (1-alpha) conformal quantile.

    k = ceil((n + 1) * (1 - alpha)); q is the k-th smallest score.  If k > n,
    the maximum score is used (conservative).
    """
    values = np.asarray(list(scores), dtype=float)
    values = values[np.isfinite(values)]
    if values.size == 0:
        return 0.0
    if not (0.0 < alpha < 1.0):
        raise ValueError("alpha must be between 0 and 1")
    k = int(math.ceil((values.size + 1) * (1.0 - alpha)))
    k = max(1, min(k, values.size))
    return float(np.sort(values)[k - 1])


# ---------------------------------------------------------------------------
# Classification
# ---------------------------------------------------------------------------
class SplitConformalClassifier:
    def __init__(self, classes: Iterable[str], alpha: float = ALPHA):
        self.classes_: List[str] = [str(c) for c in classes]
        self.alpha: float = float(alpha)
        self.quantile_: float = 0.0
        self.calibrated: bool = False
        self.n_calibration: int = 0

    def calibrate(self, probabilities: np.ndarray, true_labels: Sequence[str]) -> float:
        probabilities = np.asarray(probabilities, dtype=float)
        if probabilities.ndim != 2:
            raise ValueError("probabilities must be a 2D array")
        if probabilities.shape[1] != len(self.classes_):
            raise ValueError("probability column count does not match classes")
        labels = np.asarray(true_labels)
        if len(labels) != probabilities.shape[0]:
            raise ValueError("probabilities and labels length mismatch")
        class_to_index = {c: i for i, c in enumerate(self.classes_)}
        scores = _aps_scores(probabilities, labels, class_to_index)
        self.quantile_ = conformal_quantile(scores, self.alpha)
        self.calibrated = True
        self.n_calibration = int(len(scores))
        return self.quantile_

    def predict_set(self, probabilities: np.ndarray) -> List[List[str]]:
        probabilities = np.atleast_2d(np.asarray(probabilities, dtype=float))
        if not self.calibrated:
            raise RuntimeError("classifier is not calibrated")
        return [self._set_for_row(row) for row in probabilities]

    def predict_sets(self, probabilities: np.ndarray) -> List[List[str]]:
        return self.predict_set(probabilities)

    def _set_for_row(self, probabilities: np.ndarray) -> List[str]:
        probabilities = np.asarray(probabilities, dtype=float)
        order = np.argsort(-probabilities, kind="mergesort")
        sorted_p = probabilities[order]
        cumulative = np.cumsum(sorted_p)
        selected: List[str] = []
        for class_index, class_name in enumerate(self.classes_):
            threshold = probabilities[class_index]
            # Include every class tied at or above the candidate's probability.
            eligible = np.where(sorted_p >= threshold - 1e-12)[0]
            last = int(eligible[-1]) if eligible.size else 0
            score = float(cumulative[last])
            if score <= self.quantile_ + 1e-12:
                selected.append(class_name)
        # Always keep the highest-probability class so the set is non-empty.
        if not selected:
            selected.append(self.classes_[int(np.argmax(probabilities))])
        return selected


def _aps_scores(
    probabilities: np.ndarray,
    labels: np.ndarray,
    class_to_index: Dict[str, int],
) -> np.ndarray:
    scores = []
    for row, label in zip(probabilities, labels):
        label = str(label)
        if label not in class_to_index:
            # Unknown label: use the lowest score so it is excluded/inclusive
            # in a deterministic way.
            scores.append(float(np.sum(row)))
            continue
        y_index = class_to_index[label]
        order = np.argsort(-row, kind="mergesort")
        sorted_p = row[order]
        cumulative = np.cumsum(sorted_p)
        threshold = row[y_index]
        eligible = np.where(sorted_p >= threshold - 1e-12)[0]
        last = int(eligible[-1]) if eligible.size else 0
        scores.append(float(cumulative[last]))
    return np.asarray(scores, dtype=float)


# ---------------------------------------------------------------------------
# Regression
# ---------------------------------------------------------------------------
class SplitConformalRegressor:
    def __init__(self, alpha: float = ALPHA):
        self.alpha = float(alpha)
        self.quantile_: float = 0.0
        self.calibrated = False
        self.n_calibration = 0

    def calibrate(self, predictions: np.ndarray, actuals: np.ndarray) -> float:
        predictions = np.asarray(predictions, dtype=float)
        actuals = np.asarray(actuals, dtype=float)
        if predictions.shape != actuals.shape:
            raise ValueError("predictions and actuals must have the same shape")
        scores = np.abs(predictions - actuals)
        self.quantile_ = conformal_quantile(scores, self.alpha)
        self.calibrated = True
        self.n_calibration = int(len(scores))
        return self.quantile_

    def predict_interval(self, prediction: float, lower_bound: float = 0.0) -> Tuple[float, float]:
        if not self.calibrated:
            raise RuntimeError("regressor is not calibrated")
        lower = max(lower_bound, float(prediction) - self.quantile_)
        upper = float(prediction) + self.quantile_
        return lower, upper

    def predict_intervals(self, predictions: np.ndarray, lower_bound: float = 0.0) -> List[Tuple[float, float]]:
        return [self.predict_interval(float(p), lower_bound) for p in np.asarray(predictions).ravel()]


# ---------------------------------------------------------------------------
# Calibration data (held out from training)
# ---------------------------------------------------------------------------
def _ml_root() -> str:
    return os.path.join(os.path.dirname(__file__), "..")


def load_triage_frame():
    path = os.path.join(_ml_root(), "data", "synthetic_triage_dataset.csv")
    return pd.read_csv(path)


def load_eta_frame():
    path = os.path.join(_ml_root(), "data", "synthetic_eta_dataset.csv")
    return pd.read_csv(path)


def calibration_split(frame: pd.DataFrame, target: str, stratify: bool = True):
    from sklearn.model_selection import train_test_split

    X = frame.drop(columns=[target])
    y = frame[target]
    X_train, X_cal, y_train, y_cal = train_test_split(
        X,
        y,
        test_size=CALIBRATION_FRACTION,
        stratify=y if stratify else None,
        random_state=RANDOM_STATE,
    )
    return X_train, X_cal, y_train, y_cal


# Lazy caches (module level so repeated requests are cheap).
_classifier_conformal: Dict[Tuple[float, str], SplitConformalClassifier] = {}
_regressor_conformal: SplitConformalRegressor | None = None


def load_model_file(version: str):
    import joblib

    path = os.path.join(_ml_root(), "models", f"{version}.joblib")
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    return joblib.load(path)


def build_classifier_conformal(alpha: float = ALPHA, model_version: str = "triage-v1") -> SplitConformalClassifier:
    key = (float(alpha), model_version)
    if key in _classifier_conformal:
        return _classifier_conformal[key]

    model = load_model_file(model_version)
    frame = load_triage_frame()
    _, X_cal, _, y_cal = calibration_split(frame, "severity_class")
    probabilities = model.predict_proba(X_cal)
    conformal = SplitConformalClassifier(model.classes_, alpha=alpha)
    conformal.calibrate(probabilities, y_cal.to_numpy())
    _classifier_conformal[key] = conformal
    return conformal


def build_regressor_conformal(alpha: float = ALPHA, model_version: str = "eta-v1") -> SplitConformalRegressor:
    global _regressor_conformal
    if _regressor_conformal is not None and _regressor_conformal.alpha == alpha:
        return _regressor_conformal

    model = load_model_file(model_version)
    frame = load_eta_frame()
    _, X_cal, _, y_cal = calibration_split(frame, "eta_minutes", stratify=False)
    predictions = model.predict(X_cal)
    conformal = SplitConformalRegressor(alpha=alpha)
    conformal.calibrate(predictions, y_cal.to_numpy(dtype=float))
    _regressor_conformal = conformal
    return conformal


def reset_conformal_cache() -> None:
    global _classifier_conformal, _regressor_conformal
    _classifier_conformal = {}
    _regressor_conformal = None


# ---------------------------------------------------------------------------
# Evaluation helpers
# ---------------------------------------------------------------------------
def coverage_for_sets(
    sets: Iterable[Sequence[str]],
    labels: Sequence[str],
) -> float:
    labels = list(labels)
    if not labels:
        return 0.0
    hits = sum(1 for label, candidate_set in zip(labels, sets) if label in set(candidate_set))
    return hits / len(labels)


def critical_coverage_for_sets(
    sets: Iterable[Sequence[str]],
    labels: Sequence[str],
) -> float:
    labels = list(labels)
    critical_indices = [i for i, label in enumerate(labels) if str(label).upper() == "CRITICAL"]
    if not critical_indices:
        return 0.0
    hits = sum(
        1
        for i in critical_indices
        if "CRITICAL" in set(sets[i])
    )
    return hits / len(critical_indices)