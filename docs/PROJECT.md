# Cadencia — Project Information

## What this is

Cadencia is a mobile-first, fully local single-page web application that teaches
Spanish vocabulary through **Pimsleur-style audio lessons**, with the end goal of
understanding Spanish songs — starting with **Cuban salsa**.

- **Fully local**: all state (progress, word lists, generated data) lives on the
  user's device (localStorage / IndexedDB). No backend, no accounts, no sync.
- **Mobile-first**: the primary device is a phone. Desktop works but is never
  optimised for.
- **Distributed as an iOS app**: the SPA is wrapped in a **Capacitor** shell
  (ADR 0003) for App Store distribution, giving on-device scheduled
  practice-reminder notifications. The same build also ships to the web as an
  installable PWA.
- **Pre-generated audio**: lessons are generated ahead of time by scripts using
  a TTS engine and shipped as static assets committed to the repo (see
  [adr/0004](adr/0004-audio-in-repo.md)).
- **Eyes-free by design**: during playback the screen shows only transport
  controls (play/pause, progress) — pure ear training, nothing to read. A
  learner who wants to read along can turn on "Show words".
  Entries are revealed at lesson end, which doubles as the grading surface:
  tap the chips you missed. Progress (per-entry `lastSeen`/`dueAt`/
  `missedCount`, lesson completion) lives in localStorage.

## Lesson format (the core loop)

Each lesson is a 3–5 minute audio track built from a vocabulary list in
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

- a curated list of **really common salsa phrases** (jaleos, Cuban slang,
  musical calls) — taught first, and
- the **most frequent words in Cuban salsa** lyrics, computed from a ~200-song
  corpus built from two curated Spotify playlists, blended with
- **high-frequency general Spanish** words,

so learners build vocabulary that transfers directly to understanding salsa.
Sourcing details: [VOCABULARY.md](VOCABULARY.md).

## Salsa fun facts

A card on the home screen shows bite-size salsa culture facts, a new one each
day with a button for more — especially the non-literal meanings behind phrases being learned (e.g. *"Dale Mambo"
doesn't mean "dance mambo" — it calls in the mambo/high-energy section of the
song*). Facts ship as data alongside the vocabulary, not hardcoded.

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
1. ~~Curate the salsa phrase list~~ ✅ (`data/phrases.json`) · build hybrid word list
2. Build the mobile-first SPA around the lessons (player, progress, fun-facts
   banner) — phased, see [PLAN.md](PLAN.md)
3. Wrap the SPA in a Capacitor shell (iOS) and add scheduled practice-reminder
   local notifications (ADR 0003).

**Future**
- **Song mode**: ~~pick favourite songs and get lessons from their words~~ ✅ for
  the songs in the two playlists. Later: read the learner's own songs from
  Spotify, then Apple Music.
