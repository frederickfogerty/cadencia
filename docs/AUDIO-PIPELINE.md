# Audio Pipeline — Lesson Generation

How a word list becomes a playable lesson. All generation happens in `scripts/`
at authoring time; the app only plays back static assets.

> Status: **bake-off in progress**. Engine selection is empirical: candidate
> engines generate comparable clips via `scripts/tts-bakeoff/`, and the pick is
> made by ear. Settled decisions and the final engine are recorded as ADRs in
> [adr/](adr/).
>
> Settled so far: no TTS provider abstraction (YAGNI — a swap is a small
> rewrite if it ever happens). Under test: **single-generation** (whole lesson
> in one call, needs one engine good at both languages + exact pause support)
> vs **per-word stitch** (per-word clips + computed silences, allows
> best-of-breed engine per language and exact timing).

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

One Spanish voice and one English voice, fixed per generated corpus so a lesson
sounds coherent. Spanish voice choice (region) is an open decision — Cuban
salsa is the target domain.
