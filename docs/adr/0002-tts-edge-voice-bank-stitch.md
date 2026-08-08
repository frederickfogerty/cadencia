# TTS: edge-tts, Ryan narrator, rotating Spanish voice bank, per-word stitch

Engine selection was empirical — a bake-off (`scripts/tts-bakeoff/`) compared
edge-tts, OpenAI TTS, Google Cloud TTS, and ElevenLabs on identical lesson
clips. Decisions:

- **Engine: edge-tts** (Azure neural voices). Free, no API key, and the only
  engine with Cuban voices — 45 Spanish voices across 22 locales, 47 English
  across 14.
- **English narrator: `en-GB-RyanNeural`**, fixed across the whole corpus.
- **Spanish: a rotating voice bank** of 10 voices — Cuba (`es-CU-BelkysNeural`,
  `es-CU-ManuelNeural`), Mexico (`es-MX-DaliaNeural`, `es-MX-JorgeNeural`),
  Colombia (`es-CO-SalomeNeural`, `es-CO-GonzaloNeural`), Spain
  (`es-ES-ElviraNeural`, `es-ES-AlvaroNeural`), Puerto Rico
  (`es-PR-KarinaNeural`, `es-PR-VictorNeural`). Each Spanish word occurrence in
  a lesson draws a random bank voice — speaker variability trains accent-
  robust recognition, which is the point (salsa singers don't sound like one
  voice). `es-ES-XimenaNeural` is the alternate Spain female if Elvira
  disappoints.
- **Architecture: per-word stitch.** Spanish at −10% rate, English at native.
  Per-word clips are cached by (text, voice, rate) and concatenated with
  formula-computed silences, encoded once to 64 kbps mono mp3.

**Rejected:** single-generation whole lessons. edge-tts can't switch voices
mid-request; punctuation pauses measured ~3× shorter than the recall formula
and are untunable (13.5s vs 36s on identical content); ElevenLabs v3 lacks
break tags; only Google SSML supported exact single-call pauses. Also rejected:
a TTS provider abstraction (YAGNI — a swap is a small, deliberate rewrite).

**Consequences:** ElevenLabs community-library voices require a paid plan (API
access blocked on free tier) — noted if edge-tts ever falls over. Regeneration
cost is zero, so voice-bank changes are cheap: edit the bank, regenerate.

**Wildcard voices (easter egg):** occasionally — ~1 in 20 narrator segments —
an English translation or instruction is spoken by a wildcard voice instead of
Ryan: `en-AU-WilliamMultilingualNeural`, `en-AU-NatashaNeural`,
`en-NZ-MitchellNeural`, or `en-NZ-MollyNeural`. Purely for delight. Spanish
words always come from the native bank — the joke never costs phonetic
accuracy. The wildcard probability is a config constant.
