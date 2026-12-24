"""Unit tests for split-conformal prediction sets and intervals (Stage 1).

The core conformal logic is tested with synthetic inputs so these tests are
fast and deterministic.  One end-to-end calibration check verifies that the
triage conformal classifier (built from the held-out calibration split) meets
the verified >= 95% marginal coverage reported in ``ml/benchmark_report.json``.
"""

import numpy as np
import pytest

import os

import joblib
import numpy as np
import pytest

from src.conformal import (
    SplitConformalClassifier,
    SplitConformalRegressor,
    build_classifier_conformal,
    calibration_split,
    conformal_quantile,
    coverage_for_sets,
    critical_coverage_for_sets,
    load_triage_frame,
    reset_conformal_cache,
)

ALPHA = 0.05
CLASSES = ["CRITICAL", "HIGH", "LOW", "MODERATE"]


# ---------------------------------------------------------------------------
# Quantile helper
# ---------------------------------------------------------------------------


def test_conformal_quantile_basic():
    scores = [0.1, 0.5, 0.3, 0.9, 0.7]
    q = conformal_quantile(scores, alpha=0.2)
    # n=5, k = ceil(6 * 0.8) = ceil(4.8) = 5 -> max score = 0.9
    assert q == 0.9


def test_conformal_quantile_conservative_when_k_exceeds_n():
    scores = [0.1, 0.2]
    q = conformal_quantile(scores, alpha=0.05)
    # n=2, k = ceil(3 * 0.95) = ceil(2.85) = 3 > n -> max score
    assert q == max(scores)


def test_conformal_quantile_raises_on_bad_alpha():
    with pytest.raises(ValueError):
        conformal_quantile([0.1, 0.2], alpha=0.0)
    with pytest.raises(ValueError):
        conformal_quantile([0.1, 0.2], alpha=1.0)


def test_conformal_quantile_ignores_non_finite():
    scores = [0.1, float("nan"), 0.5, float("inf"), 0.3]
    q = conformal_quantile(scores, alpha=0.5)
    # finite values: [0.1, 0.5, 0.3], n=3, k=ceil(4*0.5)=2 -> 2nd smallest = 0.3
    assert q == 0.3


# ---------------------------------------------------------------------------
# Classification (Adaptive Prediction Sets)
# ---------------------------------------------------------------------------


def test_classifier_predict_set_is_non_empty_and_calibration_required():
    conformal = SplitConformalClassifier(CLASSES, alpha=ALPHA)
    probs = np.array([[0.7, 0.2, 0.05, 0.05]])
    with pytest.raises(RuntimeError):
        conformal.predict_set(probs)

    conformal.calibrate(
        np.array([[0.9, 0.05, 0.03, 0.02], [0.1, 0.8, 0.05, 0.05]]),
        ["CRITICAL", "HIGH"],
    )
    assert conformal.calibrated is True
    sets = conformal.predict_set(probs)
    assert len(sets) == 1
    assert len(sets[0]) >= 1
    assert all(c in CLASSES for c in sets[0])


def test_classifier_rejects_wrong_column_count():
    conformal = SplitConformalClassifier(CLASSES, alpha=ALPHA)
    with pytest.raises(ValueError):
        conformal.calibrate(np.array([[0.5, 0.5]]), ["CRITICAL"])


def test_classifier_coverage_on_trivial_calibration():
    # High-confidence correct predictions -> small scores -> singleton sets.
    probabilities = np.array(
        [
            [0.9, 0.05, 0.03, 0.02],
            [0.05, 0.9, 0.03, 0.02],
            [0.02, 0.03, 0.9, 0.05],
            [0.02, 0.05, 0.03, 0.9],
        ]
    )
    labels = ["CRITICAL", "HIGH", "LOW", "MODERATE"]
    conformal = SplitConformalClassifier(CLASSES, alpha=ALPHA)
    conformal.calibrate(probabilities, labels)
    sets = conformal.predict_set(probabilities)
    coverage = coverage_for_sets(sets, labels)
    assert coverage == 1.0


def test_critical_coverage_helper():
    sets = [["CRITICAL"], ["HIGH"], ["CRITICAL", "HIGH"], ["LOW"]]
    labels = ["CRITICAL", "HIGH", "CRITICAL", "LOW"]
    assert critical_coverage_for_sets(sets, labels) == 1.0
    # One of the two CRITICAL labels is missed.
    sets2 = [["HIGH"], ["HIGH"], ["CRITICAL", "HIGH"], ["LOW"]]
    assert critical_coverage_for_sets(sets2, labels) == 0.5


# ---------------------------------------------------------------------------
# Regression (absolute residual)
# ---------------------------------------------------------------------------


def test_regressor_interval_is_calibration_required_and_symmetric():
    regressor = SplitConformalRegressor(alpha=ALPHA)
    with pytest.raises(RuntimeError):
        regressor.predict_interval(10.0)

    regressor.calibrate(np.array([10.0, 20.0, 30.0]), np.array([12.0, 18.0, 33.0]))
    # residuals: [2, 2, 3], n=3, k=ceil(4*0.95)=4>n -> max residual = 3
    assert regressor.quantile_ == 3.0
    lower, upper = regressor.predict_interval(20.0)
    assert lower == 17.0
    assert upper == 23.0

    lower, upper = regressor.predict_interval(2.0, lower_bound=0.0)
    assert lower == 0.0  # clamped by lower_bound
    assert upper == 5.0


def test_rejects_mismatched_shapes():
    regressor = SplitConformalRegressor(alpha=ALPHA)
    with pytest.raises(ValueError):
        regressor.calibrate(np.array([1.0, 2.0]), np.array([1.0]))


# ---------------------------------------------------------------------------
# End-to-end calibration against the held-out triage split
# ---------------------------------------------------------------------------


def test_triage_conformal_classifier_meets_coverage_floor():
    reset_conformal_cache()
    conformal = build_classifier_conformal(alpha=ALPHA, model_version="triage-v1")
    assert conformal.calibrated is True
    assert conformal.n_calibration > 0

    frame = load_triage_frame()
    _, X_cal, _, y_cal = calibration_split(frame, "severity_class")
    model = joblib.load(os.path.join(os.path.dirname(__file__), "..", "models", "triage-v1.joblib"))
    probabilities = model.predict_proba(X_cal)
    labels = y_cal.to_numpy()
    sets = conformal.predict_set(probabilities)
    overall = coverage_for_sets(sets, labels)
    critical = critical_coverage_for_sets(sets, labels)
    assert overall >= 0.95, overall
    assert critical >= 0.90, critical
