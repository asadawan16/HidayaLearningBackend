# Writes .cache/imlaey.json: every āyah in the plain (imlāʾī) spelling, with full marks —
# how the recogniser writes a perfect recitation of it. checkRecitation.js reads it.
#
# Needs quran-transcript (MIT; its Qur'an text is Tanzil's, which asks to be copied only
# verbatim and with attribution — which is why the output is generated, not committed).
# The UnityHifzTracker Recite venv has it:
#
#   "E:/CALCITE PROJECTS/UnityHifzTracker/Unity-Hifz-Tracker-Recite/.venv/Scripts/python.exe" \
#       src/scripts/recitation/imlaey.py
import json
import os

import quran_transcript
from quran_transcript import Aya

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', '..', '.cache', 'imlaey.json')
# The copy of the text that carries the Uthmani → imlāʾī word map.
SOURCE = os.path.join(os.path.dirname(quran_transcript.__file__), 'quran-script', 'quran-uthmani-imlaey-map.json')

out = {}
a = Aya(1, 1, quran_path=SOURCE)
while True:
    g = a.get()
    out[f'{g.sura_idx}:{g.aya_idx}'] = [w for m in g.rasm_map for w in m['@imlaey'].split(' ') if w]
    if g.sura_idx == 114 and g.aya_idx == 6:
        break
    a = a.step(1)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False)
print(f'{len(out)} ayat -> {os.path.normpath(OUT)}')
