# Audio Pipeline — Lesson Generation

How a word list becomes a playable lesson. All generation happens in `scripts/`
at authoring time; the app only plays back static assets.

> Status: **engine settled** — edge-tts, per [adr/0002](adr/0002-tts-edge-voice-bank-stitch.md):
> per-word stitch architecture, `en-GB-RyanNeural` narrator, rotating
> 10-voice Spanish bank (CU/MX/CO/ES/PR × 2 genders). Selection was empirical
> via `scripts/tts-bakeoff/`. Pause/rate constants are tuned by ear on real
> lessons.

## Pipeline overview

```
data/words.json            versioned vocabulary (es, en, tags, frequency)
        │
        ▼
scripts/generate-lessons   picks words (random order), builds a lesson script
        │                  (JSON: ordered segments — instruction, word, pause, …)
        ▼
TTS engine (es + en)       synthesises each spoken segment; audio is cached
        │                  per text+voice so repeated words are never re-generated
        ▼
stitch step                concatenates segments with computed silences
        │                  into one audio file per lesson
        ▼
public/audio + manifest    lessons.json manifest consumed by the app
```

## Timing rules

- **Recall pause** (after the Spanish word): proportional to the spoken length
  of the Spanish word — long enough to recall, short enough to keep momentum.
- **Repeat pause** (after the English translation): fixed, sized for the
  learner to say the translation out loud once, unhurried.
- Lessons target **5–10 minutes** total, including the spoken instructions.

## Reproducibility

Generation must be deterministic from `data/` + `scripts/` alone: same inputs,
same lesson. The TTS cache exists to save cost/time, not to hold state — any
asset must be regenerable from source data.

## Voices

One fixed English narrator (`en-GB-RyanNeural`) and a rotating Spanish voice
bank (see [adr/0002](adr/0002-tts-edge-voice-bank-stitch.md)): each Spanish
word occurrence draws a random bank voice, so a lesson sounds like the real
world — many speakers, Caribbean-weighted. Spanish is synthesized at −10%
rate; the narrator at native rate. Clips are cached per (text, voice, rate)
and reused across lessons.
