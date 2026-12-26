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

## Lesson composition

One linear course mixing both series: phrase lessons (12 entries, ~3 min)
then word lessons (20 entries: 5 review + 15 new, ~5 min). Each lesson has
5 review slots drawing from everything previously taught: **missed-first**
(entries flagged at last lesson-end come back sooner), then **interval-due**
(light SRS ladder — ~1/3/7/14 days since last seen).

## Song lessons

A song lesson teaches 12 words of one favourite song, chosen on the device from
the learner's own progress, so it cannot be generated in advance.
`scripts/generate-clips.py` records every word, song title and spoken line once
(`public/audio/clips/`, listed in `public/audio/songs.json`), and the app joins
the clips it needs into one MP3 (`src/lib/song-audio.ts`,
[adr/0006](adr/0006-song-lessons-joined-on-device.md)). The timing rules below
apply to both kinds. The lesson ends by sending the learner to the song.

In a manifest `introSeconds` is where the first word starts, which is where
"Skip introduction" goes. Each entry has `startSeconds` and `meaningSeconds`,
where its Spanish and its English start; the player uses them to show the word
and to go back to its beginning. Song lessons compute the same times on the
device (`src/lib/song-lesson.ts`).

## Timing rules

- **Recall pause** (after the Spanish word): proportional to the spoken length
  of the Spanish word, about 4–5 s as heard — long enough to recall, short
  enough to keep momentum.
- **Repeat pause** (after the English translation): fixed, sized for the
  learner to say the translation out loud once, unhurried.
- Lessons run about **3–5 minutes** total, including the spoken instructions.

After regenerating audio, bump `CADENCIA_CACHE_VERSION` in `public/sw.js` so
saved copies are replaced, and if the timing changed add a step to the resume
store's migration (`src/stores/resume-store.ts`) so saved positions still land
on the same phrase.

## Reproducibility

Which entries a lesson contains is deterministic from `data/` + `scripts/`.
Within-lesson order is a **fresh shuffle** per generation — lessons are
generated once and shipped as static assets, so regeneration cost is zero and
novelty is free. The TTS cache exists to save time, not to hold state.

## Voices

One fixed English narrator (`en-GB-RyanNeural`) and a rotating Spanish voice
bank (see [adr/0002](adr/0002-tts-edge-voice-bank-stitch.md)): each Spanish
word occurrence draws a random bank voice, so a lesson sounds like the real
world — many speakers, Caribbean-weighted. Spanish is synthesized at −10%
rate; the narrator at native rate. Clips are cached per (text, voice, rate)
and reused across lessons.
