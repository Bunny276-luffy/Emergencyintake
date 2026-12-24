"""Deterministic multilingual (EN / TE / HI) voice-triage NLP.

This is a transparent keyword + transliteration/phonetic regex extractor.  It
has no model, no network access, and no external speech service; callers are
expected to provide a transcript (for example from an on-device ASR engine).

Supported language modes
-----------------------
* English
* Telugu (Telugu script and common Romanized transliteration, e.g.
  ``chati noppi``, ``raktham``, ``spruha tapindi``, ``upiri aadatledu``,
  ``accident``)
* Hindi (Devanagari and common Romanized transliteration, e.g.
  ``seene mein dard``, ``khoon``, ``behosh``, ``saans``, ``sadak hadsa``)

Negation is clause aware.  Examples: ``no bleeding``, ``raktham ledu`` and
``khoon nahi`` are recorded as *negated* bleeding rather than active bleeding.
Vitals such as ``BP 80/50``, ``SpO2 86%`` and ``pulse 130`` are extracted and
feed the ``als_recommended`` decision.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
# Text normalisation / tokenisation
# ---------------------------------------------------------------------------
_CONTRACTIONS = {
    "don't": "do not",
    "doesnt": "does not",
    "doesnt't": "does not",
    "didnt": "did not",
    "isnt": "is not",
    "wasnt": "was not",
    "wont": "will not",
    "cant": "cannot",
    "cant'": "cannot",
    "cannot": "cannot",
    "couldnt": "could not",
    "wouldnt": "would not",
    "shouldnt": "should not",
    "im": "i am",
    "i'm": "i am",
    "hes": "he is",
    "shes": "she is",
    "theyre": "they are",
}


def _normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    for bad, good in _CONTRACTIONS.items():
        text = re.sub(rf"\b{re.escape(bad)}\b", good, text)
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


TOKEN_RE = re.compile(
    r"[a-zA-Z]+(?:'[a-zA-Z]+)?|[0-9]+(?:[./][0-9]+)*|[\u0C00-\u0D7F]+|[\u0900-\u097F]+"
)

NEGATORS = {
    "no",
    "not",
    "never",
    "without",
    "none",
    "negative",
    "denies",
    "denied",
    "doesnot",
    "didnot",
    "isnot",
    "wasnot",
    "wonot",
    "cannot",
    "ledu",
    "kaadu",
    "kaadhu",
    "kahdu",
    "nahi",
    "nhi",
    "nahin",
    "ketla",
    "bina",
}

# Words that indicate a reassuring/negated breathing statement, not difficulty.
BREATHING_ASSURANCE = {
    "theek",
    "normal",
    "accha",
    "achha",
    "sahi",
    "fine",
    "uncomplicated",
    "no",
    "not",
    "without",
    "difficulty",
    "difficulties",
}

CONJUNCTIONS = {"and", "but", "or", "however", "although", "though", "while"}


def _tokens(text: str) -> List[str]:
    return [t.lower() for t in TOKEN_RE.findall(text)]


def _clause_start(text: str, match_start: int) -> int:
    boundary = re.compile(r"[,.;:!?]|\b(?:but|however|although|though|while)\b", re.IGNORECASE)
    start = 0
    for match in boundary.finditer(text, 0, match_start):
        start = match.end()
    return start


def _tail_clause(text: str, match_end: int, limit: int = 80) -> str:
    tail = text[match_end : match_end + limit]
    return re.split(r"\b(?:and|but|or|however|although|though|while)\b|[,.;:!?]", tail, maxsplit=1)[0]


NEGATION_RE = re.compile(
    r"\b(?:no|not|never|without|none|negative|denies|denied|"
    r"ledu|ledu|kaadu|kaadhu|kahdu|nahi|nhi|nahin|ketla|bina)\b",
    re.IGNORECASE,
)


def _is_negated(text: str, match_start: int, match_end: int) -> bool:
    before = text[_clause_start(text, match_start):match_start].lower()
    if NEGATION_RE.search(before):
        return True
    tail = _tail_clause(text, match_end).lower()
    if NEGATION_RE.search(tail):
        return True
    return False


# ---------------------------------------------------------------------------
# Symptom lexicon
# ---------------------------------------------------------------------------
# Each entry: canonical key, human label, severity, and regex patterns.
SYMPTOM_LEXICON: List[Dict[str, object]] = [
    {
        "key": "bleeding",
        "label": "Bleeding / hemorrhage",
        "severity": "critical",
        "patterns": [
            r"\bbleed(?:s|ing|ed)?\b",
            r"\bhemorrhage\b",
            r"\bhaemorrhage\b",
            r"\bexanguish\w*",
            r"\bblood\s+(?:in|loss|flash|out)\b",
            r"\braktham\b",
            r"\bracktha\b",
            r"రక్తం",
            r"రక్తాలు",
            r"\bkhoon\b",
            r"\bखून\b",
            r"\bkhoon\s+lag\s+raha\b",
        ],
    },
    {
        "key": "chest_pain",
        "label": "Chest pain / chest tightness",
        "severity": "critical",
        "patterns": [
            r"\bchest\s+pain\b",
            r"\bpain\s+in\s+(?:the\s+)?chest\b",
            r"\bchest\s+tightness\b",
            r"\bpressure\s+in\s+chest\b",
            r"\bchati\s+noppi\b",
            r"\bchatti\s+noppi\b",
            r"గుండె నొప్పి",
            r"\bseene\s+mein\s+dard\b",
            r"\bseeni\s+mein\s+dard\b",
            r"\bछाती\s+में\s+दर्द\b",
        ],
    },
    {
        "key": "breathing_difficulty",
        "label": "Breathing difficulty / absent breathing",
        "severity": "critical",
        "patterns": [
            r"\bdifficulty\s+breathing\b",
            r"\bbreathing\s+difficulty\b",
            r"\bshortness\s+of\s+breath\b",
            r"\bcannot\s+breathe\b",
            r"\bcan'?t\s+breathe\b",
            r"\bunable\s+to\s+breathe\b",
            r"\bnot\s+breathing\b",
            r"\bbreathing\s+absent\b",
            r"\bdyspnea\b",
            r"\bair\s+hunger\b",
            r"\bupiri\s+(?:aadatledu|ledu|kaadu|kaadhu)\b",
            r"\bsaans\b",
            r"\bसांस\b",
            r"ఊపిరి లేదు",
            r"\bswasa\s+(?:nahi|ledu)\b",
        ],
    },
    {
        "key": "unconscious",
        "label": "Unconscious / unresponsive / fainting",
        "severity": "critical",
        "patterns": [
            r"\bunconscious\b",
            r"\bunresponsive\b",
            r"\bnot\s+responding\b",
            r"\bpassed\s+out\b",
            r"\bfainted\b",
            r"\bfainting\b",
            r"\blost\s+consciousness\b",
            r"\bout\s+of\s+consciousness\b",
            r"\bspruha\s+tapindi\b",
            r"\bsproha\s+tapindi\b",
            r"\bmootam\b",
            r"మూతగా",
            r"\bbehosh\b",
            r"\bबेहोश\b",
        ],
    },
    {
        "key": "head_injury",
        "label": "Head injury / head trauma",
        "severity": "high",
        "patterns": [
            r"\bhead\s+injury\b",
            r"\bhead\s+trauma\b",
            r"\bhit\s+(?:his\s+)?head\b",
            r"\bhead\s+strike\b",
            r"\bconcussion\b",
            r"\btala\s+head\b",
            r"తల ఘాతం",
            r"सिर की चोट",
            r"\bsar\s+chot\b",
        ],
    },
    {
        "key": "seizure",
        "label": "Seizure / convulsion",
        "severity": "critical",
        "patterns": [
            r"\bseizures?\b",
            r"\bconvulsions?\b",
            r"\bphasic\s+tone\b",
        ],
    },
    {
        "key": "fever",
        "label": "Fever / high temperature",
        "severity": "low",
        "patterns": [
            r"\bfever\b",
            r"\bhigh\s+temperature\b",
            r"\bhyperthermia\b",
            r"\bjwaram\b",
            r"జ్వరం",
            r"\bbukhar\b",
            r"\bबुखार\b",
        ],
    },
    {
        "key": "accident",
        "label": "Accident / high-risk mechanism",
        "severity": "critical",
        "patterns": [
            r"\baccident\b",
            r"\bcollision\b",
            r"\bcrash\b",
            r"\bmotor\s+vehicle\s+collision\b",
            r"\broad\s+accident\b",
            r"\btraffic\s+collision\b",
            r"\bsadak\s+hadsa\b",
            r"\bsadak\s+accident\b",
            r"हादसा",
            r"अपघात",
            r"అపఘాతం",
        ],
    },
    {
        "key": "head_injury",  # broad injury/head-injury term
        "label": "Head injury / trauma",
        "severity": "high",
        "patterns": [r"\binjury\b", r"\btrauma\b", r"चोट"],
    },
]


# ---------------------------------------------------------------------------
# Language detection
# ---------------------------------------------------------------------------
def detect_language(text: str) -> str:
    if re.search(r"[\u0C00-\u0D7F]", text):
        return "te"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"

    te_hits = 0
    hi_hits = 0
    te_pattern = re.compile(
        r"\b(?:raktham|raktha|chati\s+noppi|chatti\s+noppi|spruha\s+tapindi|"
        r"sproha\s+tapindi|upiri\s+(?:aadatledu|ledu|kaadu)|jwaram|mootam|"
        r"noppi|రక్తం)\b",
        re.IGNORECASE,
    )
    hi_pattern = re.compile(
        r"\b(?:khoon|seene\s+mein\s+dard|seeni\s+mein\s+dard|behosh|saans|"
        r"sadak\s+hadsa|bukhar|dard|chot)\b",
        re.IGNORECASE,
    )
    te_hits = len(te_pattern.findall(text))
    hi_hits = len(hi_pattern.findall(text))
    if te_hits > hi_hits:
        return "te"
    if hi_hits > te_hits:
        return "hi"
    return "en"


# ---------------------------------------------------------------------------
# Vitals extraction
# ---------------------------------------------------------------------------
def extract_vitals(text: str) -> Dict[str, Optional[float]]:
    """Extract BP, SpO2 and pulse from free text.  Missing values are None."""
    low = text.lower()

    systolic = diastolic = None
    bp_patterns = [
        r"\bBP\s*(?:of)?\s*(\d{2,3})\s*/\s*(\d{2,3})",
        r"\bblood\s+pressure\b[^0-9]{0,20}(\d{2,3})\s*/\s*(\d{2,3})",
        r"(?<![\d/])(\d{2,3})\s*/\s*(\d{2,3})(?![\d/])",
    ]
    for pattern in bp_patterns:
        match = re.search(pattern, low)
        if not match:
            continue
        s, d = int(match.group(1)), int(match.group(2))
        if 50 <= s <= 250 and 30 <= d <= 150 and s > d:
            systolic, diastolic = s, d
            break

    spo2 = None
    spo2_patterns = [
        r"\bspo2\s*(?:of)?\s*(\d{1,3})\s*%",
        r"\boxygen\s+saturation\s*(?:of)?\s*(\d{1,3})\s*%",
        r"(\d{1,3})\s*%\s*spo2",
    ]
    for pattern in spo2_patterns:
        match = re.search(pattern, low)
        if match:
            value = int(match.group(1))
            if 0 <= value <= 100:
                spo2 = value
                break

    heart_rate = None
    hr_patterns = [
        r"\b(?:pulse|hr|heart\s+rate|pr)\s*(?:of|rate)?\s*[:=]?\s*(\d{2,3})\b",
        r"\bpulse\s*(?:rate)?\s*[:=]?\s*(\d{2,3})\b",
    ]
    for pattern in hr_patterns:
        match = re.search(pattern, low)
        if match:
            value = int(match.group(1))
            if 20 <= value <= 300:
                heart_rate = value
                break

    return {
        "systolic_bp": systolic,
        "diastolic_bp": diastolic,
        "blood_pressure": f"{systolic}/{diastolic}" if systolic is not None and diastolic is not None else None,
        "spo2": spo2,
        "heart_rate": heart_rate,
    }


# ---------------------------------------------------------------------------
# Core extraction
# ---------------------------------------------------------------------------
def _combine_lexicon() -> List[Dict[str, object]]:
    """Merge duplicate keys (head_injury has a broad injury entry)."""
    merged: Dict[str, Dict[str, object]] = {}
    order: List[str] = []
    for entry in SYMPTOM_LEXICON:
        key = str(entry["key"])
        if key not in merged:
            merged[key] = dict(entry)
            merged[key]["patterns"] = list(entry["patterns"])  # type: ignore[arg-type]
            order.append(key)
        else:
            merged[key]["patterns"].extend(entry["patterns"])  # type: ignore[arg-type]
    return [merged[key] for key in order]


_LEXICON = _combine_lexicon()


def _absent_breathing(text: str) -> bool:
    patterns = [
        r"\b(?:no|not|without)\s+(?:any\s+)?(?:visible\s+)?(?:air\s+)?(?:movement\s+in\s+)?breath(?:ing)?(?!\s+difficulty)\b",
        r"\bnot\s+breathing\b",
        r"\bbreathing\s+absent\b",
        r"\bcannot\s+breathe\b",
        r"\bcan'?t\s+breathe\b",
        r"\bunable\s+to\s+breathe\b",
        r"\bsaans\s+(?:nahi|nhi|ketla)\b",
        r"\bupiri\s+(?:aadatledu|ledu|kaadu|kaadhu)\b",
        r"ఊపిరి లేదు",
    ]
    return any(re.search(pattern, text) for pattern in patterns)


def _breathing_assurance_near(text: str, start: int, end: int) -> bool:
    before = text[max(0, start - 40):start].lower()
    after = text[end:end + 40].lower()
    window = before + " " + after
    tokens = set(TOKEN_RE.findall(window))
    excluded = {"no", "not", "without", "difficulty", "difficulties"}
    return bool(tokens & (BREATHING_ASSURANCE - excluded))


def extract_symptoms(
    transcript: str,
    *,
    language: str = "auto",
) -> Dict[str, object]:
    """Extract canonical symptoms, negations and vitals from a transcript."""
    text = _normalise(transcript)
    effective_language = language if language in {"en", "te", "hi"} else detect_language(text)

    symptom_matches: Dict[str, List[Tuple[int, int, bool]]] = {entry["key"]: [] for entry in _LEXICON}  # type: ignore[index]
    for entry in _LEXICON:
        key = str(entry["key"])
        for pattern in entry["patterns"]:  # type: ignore[arg-type]
            for match in re.finditer(pattern, text, flags=re.IGNORECASE):
                negated = _is_negated(text, match.start(), match.end())
                symptom_matches[key].append((match.start(), match.end(), negated))

    # Absent breathing is a critical positive, not a negated symptom.
    absent_breathing = _absent_breathing(text)
    if absent_breathing:
        symptom_matches["breathing_difficulty"] = [
            (0, 1, False)
        ]
        # Remove any negated-only breathing matches; absent breathing wins.
        symptom_matches["breathing_difficulty"] = [(0, 1, False)]

    detected: List[str] = []
    negated: List[str] = []
    for entry in _LEXICON:
        key = str(entry["key"])
        matches = symptom_matches.get(key, [])
        if not matches:
            continue
        if any(not negated for _, _, negated in matches):
            detected.append(key)
        if all(negated for _, _, negated in matches):
            negated.append(key)

    # Breathing assurance: "saans theek" / "no breathing difficulty" is not
    # difficulty.  Remove it unless absent breathing was explicitly found.
    if not absent_breathing:
        for entry in _LEXICON:
            if entry["key"] != "breathing_difficulty":
                continue
            matches = symptom_matches.get("breathing_difficulty", [])
            if matches and all(_breathing_assurance_near(text, s, e) for s, e, _ in matches):
                if "breathing_difficulty" in detected:
                    detected.remove("breathing_difficulty")
                # Reassured breathing is not a negated symptom either; it was
                # simply not reported as difficulty.

    vitals = extract_vitals(text)

    # ----- Clinical decision support --------------------------------------
    reasons: List[str] = []
    als = False

    def mark(condition: bool, reason: str) -> None:
        nonlocal als
        if condition:
            als = True
            reasons.append(reason)

    mark("unconscious" in detected, "Unconscious / unresponsive patient")
    mark(absent_breathing, "Absent or ineffective breathing")
    mark("bleeding" in detected, "Active bleeding / hemorrhage")
    mark("chest_pain" in detected, "Chest pain / possible cardiac event")
    mark("breathing_difficulty" in detected and not absent_breathing, "Breathing difficulty")
    mark("seizure" in detected, "Seizure / convulsion")
    mark("accident" in detected, "High-risk accident / mechanism")

    systolic = vitals.get("systolic_bp")
    diastolic = vitals.get("diastolic_bp")
    spo2 = vitals.get("spo2")
    heart_rate = vitals.get("heart_rate")

    if isinstance(systolic, (int, float)) and systolic < 90:
        mark(True, f"Systolic BP {systolic:.0f} < 90")
    if isinstance(spo2, (int, float)) and spo2 < 90:
        mark(True, f"SpO2 {spo2:.0f}% < 90")
    if isinstance(heart_rate, (int, float)) and (heart_rate > 130 or heart_rate < 50):
        mark(True, f"Pulse {heart_rate:.0f} outside 50-130")

    # Modified shock index when both BP values are present.
    if isinstance(systolic, (int, float)) and isinstance(diastolic, (int, float)):
        map_value = (float(systolic) + 2.0 * float(diastolic)) / 3.0
        if map_value > 0 and isinstance(heart_rate, (int, float)):
            msi = float(heart_rate) / map_value
            if msi >= 1.3:
                mark(True, f"Modified Shock Index {msi:.2f} >= 1.3")

    # Scene urgency (0-4).
    critical_symptoms = {
        "unconscious",
        "breathing_difficulty",
        "bleeding",
        "seizure",
        "accident",
    }
    high_symptoms = {"chest_pain", "head_injury", "injury"}

    if absent_breathing or "unconscious" in detected:
        scene_urgency = 4
    elif "seizure" in detected or (
        "bleeding" in detected and re.search(r"severe|massive|arterial|gush|heavily", text)
    ):
        scene_urgency = 4
    elif "bleeding" in detected or "chest_pain" in detected or "breathing_difficulty" in detected:
        scene_urgency = 3
    elif "accident" in detected or "head_injury" in detected or "injury" in detected:
        scene_urgency = 3
    elif critical_symptoms & set(detected):
        scene_urgency = 3
    elif "fever" in detected or "pain" in detected:
        scene_urgency = 1
    else:
        scene_urgency = 0

    if isinstance(systolic, (int, float)) and systolic < 90:
        scene_urgency = max(scene_urgency, 4)
    if isinstance(spo2, (int, float)) and spo2 < 90:
        scene_urgency = max(scene_urgency, 4)
    if isinstance(heart_rate, (int, float)) and (heart_rate > 130 or heart_rate < 50):
        scene_urgency = max(scene_urgency, 4)

    # Stable, clearly negative presentation should not trigger ALS.
    if not detected and not any(v is not None for v in (systolic, diastolic, spo2, heart_rate)):
        als = False
        reasons = []

    confidence = 0.55
    if detected or any(v is not None for v in (systolic, diastolic, spo2, heart_rate)):
        confidence = 0.80
    if detected and any(v is not None for v in (systolic, diastolic, spo2, heart_rate)):
        confidence = 0.95

    return {
        "language": effective_language,
        "detected_symptoms": detected,
        "symptoms": detected,
        "negated_symptoms": negated,
        "vitals": vitals,
        "blood_pressure": vitals.get("blood_pressure"),
        "spo2": spo2,
        "heart_rate": heart_rate,
        "als_recommended": bool(als),
        "scene_urgency": int(scene_urgency),
        "safety_reasons": reasons,
        "absent_breathing": bool(absent_breathing),
        "raw_transcript": transcript,
        "confidence": round(confidence, 3),
    }


def voice_triage(transcript: str, language: str = "auto") -> Dict[str, object]:
    """Public helper: return the structured voice-triage result."""
    return extract_symptoms(transcript, language=language)


# Common aliases for callers/tools.
extract_voice_symptoms = extract_symptoms
analyze_voice = extract_symptoms
parse_transcript = extract_symptoms