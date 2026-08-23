"""Hybrid word-list builder tests: backbone loaders, blend/re-rank logic,
formOf entries, phrase share, and the PLAN.md coverage gate."""

import json

import pytest

from pipeline import wordlist
from pipeline.wordlist import (
    build_candidates,
    build_wordlist,
    load_backbone,
)


# --- backbone loaders ---------------------------------------------------------


def test_load_backbone_txt_ranked(tmp_path):
    p = tmp_path / "es_50k.txt"
    p.write_text("de\nla\nque\nel\nno-digits-123\n\nla\n", encoding="utf-8")
    ranked = load_backbone(p)
    assert ranked[:4] == [("de", None), ("la", None), ("que", None), ("el", None)]
    assert len(ranked) == 4  # junk line + blank skipped, duplicate "la" deduped


def test_load_backbone_tsv_with_counts_and_header(tmp_path):
    p = tmp_path / "es.tsv"
    p.write_text("word\tcount\nde\t1000\nque\t900\n", encoding="utf-8")
    assert load_backbone(p) == [("de", 1000), ("que", 900)]

    c = tmp_path / "es.csv"
    c.write_text("de,1000\nque,900\n", encoding="utf-8")  # headerless csv
    assert load_backbone(c) == [("de", 1000), ("que", 900)]


def test_load_backbone_json_formats(tmp_path):
    d = tmp_path / "d.json"
    d.write_text(json.dumps({"que": 5, "de": 9}), encoding="utf-8")
    assert load_backbone(d) == [("de", 9), ("que", 5)]  # sorted by count desc

    r = tmp_path / "ranked.json"
    r.write_text(json.dumps(["uno", "dos"]), encoding="utf-8")
    assert load_backbone(r) == [("uno", None), ("dos", None)]

    pairs = tmp_path / "pairs.json"
    pairs.write_text(json.dumps([["uno", 3], ["dos", 7]]), encoding="utf-8")
    assert load_backbone(pairs) == [("uno", 3), ("dos", 7)]


# --- blending -------------------------------------------------------------------


@pytest.fixture
def salsa_counts():
    # ranks: bailar=1, asere=2, casa=3 (casa also rank 2 in the backbone below)
    return {"bailar": 500, "asere": 300, "casa": 200}


@pytest.fixture
def backbone():
    return [(w, None) for w in
            ["de", "casa", "la", "que", "gobierno", "economía", "por"]]


def test_song_words_outrank_news_words(salsa_counts, backbone):
    cands = build_candidates(backbone, salsa_counts)
    by = {c.word: c for c in cands}
    # "asere" is salsa-only slang; "gobierno" is news-only. The song word
    # must outrank the news word despite having no general backbone rank.
    assert by["asere"].score > by["gobierno"].score
    assert by["bailar"].score > by["economía"].score
    # a word strong in BOTH lists outranks words strong in either alone
    assert cands[0].word == "casa"
    assert by["casa"].score > max(by["de"].score, by["bailar"].score)


def test_blend_is_deterministic_and_tie_broken_by_word(salsa_counts):
    a = build_candidates([], {"zumba": 10, "brinca": 10})
    b = build_candidates([], {"zumba": 10, "brinca": 10})
    assert [c.word for c in a] == [c.word for c in b]
    assert [c.word for c in a] == ["brinca", "zumba"]


def test_lemma_collapse_merges_counts_and_records_forms():
    salsa = {"bailar": 100, "baila": 80, "bailando": 60}
    lemma_map = {"baila": "bailar", "bailando": "bailar"}
    cands = build_candidates([(w, None) for w in ["el", "bailar"]],
                             salsa, lemma_map)
    by = {c.word: c for c in cands}
    assert by["bailar"].salsa_count == 240
    assert set(by["bailar"].forms) == {"baila", "bailando"}
    assert "baila" not in by  # collapsed, not its own candidate


# --- entry assembly ---------------------------------------------------------------


PHRASES = [
    {"es": "¡Dale!", "en": "Go on!", "pos": "phrase", "tags": ["jaleo"]},
    {"es": "¡Azúcar!", "en": "Sugar!", "pos": "phrase",
     "fact": "Celia Cruz's signature shout."},
]


BACKBONE_WORDS = (["de", "la", "casa", "que", "el", "por"]
                  + [f"gen{i}" for i in range(20)])


def _build(salsa=None, target=20, translations=None, lemma_map=None):
    return build_wordlist(
        [(w, None) for w in BACKBONE_WORDS],
        salsa or {"casa": 50}, PHRASES,
        lemma_map=lemma_map, translations=translations, target_total=target)


def test_target_total_respected_phrases_included():
    entries, diag = _build(target=20)
    assert diag["totalEntries"] == 20
    assert len(entries) == 20
    # ~10% phrase share, capped at the phrases actually available
    assert diag["phraseEntries"] == min(len(PHRASES), round(20 * 0.10)) == 2
    assert {e["pos"] for e in entries} == {"word", "phrase"}


def test_form_of_entries_for_frequent_song_forms():
    salsa = {"bailar": 120, "baila": 90, "bailando": 30, "raro": 3}
    lemma_map = {"baila": "bailar", "bailando": "bailar"}
    entries, diag = build_wordlist(
        [(w, None) for w in ["de", "la", "bailar", "que", "el"]],
        salsa, PHRASES, lemma_map=lemma_map,
        translations={"bailar": "to dance"}, target_total=6)
    forms = [e for e in entries if "formOf" in e]
    assert [f["es"] for f in forms] == ["baila", "bailando"]  # count desc
    lemma_id = next(e["id"] for e in entries if e["es"] == "bailar")
    assert all(f["formOf"] == lemma_id for f in forms)
    assert all("frequency" in f and f["frequency"]["salsaCount"] >= 20
               for f in forms)
    # rare form "raro" (< SALSA_FORM_MIN_COUNT) never becomes an entry
    assert "raro" not in {e["es"] for e in entries}


def test_missing_translations_flagged_not_fatal():
    entries, diag = _build(translations={"casa": "house"})
    assert diag["needsTranslation"]
    untranslated = [e for e in entries if e["pos"] == "word" and not e["en"]]
    assert untranslated and all(e["en"] == "" for e in untranslated)
    with_en = next(e for e in entries if e["es"] == "casa")
    assert with_en["en"] == "house"


def test_ids_unique_and_stable():
    e1, _ = _build()
    e2, _ = _build()
    ids1 = [e["id"] for e in e1]
    assert len(ids1) == len(set(ids1))
    assert ids1 == [e["id"] for e in e2]  # deterministic


# --- gate (CLI-level behaviour is covered here via build_wordlist callers;
#     the flag enforcement itself is tested in test_build_words_gate.py) ----


def test_phrase_entries_carry_fact_and_tags():
    entries, _ = _build(target=20)
    azucar = next(e for e in entries if e["es"] == "¡Azúcar!")
    assert azucar["pos"] == "phrase"
    assert "Celia Cruz" in azucar["fact"]
    dale = next(e for e in entries if e["es"] == "¡Dale!")
    assert dale["tags"] == ["jaleo"]
