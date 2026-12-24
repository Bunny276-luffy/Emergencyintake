"""FastAPI application for the Emergency AI triage ML service (Stage 1)."""

from __future__ import annotations

import json
import os
import platform
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import cv2
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse

from src.clinical_rules import (
    calculate_news2,
    esi_for_severity,
    evaluate_safety_floor,
    modified_shock_index,
    shock_index,
)
from src.conformal import build_classifier_conformal, build_regressor_conformal
from src.predict import predict_triage
from src.predict_eta import predict_eta
from src.schemas import (
    ClinicalScoreRequest,
    ClinicalScoreResponse,
    NEWS2Parameter,
    TriageRequest,
    TriageResponse,
    ETARequest,
    ETAResponse,
    VoiceTranscriptRequest,
    VoiceTriageResponse,
    VisionRequest,
    VisionResponse,
    VisionFindings,
)
from src.voice_nlp import extract_symptoms
from src.vision import analyze_scene

app = FastAPI(title="Emergency AI Triage ML Service", version="1.1.0")

import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

_MODELS_DIR = os.path.join(os.path.dirname(__file__), "..", "models")


def _read_json(path: str) -> Dict[str, Any]:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except Exception:
        return {}


def _dependency_version(module_name: str) -> str:
    try:
        import importlib

        module = importlib.import_module(module_name)
        return str(getattr(module, "__version__", "unknown"))
    except Exception:
        return "unknown"


def _severity_probability_vector(news2_total: int, critical: bool, high: bool) -> Dict[str, float]:
    """Deterministic severity probabilities for /clinical/score conformal sets.

    /predict/triage uses the model's calibrated probabilities.  This endpoint is
    a pure clinical scorer, so it uses a transparent, documented prior that is
    then sharpened by the deterministic Safety Floor.
    """
    base = {"LOW": 0.20, "MODERATE": 0.30, "HIGH": 0.35, "CRITICAL": 0.15}
    if critical:
        base["CRITICAL"] += 0.60
        base["HIGH"] += 0.10
    elif high:
        base["HIGH"] += 0.40
        base["MODERATE"] += 0.10
    elif news2_total >= 4:
        base["HIGH"] += 0.30
        base["MODERATE"] += 0.10
    elif news2_total >= 1:
        base["MODERATE"] += 0.15
        base["LOW"] -= 0.05
    total = sum(max(0.0, value) for value in base.values())
    return {key: max(0.0, value) / total for key, value in base.items()}


def _clinical_conformal_set(news2_total: int, critical: bool, high: bool, severity: str) -> tuple[list[str], bool, float]:
    try:
        conformal = build_classifier_conformal(alpha=0.05, model_version="triage-v1")
        probabilities = _severity_probability_vector(news2_total, critical, high)
        ordered = {str(cls): probabilities.get(str(cls), 0.0) for cls in conformal.classes_}
        # Ensure every model class has a probability; renormalise.
        value_sum = sum(ordered.values()) or 1.0
        vector = [ordered.get(str(cls), 0.0) / value_sum for cls in conformal.classes_]
        return conformal.predict_set(__import__("numpy").array([vector]))[0], True, float(conformal.quantile_)
    except Exception:
        return [severity], False, 0.0


@app.post("/predict/triage", response_model=TriageResponse)
def triage_endpoint(req: TriageRequest) -> TriageResponse:
    try:
        return predict_triage(req)
    except FileNotFoundError as exc:
        logger.error("Model not found: %s", exc)
        raise HTTPException(status_code=503, detail="ML model is currently unavailable")
    except Exception as exc:
        logger.error("Error during ML prediction: %s", exc)
        raise HTTPException(status_code=500, detail="Internal ML Service Error")


@app.post("/predict/eta", response_model=ETAResponse)
def eta_endpoint(req: ETARequest) -> ETAResponse:
    try:
        return predict_eta(req)
    except FileNotFoundError as exc:
        logger.error("ETA model not found: %s", exc)
        raise HTTPException(status_code=503, detail="ETA ML model is currently unavailable")
    except ValueError as exc:
        logger.error("Validation Error in ETA: %s", exc)
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.error("Error during ETA prediction: %s", exc)
        raise HTTPException(status_code=500, detail="Internal ML Service Error")


@app.post("/predict/vision", response_model=VisionResponse)
def vision_endpoint(req: VisionRequest) -> VisionResponse:
    payload = req.image_base64 or req.image_bytes or req.image or req.image_url
    if not payload:
        raise HTTPException(status_code=422, detail="An image payload is required")
    try:
        findings = analyze_scene(
            payload,
            max_bytes=req.max_bytes,
            max_pixels=req.max_pixels,
        )
    except ValueError as exc:
        logger.warning("Vision rejection: %s", exc)
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.error("Vision analysis failed: %s", exc)
        raise HTTPException(status_code=500, detail="Vision analysis failed")

    vision_findings = VisionFindings(
        blood_ratio=findings["blood_ratio"],
        blood_detected=findings["blood_detected"],
        fire_score=findings["fire_score"],
        fire_detected=findings["fire_detected"],
        smoke_score=findings["smoke_score"],
        smoke_detected=findings["smoke_detected"],
        edge_density=findings["edge_density"],
        vehicle_debris_score=findings["vehicle_debris_score"],
        debris_detected=findings["debris_detected"],
        laplacian_variance=findings["laplacian_variance"],
        blur_detected=findings["blur_detected"],
        exposure=findings["exposure"],
        quality_ok=findings["quality_ok"],
        scene_urgency_boost=findings["scene_urgency_boost"],
        warnings=findings.get("warnings", []),
        image_width=findings["image_width"],
        image_height=findings["image_height"],
        encoding=findings["encoding"],
    )
    return VisionResponse(
        findings=vision_findings,
        blood_ratio=findings["blood_ratio"],
        blood_detected=findings["blood_detected"],
        fire_score=findings["fire_score"],
        fire_detected=findings["fire_detected"],
        smoke_score=findings["smoke_score"],
        smoke_detected=findings["smoke_detected"],
        edge_density=findings["edge_density"],
        vehicle_debris_score=findings["vehicle_debris_score"],
        debris_detected=findings["debris_detected"],
        laplacian_variance=findings["laplacian_variance"],
        blur_detected=findings["blur_detected"],
        exposure=findings["exposure"],
        quality_ok=findings["quality_ok"],
        scene_urgency_boost=findings["scene_urgency_boost"],
        warnings=findings.get("warnings", []),
    )


@app.post("/triage/voice", response_model=VoiceTriageResponse)
def voice_endpoint(req: VoiceTranscriptRequest) -> VoiceTriageResponse:
    try:
        result = extract_symptoms(req.transcript, language=req.language)
    except Exception as exc:
        logger.error("Voice NLP failed: %s", exc)
        raise HTTPException(status_code=500, detail="Voice NLP failed")
    return VoiceTriageResponse(
        language=result["language"],
        detected_symptoms=result["detected_symptoms"],
        symptoms=result["symptoms"],
        negated_symptoms=result["negated_symptoms"],
        vitals=result["vitals"],
        blood_pressure=result.get("blood_pressure"),
        spo2=result.get("spo2"),
        heart_rate=result.get("heart_rate"),
        als_recommended=bool(result["als_recommended"]),
        scene_urgency=int(result["scene_urgency"]),
        absent_breathing=bool(result.get("absent_breathing", False)),
        safety_reasons=result["safety_reasons"],
        raw_transcript=result["raw_transcript"],
        confidence=float(result["confidence"]),
    )


@app.post("/clinical/score", response_model=ClinicalScoreResponse)
def clinical_score_endpoint(req: ClinicalScoreRequest) -> ClinicalScoreResponse:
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
    si = shock_index(req.heart_rate, req.systolic_bp)
    msi = modified_shock_index(req.heart_rate, req.systolic_bp, req.diastolic_bp)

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
        severity = "CRITICAL"
    elif floor.high:
        severity = "HIGH"
    elif news2.total >= 1:
        severity = "MODERATE"
    else:
        severity = "LOW"

    esi = esi_for_severity(severity, req.injury_severity)
    conformal_set, calibrated, quantile = _clinical_conformal_set(
        news2.total, floor.critical, floor.high, severity
    )

    details = [
        NEWS2Parameter(name=name, score=score, detail=news2.details.get(name, ""))
        for name, score in news2.parameters.items()
    ]

    return ClinicalScoreResponse(
        news2_score=news2.total,
        news2_total=news2.total,
        news2_parameters=dict(news2.parameters),
        news2_parameter_details=details,
        shock_index=si,
        modified_shock_index=msi,
        mean_arterial_pressure=floor.mean_arterial_pressure,
        safety_floor=bool(floor.critical),
        safety_reasons=list(floor.reasons),
        high_safety_escalation=bool(floor.high),
        esi=esi,
        severity_class=severity,
        als_required=bool(floor.critical),
        alpha=req.alpha,
        conformal_set=conformal_set,
        calibrated=calibrated,
        conformal_level=0.95,
    )


@app.get("/health")
def health_check() -> Dict[str, Any]:
    model_metadata = _read_json(os.path.join(_MODELS_DIR, "model_metadata.json"))
    eta_metadata = _read_json(os.path.join(_MODELS_DIR, "eta_metrics.json"))

    calibrator: Dict[str, Any] = {
        "alpha": 0.05,
        "method": "split-conformal",
        "classification": "adaptive prediction sets (APS)",
        "regression": "absolute residual",
        "calibration_split": "20% held-out (stratified for triage, random_state=42)",
        "esi_quantile": None,
        "eta_quantile": None,
        "calibrated": False,
    }
    try:
        classifier = build_classifier_conformal(alpha=0.05, model_version="triage-v1")
        calibrator["esi_quantile"] = round(float(classifier.quantile_), 6)
        calibrator["calibrated"] = True
    except Exception:
        pass
    try:
        regressor = build_regressor_conformal(alpha=0.05, model_version="eta-v1")
        calibrator["eta_quantile"] = round(float(regressor.quantile_), 6)
    except Exception:
        pass

    return {
        "status": "ok",
        "service": "emergencyintake-ml",
        "version": "1.1.0",
        "model_version": model_metadata.get("model_version", "triage-v1"),
        "model": {
            "model_version": model_metadata.get("model_version", "triage-v1"),
            "algorithm": model_metadata.get("algorithm", "RandomForestClassifier"),
            "synthetic": model_metadata.get("synthetic", True),
            "trained_at": model_metadata.get("trained_at"),
            "metrics": model_metadata.get("metrics", {}),
        },
        "eta_model": {
            "model_version": eta_metadata.get("model_version", "eta-v1"),
            "algorithm": eta_metadata.get("algorithm", "RandomForestRegressor"),
            "metrics": eta_metadata.get("metrics", {}),
        },
        "calibrator": calibrator,
        "clinical": {
            "news2": "Royal College of Physicians NEWS2 (2017)",
            "safety_floor": (
                "NEWS2 >= 7, any single parameter score 3, SpO2 < 90, GCS < 13, "
                "SBP < 90, or Shock Index >= 1.0 forces CRITICAL / ESI-1"
            ),
            "shock_index": "HR / SBP",
            "modified_shock_index": "HR / MAP, MAP = (SBP + 2*DBP) / 3",
            "esi_mapping": {"CRITICAL": "ESI-1", "HIGH": "ESI-2", "MODERATE": "ESI-3", "LOW": "ESI-4/5"},
        },
        "vision": {
            "engine": "OpenCV/NumPy local computer vision",
            "external_vision_api": False,
            "max_bytes": 10_000_000,
            "max_pixels": 12_000_000,
        },
        "voice": {
            "languages": ["en", "te", "hi"],
            "mode": "deterministic keyword + transliteration/phonetic regex",
            "negation": "clause-aware",
        },
        "dependencies": {
            "python": platform.python_version(),
            "opencv": _dependency_version("cv2"),
            "pillow": _dependency_version("PIL"),
            "scikit-learn": _dependency_version("sklearn"),
            "numpy": _dependency_version("numpy"),
            "fastapi": _dependency_version("fastapi"),
            "pydantic": _dependency_version("pydantic"),
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/health/minimal")
def health_minimal() -> Dict[str, str]:
    """Legacy exact payload for older clients."""
    return {"status": "ok"}


@app.get("/health/metadata")
def health_metadata() -> Dict[str, Any]:
    return health_check()