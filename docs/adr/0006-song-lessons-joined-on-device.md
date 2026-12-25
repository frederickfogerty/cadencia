# Song lessons are joined from clips on the device

A song lesson depends on the learner's favourite songs and progress, so the
possible lessons cannot be pre-generated, and there is no server to generate
them. Every word is recorded once (~25 MB of clips in the repo, on top of
[0004](0004-audio-in-repo.md)) and the app joins the ones it needs.

They are joined into one MP3 rather than played as a queue, because one file
keeps playing on a locked phone and works with the existing player. This is
only safe because every clip is encoded the same way: constant 64 kbps, 24 kHz
mono, no header frame, no bit reservoir. `scripts/pipeline/clips.py` and
`src/lib/song-audio.ts` have to change together.
