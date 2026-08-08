# Cadencia — Project Information

## What this is

Cadencia is a mobile-first, fully local single-page web application that teaches
Spanish vocabulary through **Pimsleur-style audio lessons**, with the end goal of
understanding Spanish songs — starting with **Cuban salsa**.

- **Fully local**: all state (progress, word lists, generated data) lives on the
  user's device (localStorage / IndexedDB). No backend, no accounts, no sync.
- **Mobile-first**: the primary device is a phone. Desktop works but is never
  optimised for.
- **Pre-generated audio**: lessons are generated ahead of time by scripts using a
  text-to-speech engine that supports both Spanish and English, and shipped as
  static assets (also stored online, e.g. deployed with the app).

## Lesson format (the core loop)

Each lesson is a 5–10 minute audio track built from a vocabulary list in
**random order**. The learner's goal: hear a Spanish word and recall the English
meaning.

Per word, the audio sequence is:

1. **Spanish word** (es voice)
2. **Recall pause** — silence proportional to the length of the Spanish word
   (the learner thinks of the English translation)
3. **English translation** (en voice) — confirmation
4. **Repeat pause** — a second silence so the learner says the English
   translation out loud

Each lesson opens with **spoken instructions** (English):

> You will hear a Spanish word. Think of the English translation. You will then
> hear the correct translation. Finally, say the English translation out loud.

## Vocabulary

The initial word list combines:

- the **most frequent words in Cuban salsa** lyrics, and
- **high-frequency general Spanish** words,

so learners build vocabulary that transfers directly to understanding salsa.

Word lists live as versioned data (JSON) in the repo — never hardcoded in app
code. See [AUDIO-PIPELINE.md](AUDIO-PIPELINE.md) for how lists become audio.

## Prior art

[immersive-learner](https://github.com/frederickfogerty/immersive-learner) — a
similar app by the same author (Dutch, 57 predefined static lessons, plain
HTML/JS, progress in localStorage). Cadencia differs: lessons are **generated
programmatically** from data + TTS rather than predefined, and the app is a
built SPA with a real design system.

## Roadmap

**Now**
1. Decide TTS engine and generate lessons from an initial word list.
2. Build the mobile-first SPA around the lessons (player, progress).

**Future**
- **Song mode**: enter a song (e.g. from Spotify), pull its lyrics, inject the
  song's words into the word list in frequency order, and let the user generate
  a custom lesson set for that song.
