"""Unit tests for the deterministic clinical scoring module (Stage 1).

Covers NEWS2 scoring, shock indices, and the Safety Floor.  These tests
exercise :mod:`src.clinical_rules` directly (standard library only) and make no
ML-model or network calls.
"""

from src.clinical_rules import (
    calculate_news2,
    esi_for_severity,
    esi_level_for_severity,
    evaluate_safety_floor,
    mean_arterial_pressure,
    modified_shock_index,
    score_consciousness,
    score_heart_rate,
    score_respiratory_rate,
    score_spo2,
    score_systolic_bp,
    score_temperature,
    severity_from_floor,
    shock_index,
)

# ---------------------------------------------------------------------------
# NEWS2 parameter scoring
# ---------------------------------------------------------------------------


def test_respiratory_rate_boundaries():
    assert score_respiratory_rate(8) == 3
    assert score_respiratory_rate(9) == 1
    assert score_respiratory_rate(11) == 1
    assert score_respiratory_rate(12) == 0
    assert score_respiratory_rate(20) == 0
    assert score_respiratory_rate(21) == 2
    assert score_respiratory_rate(24) == 2
    assert score_respiratory_rate(25) == 3
    assert score_respiratory_rate(30) == 3


def test_spo2_scale_1():
    assert score_spo2(91, scale=1) == 3
    assert score_spo2(93, scale=1) == 2
    assert score_spo2(95, scale=1) == 1
    assert score_spo2(96, scale=1) == 0
    assert score_spo2(100, scale=1) == 0


def test_spo2_scale_2():
    assert score_spo2(87, scale=2) == 3
    assert score_spo2(92, scale=2) == 0
    assert score_spo2(94, scale=2) == 2
    assert score_spo2(95, scale=2) == 1
    assert score_spo2(96, scale=2) == 0


def test_systolic_bp_boundaries():
    assert score_systolic_bp(90) == 3
    assert score_systolic_bp(100) == 2
    assert score_systolic_bp(110) == 1
    assert score_systolic_bp(200) == 0
    assert score_systolic_bp(220) == 3


def test_heart_rate_boundaries():
    assert score_heart_rate(40) == 3
    assert score_heart_rate(50) == 1
    assert score_heart_rate(80) == 0
    assert score_heart_rate(110) == 1
    assert score_heart_rate(130) == 2
    assert score_heart_rate(131) == 3


def test_consciousness_acvpu_and_gcs():
    assert score_consciousness(acvpu="A") == 0
    assert score_consciousness(acvpu="C") == 1
    assert score_consciousness(acvpu="V") == 2
    assert score_consciousness(acvpu="P") == 3
    assert score_consciousness(acvpu="U") == 3
    assert score_consciousness(gcs=15) == 0
    assert score_consciousness(gcs=14) == 1
    assert score_consciousness(gcs=12) == 2
    assert score_consciousness(gcs=11) == 3
    assert score_consciousness() == 0


def test_temperature_boundaries():
    assert score_temperature(35.0) == 3
    assert score_temperature(36.0) == 1
    assert score_temperature(38.0) == 0
    assert score_temperature(39.0) == 1
    assert score_temperature(40.0) == 2


# ---------------------------------------------------------------------------
# NEWS2 aggregate
# ---------------------------------------------------------------------------


def test_calculate_news2_all_normal():
    result = calculate_news2(
        heart_rate=80,
        spo2=98,
        systolic_bp=120,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert result.total == 0
    assert all(v == 0 for v in result.parameters.values())


def test_calculate_news2_high_total():
    result = calculate_news2(
        heart_rate=130,      # score 2
        spo2=91,             # score 3 (scale 1)
        systolic_bp=100,     # score 2
        respiratory_rate=24, # score 2
        temperature=35.0,    # score 3
        gcs=12,              # score 2
    )
    # HR 2 + SpO2 3 + SBP 2 + RR 2 + temp 3 + GCS 2 = 14
    assert result.total == 14
    assert result.parameters["spo2"] == 3
    assert result.parameters["temperature"] == 3


# ---------------------------------------------------------------------------
# Shock indices
# ---------------------------------------------------------------------------


def test_shock_index_normal_and_invalid():
    assert shock_index(80, 120) == 0.6667
    assert shock_index(100, 100) == 1.0
    assert shock_index(80, 0) is None
    assert shock_index(80, -10) is None


def test_mean_arterial_pressure():
    assert mean_arterial_pressure(120, 80) == 93.3333
    assert mean_arterial_pressure(120, None) is None
    assert mean_arterial_pressure(120, 0) is None


def test_modified_shock_index():
    # MAP = (100 + 2*60)/3 = 73.3333; MSI = 130 / 73.3333 = 1.7727
    assert modified_shock_index(130, 100, 60) == 1.7727
    assert modified_shock_index(80, 120, None) is None


# ---------------------------------------------------------------------------
# Safety Floor
# ---------------------------------------------------------------------------


def test_safety_floor_normal_no_escalation():
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=120,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is False
    assert floor.high is False
    assert floor.news2_score == 0


def test_safety_floor_spo2_below_90_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=89,
        systolic_bp=120,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is True
    assert any("SpO2" in r and "< 90" in r for r in floor.reasons)


def test_safety_floor_gcs_below_13_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=120,
        respiratory_rate=16,
        temperature=37.0,
        gcs=12,
    )
    assert floor.critical is True
    assert any("GCS" in r for r in floor.reasons)


def test_safety_floor_sbp_below_90_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=89,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is True


def test_safety_floor_single_parameter_score_three_is_critical():
    # RR = 8 scores 3 on its own.
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=120,
        respiratory_rate=8,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is True
    assert any("score 3" in r for r in floor.reasons)


def test_safety_floor_shock_index_at_least_one_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=100,
        spo2=98,
        systolic_bp=100,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is True
    assert any("Shock Index" in r for r in floor.reasons)


def test_safety_floor_modified_shock_index_at_least_1_3_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=130,
        spo2=98,
        systolic_bp=100,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
        diastolic_bp=60,
    )
    assert floor.critical is True
    assert any("Modified Shock Index" in r for r in floor.reasons)


def test_safety_floor_news2_at_least_7_is_critical():
    floor = evaluate_safety_floor(
        heart_rate=130,   # 2
        spo2=91,          # 3
        systolic_bp=100,  # 2
        respiratory_rate=24,  # 2
        temperature=37.0, # 0
        gcs=15,           # 0
    )
    # 2 + 3 + 2 + 2 = 9 >= 7
    assert floor.critical is True
    assert floor.news2_score >= 7


def test_safety_floor_news2_4_to_6_is_high():
    floor = evaluate_safety_floor(
        heart_rate=100,   # 1
        spo2=94,          # 2
        systolic_bp=105,  # 1
        respiratory_rate=22,  # 2
        temperature=37.0, # 0
        gcs=15,           # 0
    )
    # 1 + 2 + 1 + 2 = 6 -> high escalation
    assert floor.critical is False
    assert floor.high is True


def test_safety_floor_bleeding_is_high():
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=120,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
        bleeding=True,
    )
    assert floor.critical is False
    assert floor.high is True
    assert any("bleeding" in r.lower() for r in floor.reasons)


def test_safety_floor_score_two_param_with_instability_is_high():
    # SBP = 95 scores 2 and SBP < 100 is an unstable companion.
    floor = evaluate_safety_floor(
        heart_rate=80,
        spo2=98,
        systolic_bp=95,
        respiratory_rate=16,
        temperature=37.0,
        gcs=15,
    )
    assert floor.critical is False
    assert floor.high is True


# ---------------------------------------------------------------------------
# Severity / ESI resolution
# ---------------------------------------------------------------------------


def test_severity_from_floor_critical_wins():
    class Floor:
        critical = True
        high = False

    assert severity_from_floor(Floor(), model_class="LOW") == "CRITICAL"


def test_severity_from_floor_high_never_below_high():
    class Floor:
        critical = False
        high = True

    assert severity_from_floor(Floor(), model_class="LOW") == "HIGH"
    assert severity_from_floor(Floor(), model_class="MODERATE") == "HIGH"
    assert severity_from_floor(Floor(), model_class="CRITICAL") == "CRITICAL"


def test_severity_from_floor_passes_through_model_class():
    class Floor:
        critical = False
        high = False

    assert severity_from_floor(Floor(), model_class="MODERATE") == "MODERATE"
    assert severity_from_floor(Floor(), model_class=None) == "LOW"


def test_esi_mapping():
    assert esi_for_severity("CRITICAL") == "ESI-1"
    assert esi_for_severity("HIGH") == "ESI-2"
    assert esi_for_severity("MODERATE") == "ESI-3"
    assert esi_for_severity("LOW", injury_severity=1) == "ESI-4"
    assert esi_for_severity("LOW", injury_severity=5) == "ESI-5"

    assert esi_level_for_severity("CRITICAL") == 1
    assert esi_level_for_severity("HIGH") == 2
    assert esi_level_for_severity("MODERATE") == 3
    assert esi_level_for_severity("LOW") == 4
