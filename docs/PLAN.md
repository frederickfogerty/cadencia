# Implementation Plan

Phased build. Each phase ends in a working, committed state. Worker routing
per [AGENTS.md](../AGENTS.md): frontend → `k3-worker`, everything else →
`deepseek-worker`.

## P0 — Scaffold & playback spike · `k3-worker`

Vite + React + TS + Tailwind v4 + shadcn (`init --preset b6Rf8SAmTC`),
`globals.css` tokens derived from DESIGN.md, wouter (hash) route skeleton,
zustand + persist store shell, PWA manifest.

**Hard gate before any player work:** prove 10-minute continuous
locked-screen playback on a physical iPhone — Safari tab AND installed PWA —
with a plain `<audio>` element + MediaSession API.

## P1 — Corpus & lesson pipeline · `deepseek-worker`

lyricsgenius fetch over `data/corpus/playlists/` (~200 songs;
`GENIUS_ACCESS_TOKEN` in `.env`) → `data/frequencies-salsa.json` (derived data
only — lyrics stay gitignored) → hybrid `data/words.json` v1 (500 entries).
`scripts/generate-lessons`: one linear course — 3 phrase lessons (12 entries)
then ~33 word lessons (20 entries, 5 review slots missed-first + interval-due),
edge-tts synthesis (Ryan narrator, rotating Spanish bank, AU/NZ wildcards,
−10% ES rate), stitch with formula pauses, fresh shuffle, 64 kbps mono mp3 +
manifest. Runs in parallel with P0 — no app code dependency.

## P2 — Player & progress · `k3-worker`

Single-course lesson list, eyes-free player (transport controls only),
end-of-lesson entry reveal + missed-chip grading, progress store wiring,
fun-facts banner (from phrase/word facts).

## P3 — Offline & polish · `k3-worker`

Service worker cache-on-first-play (~3MB/lesson), iOS Safari polish pass,
settings screen.

## P4 — Capacitor shell & reminders · `deepseek-worker`

Wrap the SPA for iOS ([adr/0003](adr/0003-capacitor-shell-local-notifications.md)),
scheduled practice-reminder local notifications, store prep.

## Open prerequisites

- `GENIUS_ACCESS_TOKEN` in `.env` before P1's lyrics fetch.
- Physical iPhone available for P0's spike gate.
