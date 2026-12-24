"""Pydantic contracts for the Emergency AI triage ML service.

The original ``/predict/triage`` and ``/predict/eta`` payloads remain fully
supported.  New fields carry safe defaults so deployments that speak the old
API are not broken.
"""

from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Triage
# ---------------------------------------------------------------------------
class TriageRequest(BaseModel):
    age: int = Field(..., ge=0, le=120)
    heart_rate: int = Field(..., ge=0, le=300)
    spo2: int = Field(..., ge=0, le=100)
    systolic_bp: int = Field(..., ge=0, le=300)
    respiratory_rate: int = Field(..., ge=0, le=100)
    temperature: float = Field(..., ge=20.0, le=45.0)
    gcs: int = Field(..., ge=3, le=15)
    bleeding: bool
    breathing_difficulty: bool
    chest_pain: bool
    injury_severity: int = Field(..., ge=1, le=5)
    incident_type: str

    # --- Stage 1 extended clinical fields (optional for back-compat) --------
    # When omitted the service treats the value as "not reported" and does not
    # invent a number that could create a false safety floor.
    diastolic_bp: Optional[int] = Field(default=None, ge=0, le=250)
    acvpu: Optional[Literal["A", "C", "V", "P", "U"]] = None
    supplemental_o2: bool = False
    scene_urgency: int = Field(default=0, ge=0, le=4)
    vision_findings: Optional[Union[List[Dict[str, Any]], Dict[str, Any]]] = None
    voice_symptoms: Optional[Union[List[str], str]] = None


class TriageResponse(BaseModel):
    severity_class: str
    confidence: float
    model_version: str
    synthetic_model: bool = True
    safety_escalation: bool
    top_factors: List[str]

    # --- Stage 1 enrichment (additive; old clients can ignore these) --------
    news2_score: int = 0
    news2_total: int = 0
    news2_parameters: Dict[str, int] = Field(default_factory=dict)
    shock_index: Optional[float] = None
    modified_shock_index: Optional[float] = None
    safety_floor: bool = False
    high_safety_escalation: bool = False
    safety_reasons: List[str] = Field(default_factory=list)
    als_required: bool = False
    conformal_set: List[str] = Field(default_factory=list)
    conformal_level: float = 0.95
    scene_urgency: int = 0
    voice_symptoms: List[str] = Field(default_factory=list)
    vision_findings: Dict[str, Any] = Field(default_factory=dict)
    esi: str = ""
    esi_level: int = 0


# ---------------------------------------------------------------------------
# ETA (original fields preserved, conformal interval added additively)
# ---------------------------------------------------------------------------
class ETARequest(BaseModel):
    distance_km: float = Field(..., ge=0)
    route_distance_km: float = Field(..., ge=0)
    time_of_day: float = Field(..., ge=0, le=24.0)
    day_of_week: int = Field(..., ge=0, le=6)
    traffic_factor: float = Field(..., ge=0.1)
    average_speed_kmh: float = Field(..., ge=1, le=160)
    road_complexity: int = Field(..., ge=1, le=5)
    weather_factor: float = Field(..., ge=0.5)
    ambulance_load_factor: float = Field(..., ge=0, le=1)
    pickup_delay_minutes: float = Field(..., ge=0)


class ETAPredictionInterval(BaseModel):
    lower: float
    upper: float


class ETAResponse(BaseModel):
    predicted_eta_minutes: float
    model_version: str
    synthetic_model: bool = True
    prediction_interval: ETAPredictionInterval

    # --- Split-conformal interval (additive) --------------------------------
    conformal_level: float = 0.95
    conformal_interval: Optional[ETAPredictionInterval] = None
    calibration_quantile: Optional[float] = None


# ---------------------------------------------------------------------------
# Vision / scene analysis
# ---------------------------------------------------------------------------
class VisionRequest(BaseModel):
    """Image input accepted as raw bytes (base64 in JSON) or a data URI.

    ``image_base64`` / ``image_bytes`` are base64 encoded payloads.  ``image``
    also accepts a data URI (``data:image/png;base64,...``) or a plain base64
    string.  ``image_url`` is accepted for convenience but fetched by the
    service only when explicitly provided by an authenticated caller; local
    deployments may leave it unset.
    """

    image_base64: Optional[str] = None
    image_bytes: Optional[str] = None
    image: Optional[str] = None
    image_url: Optional[str] = None
    filename: Optional[str] = None
    mime_type: Optional[str] = None
    max_bytes: int = Field(default=10_000_000, ge=1, le=50_000_000)
    max_pixels: int = Field(default=12_000_000, ge=1000, le=100_000_000)

    def model_post_init(self, __context) -> None:  # pydantic v2
        provided = [
            self.image_base64,
            self.image_bytes,
            self.image,
            self.image_url,
        ]
        if not any(provided):
            raise ValueError("one of image_base64/image_bytes/image/image_url is required")


class VisionFindings(BaseModel):
    blood_ratio: float
    blood_detected: bool
    fire_score: float
    fire_detected: bool
    smoke_score: float
    smoke_detected: bool
    edge_density: float
    vehicle_debris_score: float
    debris_detected: bool
    laplacian_variance: float
    blur_detected: bool
    exposure: str
    quality_ok: bool
    scene_urgency_boost: int
    warnings: List[str] = Field(default_factory=list)
    image_width: int
    image_height: int
    encoding: str


class VisionResponse(BaseModel):
    findings: VisionFindings
    # Flattened convenience aliases (same values) for simple clients.
    blood_ratio: float
    blood_detected: bool
    fire_score: float
    fire_detected: bool
    smoke_score: float
    smoke_detected: bool
    edge_density: float
    vehicle_debris_score: float
    debris_detected: bool
    laplacian_variance: float
    blur_detected: bool
    exposure: str
    quality_ok: bool
    scene_urgency_boost: int
    warnings: List[str] = Field(default_factory=list)
    model_version: str = "vision-cv-v1"
    synthetic_model: bool = True


# ---------------------------------------------------------------------------
# Voice / multilingual NLP
# ---------------------------------------------------------------------------
class VoiceTranscriptRequest(BaseModel):
    transcript: str = Field(..., min_length=1)
    language: Literal["en", "te", "hi", "auto"] = "auto"


class VoiceTriageResponse(BaseModel):
    language: str
    detected_symptoms: List[str]
    symptoms: List[str]
    negated_symptoms: List[str] = Field(default_factory=list)
    vitals: Dict[str, Optional[Union[float, int, str]]] = Field(default_factory=dict)
    blood_pressure: Optional[str] = None
    spo2: Optional[int] = None
    heart_rate: Optional[int] = None
    als_recommended: bool
    scene_urgency: int
    absent_breathing: bool = False
    safety_reasons: List[str] = Field(default_factory=list)
    raw_transcript: str
    confidence: float


# ---------------------------------------------------------------------------
# Clinical scoring (NEWS2 + shock indices + safety floor)
# ---------------------------------------------------------------------------
class NEWS2Parameter(BaseModel):
    name: str
    score: int
    detail: str


class ClinicalScoreRequest(BaseModel):
    # Core NEWS2 inputs.  They have benign defaults so partial field sets (for
    # example an ACVPU-only assessment) remain usable; full payloads are the
    # normal case.
    heart_rate: int = Field(default=80, ge=0, le=300)
    spo2: int = Field(default=98, ge=0, le=100)
    systolic_bp: int = Field(default=120, ge=0, le=300)
    respiratory_rate: int = Field(default=16, ge=0, le=100)
    temperature: float = Field(default=37.0, ge=20.0, le=45.0)
    gcs: Optional[int] = Field(default=None, ge=3, le=15)

    diastolic_bp: Optional[int] = Field(default=None, ge=0, le=250)
    acvpu: Optional[Literal["A", "C", "V", "P", "U"]] = None
    supplemental_o2: bool = False

    # Context fields (optional) used for severity/ESI presentation.
    age: int = Field(default=0, ge=0, le=120)
    bleeding: bool = False
    breathing_difficulty: bool = False
    chest_pain: bool = False
    injury_severity: int = Field(default=1, ge=1, le=5)
    incident_type: str = "UNKNOWN"
    scene_urgency: int = Field(default=0, ge=0, le=4)
    alpha: float = Field(default=0.05, gt=0, lt=1)


class ClinicalScoreResponse(BaseModel):
    news2_score: int
    news2_total: int
    news2_parameters: Dict[str, int]
    news2_parameter_details: List[NEWS2Parameter]
    shock_index: Optional[float] = None
    modified_shock_index: Optional[float] = None
    mean_arterial_pressure: Optional[float] = None
    safety_floor: bool
    safety_reasons: List[str] = Field(default_factory=list)
    high_safety_escalation: bool = False
    esi: str
    severity_class: str
    als_required: bool
    alpha: float
    conformal_set: List[str] = Field(default_factory=list)
    calibrated: bool = False
    conformal_level: float = 0.95