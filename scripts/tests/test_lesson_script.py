"""Lesson script structure + timing math tests (no audio needed)."""

import random

import pytest

from pipeline import config
from pipeline import lesson_script as ls


def make_entries(n=3):
    from pipeline.course import Entry
    return [Entry(id=f"word-w{i}", es=f"palabra{i}", en=f"thing {i}")
            for i in range(n)]


# --- recall pause math -----------------------------------------------------------


def test_recall_pause_proportional_to_measured_clip():
    assert ls.recall_seconds(1.0) == round(
        config.RECALL_PAUSE_BASE_S + config.RECALL_PAUSE_RATIO * 1.0, 2)
    assert ls.recall_seconds(2.5) > ls.recall_seconds(1.0)


def test_recall_pause_clamped():
    assert ls.recall_seconds(0.01) == config.RECALL_PAUSE_MIN_S
    assert ls.recall_seconds(100.0) == config.RECALL_PAUSE_MAX_S


def test_recall_formula_matches_bakeoff_intent_but_uses_real_duration():
    # the bakeoff estimated via syllables; v2 uses the measured clip length.
    # A ~1s spoken word at -10% should get a comfortable recall window.
    assert config.RECALL_PAUSE_MIN_S <= ls.recall_seconds(1.0)
    assert ls.recall_seconds(3.0) <= config.RECALL_PAUSE_MAX_S


# --- segment structure -------------------------------------------------------------


def test_segment_order_and_constants(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    entries = make_entries(2)
    segs = ls.build_segments(entries, random.Random(7))
    assert segs[0]["type"] == "instruction"
    assert segs[0]["text"] == config.INSTRUCTION_TEXT
    expected = ["instruction"]
    for _ in entries:
        expected += ["es", "pause", "en", "pause"]
    assert [s["type"] for s in segs] == expected

    for i in range(1, len(segs), 4):
        es_seg, recall, en_seg, repeat = segs[i:i + 4]
        assert es_seg["lang"] == "es" and en_seg["lang"] == "en"
        assert es_seg["rate"] == config.ES_RATE == "-10%"
        assert en_seg["rate"] == config.EN_RATE == "+0%"
        assert es_seg["voice"] in config.ES_VOICE_BANK  # rotating bank only
        assert recall["kind"] == "recall" and recall["seconds"] is None
        assert repeat["seconds"] == config.REPEAT_PAUSE_S  # fixed constant
        assert en_seg["entryId"] == es_seg["entryId"]


def test_es_voices_rotate_across_segments(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    segs = ls.build_segments(make_entries(8), random.Random(3))
    voices = {s["voice"] for s in segs if s["type"] == "es"}
    assert len(voices) >= 2  # the bank actually rotates


def test_wildcard_narrator_is_probabilistic_and_en_only(monkeypatch):
    import random as _random
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 1.0)
    rng = _random.Random(11)
    segs = ls.build_segments(make_entries(5), rng)
    en_voices = {s["voice"] for s in segs if s.get("lang") == "en"}
    assert en_voices <= set(config.WILDCARD_EN_VOICES) | {config.NARRATOR}
    assert not any(s["voice"] in config.WILDCARD_EN_VOICES
                   for s in segs if s["type"] == "es")  # ES stays native bank

    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    segs = ls.build_segments(make_entries(5), _random.Random(11))
    assert all(s["voice"] == config.NARRATOR for s in segs if s["type"] == "en")


def test_clip_keys_unique_per_text_voice_rate(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    entries = make_entries(3) + make_entries(3)  # duplicates on purpose
    keys = ls.clip_keys(ls.build_segments(entries, random.Random(1)))
    names = [k.cache_name() for k in keys]
    assert len(names) == len(set(names))
    # deterministic builds assign identical voices -> identical cache set
    again = ls.clip_keys(ls.build_segments(entries, random.Random(1)))
    assert {k.cache_name() for k in again} == set(names)
    # cache name is a pure function of (text, voice, rate)
    es_seg = next(s for s in ls.build_segments(entries, random.Random(1))
                  if s["type"] == "es")
    rebuilt = ls.ClipKey(es_seg["text"], es_seg["voice"], es_seg["rate"])
    assert rebuilt.cache_name() in set(names)
    other_voice = next(v for v in config.ES_VOICE_BANK if v != es_seg["voice"])
    assert ls.ClipKey(es_seg["text"], other_voice,
                      es_seg["rate"]).cache_name() not in set(names)


# --- finalize timings -----------------------------------------------------------------


def test_finalize_timings_fills_recall_from_durations(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    entries = make_entries(2)
    segs = ls.build_segments(entries, random.Random(5))
    durations = {}
    for s in segs:
        if s["type"] != "pause":
            durations[(s["text"], s["voice"], s["rate"])] = 1.23
    out = ls.finalize_timings(segs, durations)
    recalls = [s for s in out if s["type"] == "pause" and s["kind"] == "recall"]
    assert all(r["seconds"] == ls.recall_seconds(1.23) for r in recalls)
    es_segs = [s for s in out if s["type"] == "es"]
    assert all(e["clipSeconds"] == 1.23 for e in es_segs)


def test_finalize_timings_missing_duration_raises(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    segs = ls.build_segments(make_entries(1), random.Random(5))
    with pytest.raises(KeyError):
        ls.finalize_timings(segs, {})  # nothing measured


def test_script_duration_sums_everything(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    entries = make_entries(1)
    raw = ls.build_segments(entries, random.Random(5))
    durations = {}
    for s in raw:
        if s["type"] != "pause":
            durations[(s["text"], s["voice"], s["rate"])] = \
                {config.ES_RATE: 1.0}.get(s["rate"], 0.5)
    segs = ls.finalize_timings(raw, durations)
    total = ls.script_duration_seconds(segs, durations)
    expected = (config.LEAD_IN_S + config.TAIL_S
                + config.REPEAT_PAUSE_S + ls.recall_seconds(1.0)
                + 1.0 + 2 * 0.5)  # ES clip + instruction & EN clips at 0.5s
    assert total == pytest.approx(expected)


def test_entry_times_point_at_the_clips(monkeypatch):
    monkeypatch.setattr(config, "WILDCARD_PROBABILITY", 0.0)
    raw = ls.build_segments(make_entries(2), random.Random(5))
    durations = {(s["text"], s["voice"], s["rate"]):
                 1.0 if s["type"] == "es" else 0.5
                 for s in raw if s["type"] != "pause"}
    times = ls.entry_times(ls.finalize_timings(raw, durations), durations)
    first = config.LEAD_IN_S + 0.5
    meaning = 1.0 + ls.recall_seconds(1.0)
    step = meaning + 0.5 + config.REPEAT_PAUSE_S
    assert times == [pytest.approx((first, first + meaning)),
                     pytest.approx((first + step, first + step + meaning))]
