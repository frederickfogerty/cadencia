"""Deterministic Spanish-aware tokenizer for the salsa corpus.

Rules (documented in docs/VOCABULARY.md and scripts/README.md):
- casefold (lowercase) everything
- keep Spanish diacritics: á é í ó ú ü ñ (they are meaningful words:
  "sí" vs "si", "é" vs "e")
- keep internal apostrophes — Cuban contractions like "pa'lante" are
  single words
- drop digits, punctuation and bracketed section markers ("[Coro]",
  "[Letra de ...]") that lyricsgenius prepends to lyric blocks
"""

from __future__ import annotations

import re
import unicodedata

# A line consisting only of a [...] block: genius section markers / credits.
SECTION_MARKER_LINE_RE = re.compile(r"^\s*\[[^\]]*\]\s*$", re.MULTILINE)

# Unicode letters, joined by internal apostrophes (both ' and U+2019 ’).
_WORD_RE = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*", re.UNICODE)


def strip_section_markers(text: str) -> str:
    """Remove [Coro]-style marker lines from a lyrics block."""
    return SECTION_MARKER_LINE_RE.sub(" ", text)


def tokenize(text: str) -> list[str]:
    """Lowercase, punctuation-stripping, Spanish-aware word split."""
    text = unicodedata.normalize("NFC", text)
    text = strip_section_markers(text)
    text = text.casefold()
    return [w.replace("\u2019", "'") for w in _WORD_RE.findall(text)]
