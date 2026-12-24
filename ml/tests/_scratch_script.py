import re
from src.voice_nlp import SYMPTOM_LEXICON, _normalise

cases = {
    "te_chest": "గుండె నొప్పి",
    "te_bleed": "రక్తం",
    "te_unconscious": "మూతగా",
    "te_breath": "ఊపిరి లేదు",
    "te_accident": "అపఘాతం",
    "hi_chest": "छाती में दर्द",
    "hi_bleed": "खून",
    "hi_unconscious": "बेहोश",
    "hi_breath": "सांस",
    "hi_accident": "सड़क हादसा",
}
for name, text in cases.items():
    print("\n", name, repr(text))
    for entry in SYMPTOM_LEXICON:
        for pat in entry["patterns"]:
            if re.search(pat, text, flags=re.IGNORECASE):
                print("  MATCH", entry["key"], pat)