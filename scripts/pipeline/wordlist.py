"""Hybrid word-list builder — docs/VOCABULARY.md step 2.

Blends a published general-Spanish frequency backbone with the salsa
corpus frequencies so song words outrank news words:

    score(w) = W_GENERAL * harmonic(general_rank)
             + W_SALSA  * harmonic(salsa_rank)

Entries are lemmas (an optional form->lemma map collapses inflected
forms onto their lemma, summing salsa counts); frequent inflected song
forms whose lemma made the list can additionally become their own
entries with `formOf`. ~10% of entries are phrases carried over from
data/phrases.json (`pos: "phrase"`).

Backbone input formats (auto-detected by extension/content), all plain:
- .txt        one word per line, rank = line order
              e.g. hermitdave/FrequencyWords es/es_50k.txt (OpenSubtitles-
              derived open frequency list; content CC BY-SA, code MIT)
- .tsv/.csv   "word<TAB>count" per line; a header row is skipped if the
              second column of row 1 is not numeric
- .json       {"word": count, ...} | ["ranked", "words", ...]
              | [["word", count], ...]

Where to obtain an open Spanish frequency list (documented options):
- github.com/hermitdave/FrequencyWords  -> content/Raw/es_50k.txt
  (largest open OpenSubtitles-derived list; surface forms)
- Wiktionary "Frequency lists/Spanish" project pages (smaller, curated)
- RAE CREA frequency dictionary (older but lemmatized; transcribe to TSV)

The actual words.json generation is BLOCKED by docs/PLAN.md until the
corpus coverage report has been reviewed and explicitly approved; see
build-words.py for the confirmation flag.
"""

from __future__ import annotations

import csv
import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from . import config
from .tokenizer import tokenize


# --- Backbone loading ---------------------------------------------------------


def load_backbone(path: Path) -> list[tuple[str, int | None]]:
    """Return [(word, count_or_None)] in rank order (best first)."""
    path = Path(path)
    suffix = path.suffix.casefold()
    text = path.read_text(encoding="utf-8-sig")

    def clean_word(w: str) -> str | None:
        w = unicodedata.normalize("NFC", w).strip().casefold()
        if not w or not tokenize(w) == [w]:
            return None  # skip blanks/multiword/junk lines
        return w

    rows: list[tuple[str, int | None]] = []
    if suffix == ".json":
        doc = json.loads(text)
        if isinstance(doc, dict):
            items = sorted(doc.items(), key=lambda kv: (-kv[1], kv[0]))
            rows = [(w, int(c)) for w, c in items]
        elif doc and isinstance(doc[0], (list, tuple)):
            rows = [(str(w), int(c)) for w, c in doc]
        else:
            rows = [(str(w), None) for w in doc]
    elif suffix in (".tsv", ".csv"):
        delim = "\t" if suffix == ".tsv" else ","
        reader = csv.reader(text.splitlines(), delimiter=delim)
        for i, row in enumerate(reader):
            if not row or not row[0].strip():
                continue
            maybe_count = row[1].strip() if len(row) > 1 else ""
            if i == 0 and not maybe_count.isdigit():
                continue  # header
            w = clean_word(row[0])
            if w:
                rows.append((w, int(maybe_count) if maybe_count.isdigit() else None))
    else:  # .txt and everything else: one word per line, rank order
        for i, line in enumerate(text.splitlines()):
            # "word 12345" trailing-count style used by FrequencyWords? No —
            # es_50k.txt is bare words. Support an optional numeric column.
            parts = line.split()
            if not parts:
                continue
            w = clean_word(parts[0])
            if not w:
                continue
            count = None
            if len(parts) > 1 and parts[-1].isdigit():
                count = int(parts[-1])
            rows.append((w, count))

    # de-duplicate keeping best (first) occurrence
    seen: set[str] = set()
    ranked: list[tuple[str, int | None]] = []
    for w, c in rows:
        if w not in seen:
            seen.add(w)
            ranked.append((w, c))
    return ranked


def load_json_map(path: Path) -> dict[str, str]:
    """Load a JSON object map (form->lemma or es->en translation)."""
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(doc, dict):
        raise ValueError(f"{path}: expected a JSON object mapping string->string")
    return {k.casefold(): v for k, v in doc.items()}


# --- Blending -------------------------------------------------------------------


@dataclass
class Candidate:
    word: str
    general_rank: int | None = None
    salsa_count: int = 0
    salsa_rank: int | None = None
    forms: list[str] = field(default_factory=list)  # collapsed inflected forms
    score: float = 0.0


def build_candidates(
    backbone: list[tuple[str, int | None]],
    salsa_counts: dict[str, int],
    lemma_map: dict[str, str] | None = None,
) -> list[Candidate]:
    """Union both lists into scored candidates, collapsing via lemma_map."""
    lemma_map = lemma_map or {}

    def resolve(w: str) -> str:
        return lemma_map.get(w, w)

    by_word: dict[str, Candidate] = {}

    # general backbone: first occurrence wins the best rank
    for rank, (w, _count) in enumerate(backbone, start=1):
        lemma = resolve(w)
        cand = by_word.setdefault(lemma, Candidate(word=lemma))
        if cand.general_rank is None or rank < cand.general_rank:
            cand.general_rank = rank
        if lemma != w and w not in cand.forms:
            cand.forms.append(w)

    # salsa counts collapse onto lemmas too
    merged_salsa: dict[str, int] = {}
    for w, c in salsa_counts.items():
        lemma = resolve(w)
        merged_salsa[lemma] = merged_salsa.get(lemma, 0) + c

    salsa_ranked = sorted(merged_salsa.items(), key=lambda kv: (-kv[1], kv[0]))
    for rank, (w, c) in enumerate(salsa_ranked, start=1):
        cand = by_word.setdefault(w, Candidate(word=w))
        cand.salsa_count += c
        if cand.salsa_rank is None:
            cand.salsa_rank = rank

    # remember which corpus forms were collapsed onto each candidate lemma
    for w in salsa_counts:
        lemma = resolve(w)
        if lemma != w:
            cand = by_word.setdefault(lemma, Candidate(word=lemma))
            if w not in cand.forms:
                cand.forms.append(w)

    for cand in by_word.values():
        cand.score = (
            config.W_GENERAL * config.harmonic_rank_score(cand.general_rank)
            + config.W_SALSA * config.harmonic_rank_score(cand.salsa_rank))
    return sorted(by_word.values(), key=lambda c: (-c.score, c.word))


def select_form_entries(
    lemma_map: dict[str, str],
    selected_lemmas: set[str],
    salsa_counts: dict[str, int],
) -> list[tuple[str, str, int]]:
    """Frequent inflected song forms worth teaching as their own entries.

    Returns [(form, lemma, salsa_count)] sorted by count desc then form.
    A form qualifies when: lemma_map collapses it onto a SELECTED lemma,
    it is frequent in the corpus (>= SALSA_FORM_MIN_COUNT), and it is not
    itself already an entry.
    """
    out = []
    for form, count in salsa_counts.items():
        lemma = lemma_map.get(form)
        if not lemma or form == lemma:
            continue  # unknown mapping or already a lemma-level entry
        if form in selected_lemmas or lemma not in selected_lemmas:
            continue
        if count >= config.SALSA_FORM_MIN_COUNT:
            out.append((form, lemma, count))
    return sorted(out, key=lambda t: (-t[2], t[0]))[: config.MAX_FORM_ENTRIES]


def entry_id(es: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFC", es)
                  .casefold()).strip("-") or "entry"
    eid, n = f"word-{base}", 2
    while eid in taken:
        eid, n = f"word-{base}-{n}", n + 1
    taken.add(eid)
    return eid


def build_wordlist(
    backbone: list[tuple[str, int | None]],
    salsa_counts: dict[str, int],
    phrases: list[dict],
    *,
    lemma_map: dict[str, str] | None = None,
    translations: dict[str, str] | None = None,
    target_total: int = config.WORDS_TARGET_TOTAL,
) -> tuple[list[dict], dict]:
    """Pure core of scripts/build-words.py. Returns (entries, diagnostics).

    Assembly order: blended-rank base lemmas, then frequent inflected
    song forms (`formOf`), then phrases — trimmed back to exactly
    target_total by dropping the lowest-scoring base entries that no kept
    form references.
    """
    lemma_map = lemma_map or {}
    translations = translations or {}

    cands = build_candidates(backbone, salsa_counts, lemma_map)

    phrase_share = round(target_total * config.PHRASE_SHARE_MAX)
    n_phrases = min(len(phrases), phrase_share)
    n_base = max(target_total - n_phrases, 0)

    base = cands[:n_base]
    selected_lemmas = {c.word for c in base}

    form_rows = select_form_entries(lemma_map, selected_lemmas, salsa_counts)
    protected_lemmas = {lemma for _form, lemma, _c in form_rows}

    # trim lowest-scoring base tail until the total hits the target,
    # never dropping a lemma that a kept form entry points at
    excess = len(base) + len(form_rows) + n_phrases - target_total
    kept_base = []
    for cand in reversed(base):
        if excess > 0 and cand.word not in protected_lemmas:
            excess -= 1
            continue
        kept_base.append(cand)
    kept_base.reverse()

    entries: list[dict] = []
    taken_ids: set[str] = set()
    needs_translation: list[str] = []

    def gloss(word: str) -> str:
        en = translations.get(word, "")
        if not en:
            needs_translation.append(word)
        return en

    for c in kept_base:
        freq = {"blendedScore": round(c.score, 6)}
        if c.general_rank:
            freq["generalRank"] = c.general_rank
        if c.salsa_count:
            freq["salsaCount"] = c.salsa_count
        entry = {
            "id": entry_id(c.word, taken_ids),
            "es": c.word,
            "en": gloss(c.word),
            "pos": "word",
            "frequency": freq,
        }
        if c.forms:
            entry["forms"] = sorted(set(c.forms))
        entries.append(entry)

    lemma_to_id = {e["es"]: e["id"] for e in entries}
    form_entries = []
    for form, lemma, count in form_rows:
        form_entries.append({
            "id": entry_id(form, taken_ids),
            "es": form,
            "en": gloss(form),
            "pos": "word",
            "formOf": lemma_to_id[lemma],
            "frequency": {"salsaCount": count},
        })

    phrase_entries = []
    for p in phrases[:n_phrases]:
        phrase_entries.append({
            "id": entry_id(p["es"], taken_ids),
            "es": p["es"],
            "en": p["en"],
            "pos": "phrase",
            **({"tags": p["tags"]} if p.get("tags") else {}),
            **({"fact": p["fact"]} if p.get("fact") else {}),
        })

    entries += form_entries + phrase_entries
    diagnostics = {
        "targetTotal": target_total,
        "backboneWords": len(backbone),
        "salsaUniqueWords": len(salsa_counts),
        "candidates": len(cands),
        "baseEntries": len(kept_base),
        "formEntries": len(form_entries),
        "phraseEntries": len(phrase_entries),
        "totalEntries": len(entries),
        "needsTranslation": sorted(needs_translation),
    }
    return entries, diagnostics
