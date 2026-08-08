# App stack: Vite SPA with React, wouter, zustand

Cadencia is a fully local, mobile-first SPA with no backend. We chose **Vite +
React + TypeScript + Tailwind v4 + shadcn/ui** (preset `b6Rf8SAmTC`), with
**wouter** (hash routing) and **zustand** (persist middleware to localStorage),
deployed to **Vercel**.

**Considered options:** Plain HTML/JS (the immersive-learner precedent —
rejected: song mode makes this a real app within two phases, and shadcn was
mandated); Next.js (rejected: RSC and a server model buy nothing for a
local-only app); react-router (rejected: too heavy for ~4 routes).

**Consequences:** Hash routing means no host rewrite rules and deep-linkable
lessons. A hard gate precedes any player UI work: prove 10-minute continuous
locked-screen playback on a physical iPhone (Safari tab *and* installed PWA)
using a plain `<audio>` element + MediaSession API. Target platform is iOS
16.4+ Safari; Android is untested but never deliberately broken.
