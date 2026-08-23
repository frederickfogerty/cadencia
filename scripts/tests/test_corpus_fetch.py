"""Offline fixture tests for the corpus fetch pipeline.

The Genius client is faked (duck-typed search_song), so no network and no
GENIUS_ACCESS_TOKEN are needed. Proves the matched / failed / ambiguous /
duplicate classification, report contents, and that questionable results
never write lyric files.
"""

import json

import pytest

from pipeline import corpus


class FakeSong:
    def __init__(self, title, artist="Artist", song_id=1, lyrics="[Verso 1]\nhola corazón\n"):
        self.title = title
        self.artist = artist
        self.id = song_id
        self.url = f"https://genius.com/{song_id}"
        self.lyrics = lyrics


class FakeGenius:
    """Maps queried titles -> FakeSong | None; records every query."""

    def __init__(self, responses):
        self.responses = responses  # {query_title_lower: FakeSong|None}
        self.calls = []

    def search_song(self, title, artist):
        self.calls.append((title, artist))
        return self.responses.get(title.casefold())


def make_tracks(*pairs):
    playlists = [{
        "spotify_id": "pl1", "_file": "pl1.json",
        "tracks": [list(p) for p in pairs],
    }]
    return corpus.tracks_from_playlists(playlists)


@pytest.fixture
def lyrics_dir(tmp_path):
    return tmp_path / "lyrics"


def test_classify_statuses():
    assert corpus.classify("Nochecita", None)[0] == "failed"
    assert corpus.classify("Nochecita", FakeSong("Totally Different Song"))[0] == "ambiguous"
    assert corpus.classify("¿¡dime Qué?!", FakeSong("Dime Que"))[0] == "matched"
    # remaster qualifiers are ignored by matching too
    assert corpus.classify(
        "La Maquinaria - Remasterizado", FakeSong("La Maquinaria"))[0] == "matched"


def test_dedupe_normalizes_qualifiers_and_case():
    tracks = make_tracks(
        ("La Maquinaria - Remasterizado", "Los Van Van"),
        ("la maquinaria", "los van van"),
        ("Nochecita", "Maite Hontelé"),
        ("Nochecita", "Maite Hontelé"),
    )
    unique, dup_counts = corpus.dedupe_tracks(tracks)
    assert len(unique) == 2
    assert dup_counts[corpus.dedupe_key(tracks[0])] == 2
    assert dup_counts[corpus.dedupe_key(tracks[2])] == 2


def test_fetch_classification_and_files(lyrics_dir):
    good = FakeSong("Nochecita", lyrics="[Coro]\nnoche cita bailar sabroso\n")
    wrong = FakeSong("Completely Unrelated Title")
    empty = FakeSong("Instrumental Track", lyrics="")
    client = FakeGenius({
        "nochecita": good,
        "misterioso": None,               # failed
        "candela": wrong,                 # ambiguous
        "instrumental track": empty,      # failed: no usable lyrics
    })
    tracks = make_tracks(
        ("Nochecita", "Maite Hontelé"),
        ("Misterioso", "Someone"),
        ("Candela", "Someone Else"),
        ("Instrumental Track", "Orquesta"),
        ("Nochecita", "Maite Hontelé"),   # duplicate occurrence
    )

    report = corpus.fetch_corpus(tracks, client, lyrics_dir, sleep_s=0)

    t = report.totals
    assert t["tracksInPlaylists"] == 5
    assert t["uniqueTracks"] == 4
    assert t["matched"] == 1
    assert t["failed"] == 2
    assert t["ambiguous"] == 1
    assert t["duplicateOccurrences"] == 1

    # exactly one lyric file written, containing metadata + raw lyrics
    files = sorted(lyrics_dir.rglob("*.json"))
    assert len(files) == 1
    doc = json.loads(files[0].read_text(encoding="utf-8"))
    assert doc["title"] == "Nochecita"
    assert "bailar sabroso" in doc["lyrics"]
    assert doc["geniusId"] == good.id

    # ambiguous + failed tracks recorded with reasons
    assert report.failed[0]["title"] == "Misterioso"
    assert report.ambiguous[0]["title"] == "Candela"
    assert "shares no title token" in report.ambiguous[0]["reason"]

    md = corpus.render_markdown(report)
    assert "| failed | 2 |" in md
    assert "- Candela — Someone Else" in md


def test_fetch_is_rate_limited_and_skips_existing(lyrics_dir):
    client = FakeGenius({"uno": FakeSong("Uno")})
    tracks = make_tracks(("Uno", "Artista"), ("Dos", "Artista"))
    client.responses["dos"] = FakeSong("Dos")
    sleeps = []
    corpus.fetch_corpus(tracks, client, lyrics_dir, sleep_s=1.25,
                        sleep_fn=sleeps.append)
    assert sleeps == [1.25] * (len(client.calls) - 1)

    # rerun: everything cached, zero new queries, status 'cached'
    client2 = FakeGenius({})
    report2 = corpus.fetch_corpus(tracks, client2, lyrics_dir, sleep_s=0)
    assert client2.calls == []
    assert report2.totals["matched"] == 2


def test_empty_corpus_report_is_well_formed(lyrics_dir):
    report = corpus.fetch_corpus([], FakeGenius({}), lyrics_dir, sleep_s=0)
    d = report.to_dict()
    for key in ("generatedAt", "totals", "playlists", "matched",
                "failed", "ambiguous", "duplicates"):
        assert key in d
