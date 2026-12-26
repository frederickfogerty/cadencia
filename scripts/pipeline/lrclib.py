"""LRCLIB lyrics client: free, open, and needs no token (https://lrclib.net).

Offers the same ``search_song(title, artist)`` as lyricsgenius, so
corpus.fetch_corpus works with either. LRCLIB's search is loose, so a hit
counts only when its title matches and same_artist() accepts it.
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from . import corpus

API_URL = "https://lrclib.net/api"
USER_AGENT = "salsa-vocabulary-builder/1.0"
TIMEOUT_S = 30


@dataclass
class LrclibSong:
    id: int
    title: str
    artist: str
    lyrics: str

    @property
    def url(self) -> str:
        return f"{API_URL}/get/{self.id}"


def http_get(path: str):
    request = urllib.request.Request(f"{API_URL}/{path}",
                                     headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
        return json.load(response)


def http_search(params: dict[str, str]) -> list[dict]:
    return http_get(f"search?{urllib.parse.urlencode(params)}")


def http_record(record_id: int) -> dict:
    return http_get(f"get/{record_id}")


def load_known_records(path: Path) -> dict[tuple[str, str], int]:
    """(title, artist) -> LRCLIB id, chosen by hand (lyric-sources.json)."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    return {(title, artist): record_id
            for title, artist, record_id
            in doc["sameRecording"] + doc["otherVersions"]}


#: Words that many band names share, so sharing one of them proves nothing.
GENERIC_ARTIST_WORDS = {
    "y", "su", "sus", "los", "las", "la", "el", "de", "del", "and", "the",
    "salsa", "son", "orquesta", "banda", "grupo", "feat", "cuba", "habana",
    "havana", "cuban", "cubana", "all", "stars", "dj", "team", "van",
}


def base_title(title: str) -> str:
    """Title without "- Remasterizado", "(feat. X)" or "[Live]"."""
    previous = None
    while title != previous:  # from the inside out, brackets can be nested
        previous = title
        title = re.sub(r"\s*[(\[][^()\[\]]*[)\]]", "", title)
    return re.sub(r"\s+-(\s+.*)?$", "", title).strip() or title


def title_key(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ",
                  corpus.fold_accents(base_title(title)).casefold()).strip()


def credited_artists(artist: str) -> list[str]:
    return [a.strip() for a in re.split(r",|&| and ", artist) if a.strip()]


def artist_words(artist: str) -> set[str]:
    folded = corpus.fold_accents(artist).casefold()
    words = set(re.findall(r"[a-z0-9]+", folded)) - GENERIC_ARTIST_WORDS
    # Bands whose whole name is generic words still have to match somehow.
    if "van van" in folded:
        words.add("van van")
    if "havana d" in folded:
        words.add("havana d")
    return {w for w in words if len(w) > 1}


def same_artist(wanted: str, got: str, title: str) -> bool:
    """One shared word is weak evidence ("Pablo"), so it has to be a whole
    credited name or come with a distinctive title."""
    shared = artist_words(wanted) & artist_words(got)
    if len(shared) != 1:
        return bool(shared)
    names = credited_artists(wanted) + credited_artists(got)
    return (len(title_key(title).split()) >= 3
            or any(artist_words(name) == shared for name in names))


class Lrclib:
    def __init__(self, search=http_search, record=http_record,
                 known: dict[tuple[str, str], int] | None = None):
        self.search = search
        self.record = record
        self.known = known or {}

    def search_song(self, title: str, artist: str) -> LrclibSong | None:
        if (title, artist) in self.known:
            hit = self.record(self.known[title, artist])
            # Under the wanted title: a person checked that it is this song.
            return LrclibSong(hit["id"], title, hit["artistName"],
                              hit["plainLyrics"] or "")
        wanted_title = title_key(title)
        queries = [{"track_name": base_title(title), "artist_name": name}
                   for name in credited_artists(artist)[:2]]
        queries.append({"track_name": base_title(title)})
        for params in queries:
            for hit in self.search(params):
                lyrics = (hit.get("plainLyrics") or "").strip()
                if (lyrics
                        and title_key(hit["trackName"]) == wanted_title
                        and same_artist(artist, hit["artistName"], title)):
                    return LrclibSong(hit["id"], hit["trackName"],
                                      hit["artistName"], lyrics)
        return None
