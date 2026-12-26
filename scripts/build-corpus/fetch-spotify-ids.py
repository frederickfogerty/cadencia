#!/usr/bin/env python3
"""Add the Spotify track id to every track in data/corpus/playlists/.

Usage:
    python3 scripts/build-corpus/fetch-spotify-ids.py

Reads the public embed page of each playlist, which needs no account or
developer app. It lists at most the first 100 tracks; for a longer playlist,
copy all rows in the Spotify desktop app, which gives the link of every track.
Ids that are already in the file stay. The ids are only used to
link to a song (scripts/build-songs.py).
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import config, lrclib  # noqa: E402

EMBED_URL = "https://open.spotify.com/embed/playlist/"


def fetch_track_list(playlist_id: str) -> list[dict]:
    with urllib.request.urlopen(EMBED_URL + playlist_id, timeout=30) as page:
        html = page.read().decode("utf-8")
    data = re.search(r'id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if data is None:
        raise SystemExit(f"error: no track list on the page of {playlist_id}")
    state = json.loads(data.group(1))["props"]["pageProps"]["state"]
    return state["data"]["entity"]["trackList"]


def main() -> int:
    for path in sorted(config.PLAYLISTS_GLOB.parent.glob("*.json")):
        playlist = json.loads(path.read_text(encoding="utf-8"))
        if "spotify_id" not in playlist:
            continue
        ids: dict[str, dict[str, str]] = {}  # title -> artist -> id
        for item in fetch_track_list(playlist["spotify_id"]):
            by_artist = ids.setdefault(lrclib.title_key(item["title"]), {})
            by_artist[lrclib.title_key(item["subtitle"])] = (
                item["uri"].rsplit(":", 1)[-1])

        rows = []
        for title, artist, *known in playlist.pop("tracks"):
            if known:
                rows.append([title, artist, *known])
                continue
            by_artist = ids.get(lrclib.title_key(title), {})
            found = by_artist.get(lrclib.title_key(artist))
            if found is None and len(by_artist) == 1:
                # The artist is only spelled differently: the title appears
                # once in this playlist.
                [found] = by_artist.values()
            if found is None:
                print(f"no id: {title} ({artist})")
            rows.append([title, artist, *([found] if found else [])])

        # One track per line, like the rest of the file is written.
        head = json.dumps(playlist, ensure_ascii=False, indent=2)[:-2]
        lines = ",\n".join(
            "    " + json.dumps(row, ensure_ascii=False) for row in rows)
        path.write_text(f'{head},\n  "tracks": [\n{lines}\n  ]\n}}\n',
                        encoding="utf-8")
        print(f"{path.name}: {sum(len(r) == 3 for r in rows)}/{len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
