"""Derive data/frequencies-salsa.json from fetched corpus lyrics.

Reads every lyric JSON under data/corpus/lyrics/ (gitignored), cleans and
tokenizes, counts words, and emits a deterministic committed artifact:
{word -> count}, sorted by count desc then word asc. Raw lyrics never
leave data/corpus/lyrics/ (docs/VOCABULARY.md copyright rule).
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from typing import Iterable

from . import config, corpus
from .tokenizer import tokenize


def load_lyric_docs(lyrics_dir: Path) -> list[dict]:
    """All lyric JSON docs under lyrics_dir, sorted by path for determinism."""
    docs = []
    for path in sorted(Path(lyrics_dir).rglob("*.json")):
        try:
            docs.append(json.loads(path.read_text(encoding="utf-8")))
        except json.JSONDecodeError as exc:
            raise ValueError(f"corrupt lyric file {path}: {exc}") from exc
    return docs


def count_frequencies(lyrics_texts: Iterable[str]) -> Counter:
    counts: Counter = Counter()
    for raw in lyrics_texts:
        counts.update(tokenize(corpus.clean_lyrics(raw)))
    return counts


def build_frequency_doc(counts: Counter, songs: int) -> dict:
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return {
        "version": 1,
        "source": "data/corpus/lyrics via scripts/build-corpus/fetch-lyrics.py",
        "note": ("Derived frequency table only — raw lyrics are gitignored "
                 "(docs/VOCABULARY.md copyright rule). Deterministic from "
                 "the lyric files; regenerate after refetching."),
        "corpus": {
            "songs": songs,
            "tokenCount": sum(counts.values()),
            "uniqueWords": len(counts),
        },
        # JSON object insertion order = count desc, word asc
        "frequencies": {w: c for w, c in ordered},
    }


def write_frequencies(counts: Counter, songs: int,
                      path: Path = config.FREQUENCIES_SALSA_PATH) -> Path:
    doc = build_frequency_doc(counts, songs)
    if not counts:
        raise SystemExit(
            f"error: no lyric content found — expected lyric JSONs under "
            f"{config.LYRICS_DIR}. Run scripts/build-corpus/fetch-lyrics.py "
            f"first (needs GENIUS_ACCESS_TOKEN in .env).")
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n",
                    encoding="utf-8")
    return path


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser(
        description="Build data/frequencies-salsa.json from fetched lyrics.")
    ap.parse_args()
    docs = load_lyric_docs(config.LYRICS_DIR)
    counts = count_frequencies(d["lyrics"] for d in docs)
    out = write_frequencies(counts, songs=len(docs))
    c = counts
    print(f"wrote {out} — {len(docs)} songs, {sum(c.values())} tokens, "
          f"{len(c)} unique words; top 10:")
    for w, n in sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))[:10]:
        print(f"  {n:5d}  {w}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
