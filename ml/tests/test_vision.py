"""Unit tests for the local OpenCV/NumPy scene analyzer (Stage 1).

Tests build small synthetic images in memory and exercise
:mod:`src.vision` directly — no external vision API, no network, no model.
"""

import base64

import cv2
import numpy as np
import pytest

from src.vision import (
    VisionAnalyzer,
    analyze_base64,
    analyze_image,
    analyze_scene,
    analyze_scene_image,
    decode_image,
)

RED_BGR = (0, 0, 255)      # pure red: high red hue -> blood + fire signatures
BLUE_BGR = (255, 0, 0)     # pure blue: no blood/fire/smoke/debris
GRAY_BGR = (128, 128, 128) # neutral gray


def _solid_image(bgr, height=60, width=80):
    return np.full((height, width, 3), bgr, dtype=np.uint8)


def _encode_png_base64(image: np.ndarray) -> str:
    ok, buffer = cv2.imencode(".png", image)
    assert ok
    return base64.b64encode(buffer.tobytes()).decode("ascii")


# ---------------------------------------------------------------------------
# Decoding / guards
# ---------------------------------------------------------------------------


def test_decode_solid_color_array():
    image = decode_image(_solid_image(BLUE_BGR))
    assert image.shape == (60, 80, 3)
    assert image.dtype == np.uint8


def test_decode_grayscale_array_is_converted_to_bgr():
    gray = np.full((40, 40), 128, dtype=np.uint8)
    image = decode_image(gray)
    assert image.ndim == 3 and image.shape[2] == 3


def test_decode_bgra_array_is_converted_to_bgr():
    bgra = np.full((20, 20, 4), (10, 20, 30, 255), dtype=np.uint8)
    image = decode_image(bgra)
    assert image.shape == (20, 20, 3)


def test_decode_raises_on_unsupported_array_shape():
    bad = np.zeros((5, 5, 1), dtype=np.uint8)
    with pytest.raises(ValueError):
        decode_image(bad)


def test_decode_raises_on_garbage_bytes():
    with pytest.raises(ValueError):
        decode_image(b"\x00\x01\x02\x03not-an-image")


def test_decode_raises_on_invalid_base64():
    with pytest.raises(ValueError):
        decode_image("!!!not-base64!!!")


def test_decode_accepts_data_uri():
    image = _solid_image(RED_BGR)
    payload = "data:image/png;base64," + _encode_png_base64(image)
    decoded = decode_image(payload)
    assert decoded.shape == image.shape


def test_decode_accepts_raw_base64():
    payload = _encode_png_base64(_solid_image(RED_BGR))
    decoded = decode_image(payload)
    assert decoded.shape == (60, 80, 3)


# ---------------------------------------------------------------------------
# Scene analysis
# ---------------------------------------------------------------------------


def test_neutral_image_has_no_hazards_and_zero_boost():
    findings = analyze_scene(_solid_image(BLUE_BGR))
    assert findings["blood_detected"] is False
    assert findings["fire_detected"] is False
    assert findings["smoke_detected"] is False
    assert findings["debris_detected"] is False
    assert findings["scene_urgency_boost"] == 0
    # A perfectly uniform frame has no texture, so the Laplacian-variance
    # blur detector flags it (expected behavior, asserted in the blur test).
    assert findings["image_width"] == 80
    assert findings["image_height"] == 60


def test_textured_image_has_good_quality_and_no_major_hazards():
    # Deterministic mid-amplitude texture: not blurry, normal exposure, and no
    # blood/fire/debris.  (Smoke may be reported on random noise; not asserted.)
    rng = np.random.default_rng(0)
    textured = np.clip(128 + rng.integers(-20, 21, (120, 160, 3)), 0, 255).astype(np.uint8)
    findings = analyze_scene(textured)
    assert findings["blur_detected"] is False
    assert findings["quality_ok"] is True
    assert findings["exposure"] == "normal"
    assert findings["blood_detected"] is False
    assert findings["fire_detected"] is False
    assert findings["debris_detected"] is False


def test_red_image_detects_blood_and_raises_boost():
    findings = analyze_scene(_solid_image(RED_BGR))
    assert findings["blood_detected"] is True
    assert findings["blood_ratio"] > 0.10
    assert findings["scene_urgency_boost"] >= 2


def test_constant_image_is_blurry_and_low_quality():
    flat = np.full((60, 80), 120, dtype=np.uint8)
    findings = analyze_scene(cv2.cvtColor(flat, cv2.COLOR_GRAY2BGR))
    assert findings["blur_detected"] is True
    assert findings["quality_ok"] is False
    assert findings["laplacian_variance"] < 100.0


def test_underexposed_image_is_flagged():
    dark = np.full((60, 80, 3), 20, dtype=np.uint8)
    findings = analyze_scene(dark)
    assert findings["exposure"] == "underexposed"
    assert findings["quality_ok"] is False


def test_overexposed_image_is_flagged():
    bright = np.full((60, 80, 3), 240, dtype=np.uint8)
    findings = analyze_scene(bright)
    assert findings["exposure"] == "overexposed"
    assert findings["quality_ok"] is False


def test_findings_contain_all_expected_keys():
    findings = analyze_scene(_solid_image(BLUE_BGR))
    expected = {
        "blood_ratio", "blood_detected", "fire_score", "fire_detected",
        "fire_ratio", "smoke_score", "smoke_detected", "smoke_ratio",
        "edge_density", "vehicle_debris_score", "debris_detected",
        "laplacian_variance", "blur_detected", "exposure", "quality_ok",
        "scene_urgency_boost", "warnings", "image_width", "image_height",
        "encoding",
    }
    assert expected.issubset(findings.keys())


def test_scene_urgency_boost_is_clamped_to_zero_to_four():
    findings = analyze_scene(_solid_image(RED_BGR))
    assert 0 <= findings["scene_urgency_boost"] <= 4


# ---------------------------------------------------------------------------
# Aliases / facade
# ---------------------------------------------------------------------------


def test_analyze_image_and_analyze_scene_image_are_aliases():
    assert analyze_image is analyze_scene  # type: ignore[name-defined]
    assert analyze_scene_image is analyze_scene


def test_vision_analyzer_facade():
    analyzer = VisionAnalyzer()
    findings = analyzer.analyze(_solid_image(BLUE_BGR))
    assert findings["blood_detected"] is False
    assert analyzer(_solid_image(BLUE_BGR))["blood_detected"] is False


def test_analyze_base64_round_trip():
    image = _solid_image(RED_BGR)
    payload = _encode_png_base64(image)
    from_base64 = analyze_base64(payload)
    direct = analyze_scene(image)
    assert from_base64["blood_detected"] == direct["blood_detected"]
    assert from_base64["scene_urgency_boost"] == direct["scene_urgency_boost"]
