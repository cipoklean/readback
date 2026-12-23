"""Transcribe the released and raw clips with Whisper, a different company's model.

pip install faster-whisper
python scripts/second_listener.py && npx tsx scripts/report.ts
"""

import json
import pathlib
import sys

from faster_whisper import WhisperModel

MODEL = sys.argv[1] if len(sys.argv) > 1 else "small.en"
root = pathlib.Path(__file__).resolve().parent.parent
refills = json.loads((root / "results/live.json").read_text())["refills"]
clips = [clip["file"] for r in refills if r["run"] == 1 for clip in (r["raw"], r["attempts"][-1])]

model = WhisperModel(MODEL, device="cpu", compute_type="int8")
transcripts = {}
for n, clip in enumerate(clips, 1):
    segments, _ = model.transcribe(str(root / clip), language="en", beam_size=5)
    transcripts[clip] = " ".join(s.text.strip() for s in segments)
    print(f"{n}/{len(clips)} {transcripts[clip][:80]}", flush=True)

out = {"model": f"OpenAI Whisper {MODEL}", "transcripts": transcripts}
(root / "results/second-listener.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
