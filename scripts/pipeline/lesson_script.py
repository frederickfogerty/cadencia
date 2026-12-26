"""Lesson JSON script: ordered segments + timing math (pure, testable).

Per entry the audio sequence is (docs/AUDIO-PIPELINE.md / PROJECT.md):

    [instruction] (ES clip) -> recall pause -> EN clip -> repeat pause

Recall pause is computed from the ACTUAL synthesized ES clip duration
(measured with ffprobe in stitch.py): base + ratio * duration, clamped.
Repeat pause is a fixed constant. All constants live in config.py.
"""

from __future__ import annotations

import random
from dataclasses import dataclass

from . import config


def recall_seconds(es_clip_duration_s: float) -> float:
    """Proportional to the actual spoken clip length, clamped."""
    s = (config.RECALL_PAUSE_BASE_S
         + config.RECALL_PAUSE_RATIO * es_clip_duration_s)
    return round(min(max(s, config.RECALL_PAUSE_MIN_S),
                     config.RECALL_PAUSE_MAX_S), 2)


@dataclass
class ClipKey:
    text: str
    voice: str
    rate: str

    def cache_name(self) -> str:
        import hashlib
        h = hashlib.sha256(
            f"{self.voice}\n{self.rate}\n{self.text}".encode("utf-8")).hexdigest()
        return f"{h[:32]}-{_slug(self.voice)}.mp3"


def _slug(s: str) -> str:
    import re
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-")[:40]


def build_segments(lesson_entries: list, rng: random.Random) -> list[dict]:
    """Ordered segment list; recall pause seconds filled by finalize_timings.

    Voice assignment happens here so it is part of the deterministic seed:
    - Spanish segments draw from the rotating bank (ADR-0002)
    - English segments are the Ryan narrator unless the wildcard roll hits
    """
    segments: list[dict] = [{
        "type": "instruction", "lang": "en",
        "text": config.INSTRUCTION_TEXT,
        "voice": _en_voice(rng), "rate": config.EN_RATE,
    }]
    for e in lesson_entries:
        segments.append({
            "type": "es", "lang": "es", "entryId": e.id,
            "text": e.es, "voice": rng.choice(config.ES_VOICE_BANK),
            "rate": config.ES_RATE,
        })
        segments.append({"type": "pause", "kind": "recall", "seconds": None})
        segments.append({
            "type": "en", "lang": "en", "entryId": e.id,
            "text": e.en, "voice": _en_voice(rng), "rate": config.EN_RATE,
        })
        segments.append({"type": "pause", "kind": "repeat",
                         "seconds": config.REPEAT_PAUSE_S})
    return segments


def _en_voice(rng: random.Random) -> str:
    if rng.random() < config.WILDCARD_PROBABILITY:
        return rng.choice(config.WILDCARD_EN_VOICES)
    return config.NARRATOR


def finalize_timings(segments: list[dict],
                     durations: dict[tuple[str, str, str], float]) -> list[dict]:
    """Fill every recall pause from its preceding ES clip's real duration."""
    out: list[dict] = []
    pending_es: dict | None = None
    for seg in segments:
        seg = dict(seg)
        if seg["type"] == "es":
            pending_es = seg
            dur = durations.get(
                (seg["text"], seg["voice"], seg["rate"]), None)
            if dur is None:
                raise KeyError(
                    f"no measured duration for ES clip "
                    f"{(seg['text'], seg['voice'], seg['rate'])}")
            seg["clipSeconds"] = round(dur, 3)
        elif seg["type"] == "pause" and seg.get("kind") == "recall":
            if pending_es is None:
                raise ValueError("recall pause without a preceding es segment")
            seg["seconds"] = recall_seconds(pending_es["clipSeconds"])
            pending_es = None
        out.append(seg)
    return out


def script_duration_seconds(segments: list[dict],
                            clip_durations: dict[tuple[str, str, str], float],
                            ) -> float:
    """Expected stitched length incl. lead-in/tail safety margins."""
    total = config.LEAD_IN_S + config.TAIL_S
    for seg in segments:
        if seg["type"] == "pause":
            total += seg["seconds"]
        else:
            key = (seg["text"], seg["voice"], seg["rate"])
            if key not in clip_durations:
                raise KeyError(
                    f"no measured duration for clip {key} "
                    f"(pass ffprobe durations for EVERY clip, not just ES)")
            total += clip_durations[key]
    return total


def entry_times(segments: list[dict],
                clip_durations: dict[tuple[str, str, str], float],
                ) -> list[tuple[float, float]]:
    """Where each entry's Spanish and English clips begin, in lesson order."""
    now = config.LEAD_IN_S
    starts: dict[str, list[float]] = {"es": [], "en": []}
    for seg in segments:
        if seg["type"] in starts:
            starts[seg["type"]].append(now)
        now += (seg["seconds"] if seg["type"] == "pause" else
                clip_durations[(seg["text"], seg["voice"], seg["rate"])])
    return list(zip(starts["es"], starts["en"], strict=True))


def clip_keys(segments: list[dict]) -> list[ClipKey]:
    seen: dict[str, ClipKey] = {}
    for seg in segments:
        if seg["type"] != "pause":
            key = ClipKey(seg["text"], seg["voice"], seg["rate"])
            seen.setdefault(key.cache_name(), key)
    return list(seen.values())
