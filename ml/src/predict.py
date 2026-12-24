"""Triage inference with the internal clinical Safety Floor and conformal sets.

The original RF/GBDT-free scikit-learn pipeline remains the probabilistic
component.  The deterministic NEWS2/shock-index Safety Floor is applied after
the model and can never be downgraded by it.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd

from src.clinical_rules import (
    calculate_news2,
    esi_for_severity,
    esi_level_for_severity,
    evaluate_safety_floor,
    modified_shock_index,
    shock_index,
    severity_from_floor,
)
from src.conformal import build_classifier_conformal
from src.schemas import TriageRequest, TriageResponse
from src.voice_nlp import extract_symptoms


MODEL_FEATURES = [
    "age",
    "heart_rate",
    "spo2",
    "systolic_bp",
    "respiratory_rate",
    "temperature",
    "gcs",
    "bleeding",
    "breathing_difficulty",
    "chest_pain",
    "injury_severity",
    "incident_type",
]


def load_model(version="triage-v1"):
    models_dir = os.path.join(os.path.dirname(__file__), "..", "models")
    model_path = os.path.join(models_dir, f"{version}.joblib")
    if not os.path.exists(model_path):
        raise FileNotFoundError(f"Model version {version} not found at {model_path}")
    return joblib.load(model_path)


def evaluate_safety_rules(req: TriageRequest) -> bool:
    """Backwards-compatible helper: True for the original critical conditions."""
    if req.spo2 < 90:
        return True
    if req.gcs < 13:
        return True
    if req.systolic_bp < 90:
        return True
    if req.bleeding:
        return True
    return False


def get_top_factors(req: TriageRequest, model, df) -> list[str]:
    """Model-oriented contributing factors (kept for API compatibility)."""
    factors: List[str] = []
    if req.spo2 < 95:
        factors.append("Low SpO2")
    if req.heart_rate > 100:
        factors.append("Elevated heart rate")
    if req.gcs < 15:
        factors.append("Reduced GCS")
    if req.systolic_bp < 90 or req.systolic_bp > 140:
        factors.append("Abnormal Systolic BP")
    if req.bleeding:
        factors.append("Active bleeding")
    if req.respiratory_rate > 24 or req.respiratory_rate < 10:
        factors.append("Abnormal respiratory rate")
    if req.temperature > 38.0 or req.temperature < 36.0:
        factors.append("Abnormal temperature")
    return factors[:5] if factors else ["General clinical presentation"]


def _as_voice_symptoms(value: Any) -> Tuple[List[str], List[str]]:
    """Normalise TriageRequest.voice_symptoms into (detected, negated)."""
    if value is None:
        return [], []
    if isinstance(value, str):
        result = extract_symptoms(value)
        return list(result["detected_symptoms"]), list(result["negated_symptoms"])

    items = [str(item).strip() for item in value if str(item).strip()]
    canonical = {
        "bleeding",
        "chest_pain",
        "breathing_difficulty",
        "unconscious",
        "head_injury",
        "seizure",
        "fever",
        "accident",
    }
    lowered = [item.lower() for item in items]
    if all(item in canonical for item in lowered):
        detected = [item for item in lowered if not item.startswith(("no_", "not_"))]
        negated = [item for item in lowered if item.startswith(("no_", "not_"))]
        return detected, negated
    result = extract_symptoms(" ".join(items))
    return list(result["detected_symptoms"]), list(result["negated_symptoms"])


def _vision_boost(value: Any) -> int:
    """Extract a deterministic 0-4 scene urgency boost from vision findings."""
    if value is None:
        return 0
    if isinstance(value, list):
        dicts = [item for item in value if isinstance(item, dict)]
        if not dicts:
            return 0
        return max(_vision_boost(item) for item in dicts)

    if not isinstance(value, dict):
        return 0

    nested = value.get("findings")
    findings = nested if isinstance(nested, dict) else value
    if not isinstance(findings, dict):
        return 0

    boost = findings.get("scene_urgency_boost")
    if isinstance(boost, (int, float)):
        return max(0, min(4, int(boost)))

    # Fall back to the same deterministic rule as vision.py when a raw metric
    # bundle is supplied.
    blood = float(findings.get("blood_ratio", 0) or 0)
    fire = float(findings.get("fire_score", 0) or 0)
    smoke = float(findings.get("smoke_score", 0) or 0)
    debris = float(findings.get("vehicle_debris_score", 0) or 0)
    boost = 0
    if blood >= 0.10:
        boost += 2
    elif blood >= 0.02:
        boost += 1
    if fire >= 0.60:
        boost += 2
    elif fire >= 0.35:
        boost += 1
    if smoke >= 0.60:
        boost += 1
    if debris >= 0.55:
        boost += 1
    return max(0, min(4, boost))


def _voice_scene_urgency(detected: List[str], negated: List[str]) -> int:
    critical = {"unconscious", "breathing_difficulty", "bleeding", "seizure"}
    high = {"chest_pain", "accident", "head_injury"}
    if critical & set(detected):
        return 4
    if high & set(detected):
        return 3
    return 0


def _build_conformal_set(proba: np.ndarray, model_version: str) -> List[str]:
    try:
        conformal = build_classifier_conformal(alpha=0.05, model_version=model_version)
        sets = conformal.predict_set(proba.reshape(1, -1))
        return list(sets[0])
    except Exception:
        # Conformal calibration is an add-on; never fail the clinical endpoint
        # because a calibration artifact is unavailable.
        return []


def predict_triage(req: TriageRequest, model_version="triage-v1") -> TriageResponse:
    model = load_model(model_version)

    # 1. Probabilistic model prediction (original 12 features only).
    model_df = pd.DataFrame([{feature: getattr(req, feature) for feature in MODEL_FEATURES}])
    proba = model.predict_proba(model_df)[0]
    classes = [str(c) for c in model.classes_]
    prediction_idx = int(np.argmax(proba))
    predicted_class = classes[prediction_idx]
    confidence = float(proba[prediction_idx])

    # 2. Deterministic NEWS2 + shock-index Safety Floor.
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

    # 3. Voice/vision context can raise, never lower, the floor.
    voice_detected, voice_negated = _as_voice_symptoms(req.voice_symptoms)
    voice_boost = _voice_scene_urgency(voice_detected, voice_negated)
    vision_boost = _vision_boost(req.vision_findings)
    effective_scene_urgency = max(int(req.scene_urgency), voice_boost, vision_boost)

    critical_voice = {"unconscious", "breathing_difficulty", "bleeding", "seizure"} & set(voice_detected)
    high_voice = {"chest_pain", "accident", "head_injury"} & set(voice_detected)
    if critical_voice:
        floor.critical = True
        floor.reasons.extend(f"Voice report: {item.replace('_', ' ')}" for item in critical_voice)
    elif high_voice:
        floor.high = True
        floor.reasons.extend(f"Voice report: {item.replace('_', ' ')}" for item in high_voice)

    if vision_boost >= 4:
        floor.critical = True
        floor.reasons.append(f"Vision scene urgency {vision_boost}")
    elif vision_boost >= 2:
        floor.high = True
        floor.reasons.append(f"Vision scene urgency {vision_boost}")

    # 4. Final severity: the floor wins; the model cannot downgrade it.
    final_class = severity_from_floor(floor, predicted_class)
    if floor.critical:
        final_class = "CRITICAL"
    elif floor.high and final_class in ("LOW", "MODERATE"):
        final_class = "HIGH"

    # 5. Conformal prediction set around the model probabilities.  If the floor
    # overrides the model label, ensure the reported set still contains the
    # safety-critical label so the response is internally coherent.
    conformal_set = _build_conformal_set(proba, model_version)
    if final_class and final_class not in conformal_set:
        conformal_set.append(final_class)

    # 6. Factors and response.
    top_factors = get_top_factors(req, model, model_df)
    for reason in floor.reasons:
        label = reason.replace("NEWS2 ", "NEWS2 ").strip()
        if label not in top_factors:
            top_factors.append(label)
    top_factors = top_factors[:6]

    news2 = calculate_news2(
        heart_rate=req.heart_rate,
        spo2=req.spo2,
        systolic_bp=req.systolic_bp,
        respiratory_rate=req.respiratory_rate,
        temperature=req.temperature,
        gcs=req.gcs,
        acvpu=req.acvpu,
        supplemental_o2=req.supplemental_o2,
    )

    return TriageResponse(
        severity_class=final_class,
        confidence=confidence,
        model_version=model_version,
        synthetic_model=True,
        safety_escalation=bool(floor.critical or floor.high),
        top_factors=top_factors,
        news2_score=news2.total,
        news2_total=news2.total,
        news2_parameters=dict(floor.news2_parameters),
        shock_index=shock_index(req.heart_rate, req.systolic_bp),
        modified_shock_index=modified_shock_index(req.heart_rate, req.systolic_bp, req.diastolic_bp),
        safety_floor=bool(floor.critical),
        high_safety_escalation=bool(floor.high),
        safety_reasons=list(floor.reasons),
        als_required=bool(floor.critical),
        conformal_set=conformal_set,
        conformal_level=0.95,
        scene_urgency=effective_scene_urgency,
        voice_symptoms=voice_detected,
        vision_findings=(
            req.vision_findings
            if isinstance(req.vision_findings, dict)
            else ({"findings": req.vision_findings} if isinstance(req.vision_findings, list) else {})
        ),
        esi=esi_for_severity(final_class, req.injury_severity),
        esi_level=esi_level_for_severity(final_class, req.injury_severity),
    )