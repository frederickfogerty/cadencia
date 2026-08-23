"""Tokenizer + frequency derivation tests."""

import json

from pipeline import frequencies
from pipeline import corpus as corpus_mod
from pipeline.tokenizer import strip_section_markers, tokenize

clean_lyrics = corpus_mod.clean_lyrics


def test_tokenize_basics():
    assert tokenize("¡Aguaaa!") == ["aguaaa"]
    assert tokenize("¿Qué bolá?") == ["qué", "bolá"]
    assert tokenize("Dale Mambo...") == ["dale", "mambo"]
    assert tokenize("1234 and 5678") == ["and"]  # digits dropped
    assert tokenize("") == []


def test_tokenize_keeps_spanish_diacritics_and_apostrophes():
    # ñ / accents are meaningful: sí vs si, año vs ano
    assert tokenize("Año, sí; corazon") == ["año", "sí", "corazon"]
    assert tokenize("Pa’lante") == ["pa'lante"]  # curly apostrophe normalized
    assert tokenize("pa'lante") == ["pa'lante"]


def test_strip_section_markers_only_full_lines():
    text = "[Coro]\nnoche de rumba\n[Your Name] x"
    stripped = strip_section_markers(text)
    assert "[Coro]" not in stripped
    assert "noche de rumba" in stripped


def test_clean_lyrics_removes_boilerplate_and_markers():
    raw = "[Letra de \"X\" por \"Y\"]\nYo quiero cafe\nEmbed\nYou might also like\n"
    cleaned = clean_lyrics(raw)
    tokens = tokenize(cleaned)
    assert tokens == ["yo", "quiero", "cafe"]


def test_count_frequencies_and_doc_shape(tmp_path):
    counts = frequencies.count_frequencies([
        "[Coro]\nsabor sabor sabor azucar\n",
        "azucar dale!\nEmbed\n",
    ])
    assert counts == {"sabor": 3, "azucar": 2, "dale": 1}

    doc = frequencies.build_frequency_doc(counts, songs=2)
    assert doc["version"] == 1
    assert doc["corpus"] == {"songs": 2, "tokenCount": 6, "uniqueWords": 3}
    # deterministic order: count desc, then word asc
    assert list(doc["frequencies"].items()) == [
        ("sabor", 3), ("azucar", 2), ("dale", 1)]

    out = tmp_path / "freq.json"
    frequencies.write_frequencies(counts, songs=2, path=out)
    assert json.loads(out.read_text(encoding="utf-8")) == doc
