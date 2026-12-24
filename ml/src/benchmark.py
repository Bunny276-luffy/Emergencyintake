"""Generate the Stage 1 held-out benchmark report (ml/benchmark_report.json).

Metrics include:
* triage hold-out performance from the existing model metadata,
* split-conformal APS coverage and critical coverage,
* zero critical under-triage through the deterministic Safety Floor,
* 5-fold cross-validated critical/hazard detection,
* calibrated ETA interval coverage,
* EN/TE/HI voice-NLP parity for matched critical and stable scenarios,
* backward compatibility of the original /predict/triage payload.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Dict, List

import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix, precision_score, recall_score, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict

from src.clinical_rules import evaluate_safety_floor
from src.conformal import (
    ALPHA,
    build_classifier_conformal,
    build_regressor_conformal,
    calibration_split,
    critical_coverage_for_sets,
    coverage_for_sets,
)
from src.predict import predict_triage
from src.schemas import TriageRequest
from src.voice_nlp import extract_symptoms


_ML_ROOT = os.path.join(os.path.dirname(__file__), "..")
REPORT_PATH = os.path.join(_ML_ROOT, "benchmark_report.json")


def _load_triage_data():
    frame = pd.read_csv(os.path.join(_ML_ROOT, "data", "synthetic_triage_dataset.csv"))
    X = frame.drop(columns=["severity_class"])
    y = frame["severity_class"]
    return frame, X, y


def _metrics_for(y_true, y_pred, classes) -> Dict[str, object]:
    return {
        "accuracy": float(np.mean(np.asarray(y_true) == np.asarray(y_pred))),
        "macro_precision": float(precision_score(y_true, y_pred, average="macro", zero_division=0)),
        "macro_recall": float(recall_score(y_true, y_pred, average="macro", zero_division=0)),
        "macro_f1": float(f1_score(y_true, y_pred, average="macro", zero_division=0)),
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=classes).tolist(),
        "classes": list(classes),
    }


def _critical_binary_metrics(y_true, y_pred) -> Dict[str, float]:
    y_true_crit = np.asarray([str(label).upper() == "CRITICAL" for label in y_true])
    y_pred_crit = np.asarray([str(label).upper() == "CRITICAL" for label in y_pred])
    tp = int(np.sum(y_true_crit & y_pred_crit))
    fp = int(np.sum(~y_true_crit & y_pred_crit))
    fn = int(np.sum(y_true_crit & ~y_pred_crit))
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    return {
        "critical_precision": float(precision),
        "critical_recall": float(recall),
        "critical_f1": float(f1),
        "true_critical": int(np.sum(y_true_crit)),
        "predicted_critical": int(np.sum(y_pred_crit)),
        "false_negatives": fn,
        "false_positives": fp,
    }


def _nlp_parity() -> Dict[str, object]:
    scenarios = {
        "critical": {
            "en": "Chest pain, active bleeding, unconscious, breathing difficulty, road accident. BP 80/50, SpO2 86%, pulse 130.",
            "te": "Chati noppi, raktham, spruha tapindi, upiri aadatledu, sadak hadsa. BP 80/50, SpO2 86%, pulse 130.",
            "hi": "Seene mein dard, khoon, behosh, saans nahi, sadak hadsa. BP 80/50, SpO2 86%, pulse 130.",
        },
        "stable": {
            "en": "No bleeding, no chest pain, BP 120/80, SpO2 98%, pulse 80.",
            "te": "Raktham ledu, chati noppi ledu, BP 120/80, SpO2 98%, pulse 80.",
            "hi": "Khoon nahi, seene mein dard nahi, BP 120/80, SpO2 98%, pulse 80.",
        },
    }

    results: Dict[str, object] = {}
    all_pass = True
    for scenario_name, transcripts in scenarios.items():
        per_language = {}
        for language, transcript in transcripts.items():
            result = extract_symptoms(transcript, language=language)
            per_language[language] = {
                "transcript": transcript,
                "detected_symptoms": result["detected_symptoms"],
                "negated_symptoms": result["negated_symptoms"],
                "vitals": result["vitals"],
                "als_recommended": result["als_recommended"],
                "scene_urgency": result["scene_urgency"],
            }
        reference = per_language["en"]
        parity = all(
            item["detected_symptoms"] == reference["detected_symptoms"]
            and item["negated_symptoms"] == reference["negated_symptoms"]
            and item["vitals"] == reference["vitals"]
            and item["als_recommended"] == reference["als_recommended"]
            and item["scene_urgency"] == reference["scene_urgency"]
            for item in per_language.values()
        )
        all_pass = all_pass and parity
        results[scenario_name] = {
            "pass": parity,
            "reference_language": "en",
            "languages": per_language,
        }

    return {"pass": all_pass, "scenarios": results}


def generate_benchmark_report() -> Dict[str, object]:
    frame, X, y = _load_triage_data()
    classes = list(pd.unique(y))  # preserve the dataset's observed order fallback
    # Use the model's class order for the confusion matrix.
    import joblib

    model_path = os.path.join(_ML_ROOT, "models", "triage-v1.joblib")
    model = joblib.load(model_path)
    classes = [str(c) for c in model.classes_]

    _, X_cal, _, y_cal = calibration_split(frame, "severity_class")
    conformal = build_classifier_conformal(alpha=ALPHA, model_version="triage-v1")
    cal_proba = model.predict_proba(X_cal)
    cal_sets = conformal.predict_set(cal_proba)
    overall_coverage = coverage_for_sets(cal_sets, y_cal.to_numpy())
    critical_coverage = critical_coverage_for_sets(cal_sets, y_cal.to_numpy())

    # Safety-floor under-triage verification on the held-out calibration split.
    under_triage = 0
    critical_rows = 0
    critical_checked = 0
    skipped_invalid = 0
    for (_, row), label in zip(X_cal.iterrows(), y_cal.to_numpy()):
        try:
            req = TriageRequest(**row.to_dict())
        except Exception:
            skipped_invalid += 1
            continue
        floor = evaluate_safety_floor(
            heart_rate=req.heart_rate,
            spo2=req.spo2,
            systolic_bp=req.systolic_bp,
            respiratory_rate=req.respiratory_rate,
            temperature=req.temperature,
            gcs=req.gcs,
            acvpu=req.acvpu,
            supplemental_o2=req.supplemental_o2,
            diastolic_bp=req.diastolic_bp,
            scene_urgency=req.scene_urgency,
            bleeding=req.bleeding,
            breathing_difficulty=req.breathing_difficulty,
            chest_pain=req.chest_pain,
            injury_severity=req.injury_severity,
        )
        if floor.critical:
            critical_rows += 1
            final = predict_triage(req)
            critical_checked += 1
            if final.severity_class != "CRITICAL" or not final.als_required:
                under_triage += 1

    # 5-fold cross-validated hazard (critical) detection.
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    oof = cross_val_predict(model, X, y, cv=cv, method="predict")
    cv_metrics = _metrics_for(y, oof, classes)
    cv_critical = _critical_binary_metrics(y, oof)

    # ETA conformal interval coverage on the held-out split.
    eta_frame = pd.read_csv(os.path.join(_ML_ROOT, "data", "synthetic_eta_dataset.csv"))
    _, X_eta_cal, _, y_eta_cal = calibration_split(eta_frame, "eta_minutes", stratify=False)
    eta_model = joblib.load(os.path.join(_ML_ROOT, "models", "eta-v1.joblib"))
    eta_conformal = build_regressor_conformal(alpha=ALPHA, model_version="eta-v1")
    eta_pred = eta_model.predict(X_eta_cal)
    eta_covers = 0
    for predicted, actual in zip(eta_pred, y_eta_cal.to_numpy(dtype=float)):
        low, high = eta_conformal.predict_interval(float(predicted), lower_bound=1.0)
        if low <= actual <= high:
            eta_covers += 1
    eta_coverage = eta_covers / max(1, len(y_eta_cal))

    # Backward compatibility: the original 12-field payload still works.
    legacy_payload = {
        "age": 45,
        "heart_rate": 120,
        "spo2": 89,
        "systolic_bp": 90,
        "respiratory_rate": 28,
        "temperature": 38.1,
        "gcs": 12,
        "bleeding": True,
        "breathing_difficulty": True,
        "chest_pain": False,
        "injury_severity": 3,
        "incident_type": "TRAUMA",
    }
    legacy = predict_triage(TriageRequest(**legacy_payload))
    backward_compatible = legacy.severity_class == "CRITICAL" and legacy.safety_escalation

    nlp = _nlp_parity()

    report = {
        "stage": "Stage 1 - ml/ service only",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "alpha": ALPHA,
        "model_version": "triage-v1",
        "eta_model_version": "eta-v1",
        "status": "PASS" if (
            overall_coverage >= 0.95
            and critical_coverage >= 0.90
            and under_triage == 0
            and nlp["pass"]
            and backward_compatible
        ) else "FAIL",
        "checks": {
            "split_conformal_coverage_ge_95": bool(overall_coverage >= 0.95),
            "critical_coverage_ge_90": bool(critical_coverage >= 0.90),
            "zero_critical_under_triage": bool(under_triage == 0),
            "nlp_parity_en_te_hi": bool(nlp["pass"]),
            "legacy_triage_backward_compatible": bool(backward_compatible),
        },
        "triage_holdout": {
            "split": "20% held-out calibration split (stratified, random_state=42)",
            "metrics": _metrics_for(y_cal, model.predict(X_cal), classes),
            "conformal": {
                "method": "adaptive prediction sets (APS)",
                "quantile": round(float(conformal.quantile_), 6),
                "overall_coverage": round(float(overall_coverage), 6),
                "critical_coverage": round(float(critical_coverage), 6),
                "n_calibration": int(conformal.n_calibration),
            },
            "safety_floor": {
                "critical_rows_in_calibration_split": int(critical_rows),
                "critical_rows_checked_with_full_pipeline": int(critical_checked),
                "skipped_invalid_rows": int(skipped_invalid),
                "critical_under_triage": int(under_triage),
                "zero_critical_under_triage": bool(under_triage == 0),
            },
        },
        "cv_hazard_detection": {
            "n_splits": 5,
            "random_state": 42,
            **cv_metrics,
            **cv_critical,
        },
        "eta_conformal": {
            "method": "absolute residual",
            "quantile": round(float(eta_conformal.quantile_), 6),
            "coverage_on_calibration_split": round(float(eta_coverage), 6),
            "n_calibration": int(eta_conformal.n_calibration),
        },
        "voice_nlp_parity": nlp,
        "backward_compatibility": {
            "legacy_payload_prediction": legacy.severity_class,
            "legacy_safety_escalation": bool(legacy.safety_escalation),
            "passed": bool(backward_compatible),
        },
        "notes": [
            "The triage model is trained on synthetic data and is not clinically validated.",
            "Conformal coverage guarantees are marginal and assume exchangeability.",
            "The Safety Floor is deterministic and overrides model downgrades.",
        ],
    }

    with open(REPORT_PATH, "w", encoding="utf-8") as handle:
        json.dump(report, handle, indent=2, ensure_ascii=False)
    return report


if __name__ == "__main__":
    report = generate_benchmark_report()
    print(json.dumps({key: report[key] for key in ("status", "checks")}, indent=2))
    print(f"Wrote {REPORT_PATH}")