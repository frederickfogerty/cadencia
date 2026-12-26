"""Which taught words does each song use? (pure, testable)

Input: the hand-glossed word list (data/song-words.json) and the fetched
lyrics (gitignored). Output: per song, the ids of the taught words it uses,
the most repeated first. Nothing else about the lyrics leaves this module
(docs/VOCABULARY.md copyright rule).
"""

from __future__ import annotations

import re
from collections import Counter

from . import config, corpus, lrclib
from .tokenizer import tokenize


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-",
                  corpus.fold_accents(text).casefold()).strip("-")


def word_id(word: dict) -> str:
    return word.get("id") or f"song-word-{slug(word['es'])}"


def index_forms(words: list[dict]) -> dict[str, str]:
    """Every sung form -> word id. The taught form counts as a form itself."""
    index: dict[str, str] = {}
    ids: set[str] = set()
    for word in words:
        wid = word_id(word)
        if wid in ids:
            raise ValueError(f"duplicate word id {wid}: give one an explicit id")
        ids.add(wid)
        for form in {word["es"].casefold(), *word.get("forms", [])}:
            if index.setdefault(form, wid) != wid:
                raise ValueError(f"{form!r} belongs to {index[form]} and {wid}")
    return index


def words_in_song(lyrics: str, index: dict[str, str]) -> list[str]:
    counts = Counter(index[token]
                     for token in tokenize(corpus.clean_lyrics(lyrics))
                     if token in index)
    return sorted(counts, key=lambda wid: (-counts[wid], wid))


def display_title(title: str) -> str:
    title = re.sub(r"\s+feat\..*$", "", lrclib.base_title(title), flags=re.I)
    parts = title.split(" / ")
    # A long medley goes by its first song: the title is spoken in the lesson.
    return (parts[0] if len(parts) > 2 else title).lstrip("#").strip()


def display_artist(artist: str, aliases: dict[str, str]) -> str:
    """The act to file a song under: the first credited one, by one spelling."""
    first = lrclib.credited_artists(artist)[0]
    return aliases.get(first, first)


def build_songs(docs: list[dict], words: list[dict], aliases: dict[str, str],
                spotify_ids: dict[tuple[str, str], str]) -> list[dict]:
    index = index_forms(words)
    songs: dict[str, dict] = {}
    for doc in docs:
        title = display_title(doc["title"])
        artist = display_artist(doc["artist"], aliases)
        found = words_in_song(doc["lyrics"], index)
        if len(found) < config.MIN_WORDS_PER_SONG:
            continue
        # The same song can be in both playlists under two spellings.
        song = {"title": title, "artist": artist, "words": found}
        spotify_id = spotify_ids.get((doc["title"], doc["artist"]))
        if spotify_id:
            song["spotifyId"] = spotify_id
        songs.setdefault(slug(f"{artist} {title}"), song)
    return [{"id": sid, **song} for sid, song in sorted(songs.items())]
