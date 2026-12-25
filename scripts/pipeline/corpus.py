"""Lyrics fetch + coverage classification for the salsa corpus.

The Genius client is always injected (duck-typed: anything with
``search_song(title, artist) -> Song|None``), so the whole module is
unit-testable offline with a fake client. Only the CLI in
scripts/build-corpus/fetch-lyrics.py constructs the real lyricsgenius
client.

Track status taxonomy (emitted in data/corpus/coverage-report.json):
- matched:   exactly one plausible Genius hit; lyrics saved under
             data/corpus/lyrics/<playlist>/<NNN>-<artist>--<title>.json
- failed:    no Genius result at all
- ambiguous: a result came back but its title shares no significant token
             with the queried title — almost certainly the wrong song;
             lyrics are NOT saved
- duplicate: same normalized (title, artist) already seen in the corpus;
             fetched once, later occurrences only counted

Copyright rule (docs/VOCABULARY.md): raw lyrics stay under
data/corpus/lyrics/ which is gitignored; only derived counts leave it.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Protocol

from . import tokenizer


class GeniusClient(Protocol):
    def search_song(self, title: str, artist: str): ...  # noqa: D102


@dataclass
class Track:
    title: str
    artist: str
    playlist_id: str
    playlist_file: str
    index: int  # position in its playlist file (1-based)


@dataclass
class TrackResult:
    track: Track
    status: str  # matched | failed | ambiguous | duplicate | cached
    reason: str = ""
    genius_id: int | None = None
    genius_url: str = ""
    path: str = ""  # relative to the lyrics directory


@dataclass
class CoverageReport:
    generated_at: str
    totals: dict = field(default_factory=dict)
    playlists: list = field(default_factory=list)
    matched: list = field(default_factory=list)
    failed: list = field(default_factory=list)
    ambiguous: list = field(default_factory=list)
    duplicates: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "generatedAt": self.generated_at,
            "totals": self.totals,
            "playlists": self.playlists,
            "matched": self.matched,
            "failed": self.failed,
            "ambiguous": self.ambiguous,
            "duplicates": self.duplicates,
        }


def load_playlists(glob_pattern: Iterable[Path]) -> list[dict]:
    """Load all playlist JSONs (see data/corpus/playlists/)."""
    playlists = []
    for path in sorted(glob_pattern):
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
        doc["_file"] = Path(path).name
        playlists.append(doc)
    return playlists


def tracks_from_playlists(playlists: list[dict]) -> list[Track]:
    """Flatten playlist docs into ordered Tracks ([title, artist] pairs)."""
    tracks: list[Track] = []
    for pl in playlists:
        pid = pl.get("spotify_id") or Path(pl["_file"]).stem
        for i, pair in enumerate(pl["tracks"], start=1):
            title, artist = pair[0], pair[1]
            tracks.append(
                Track(title=title, artist=artist, playlist_id=pid,
                      playlist_file=pl["_file"], index=i))
    return tracks


def fold_accents(s: str) -> str:
    """"Corazón" -> "Corazon". For matching names, never for vocabulary."""
    return "".join(c for c in unicodedata.normalize("NFD", s)
                   if not unicodedata.combining(c))


def normalize_name(s: str) -> str:
    """Normalization used ONLY for duplicate detection / title matching."""
    s = s.casefold().strip()
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)  # drop parenthesized qualifiers
    s = re.sub(r"\b(remasterizado|remastered|live|feat\.?|with)\b", " ", s)
    s = re.sub(r"[^a-z0-9áéíóúüñ' ]+", " ", s, flags=re.UNICODE)
    return re.sub(r"\s+", " ", s).strip()


def dedupe_key(track: Track) -> tuple[str, str]:
    return (normalize_name(track.title), normalize_name(track.artist))


def dedupe_tracks(tracks: list[Track]) -> tuple[list[Track], dict[tuple[str, str], int]]:
    """Keep first occurrence of each normalized (title, artist); count rest."""
    seen: dict[tuple[str, str], int] = {}
    unique: list[Track] = []
    for t in tracks:
        k = dedupe_key(t)
        if k in seen:
            seen[k] += 1
        else:
            seen[k] = 1
            unique.append(t)
    return unique, seen


def slug(s: str, max_len: int = 60) -> str:
    s = normalize_name(s).replace(" ", "-").replace("'", "")
    return re.sub(r"-+", "-", s)[:max_len].strip("-") or "untitled"


def classify(query_title: str, song) -> tuple[str, str]:
    """-> (status, reason). song is a Genius Song or None."""
    if song is None:
        return "failed", "no Genius search result"
    got = getattr(song, "title", "") or ""
    q_tokens = set(tokenizer.tokenize(fold_accents(normalize_name(query_title))))
    g_tokens = set(tokenizer.tokenize(fold_accents(normalize_name(got))))
    if not (q_tokens & g_tokens):
        return "ambiguous", (
            f"Genius returned {got!r} which shares no title token with "
            f"{query_title!r} — likely the wrong song")
    return "matched", ""


def lyric_path_for(lyrics_dir: Path, track: Track) -> Path:
    name = f"{track.index:03d}-{slug(track.artist)}--{slug(track.title)}.json"
    return lyrics_dir / track.playlist_id / name


#: Fields every written lyric doc carries; the cache short-circuit refuses
#: to trust a file that lacks any of them (truncated/partial write artifact).
REQUIRED_LYRICS_FIELDS = ("title", "artist", "playlistId",
                          "playlistFile", "lyrics")


def cached_doc_is_valid(path: Path) -> tuple[bool, str]:
    """-> (valid, reason). True only if path parses as JSON with all
    required fields and a non-empty ``lyrics`` string."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError, OSError) as exc:
        return False, f"unreadable/not JSON: {type(exc).__name__}: {exc}"
    missing = [k for k in REQUIRED_LYRICS_FIELDS if k not in doc]
    if missing:
        return False, f"missing field(s) {missing}"
    if not isinstance(doc["lyrics"], str) or not doc["lyrics"].strip():
        return False, "lyrics is empty"
    return True, ""


def fetch_corpus(
    tracks: list[Track],
    client: GeniusClient,
    lyrics_dir: Path,
    *,
    sleep_s: float = 1.0,
    sleep_fn=time.sleep,
) -> CoverageReport:
    """Fetch every unique track; write one JSON per matched song; report."""
    lyrics_dir.mkdir(parents=True, exist_ok=True)
    unique, dup_counts = dedupe_tracks(tracks)
    results: list[TrackResult] = []

    for i, track in enumerate(unique):
        if i > 0 and sleep_s > 0:
            sleep_fn(sleep_s)
        out = lyric_path_for(lyrics_dir, track)
        if out.exists():
            valid, reason = cached_doc_is_valid(out)
            if valid:
                results.append(TrackResult(track, "cached", path=str(out.relative_to(lyrics_dir))))
                continue
            # Truncated/interrupted write or hand-edited garbage: never
            # trust it; re-fetch so a bad file can't poison the corpus.
            print(f"corpus: ignoring invalid cached lyrics {out} "
                  f"({reason}); re-fetching", file=sys.stderr)
        try:
            song = client.search_song(title=track.title, artist=track.artist)
        except Exception as exc:  # network/API hiccups: record and move on
            results.append(TrackResult(track, "failed", reason=f"{type(exc).__name__}: {exc}"))
            continue
        status, reason = classify(track.title, song)
        rec = TrackResult(track, status, reason=reason)
        lyrics = (getattr(song, "lyrics", "") or "") if song is not None else ""
        if status == "matched" and not clean_lyrics(lyrics).strip():
            # Genius hit but no usable lyric text (instrumental etc.)
            status, reason = "failed", "no usable lyric text (instrumental?)"
            rec.status, rec.reason = status, reason
        if status == "matched":
            doc = {
                "title": track.title,
                "artist": track.artist,
                "playlistId": track.playlist_id,
                "playlistFile": track.playlist_file,
                "geniusId": getattr(song, "id", None),
                "geniusUrl": getattr(song, "url", ""),
                "geniusTitle": getattr(song, "title", ""),
                "geniusArtist": str(getattr(song, "artist", "")),
                "lyrics": lyrics,
            }
            out.parent.mkdir(parents=True, exist_ok=True)
            # Atomic write: fill a temp file in the same directory, then
            # rename over the target so a crash/interrupt can never leave
            # a truncated file at the cached path (which the cache
            # short-circuit would otherwise trust forever).
            tmp = out.with_name(f".{out.name}.tmp")
            tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=1),
                           encoding="utf-8")
            try:
                os.replace(tmp, out)
            finally:
                if tmp.exists():
                    tmp.unlink()
            rec.genius_id = doc["geniusId"]
            rec.genius_url = doc["geniusUrl"]
            rec.path = str(out.relative_to(lyrics_dir))
        results.append(rec)

    return build_report(results, dup_counts, len(tracks))


def build_report(results: list[TrackResult],
                 dup_counts: dict[tuple[str, str], int],
                 total_tracks: int) -> CoverageReport:
    def brief(t: Track) -> dict:
        return {"title": t.title, "artist": t.artist,
                "playlist": t.playlist_file}

    matched = [r for r in results if r.status in ("matched", "cached")]
    failed = [r for r in results if r.status == "failed"]
    ambiguous = [r for r in results if r.status == "ambiguous"]
    duplicates = [
        {"title": k[0], "artist": k[1], "occurrences": n}
        for k, n in sorted(dup_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        if n > 1
    ]
    occurrences_per_file: dict[str, int] = {}
    for t in (r.track for r in results):
        occurrences_per_file[t.playlist_file] = \
            occurrences_per_file.get(t.playlist_file, 0) + dup_counts.get(dedupe_key(t), 1)
    by_playlist: dict[str, dict] = {}
    for r in results:
        p = by_playlist.setdefault(r.track.playlist_file, {
            "file": r.track.playlist_file, "tracks": 0, "unique": 0,
            "matched": 0})
        p["unique"] += 1
        p["matched"] += 1 if r.status in ("matched", "cached") else 0
    for f, n in occurrences_per_file.items():
        by_playlist[f]["tracks"] = n
    report = CoverageReport(generated_at="", totals={
        "tracksInPlaylists": total_tracks,
        "uniqueTracks": len(results),
        "matched": len(matched),
        "failed": len(failed),
        "ambiguous": len(ambiguous),
        "duplicateOccurrences": sum(n - 1 for n in dup_counts.values()),
    })
    report.playlists = sorted(by_playlist.values(), key=lambda d: d["file"])
    report.matched = [{**brief(r.track), "geniusId": r.genius_id,
                       "path": r.path} for r in matched]
    report.failed = [{**brief(r.track), "reason": r.reason} for r in failed]
    report.ambiguous = [{**brief(r.track), "reason": r.reason}
                        for r in ambiguous]
    report.duplicates = duplicates
    return report


def render_markdown(report: CoverageReport) -> str:
    t = report.totals
    lines = [
        "# Salsa corpus coverage report",
        "",
        f"Generated: {report.generated_at}",
        "",
        "| metric | count |",
        "| --- | --- |",
        f"| tracks in playlists | {t['tracksInPlaylists']} |",
        f"| unique tracks | {t['uniqueTracks']} |",
        f"| matched (incl. cached) | {t['matched']} |",
        f"| failed | {t['failed']} |",
        f"| ambiguous | {t['ambiguous']} |",
        f"| duplicate occurrences | {t['duplicateOccurrences']} |",
        "",
        f"Coverage: **{t['matched']}/{t['uniqueTracks']} unique tracks "
        f"({100 * t['matched'] / max(t['uniqueTracks'], 1):.0f}%)**",
    ]
    for label, rows in (("Ambiguous", report.ambiguous),
                        ("Failed", report.failed)):
        lines += ["", f"## {label}", ""]
        if not rows:
            lines.append("(none)")
        for r in rows:
            reason = f" — {r['reason']}" if r.get("reason") else ""
            lines.append(f"- {r['title']} — {r['artist']}{reason}")
    if report.duplicates:
        lines += ["", "## Duplicates", ""]
        for d in report.duplicates:
            lines.append(f"- {d['title']} — {d['artist']} "
                         f"(x{d['occurrences']})")
    return "\n".join(lines) + "\n"


# --- Lyrics cleaning (used by the frequencies builder) --------------------------

#: lyricsgenius boilerplate lines that carry no lyrical content.
BOILERPLATE_LINES = {"embed", "you might also like", "lyrics"}


def clean_lyrics(raw: str) -> str:
    """Strip section markers + boilerplate before tokenizing."""
    lines = []
    for line in tokenizer.strip_section_markers(raw).splitlines():
        if line.strip().casefold() in BOILERPLATE_LINES:
            continue
        lines.append(line)
    return "\n".join(lines)
