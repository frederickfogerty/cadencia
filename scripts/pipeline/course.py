"""Course selection — deterministic from data (docs/AUDIO-PIPELINE.md).

Course shape: 3 phrase lessons x 12 entries (data/phrases.json file order,
first 36; the remaining 4 are spares recorded in the manifest), then N
word lessons of 20 entries (15 new + 5 review) drawn from data/words.json
in its blended-frequency order.

Review slots use a build-time SIMULATION of the SRS ladder (~1/3/7/14
days since last seen, one lesson per simulated day). v1 note (docs/
PLAN.md): lesson-end grading updates on-device progress but does NOT
change membership of pre-generated lesson audio — "missed-first"
reordering is therefore a v2 concern and is deliberately not modelled
here.

Everything is seeded from config.SEED: same inputs -> same lesson
membership AND same within-lesson order. Regeneration is cheap and
byte-stable modulo TTS encoder noise.
"""

from __future__ import annotations

import random
import re
import unicodedata
from dataclasses import dataclass, field

from . import config


def slug_id(es: str, prefix: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-",
                  unicodedata.normalize("NFC", es).casefold()).strip("-")
    base = base or "entry"
    eid, n = f"{prefix}-{base}", 2
    while eid in taken:
        eid = f"{prefix}-{base}-{n}"
        n += 1
    taken.add(eid)
    return eid


@dataclass
class Entry:
    id: str
    es: str
    en: str
    pos: str = "word"
    tags: list | None = None
    fact: str | None = None

    def public(self) -> dict:
        d = {"id": self.id, "es": self.es, "en": self.en, "pos": self.pos}
        if self.tags:
            d["tags"] = self.tags
        if self.fact:
            d["fact"] = self.fact
        return d


@dataclass
class LessonSpec:
    id: str
    index: int  # 1-based course position
    kind: str  # "phrases" | "words"
    title: str
    entries: list[Entry] = field(default_factory=list)


@dataclass
class Course:
    seed: int
    lessons: list[LessonSpec] = field(default_factory=list)
    spare_entries: list[Entry] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


# --- Review scheduler (build-time SRS simulation) -----------------------------


class ReviewScheduler:
    """Simulated days + the ~1/3/7/14 interval ladder.

    - introduce(id, day): entry taught today; due after LADDER[0] days.
    - review(id, day): n-th viewing; next gap = LADDER[min(n-1, last)].
      Gaps therefore run 1, 3, 7, 14, 14, ... days.
    - pick(n, day, exclude): due entries first (earliest due day, then
      oldest last_seen, then id — all deterministic), topped up with the
      longest-not-seen entries so lessons always carry REVIEW slots even
      when nothing is technically due yet.
    """

    def __init__(self, ladder: list[int] | None = None):
        self.ladder = ladder or list(config.REVIEW_LADDER_DAYS)
        self.last_seen: dict[str, int] = {}
        self.times_seen: dict[str, int] = {}
        self.due_day: dict[str, int] = {}

    def introduce(self, entry_id: str, day: int) -> None:
        self.last_seen[entry_id] = day
        self.times_seen[entry_id] = 1
        self.due_day[entry_id] = day + self.ladder[0]

    def review(self, entry_id: str, day: int) -> None:
        n = self.times_seen.get(entry_id, 0) + 1
        self.last_seen[entry_id] = day
        self.times_seen[entry_id] = n
        gap = self.ladder[min(n - 1, len(self.ladder) - 1)]
        self.due_day[entry_id] = day + gap

    def due(self, day: int) -> list[str]:
        overdue = [eid for eid, d in self.due_day.items() if d <= day]
        return sorted(overdue,
                      key=lambda e: (self.due_day[e], self.last_seen[e], e))

    def pick(self, n: int, day: int, exclude: set[str]) -> list[str]:
        """n review ids: interval-due first, then most stale."""
        picks: list[str] = []
        for eid in self.due(day):
            if len(picks) == n:
                break
            if eid not in exclude:
                picks.append(eid)
        if len(picks) < n:
            stale = sorted(
                (e for e in self.last_seen
                 if e not in exclude and e not in picks),
                key=lambda e: (self.last_seen[e], e))
            picks += stale[: n - len(picks)]
        return picks


# --- Course assembly -----------------------------------------------------------


def normalize_phrase(p: dict, taken: set[str]) -> Entry:
    return Entry(
        id=slug_id(p["es"], "phrase", taken),
        es=p["es"], en=p["en"],
        pos="phrase",
        tags=list(p.get("tags", [])) or None,
        fact=p.get("fact"),
    )


def normalize_word(w: dict, taken: set[str]) -> Entry:
    return Entry(
        id=w["id"] if w.get("id") else slug_id(w["es"], "word", taken),
        es=w["es"], en=w.get("en", ""),
        pos=w.get("pos", "word"),
        tags=list(w.get("tags", [])) or None,
        fact=w.get("fact"),
    )


def build_course(phrases_doc: dict, words_doc: dict | None,
                 seed: int = config.SEED) -> Course:
    """Deterministic course. Word lessons require a words doc; without one
    the course contains only the phrase lessons (the generator refuses to
    emit word lessons unless data/words.json exists)."""
    course = Course(seed=seed)
    taken: set[str] = set()
    rng = random.Random(seed)

    phrases = [normalize_phrase(p, taken) for p in phrases_doc["phrases"]]
    # full lessons only; any remainder becomes spares (40 -> 3x12 + 4 spares)
    phrase_lessons_n = len(phrases) // config.PHRASES_PER_LESSON
    full_phrases = phrases[: phrase_lessons_n * config.PHRASES_PER_LESSON]

    for i in range(phrase_lessons_n):
        chunk = full_phrases[i * config.PHRASES_PER_LESSON:
                             (i + 1) * config.PHRASES_PER_LESSON]
        shuffled = list(chunk)
        rng.shuffle(shuffled)  # fresh shuffle per lesson, seeded
        course.lessons.append(LessonSpec(
            id=f"lesson-{i + 1:02d}", index=i + 1, kind="phrases",
            title=_phrase_title(i), entries=shuffled))

    course.spare_entries = phrases[len(full_phrases):]
    if course.spare_entries:
        course.notes.append(
            f"{len(course.spare_entries)} spare phrases beyond the "
            f"{len(full_phrases)} taught ({', '.join(e.es for e in course.spare_entries)}).")

    if words_doc is None:
        course.notes.append(
            "No word lessons: data/words.json does not exist yet.")
        return course

    # word lessons: 15 new + 5 review, reviews simulated on an SRS clock.
    # Reviews may draw from EVERYTHING previously taught (docs/AUDIO-
    # PIPELINE.md), so the id->entry index spans phrases as well as words.
    words = [normalize_word(w, taken) for w in words_doc["entries"]]
    by_id = {e.id: e for e in phrases}
    by_id.update({e.id: e for e in words})
    sched = ReviewScheduler()
    sim_day = phrase_lessons_n * config.DAYS_PER_LESSON
    for entry in full_phrases:
        sched.introduce(entry.id, sim_day)

    pool = [w for w in words]
    lesson_no = phrase_lessons_n
    while pool:
        lesson_no += 1
        sim_day += config.DAYS_PER_LESSON
        new = pool[: config.NEW_PER_WORD_LESSON]
        pool = pool[len(new):]
        exclude = {e.id for e in new}
        review_ids = sched.pick(config.REVIEW_PER_WORD_LESSON, sim_day, exclude)
        for e in new:
            sched.introduce(e.id, sim_day)
        for rid in review_ids:
            sched.review(rid, sim_day)
        members = [by_id[r] for r in review_ids] + list(new)
        rng.shuffle(members)
        course.lessons.append(LessonSpec(
            id=f"lesson-{lesson_no:02d}", index=lesson_no, kind="words",
            title=f"Salsa Words {lesson_no - phrase_lessons_n}",
            entries=members))

    course.notes.append(
        "v1 grading does not change pre-generated audio membership; "
        "review slots follow a build-time simulated 1/3/7/14-day ladder "
        "(missed-first reordering is a v2 concern).")
    return course


def _phrase_title(i: int) -> str:
    titles = ["Salsa Phrases — Jaleos & Calls",
              "Salsa Phrases — Street & Dance Floor",
              "Salsa Phrases — Musical Structure"]
    return titles[i] if i < len(titles) else f"Salsa Phrases {i + 1}"
