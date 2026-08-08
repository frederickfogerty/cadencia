# TTS Bake-off

Empirical engine selection for Cadencia lessons. Listen, compare, pick.

```bash
pip install edge-tts                      # only dep for the keyless engine
python3 bakeoff.py edge                   # runs now, no keys
python3 bakeoff.py openai                 # needs OPENAI_API_KEY
python3 bakeoff.py google                 # needs GOOGLE_APPLICATION_CREDENTIALS (+ pip install google-cloud-texttospeech)
python3 bakeoff.py elevenlabs            # needs ELEVENLABS_API_KEY (+ EL_VOICE_ES / EL_VOICE_EN, script lists candidates)
```

## What gets generated (per engine, under `output/<engine>/`)

- `words/` — each test word (corazón, bailar, sabor) per candidate voice, plus
  the instruction snippet. For raw voice-quality comparison.
- `lesson-stitched-*.mp3` — per-word clips + formula-computed silences
  (`recall = 1.2s + 0.35s × syllables`, `repeat = 2.5s`), concatenated.
  This is the **per-word stitch** architecture.
- `lesson-single-*.mp3` — the whole lesson in one synthesis call, where the
  engine supports it. This is the **single-generation** architecture.

All output is normalized to 24 kHz mono 64 kbps mp3.

## Capability matrix (from research, 2026-08)

| Engine | ES voices (LatAm) | Multi-voice in ONE call | Exact pause control | Key needed | Cost (~50K-char corpus) |
|---|---|---|---|---|---|
| edge-tts | es-MX Dalia/Jorge, es-US Alonso/Paloma | No (single voice/request; Multilingual voices cover both languages with ONE voice) | No SSML breaks — punctuation only | None | $0 |
| OpenAI TTS | Multilingual voices (no region control) | No | No SSML — punctuation only | `OPENAI_API_KEY` | ~$0.75 |
| Google Cloud TTS | es-US Neural2/WaveNet family | Yes — SSML `<voice>` switching | Yes — SSML `<break time>` exact | GCP service account | $0 (1M chars/mo free tier) |
| ElevenLabs | Multilingual v2/v3 voices | Yes — Text-to-Dialogue API | **v3 does NOT support break tags** — punctuation only | `ELEVENLABS_API_KEY` | credit-based |

Also supports EN+ES but not baked off (documented for completeness): Amazon
Polly (es-MX Mia/Andrés, $16/1M chars neural), Cartesia, Play.ht, MiniMax,
SpeechGen. Additions welcome if the four above disappoint.

## Measured so far (edge-tts run)

- Stitched mini-lesson (instruction + 3 words, formula pauses): **~36 s**
- Single-call multilingual (ellipsis pauses): **~13.5 s** for identical content
  → punctuation pauses are ~3× shorter than the formula and not tunable.

## How to judge

1. Play `lesson-stitched-es-MX-DaliaNeural.mp3` vs `-es-US-PalomaNeural.mp3` —
   this also settles the **region question (es-MX vs es-US)** by ear.
2. Compare stitched vs single-generation feel: is the stitch jarring, or does
   each word standing alone sound natural?
3. Once keys are set, re-run and compare across engines on the same artifacts.
