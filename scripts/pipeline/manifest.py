"""public/audio/lessons.json manifest — the app-facing contract.

Schema (consumed by src/ per docs/AUDIO-PIPELINE.md):

{
  "version": 1,
  "course": {
    "id": "cadencia-v1",
    "title": "...",
    "seed": 20260808,
    "totalLessons": N,
    "spareEntryIds": ["phrase-x", ...],   // taught later or never
    "notes": ["...", ...]
  },
  "lessons": [
    {
      "id": "lesson-01",
      "index": 1,                        // course order, 1-based
      "kind": "phrases" | "words",
      "title": "Salsa Phrases — Jaleos & Calls",
      "durationSeconds": 321.4,          // ffprobe-measured mp3 duration
      "introSeconds": 11.5,              // where the first entry begins
      "audioPath": "/audio/lessons/lesson-01.mp3",
      "entries": [                        // playback + reveal-chip order
        {"id": "...", "es": "...", "en": "...", "pos": "...",
         "tags": [...], "fact": "...",    // tags/fact optional
         "startSeconds": 11.5,            // where its Spanish begins
         "meaningSeconds": 16.8}          // where its English begins
      ]
    }
  ]
}
"""

from __future__ import annotations

import json
import re

MANIFEST_VERSION = 1


def build_manifest(course, lesson_durations: dict[str, float],
                   intro_seconds: dict[str, float],
                   entry_times: dict[str, list[tuple[float, float]]]) -> dict:
    lessons = []
    for spec in course.lessons:
        lessons.append({
            "id": spec.id,
            "index": spec.index,
            "kind": spec.kind,
            "title": spec.title,
            "durationSeconds": round(lesson_durations[spec.id], 2),
            "introSeconds": round(intro_seconds[spec.id], 2),
            "audioPath": f"/audio/lessons/{spec.id}.mp3",
            "entries": [
                {**e.public(), "startSeconds": round(es, 2),
                 "meaningSeconds": round(en, 2)}
                for e, (es, en) in zip(spec.entries, entry_times[spec.id],
                                       strict=True)],
        })
    return {
        "version": MANIFEST_VERSION,
        "course": {
            "id": "cadencia-v1",
            "title": "Cadencia — salsa Spanish by ear",
            "seed": course.seed,
            "totalLessons": len(course.lessons),
            "spareEntryIds": [e.id for e in course.spare_entries],
            "notes": list(course.notes),
        },
        "lessons": lessons,
    }


def validate_manifest(doc: dict) -> list[str]:
    """Return a list of shape problems (empty == valid)."""
    errors: list[str] = []
    if doc.get("version") != MANIFEST_VERSION:
        errors.append("version must be 1")
    course = doc.get("course") or {}
    for key in ("id", "title", "seed", "totalLessons"):
        if key not in course:
            errors.append(f"course.{key} missing")
    lessons = doc.get("lessons")
    if not isinstance(lessons, list) or not lessons:
        errors.append("lessons must be a non-empty list")
        return errors
    seen_ids: set[str] = set()
    for i, lesson in enumerate(lessons):
        lid = lesson.get("id", f"<lesson {i}>")
        for key in ("id", "index", "kind", "title", "durationSeconds",
                    "introSeconds", "audioPath", "entries"):
            if key not in lesson:
                errors.append(f"{lid}: missing {key}")
        if lid in seen_ids:
            errors.append(f"duplicate lesson id {lid}")
        seen_ids.add(lid)
        if not re.fullmatch(r"lesson-\d{2}", str(lid)):
            errors.append(f"{lid}: id must match lesson-NN")
        if lesson.get("kind") not in ("phrases", "words"):
            errors.append(f"{lid}: kind must be phrases|words")
        path = lesson.get("audioPath", "")
        if not re.fullmatch(r"/audio/lessons/lesson-\d{2}\.mp3", str(path)):
            errors.append(f"{lid}: bad audioPath {path!r}")
        entries = lesson.get("entries")
        if not isinstance(entries, list) or not entries:
            errors.append(f"{lid}: entries must be non-empty")
            continue
        for e in entries:
            if not all(k in e for k in ("id", "es", "en", "pos",
                                        "startSeconds", "meaningSeconds")):
                errors.append(f"{lid}: entry missing required keys: {e}")
    if course.get("totalLessons") != len(lessons):
        errors.append("course.totalLessons does not match lessons length")
    return errors


def write_manifest(doc: dict, path) -> None:
    errors = validate_manifest(doc)
    if errors:
        raise ValueError("invalid manifest: " + "; ".join(errors))
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n",
                    encoding="utf-8")
