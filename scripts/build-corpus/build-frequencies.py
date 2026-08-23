#!/usr/bin/env python3
"""Build data/frequencies-salsa.json from fetched corpus lyrics.

Usage:
    python3 scripts/build-corpus/build-frequencies.py

Requires lyric JSONs under data/corpus/lyrics/ (gitignored), i.e. run
scripts/build-corpus/fetch-lyrics.py first. The output is derived data
only (word -> count) and IS committed; raw lyrics never are.
"""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import frequencies  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(frequencies.main())
