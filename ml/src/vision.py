"""Local OpenCV/NumPy scene and injury analyzer.

Zero external vision/API calls: images are decoded locally with OpenCV, checked
by magic bytes and size limits, and analysed with HSV/luminance/edge/Laplacian
signatures.  The result is deterministic for a given image.

Signatures
----------
* Hemorrhage / blood: red hue range with high saturation and plausible value.
* Fire / flame: warm hue (red-yellow), high saturation and brightness.
* Dense smoke: low saturation with low-to-moderate luminance over a large area.
* Vehicle / debris: Canny edge density plus significant external contours.
* Quality: variance of the Laplacian (blur) and mean luminance (exposure).

The returned ``scene_urgency_boost`` is an integer 0-4 and is deterministic.
"""

from __future__ import annotations

import base64
import binascii
import os
import urllib.request
from typing import Any, Dict, List, Optional, Tuple, Union

import cv2
import numpy as np

DEFAULT_MAX_BYTES = 10_000_000
DEFAULT_MAX_PIXELS = 12_000_000
ImageSource = Union[bytes, bytearray, str, np.ndarray]


# ---------------------------------------------------------------------------
# Decoding / guards
# ---------------------------------------------------------------------------
def _sniff_image_format(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"BM") and len(data) > 26:
        return "bmp"
    if data[:4] == b"GIF8":
        return "gif"
    if data[:4] == b"II*\x00" or data[:4] == b"MM\x00*":
        return "tiff"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _decode_base64(payload: str) -> bytes:
    payload = payload.strip()
    if payload.startswith("data:"):
        # data:[<mediatype>][;base64],<data>
        if "," not in payload:
            raise ValueError("malformed data URI")
        payload = payload.split(",", 1)[1]
    if "," in payload and payload.startswith("data:"):
        payload = payload.split(",", 1)[1]
    try:
        return base64.b64decode(payload, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("image is not valid base64") from exc


def _fetch_url(url: str, max_bytes: int) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "emergencyintake-vision/1"})
    with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310 - local-only caller
        data = response.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("image exceeds size limit")
    return data


def decode_image(
    source: ImageSource,
    max_bytes: int = DEFAULT_MAX_BYTES,
    max_pixels: int = DEFAULT_MAX_PIXELS,
) -> np.ndarray:
    """Decode an image source into a BGR uint8 NumPy array.

    Accepts raw bytes, base64 text, a data URI, an image URL, or an in-memory
    BGR/grayscale array.  Magic bytes are validated before decoding and both
    encoded-byte and pixel-count limits are enforced.
    """
    if isinstance(source, np.ndarray):
        image = source
        if image.dtype != np.uint8:
            image = image.astype(np.uint8)
        if image.ndim == 2:
            image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
        elif image.ndim == 3 and image.shape[2] == 4:
            image = cv2.cvtColor(image, cv2.COLOR_BGRA2BGR)
        elif image.ndim != 3 or image.shape[2] != 3:
            raise ValueError("unsupported image array shape")
        if image.shape[0] * image.shape[1] > max_pixels:
            raise ValueError("image exceeds pixel limit")
        return image

    if isinstance(source, str):
        stripped = source.strip()
        if stripped.startswith("http://") or stripped.startswith("https://"):
            data = _fetch_url(stripped, max_bytes)
        else:
            data = _decode_base64(stripped)
    elif isinstance(source, (bytes, bytearray, memoryview)):
        data = bytes(source)
    else:
        raise TypeError("source must be bytes, base64 str, URL, or NumPy array")

    if len(data) > max_bytes:
        raise ValueError("image exceeds byte size limit")

    encoding = _sniff_image_format(data)
    if encoding is None:
        raise ValueError("unsupported or corrupt image: magic bytes not recognized")

    array = np.frombuffer(data, dtype=np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("image could not be decoded by OpenCV")
    if image.shape[0] * image.shape[1] > max_pixels:
        raise ValueError("image exceeds pixel limit")
    return image


# ---------------------------------------------------------------------------
# Signatures
# ---------------------------------------------------------------------------
def _blood_mask(image_bgr: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2HSV)
    h, s, v = cv2.split(hsv)
    red_hue = (h <= 12) | (h >= 168)
    mask = (
        red_hue
        & (s >= 90)
        & (v >= 40)
    ).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    return mask


def _fire_smoke_masks(image_bgr: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    hsv = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2HSV)
    h, s, v = cv2.split(hsv)

    fire_hue = (h <= 35) | (h >= 330)
    fire = (fire_hue & (s >= 120) & (v >= 120)).astype(np.uint8) * 255
    fire = cv2.morphologyEx(fire, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

    smoke = ((s <= 60) & (v >= 20) & (v <= 150)).astype(np.uint8) * 255
    smoke = cv2.morphologyEx(smoke, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return fire, smoke


def _edge_score(gray: np.ndarray) -> Tuple[float, float, bool]:
    edges = cv2.Canny(gray, 60, 160)
    edge_density = float(np.count_nonzero(edges) / max(1, edges.size))
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    min_area = max(50.0, 0.00015 * gray.size)
    significant = [c for c in contours if cv2.contourArea(c) >= min_area]
    contour_score = min(1.0, len(significant) / 30.0)
    density_score = min(1.0, edge_density * 40.0)
    score = min(1.0, 0.65 * density_score + 0.35 * contour_score)
    return edge_density, score, bool(edge_density >= 0.02 and score >= 0.55)


def _quality(gray: np.ndarray) -> Tuple[float, bool, str, bool]:
    laplacian = cv2.Laplacian(gray, cv2.CV_64F)
    variance = float(laplacian.var())
    blur_detected = variance < 100.0
    mean_luminance = float(gray.mean())
    if mean_luminance < 40.0:
        exposure = "underexposed"
    elif mean_luminance > 225.0:
        exposure = "overexposed"
    else:
        exposure = "normal"
    quality_ok = (not blur_detected) and exposure == "normal"
    return variance, blur_detected, exposure, quality_ok


# ---------------------------------------------------------------------------
# Public analysis
# ---------------------------------------------------------------------------
def analyze_scene(
    source: ImageSource,
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    max_pixels: int = DEFAULT_MAX_PIXELS,
) -> Dict[str, Any]:
    """Analyse a scene image and return structured findings + urgency boost."""
    image = decode_image(source, max_bytes=max_bytes, max_pixels=max_pixels)
    height, width = image.shape[:2]
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    blood_mask = _blood_mask(image)
    blood_ratio = float(cv2.countNonZero(blood_mask) / float(blood_mask.size))
    blood_detected = blood_ratio >= 0.01

    fire_mask, smoke_mask = _fire_smoke_masks(image)
    fire_ratio = float(cv2.countNonZero(fire_mask) / float(fire_mask.size))
    smoke_ratio = float(cv2.countNonZero(smoke_mask) / float(smoke_mask.size))
    fire_score = min(1.0, fire_ratio * 10.0)
    smoke_score = min(1.0, smoke_ratio * 6.0)
    fire_detected = fire_ratio >= 0.005 and fire_score >= 0.35
    smoke_detected = smoke_ratio >= 0.04 and smoke_score >= 0.35

    edge_density, debris_score, debris_detected = _edge_score(gray)
    laplacian_variance, blur_detected, exposure, quality_ok = _quality(gray)

    warnings: List[str] = []
    if blur_detected:
        warnings.append("image_blur_detected")
    if exposure == "underexposed":
        warnings.append("image_underexposed")
    elif exposure == "overexposed":
        warnings.append("image_overexposed")

    # Deterministic scene urgency boost (0-4).
    boost = 0
    if blood_ratio >= 0.10:
        boost += 2
    elif blood_ratio >= 0.02:
        boost += 1
    if fire_score >= 0.60:
        boost += 2
    elif fire_detected:
        boost += 1
    if smoke_detected and smoke_score >= 0.60:
        boost += 1
    if debris_detected:
        boost += 1
    boost = max(0, min(4, boost))

    findings: Dict[str, Any] = {
        "blood_ratio": round(blood_ratio, 6),
        "blood_detected": blood_detected,
        "fire_score": round(fire_score, 6),
        "fire_detected": fire_detected,
        "fire_ratio": round(fire_ratio, 6),
        "smoke_score": round(smoke_score, 6),
        "smoke_detected": smoke_detected,
        "smoke_ratio": round(smoke_ratio, 6),
        "edge_density": round(edge_density, 6),
        "vehicle_debris_score": round(debris_score, 6),
        "debris_detected": debris_detected,
        "laplacian_variance": round(laplacian_variance, 4),
        "blur_detected": blur_detected,
        "exposure": exposure,
        "quality_ok": quality_ok,
        "scene_urgency_boost": int(boost),
        "warnings": warnings,
        "image_width": int(width),
        "image_height": int(height),
        "encoding": "bgr",
    }
    return findings


# Convenience aliases used by different client/tooling conventions.
analyze_image = analyze_scene
analyze_scene_image = analyze_scene


class VisionAnalyzer:
    """Small object-oriented facade around :func:`analyze_scene`."""

    def analyze(self, source: ImageSource, **kwargs: Any) -> Dict[str, Any]:
        return analyze_scene(source, **kwargs)

    def __call__(self, source: ImageSource, **kwargs: Any) -> Dict[str, Any]:
        return analyze_scene(source, **kwargs)


def analyze_base64(payload: str, **kwargs: Any) -> Dict[str, Any]:
    return analyze_scene(_decode_base64(payload), **kwargs)