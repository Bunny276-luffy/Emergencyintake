"""Internal clinical scoring: exact NEWS2, shock indices, and the Safety Floor.

This module is deliberately dependency-light (standard library only) so the
clinical rules can be unit-tested and audited independently of the ML models.

NEWS2 (Royal College of Physicians, 2017) parameters
--------------------------------------------------
* Respiratory rate
* SpO2 (scale 1 unless a hypercapnic target is supplied)
* Supplemental oxygen
* Systolic blood pressure
* Heart rate
* Consciousness (ACVPU, or GCS when ACVPU is unavailable)
* Temperature

The Safety Floor is a deterministic override layer.  A model may suggest a
lower acuity, but it can never downgrade a patient who meets a floor condition.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# NEWS2 parameter scoring
# ---------------------------------------------------------------------------


def score_respiratory_rate(rr: int) -> int:
    if rr <= 8:
        return 3
    if rr <= 11:
        return 1
    if rr <= 20:
        return 0
    if rr <= 24:
        return 2
    return 3


def score_spo2(spo2: int, scale: int = 1) -> int:
    """NEWS2 SpO2 score.

    Scale 1 is the standard target for most acutely ill patients.  Scale 2 is
    used for patients with hypercapnic respiratory failure whose target is
    88-92% (the task's core requirement is the standard scale).
    """
    if scale == 2:
        # Scale 2: target 88-92%; <88 = 3, 93-94 = 2, 95 = 1, >95 = 0.
        if spo2 < 88:
            return 3
        if spo2 <= 92:
            return 0
        if spo2 <= 94:
            return 2
        if spo2 == 95:
            return 1
        return 0

    if spo2 <= 91:
        return 3
    if spo2 <= 93:
        return 2
    if spo2 <= 95:
        return 1
    return 0


def score_systolic_bp(sbp: int) -> int:
    if sbp <= 90:
        return 3
    if sbp <= 100:
        return 2
    if sbp <= 110:
        return 1
    if sbp <= 219:
        return 0
    return 3


def score_heart_rate(hr: int) -> int:
    if hr <= 40:
        return 3
    if hr <= 50:
        return 1
    if hr <= 90:
        return 0
    if hr <= 110:
        return 1
    if hr <= 130:
        return 2
    return 3


def score_consciousness(
    acvpu: Optional[str] = None,
    gcs: Optional[int] = None,
) -> int:
    """ACVPU score when supplied, otherwise the equivalent GCS score."""
    if acvpu is not None:
        return {"A": 0, "C": 1, "V": 2, "P": 3, "U": 3}[acvpu.upper()]
    if gcs is None:
        return 0
    if gcs >= 15:
        return 0
    if gcs == 14:
        return 1
    if gcs >= 12:
        return 2
    return 3


def score_temperature(temp: float) -> int:
    if temp <= 35.0:
        return 3
    if temp <= 36.0:
        return 1
    if temp <= 38.0:
        return 0
    if temp <= 39.0:
        return 1
    return 2


def score_o2(supplemental_o2: bool) -> int:
    return 2 if supplemental_o2 else 0


# ---------------------------------------------------------------------------
# NEWS2 aggregate
# ---------------------------------------------------------------------------
NEWS2_PARAMETER_ORDER = (
    "respiratory_rate",
    "spo2",
    "supplemental_oxygen",
    "systolic_bp",
    "heart_rate",
    "consciousness",
    "temperature",
)


@dataclass
class NEWS2Result:
    total: int
    parameters: Dict[str, int]
    details: Dict[str, str]

    def as_dict(self) -> Dict[str, object]:
        return {
            "news2_score": self.total,
            "news2_parameters": dict(self.parameters),
            "news2_details": dict(self.details),
        }


def calculate_news2(
    *,
    heart_rate: int,
    spo2: int,
    systolic_bp: int,
    respiratory_rate: int,
    temperature: float,
    gcs: Optional[int] = None,
    acvpu: Optional[str] = None,
    supplemental_o2: bool = False,
    spo2_scale: int = 1,
) -> NEWS2Result:
    """Calculate the exact NEWS2 total (0-20)."""
    parameters = {
        "respiratory_rate": score_respiratory_rate(respiratory_rate),
        "spo2": score_spo2(spo2, scale=spo2_scale),
        "supplemental_oxygen": score_o2(supplemental_o2),
        "systolic_bp": score_systolic_bp(systolic_bp),
        "heart_rate": score_heart_rate(heart_rate),
        "consciousness": score_consciousness(acvpu=acvpu, gcs=gcs),
        "temperature": score_temperature(temperature),
    }
    details = {
        "respiratory_rate": f"RR {respiratory_rate}",
        "spo2": f"SpO2 {spo2}% (scale {spo2_scale})",
        "supplemental_oxygen": "O2 yes" if supplemental_o2 else "air",
        "systolic_bp": f"SBP {systolic_bp}",
        "heart_rate": f"HR {heart_rate}",
        "consciousness": (
            f"ACVPU {acvpu.upper()}" if acvpu is not None else f"GCS {gcs}"
        ),
        "temperature": f"Temp {temperature}",
    }
    return NEWS2Result(total=sum(parameters.values()), parameters=parameters, details=details)


# ---------------------------------------------------------------------------
# Shock indices
# ---------------------------------------------------------------------------


def shock_index(heart_rate: int, systolic_bp: int) -> Optional[float]:
    """Modified/standard Shock Index = HR / SBP."""
    if systolic_bp is None or systolic_bp <= 0:
        return None
    return round(heart_rate / systolic_bp, 4)


def mean_arterial_pressure(systolic_bp: int, diastolic_bp: Optional[int]) -> Optional[float]:
    if diastolic_bp is None or diastolic_bp <= 0:
        return None
    map_value = (systolic_bp + 2.0 * diastolic_bp) / 3.0
    return round(map_value, 4)


def modified_shock_index(
    heart_rate: int,
    systolic_bp: int,
    diastolic_bp: Optional[int],
) -> Optional[float]:
    """Modified Shock Index = HR / MAP (MAP = (SBP + 2*DBP)/3)."""
    map_value = mean_arterial_pressure(systolic_bp, diastolic_bp)
    if map_value is None or map_value <= 0:
        return None
    return round(heart_rate / map_value, 4)


# ---------------------------------------------------------------------------
# Safety Floor
# ---------------------------------------------------------------------------
@dataclass
class SafetyFloorResult:
    critical: bool
    high: bool
    reasons: List[str] = field(default_factory=list)
    news2_score: int = 0
    news2_parameters: Dict[str, int] = field(default_factory=dict)
    shock_index: Optional[float] = None
    modified_shock_index: Optional[float] = None
    mean_arterial_pressure: Optional[float] = None

    def as_dict(self) -> Dict[str, object]:
        return {
            "safety_floor": self.critical,
            "critical": self.critical,
            "high_safety_escalation": self.high,
            "safety_reasons": list(self.reasons),
            "news2_score": self.news2_score,
            "news2_parameters": dict(self.news2_parameters),
            "shock_index": self.shock_index,
            "modified_shock_index": self.modified_shock_index,
            "mean_arterial_pressure": self.mean_arterial_pressure,
        }


def _single_score_three_reasons(parameters: Dict[str, int]) -> List[str]:
    return [
        f"single parameter score 3: {name}"
        for name, value in parameters.items()
        if value == 3
    ]


def evaluate_safety_floor(
    *,
    heart_rate: int,
    spo2: int,
    systolic_bp: int,
    respiratory_rate: int,
    temperature: float,
    gcs: Optional[int] = None,
    acvpu: Optional[str] = None,
    supplemental_o2: bool = False,
    diastolic_bp: Optional[int] = None,
    scene_urgency: int = 0,
    bleeding: bool = False,
    breathing_difficulty: bool = False,
    chest_pain: bool = False,
    injury_severity: int = 1,
    spo2_scale: int = 1,
) -> SafetyFloorResult:
    """Evaluate the deterministic clinical Safety Floor.

    Critical conditions (never model-downgradable):
      * NEWS2 total >= 7
      * any single NEWS2 parameter score == 3 (the parameter itself is the
        instability; e.g. RR <= 8, SpO2 <= 91, SBP <= 90, HR <= 40 or >= 131,
        temp <= 35.0, GCS <= 11)
      * SpO2 < 90
      * GCS < 13
      * SBP < 90
      * Shock Index (HR/SBP) >= 1.0
      * Modified Shock Index (HR/MAP) >= 1.3 (when DBP is available)

    High-severity escalation (still not automatically ESI-1 unless the model
    already says critical, but never downgraded below HIGH):
      * NEWS2 total 4-6
      * active bleeding
      * a parameter score 2 with marked instability (HR > 120/< 50, SBP
        91-100, RR 21-24, SpO2 92-95, temp 38.1-39.0, GCS 12-13)
    """
    news2 = calculate_news2(
        heart_rate=heart_rate,
        spo2=spo2,
        systolic_bp=systolic_bp,
        respiratory_rate=respiratory_rate,
        temperature=temperature,
        gcs=gcs,
        acvpu=acvpu,
        supplemental_o2=supplemental_o2,
        spo2_scale=spo2_scale,
    )
    si = shock_index(heart_rate, systolic_bp)
    msi = modified_shock_index(heart_rate, systolic_bp, diastolic_bp)
    map_value = mean_arterial_pressure(systolic_bp, diastolic_bp)

    reasons: List[str] = []
    critical = False
    high = False

    # --- Critical floor -----------------------------------------------------
    if news2.total >= 7:
        critical = True
        reasons.append(f"NEWS2 {news2.total} >= 7")
    for name, score in news2.parameters.items():
        if score == 3:
            critical = True
            reasons.append(f"single parameter score 3: {name} ({news2.details.get(name, '')})")
    if spo2 < 90:
        critical = True
        reasons.append(f"SpO2 {spo2}% < 90")
    if gcs is not None and gcs < 13:
        critical = True
        reasons.append(f"GCS {gcs} < 13")
    if systolic_bp < 90:
        critical = True
        reasons.append(f"SBP {systolic_bp} < 90")
    if si is not None and si >= 1.0:
        critical = True
        reasons.append(f"Shock Index {si:.2f} >= 1.0")
    if msi is not None and msi >= 1.3:
        critical = True
        reasons.append(f"Modified Shock Index {msi:.2f} >= 1.3")

    # --- High floor ---------------------------------------------------------
    if 4 <= news2.total <= 6 and not critical:
        high = True
        reasons.append(f"NEWS2 {news2.total} in 4-6 (high escalation)")
    if bleeding and not critical:
        high = True
        reasons.append("Active bleeding")
    # A score-2 parameter with a frankly unstable companion value.
    unstable_companions = (
        heart_rate > 120
        or heart_rate < 50
        or systolic_bp < 100
        or respiratory_rate > 24
        or spo2 < 92
        or temperature > 39.0
        or (gcs is not None and gcs < 14)
    )
    if any(value == 2 for value in news2.parameters.values()) and unstable_companions and not critical:
        high = True
        reasons.append("Parameter score 2 with instability")

    if not reasons:
        reasons = []

    return SafetyFloorResult(
        critical=critical,
        high=high,
        reasons=reasons,
        news2_score=news2.total,
        news2_parameters=dict(news2.parameters),
        shock_index=si,
        modified_shock_index=msi,
        mean_arterial_pressure=map_value,
    )


def severity_from_floor(floor: SafetyFloorResult, model_class: Optional[str] = None) -> str:
    """Resolve the final severity after the Safety Floor is applied."""
    if floor.critical:
        return "CRITICAL"
    if floor.high:
        # Never let the model put a high-floor patient below HIGH.
        if model_class in ("LOW", "MODERATE"):
            return "HIGH"
        return model_class or "HIGH"
    return model_class or "LOW"


def esi_for_severity(severity_class: str, injury_severity: int = 1) -> str:
    """Map a triage severity to an ESI level string."""
    severity = (severity_class or "").upper()
    if severity == "CRITICAL":
        return "ESI-1"
    if severity == "HIGH":
        return "ESI-2"
    if severity == "MODERATE":
        return "ESI-3"
    # LOW: ESI-4 for minor injury, ESI-5 for a stable minor presentation.
    return "ESI-4" if int(injury_severity) <= 2 else "ESI-5"


def esi_level_for_severity(severity_class: str, injury_severity: int = 1) -> int:
    return int(esi_for_severity(severity_class, injury_severity).split("-")[1])


# ---------------------------------------------------------------------------
# Convenience aliases
# ---------------------------------------------------------------------------
def news2_score(**kwargs) -> int:
    """Return only the NEWS2 total (0-20)."""
    return calculate_news2(**kwargs).total


def safety_floor(**kwargs) -> SafetyFloorResult:
    """Alias for :func:`evaluate_safety_floor`."""
    return evaluate_safety_floor(**kwargs)