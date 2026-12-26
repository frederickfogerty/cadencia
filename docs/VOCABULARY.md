# Vocabulary — sources, schema, and build order

How Cadencia's word/phrase lists are sourced and built. Data lives in `data/`;
lesson generation consumes it per [AUDIO-PIPELINE.md](AUDIO-PIPELINE.md).

## Build order

1. **Salsa phrases first** (`data/phrases.json`) — a curated list of really
   common salsa/timba phrases: jaleos (dance-floor shouts), Cuban slang, and
   musical calls. These are the words that make songs feel alive, and most have
   non-literal meanings (see fun facts below). Sources:
   - [casacubana — list of jaleos](https://www.casacubana.com.au/list-of-jaleos/)
     (10 jaleos captured: ¡Aguaaa!, ¡Esooo!, ¡Ay nema!, ¡Dale!, ¡Asere!,
     ¡Ricooo!, ¡Sabroso!, ¡Se fue!, ¡Que viva!, ¡Candelaaa!)
   - [vda.dance — Cuban slang in salsa songs](https://vda.dance/culture/cuban-slang-in-salsa-songs/)
     (unreachable at capture time — retry)
   - Fred's own list: Dale Mambo, bulla/buya, mano por arriba, …
   - Brainstormed with the agent, Fred curates.
2. **Hybrid word list** (`data/words.json`) — published Spanish frequency list
   as the backbone, re-ranked by salsa-corpus frequency so song words outrank
   news words. Lemmas as main entries; top inflected song forms as their own
   entries marked `form_of`; ~10% phrase entries (`pos: "phrase"`). V1 target:
   500 entries ≈ 33 lessons at 15 new/lesson.

## Salsa corpus

Track lists are versioned in `data/corpus/playlists/` (two Spotify playlists
and songs asked for one by one, ~390 tracks, Cuban timba-heavy). Lyrics are fetched at build time from
[LRCLIB](https://lrclib.net), which needs no token.
[lyricsgenius](https://github.com/johnwmillr/LyricsGenius) is the alternative
(`--source genius`, needs a free Genius API token in `.env` as
`GENIUS_ACCESS_TOKEN`). `data/corpus/coverage-report.md` lists which tracks have
lyrics; a song without them cannot be offered in the app.

**Copyright rule:** raw lyrics never enter the repo — `data/corpus/lyrics/` is
gitignored. Only the derived frequency table (`data/frequencies-salsa.json`,
word → count) is committed.

## Songs in the app

- `data/song-words.json` is written by hand: the words worth teaching, their
  English, and the sung forms that count as the same word (`pa` is *para*).
- `data/songs.json` is generated: for each song the ids of the words it uses,
  the most repeated first, and its Spotify track id. Never lyrics.

`data/corpus/lyric-sources.json` names the LRCLIB record for songs that the
search misses, including a few where only another act's version has lyrics.

To add songs, add the playlist to `data/corpus/playlists/`, then run:

```
python3 scripts/build-corpus/fetch-lyrics.py
python3 scripts/build-corpus/fetch-spotify-ids.py
python3 scripts/build-songs.py      # prints common words not covered yet
python3 scripts/generate-clips.py   # records what is new, updates the app
```

## Fun facts (in-app)

Phrases with non-literal meanings carry a `fact` field (e.g. *"Dale Mambo"
doesn't mean "dance mambo" — it calls in the mambo (high-energy) section of the
song*). The app shows these in a fun-facts card on the home screen — see
[PROJECT.md](PROJECT.md). Facts ship in the phrase/word data, not in code.
