"""Unit tests for the deterministic multilingual voice-triage NLP (Stage 1).

These tests exercise :mod:`src.voice_nlp` directly — no model, no network, no
ASR service.  Expected outputs mirror the verified parity scenarios in
``ml/benchmark_report.json`` (voice_nlp_parity).
"""

from src.voice_nlp import detect_language, extract_symptoms, voice_triage

CRITICAL_EN = (
    "Chest pain, active bleeding, unconscious, breathing difficulty, "
    "road accident. BP 80/50, SpO2 86%, pulse 130."
)
CRITICAL_TE = (
    "Chati noppi, raktham, spruha tapindi, upiri aadatledu, sadak hadsa. "
    "BP 80/50, SpO2 86%, pulse 130."
)
CRITICAL_HI = (
    "Seene mein dard, khoon, behosh, saans nahi, sadak hadsa. "
    "BP 80/50, SpO2 86%, pulse 130."
)

STABLE_EN = "No bleeding, no chest pain, BP 120/80, SpO2 98%, pulse 80."
STABLE_TE = "Raktham ledu, chati noppi ledu, BP 120/80, SpO2 98%, pulse 80."
STABLE_HI = "Khoon nahi, seene mein dard nahi, BP 120/80, SpO2 98%, pulse 80."

CRITICAL_EXPECTED = {
    "detected_symptoms": [
        "bleeding",
        "chest_pain",
        "breathing_difficulty",
        "unconscious",
        "accident",
    ],
    "negated_symptoms": [],
    "vitals": {
        "systolic_bp": 80,
        "diastolic_bp": 50,
        "blood_pressure": "80/50",
        "spo2": 86,
        "heart_rate": 130,
    },
    "als_recommended": True,
    "scene_urgency": 4,
    "absent_breathing": True,
}

STABLE_EXPECTED = {
    "detected_symptoms": [],
    "negated_symptoms": ["bleeding", "chest_pain"],
    "vitals": {
        "systolic_bp": 120,
        "diastolic_bp": 80,
        "blood_pressure": "120/80",
        "spo2": 98,
        "heart_rate": 80,
    },
    "als_recommended": False,
    "scene_urgency": 0,
    "absent_breathing": False,
}


def _assert_critical(result, language, absent_breathing):
    assert result["language"] == language
    assert result["detected_symptoms"] == CRITICAL_EXPECTED["detected_symptoms"]
    assert result["negated_symptoms"] == CRITICAL_EXPECTED["negated_symptoms"]
    assert result["vitals"] == CRITICAL_EXPECTED["vitals"]
    assert result["als_recommended"] is CRITICAL_EXPECTED["als_recommended"]
    assert result["scene_urgency"] == CRITICAL_EXPECTED["scene_urgency"]
    # English reports "breathing difficulty" (not absent breathing); Telugu
    # ("upiri aadatledu") and Hindi ("saans nahi") are explicitly absent.
    assert result["absent_breathing"] is absent_breathing
    assert result["confidence"] >= 0.9


def _assert_stable(result, language):
    assert result["language"] == language
    assert result["detected_symptoms"] == STABLE_EXPECTED["detected_symptoms"]
    assert result["negated_symptoms"] == STABLE_EXPECTED["negated_symptoms"]
    assert result["vitals"] == STABLE_EXPECTED["vitals"]
    assert result["als_recommended"] is STABLE_EXPECTED["als_recommended"]
    assert result["scene_urgency"] == STABLE_EXPECTED["scene_urgency"]
    assert result["absent_breathing"] is STABLE_EXPECTED["absent_breathing"]
    assert result["confidence"] >= 0.8


# ---------------------------------------------------------------------------
# Language detection
# ---------------------------------------------------------------------------


def test_detect_language_english():
    assert detect_language("I have chest pain and a fever.") == "en"


def test_detect_language_telugu_script():
    assert detect_language("రక్తం") == "te"


def test_detect_language_hindi_script():
    assert detect_language("खून") == "hi"


# ---------------------------------------------------------------------------
# Critical presentation parity across EN / TE / HI
# ---------------------------------------------------------------------------


def test_critical_english():
    _assert_critical(extract_symptoms(CRITICAL_EN, language="en"), "en", absent_breathing=False)


def test_critical_telugu():
    _assert_critical(extract_symptoms(CRITICAL_TE, language="te"), "te", absent_breathing=True)


def test_critical_hindi():
    _assert_critical(extract_symptoms(CRITICAL_HI, language="hi"), "hi", absent_breathing=True)


def test_critical_auto_detects_language():
    assert extract_symptoms(CRITICAL_TE, language="auto")["language"] == "te"
    assert extract_symptoms(CRITICAL_HI, language="auto")["language"] == "hi"
    assert extract_symptoms(CRITICAL_EN, language="auto")["language"] == "en"


# ---------------------------------------------------------------------------
# Stable presentation parity across EN / TE / HI
# ---------------------------------------------------------------------------


def test_stable_english():
    _assert_stable(extract_symptoms(STABLE_EN, language="en"), "en")


def test_stable_telugu():
    _assert_stable(extract_symptoms(STABLE_TE, language="te"), "te")


def test_stable_hindi():
    _assert_stable(extract_symptoms(STABLE_HI, language="hi"), "hi")


# ---------------------------------------------------------------------------
# Negation
# ---------------------------------------------------------------------------


def test_negation_records_symptom_as_negated_not_detected():
    result = extract_symptoms("No bleeding and no chest pain.", language="en")
    assert "bleeding" in result["negated_symptoms"]
    assert "chest_pain" in result["negated_symptoms"]
    assert "bleeding" not in result["detected_symptoms"]
    assert "chest_pain" not in result["detected_symptoms"]


def test_telugu_negation_ledu():
    result = extract_symptoms("Raktham ledu.", language="te")
    assert "bleeding" in result["negated_symptoms"]
    assert "bleeding" not in result["detected_symptoms"]


def test_hindi_negation_nahi():
    result = extract_symptoms("Khoon nahi.", language="hi")
    assert "bleeding" in result["negated_symptoms"]
    assert "bleeding" not in result["detected_symptoms"]


# ---------------------------------------------------------------------------
# Vitals extraction
# ---------------------------------------------------------------------------


def test_extract_vitals_blood_pressure_and_spo2_and_pulse():
    result = extract_symptoms("BP 90/60, SpO2 88%, pulse 140.", language="en")
    assert result["vitals"]["systolic_bp"] == 90
    assert result["vitals"]["diastolic_bp"] == 60
    assert result["vitals"]["blood_pressure"] == "90/60"
    assert result["vitals"]["spo2"] == 88
    assert result["vitals"]["heart_rate"] == 140


# ---------------------------------------------------------------------------
# ALS / scene urgency from vitals alone
# ---------------------------------------------------------------------------


def test_low_systolic_bp_triggers_als_and_urgency_four():
    result = extract_symptoms("I feel faint. BP 80/50.", language="en")
    assert result["als_recommended"] is True
    assert result["scene_urgency"] == 4


def test_low_spo2_triggers_als_and_urgency_four():
    result = extract_symptoms("I am short of breath. SpO2 86%.", language="en")
    assert result["als_recommended"] is True
    assert result["scene_urgency"] == 4


# ---------------------------------------------------------------------------
# voice_triage public helper
# ---------------------------------------------------------------------------


def test_voice_triage_returns_same_as_extract_symptoms():
    assert voice_triage(CRITICAL_EN, language="en") == extract_symptoms(
        CRITICAL_EN, language="en"
    )


def test_voice_endpoint_accepts_bp_string_in_vitals():
    from fastapi.testclient import TestClient
    from src.main import app

    client = TestClient(app)
    res = client.post(
        "/triage/voice",
        json={"transcript": CRITICAL_TE, "language": "te"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["vitals"]["blood_pressure"] == "80/50"
    assert body["als_recommended"] is True
    assert body["scene_urgency"] == 4
