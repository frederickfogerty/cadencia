#!/usr/bin/env python3
"""Build data/songs.json: the taught words that each corpus song uses.

Usage:
    python3 scripts/build-corpus/fetch-lyrics.py   # once; lyrics stay local
    python3 scripts/build-corpus/fetch-spotify-ids.py   # after a new playlist
    python3 scripts/build-songs.py
    python3 scripts/generate-clips.py              # recordings + app catalog

data/song-words.json is written by hand: the words worth teaching, their
English, and the other forms that count as the same word. Prints the most
common words it does not cover yet, as candidates for the next edit.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import config, corpus, frequencies, songs  # noqa: E402


def main() -> int:
    doc = json.loads(config.SONG_WORDS_PATH.read_text(encoding="utf-8"))
    words = doc["words"]
    lyric_docs = frequencies.load_lyric_docs(config.LYRICS_DIR)
    if not lyric_docs:
        print(f"error: no lyrics under {config.LYRICS_DIR}; run "
              f"scripts/build-corpus/fetch-lyrics.py first", file=sys.stderr)
        return 2

    playlists = corpus.load_playlists(
        config.PLAYLISTS_GLOB.parent.glob("*.json"))
    spotify_ids = {(row[0], row[1]): row[2]
                   for playlist in playlists for row in playlist["tracks"]
                   if len(row) > 2}
    built = songs.build_songs(lyric_docs, words, doc["artists"], spotify_ids)
    config.SONGS_PATH.write_text(
        json.dumps({"version": 1, "songs": built}, ensure_ascii=False,
                   indent=1) + "\n", encoding="utf-8")

    used = {wid for song in built for wid in song["words"]}
    unused = [w["es"] for w in words if songs.word_id(w) not in used]
    print(f"{len(built)} songs from {len(lyric_docs)} lyrics; "
          f"{len(used)} of {len(words)} words used")
    if unused:
        print(f"in no song: {', '.join(unused)}")

    known = set(songs.index_forms(words)) | set(doc["ignored"])
    counts = frequencies.count_frequencies(d["lyrics"] for d in lyric_docs)
    missing = [f"{w} {n}" for w, n in counts.most_common() if w not in known]
    print(f"most common uncovered words: {', '.join(missing[:60])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
