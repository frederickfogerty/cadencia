# Implementation Plan

Phased build. Each phase ends in a working, committed state. Worker routing
per [AGENTS.md](../AGENTS.md): frontend → `k3-worker`, everything else →
`deepseek-worker`.

## P0 — Scaffold & playback spike · `k3-worker` + `deepseek-worker`

`k3-worker`: Vite + React + TS + Tailwind v4 + shadcn
(`init --preset b6Rf8SAmTC`), `globals.css` tokens derived from DESIGN.md,
wouter (hash) route skeleton, zustand + persist store shell, PWA manifest.

`deepseek-worker`: bootstrap the minimal Capacitor iOS shell and configure its
background-audio entitlement. Reminder integration and store preparation stay
in P4.

**Hard gate before any player work:** prove 10-minute continuous locked-screen
playback in the Capacitor shell on a physical iPhone, using a plain `<audio>`
element. Also verify Safari-tab and installed-PWA playback as non-gating web
compatibility checks.

## P1 — Corpus & lesson pipeline · `deepseek-worker`

lyricsgenius fetch over `data/corpus/playlists/` (~200 songs;
`GENIUS_ACCESS_TOKEN` in `.env`) → `data/frequencies-salsa.json` (derived data
only — lyrics stay gitignored) → hybrid `data/words.json` v1 (500 entries).
The fetch emits a coverage report of matched, failed, ambiguous, and duplicate
tracks. Generation of `data/words.json` is blocked until that report is reviewed
and its corpus coverage is explicitly approved.

`scripts/generate-lessons`: one linear course — 3 phrase lessons (12 entries)
then ~33 word lessons (20 entries, 5 review slots selected by a deterministic
build-time review schedule). In v1, lesson-end grading updates on-device
progress and indicators but does not change the membership of pre-generated
lesson audio. Synthesis uses edge-tts (Ryan narrator, rotating Spanish bank,
AU/NZ wildcards, −10% ES rate), stitches formula pauses and a fresh shuffle,
and emits 64 kbps mono mp3 files plus a manifest.

After the three phrase lessons, pilot the complete playback and grading loop
with target learners against a real Cuban-salsa comprehension task. Record the
before-and-after result and require observed improvement before generating the
remaining word lessons or starting App Store preparation.

P1 runs in parallel with P0 and has no app-code dependency.

## P2 — Player & progress · `k3-worker`

Single-course lesson list with current, available, completed, and resumable
lesson states. The learner opens or resumes a lesson, uses an eyes-free player
with transport controls only, completes playback, reviews the revealed entries,
selects and corrects missed chips, explicitly submits grading, sees progress
confirmation, and returns to the lesson list.

The player implements explicit loading, ready, playing, paused, interrupted,
error, retry, and completed states. Completion transitions to entry reveal and
grading; progress is committed only on explicit grading submission. Progress
store wiring also supplies the lesson statuses and fun-facts banner data.

Accessibility acceptance covers semantic control names, visible focus,
keyboard operation, the design-system minimum touch-target token, non-color
status indicators, screen-reader announcements for playback and grading state,
text scaling, and reduced-motion behavior.

## P3 — Offline & polish · `k3-worker`

Service worker cache-on-first-play (~3MB/lesson). First playback continues from
the network while the worker stores a complete response. A lesson becomes
offline-ready only after a successful cache write; interrupted entries are
discarded, and cache failure falls back to uncached network playback with a
retry affordance.

iOS Safari polish and responsive checks cover narrow and large phones, desktop,
orientation changes, and browser text zoom. The settings screen provides
persisted controls to remove downloaded lessons and reset learning progress,
with confirmation for destructive actions. Reminder settings appear only when
the P4 native capability is available.

## P4 — Capacitor reminders & distribution · `deepseek-worker`

Complete the iOS integration started in P0 per
[ADR 0003](adr/0003-capacitor-shell-local-notifications.md). Add a persisted
reminder time and enable/disable control. Request notification permission only
when the learner enables reminders; handle denial and later system-level
disablement with an iOS Settings recovery action, and confirm successful
scheduling or cancellation.

Harden the shell with a restrictive Content Security Policy, bundled-app-only
navigation plus explicitly approved HTTPS links, and only the Capacitor plugins
required for playback and local notifications. Finish signing, App Store
assets, and store preparation.

## Open prerequisites

- `GENIUS_ACCESS_TOKEN` in `.env` before P1's lyrics fetch.
- Physical iPhone available for P0's spike gate.
