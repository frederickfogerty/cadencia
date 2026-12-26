#!/usr/bin/env python3
"""Fetch salsa-corpus lyrics and emit a coverage report.

Usage:
    python3 scripts/build-corpus/fetch-lyrics.py [--source lrclib|genius] [--sleep 1.0]

Reads every playlist in data/corpus/playlists/*.json, fetches lyrics for
each unique (title, artist) track, and stores raw lyric JSON under
data/corpus/lyrics/ — which is GITIGNORED and must never be committed
(docs/VOCABULARY.md copyright rule).

Emits data/corpus/coverage-report.json + .md classifying every track as
matched / failed / ambiguous / duplicate. docs/PLAN.md blocks word-list
generation until that report is reviewed and approved.

LRCLIB (the default) needs no account. Genius needs GENIUS_ACCESS_TOKEN in
the repo-root .env (free token from https://genius.com/api-clients).
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import config, corpus, lrclib  # noqa: E402


def load_dotenv(env_path: Path) -> None:
    """Load KEY=value lines from .env (same convention as tts-bakeoff)."""
    if not env_path.exists():
        return
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def require_token() -> str:
    load_dotenv(config.ROOT / ".env")
    token = os.environ.get("GENIUS_ACCESS_TOKEN", "").strip()
    if not token:
        print(
            "error: GENIUS_ACCESS_TOKEN is not set.\n"
            "\n"
            "The Genius API needs a free personal access token:\n"
            "  1. Create a Genius API client at https://genius.com/api-clients\n"
            "     (any name/URL works; no approval wait).\n"
            "  2. Copy the client access token.\n"
            "  3. Add this line to the repo-root .env (gitignored):\n"
            "        GENIUS_ACCESS_TOKEN=<your-token>\n"
            "  4. Rerun: python3 scripts/build-corpus/fetch-lyrics.py\n",
            file=sys.stderr)
        raise SystemExit(2)
    return token


def genius_client():
    require_token()

    import lyricsgenius  # deferred: only needed for the real fetch

    return lyricsgenius.Genius(
        os.environ["GENIUS_ACCESS_TOKEN"],
        verbose=False,
        remove_section_headers=False,  # keep [Coro] markers; we strip later
        skip_non_songs=True,
        excluded_terms=["(Remix)", "(Live)"],
        timeout=15,
    )


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--sleep", type=float, default=1.0,
                    help="seconds between songs (rate limiting)")
    ap.add_argument("--source", choices=["lrclib", "genius"],
                    default="lrclib")
    args = ap.parse_args()

    client = genius_client() if args.source == "genius" else lrclib.Lrclib(
        known=lrclib.load_known_records(config.LYRIC_SOURCES_PATH))

    playlists = corpus.load_playlists(sorted(config.ROOT.glob(
        "data/corpus/playlists/*.json")))
    if not playlists:
        print("error: no playlist files under data/corpus/playlists/",
              file=sys.stderr)
        return 2
    tracks = corpus.tracks_from_playlists(playlists)
    print(f"{len(tracks)} track occurrences across {len(playlists)} "
          f"playlists; fetching…")

    report = corpus.fetch_corpus(tracks, client, config.LYRICS_DIR,
                                 sleep_s=max(args.sleep, 0.0))
    report.generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")

    doc = report.to_dict()
    config.COVERAGE_REPORT_JSON.write_text(
        json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    config.COVERAGE_REPORT_MD.write_text(render_md(report), encoding="utf-8")

    t = report.totals
    print(f"\nmatched {t['matched']}/{t['uniqueTracks']} unique tracks "
          f"({t['failed']} failed, {t['ambiguous']} ambiguous, "
          f"{t['duplicateOccurrences']} duplicate occurrences)")
    print(f"lyrics → {config.LYRICS_DIR} (gitignored)")
    print(f"report → {config.COVERAGE_REPORT_JSON}")
    print(f"       → {config.COVERAGE_REPORT_MD}")
    print("\nNext: review the coverage report, then get explicit approval "
          "before running scripts/build-words.py --write (docs/PLAN.md gate).")
    return 0


def render_md(report: corpus.CoverageReport) -> str:
    md = corpus.render_markdown(report)
    return md


if __name__ == "__main__":
    raise SystemExit(main())
