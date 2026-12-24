import json
from src.schemas import TriageRequest
from src.predict import predict_triage
from src.clinical_rules import calculate_news2, evaluate_safety_floor, shock_index, modified_shock_index

old = {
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
r = predict_triage(TriageRequest(**old))
print("OLD PAYLOAD:")
print(json.dumps(r.model_dump(), indent=2, default=str))

stable = dict(old)
stable.update({"heart_rate": 80, "spo2": 98, "systolic_bp": 120, "respiratory_rate": 16, "temperature": 37.0, "gcs": 15, "bleeding": False, "breathing_difficulty": False, "chest_pain": False, "injury_severity": 1})
r2 = predict_triage(TriageRequest(**stable))
print("\nSTABLE:")
print(json.dumps(r2.model_dump(), indent=2, default=str))

critical_voice = dict(stable)
critical_voice["voice_symptoms"] = ["unconscious"]
r3 = predict_triage(TriageRequest(**critical_voice))
print("\nVOICE CRITICAL:")
print(r3.severity_class, r3.safety_floor, r3.als_required, r3.safety_reasons, r3.conformal_set, r3.esi)

critical_vision = dict(stable)
critical_vision["vision_findings"] = {"scene_urgency_boost": 4, "blood_ratio": 0.2}
r4 = predict_triage(TriageRequest(**critical_vision))
print("\nVISION CRITICAL:")
print(r4.severity_class, r4.safety_floor, r4.scene_urgency, r4.safety_reasons, r4.conformal_set)

# NEWS2 boundary checks
print("\nNEWS2 checks:")
print(calculate_news2(heart_rate=80, spo2=98, systolic_bp=120, respiratory_rate=16, temperature=37.0, gcs=15).total)
print(calculate_news2(heart_rate=120, spo2=89, systolic_bp=90, respiratory_rate=28, temperature=38.1, gcs=12).total)
print("SI", shock_index(120, 90), "MSI", modified_shock_index(120, 90, 50))
f = evaluate_safety_floor(heart_rate=80, spo2=98, systolic_bp=120, respiratory_rate=16, temperature=37.0, gcs=15)
print("stable floor", f.critical, f.high, f.reasons)
f2 = evaluate_safety_floor(heart_rate=80, spo2=98, systolic_bp=120, respiratory_rate=6, temperature=37.0, gcs=15)
print("single score3 floor", f2.critical, f2.reasons)