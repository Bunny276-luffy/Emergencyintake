from src.voice_nlp import extract_symptoms, detect_language

cases = [
    "The patient has chest pain and no bleeding.",
    "BP 80/50, SpO2 86%, pulse 130",
    "no bleeding",
    "raktham ledu",
    "khoon nahi",
    "chati noppi, raktham, spruha tapindi, upiri aadatledu, accident",
    "seene mein dard, khoon, behosh, saans, sadak hadsa",
    "గుండె నొప్పి, రక్తం, మూతగా, ఊపిరి లేదు, అపఘాతం",
    "छाती में दर्द, खून, बेहोश, सांस, सड़क हादसा",
    "saans theek, no chest pain, BP 120/80, SpO2 98%, pulse 80",
    "no breathing difficulty",
    "The patient is not breathing",
    "severe bleeding, unconscious",
]
for c in cases:
    r = extract_symptoms(c)
    print("\nTEXT:", c)
    print("lang:", r["language"], "symptoms:", r["detected_symptoms"], "negated:", r["negated_symptoms"])
    print("vitals:", r["vitals"], "ALS:", r["als_recommended"], "urgency:", r["scene_urgency"], "reasons:", r["safety_reasons"])

print("\nLANG", detect_language("chati noppi raktham"), detect_language("seene mein dard khoon"), detect_language("chest pain and bleeding"))