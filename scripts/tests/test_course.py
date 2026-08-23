"""Course-selection tests: determinism, phrase/word split, review ladder."""

import json

import pytest

from pipeline import config
from pipeline import course as course_mod
from pipeline.course import ReviewScheduler, build_course


@pytest.fixture
def phrases_doc():
    # the REAL versioned phrase list — stable, committed data
    return json.loads(config.PHRASES_PATH.read_text(encoding="utf-8"))


def make_words_doc(n=60):
    return {"entries": [
        {"id": f"word-w{i:03d}", "es": f"palabra{i}", "en": f"thing {i}",
         "pos": "word"} for i in range(n)]}


# --- phrase lessons -----------------------------------------------------------


def test_phrase_lessons_split_file_order_with_spares(phrases_doc):
    total = len(phrases_doc["phrases"])  # 40 entries
    course = build_course(phrases_doc, None)
    phrase_lessons = [l for l in course.lessons if l.kind == "phrases"]
    assert len(phrase_lessons) == 3
    taught = [e for l in phrase_lessons for e in l.entries]
    assert len(taught) == 36  # first 36 entries in file order...
    flat = [p["es"] for p in phrases_doc["phrases"][:36]]
    # ...membership follows file order; within-lesson ORDER is the seeded
    # fresh shuffle, so compare as sets per contiguous 12-entry chunk.
    assert sorted(e.es for e in taught) == sorted(flat)
    for i, lesson in enumerate(phrase_lessons):
        chunk = phrases_doc["phrases"][i * config.PHRASES_PER_LESSON:
                                        (i + 1) * config.PHRASES_PER_LESSON]
        assert sorted(e.es for e in lesson.entries) == \
            sorted(p["es"] for p in chunk)
    assert [len(l.entries) for l in phrase_lessons] == [12, 12, 12]
    assert len(course.spare_entries) == total - 36 == 4


def test_selection_is_deterministic(phrases_doc):
    c1 = build_course(phrases_doc, make_words_doc(), seed=config.SEED)
    c2 = build_course(phrases_doc, make_words_doc(), seed=config.SEED)

    def dump(c):
        return [[l.id, l.kind, [e.id for e in l.entries]] for l in c.lessons]

    assert dump(c1) == dump(c2)
    assert c1.seed == c2.seed == config.SEED


def test_seed_changes_shuffle_but_not_membership(phrases_doc):
    c1 = build_course(phrases_doc, None, seed=1)
    c2 = build_course(phrases_doc, None, seed=2)
    m1 = [[e.id for e in sorted(l.entries, key=lambda e: e.id)]
          for l in c1.lessons]
    m2 = [[e.id for e in sorted(l.entries, key=lambda e: e.id)]
          for l in c2.lessons]
    assert m1 == m2  # same membership...
    o1 = [[e.id for e in l.entries] for l in c1.lessons]
    o2 = [[e.id for e in l.entries] for l in c2.lessons]
    assert o1 != o2  # ...different within-lesson order


# --- review scheduler ----------------------------------------------------------


def test_review_ladder_gaps_are_1_3_7_14():
    s = ReviewScheduler()
    s.introduce("a", day=1)
    assert s.due_day["a"] == 2  # gap 1
    s.review("a", day=2)
    assert s.due_day["a"] == 5  # gap 3
    s.review("a", day=5)
    assert s.due_day["a"] == 12  # gap 7
    s.review("a", day=12)
    assert s.due_day["a"] == 26  # gap 14
    s.review("a", day=26)
    assert s.due_day["a"] == 40  # stays at 14


def test_pick_prefers_due_then_stale_fill_excluding_new():
    s = ReviewScheduler()
    s.introduce("early", day=1)   # due day 2
    s.introduce("late", day=10)   # due day 11
    # day 11: both due; earliest-due first
    assert s.pick(2, day=11, exclude=set()) == ["early", "late"]
    # nothing new becomes due by day 20 beyond these; stale fill covers rest
    picks = s.pick(5, day=20, exclude={"newbie"})
    assert "newbie" not in picks
    assert picks[:2] == ["early", "late"]
    assert len(picks) == 2  # no other candidates exist


# --- word lessons ----------------------------------------------------------------


def test_word_lessons_composition(phrases_doc):
    words = make_words_doc(n=50)
    course = build_course(phrases_doc, words)
    word_lessons = [l for l in course.lessons if l.kind == "words"]
    assert len(word_lessons) == 4  # 15+15+15+5 new across 4 lessons
    assert [len(l.entries) for l in word_lessons] == [20, 20, 20, 10]

    taught = {e.id for l in course.lessons if l.kind == "phrases"
              for e in l.entries}
    for i, lesson in enumerate(word_lessons):
        ids = [e.id for e in lesson.entries]
        assert len(ids) == len(set(ids))  # never the same entry twice
        expected_new = {w["id"] for w in words["entries"][i * 15:(i + 1) * 15]}
        assert expected_new <= set(ids)  # all 15 new present...
        for eid in ids:
            assert eid in taught or eid in expected_new  # ...rest are reviews
        taught |= set(ids)
    # every previously-taught entry (all phrase lessons) + every word
    # eventually appears; nothing outside those sets ever does (no spares)
    phrase_ids = {e.id for l in course.lessons if l.kind == "phrases"
                  for e in l.entries}
    assert taught == phrase_ids | {w["id"] for w in words["entries"]}


def test_no_words_doc_means_phrase_lessons_only(phrases_doc):
    course = build_course(phrases_doc, None)
    assert all(l.kind == "phrases" for l in course.lessons)
    assert any("words.json" in n for n in course.notes)
