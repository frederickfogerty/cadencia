#!/usr/bin/env python3
"""Record every song word and title, and write the catalog the app reads.

Usage:
    python3 scripts/generate-clips.py

Reads data/song-words.json and data/songs.json; writes to public/audio/clips/
one Spanish and one English MP3 per word, the title of each song and the lines
that open and close a lesson, and then public/audio/songs.json.
Clips of words that are gone are removed. Voices follow ADR 0002: each word
and title gets one voice of the Spanish bank, so a lesson has many speakers.
"""

from __future__ import annotations

import asyncio
import json
import random
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import clips, config, songs, tts  # noqa: E402


def narrator(text: str) -> tuple[str, str, str]:
    return (text, config.NARRATOR, config.EN_RATE)


def spanish(text: str, clip_id: str) -> tuple[str, str, str]:
    rng = random.Random(f"{config.SEED}:{clip_id}")
    return (text, rng.choice(config.ES_VOICE_BANK), config.ES_RATE)


def catalog_timing(instruction_seconds: float, outro_seconds: float) -> dict:
    return {
        "leadInSeconds": config.LEAD_IN_S,
        "tailSeconds": config.TAIL_S,
        "recallRatio": config.RECALL_PAUSE_RATIO,
        "recallMinSeconds": config.RECALL_PAUSE_MIN_S,
        "recallMaxSeconds": config.RECALL_PAUSE_MAX_S,
        "repeatSeconds": config.REPEAT_PAUSE_S,
        "instructionSeconds": instruction_seconds,
        "outroSeconds": outro_seconds,
    }


async def run() -> int:
    words = json.loads(
        config.SONG_WORDS_PATH.read_text(encoding="utf-8"))["words"]
    song_list = json.loads(
        config.SONGS_PATH.read_text(encoding="utf-8"))["songs"]
    used = {wid for song in song_list for wid in song["words"]}
    words = [w for w in words if songs.word_id(w) in used]

    wanted = {
        "instruction": narrator(config.INSTRUCTION_TEXT),
        "outro-listen": narrator(config.OUTRO_LISTEN_TEXT),
        "outro-recognise": narrator(config.OUTRO_RECOGNISE_TEXT),
    }
    for word in words:
        wid = songs.word_id(word)
        wanted[f"{wid}-es"] = spanish(word["es"], wid)
        wanted[f"{wid}-en"] = narrator(word["en"])
    for song in song_list:
        wanted[f"title-{song['id']}"] = spanish(song["title"], song["id"])

    print(f"{len(words)} words, {len(wanted)} recordings")
    recorded = await tts.ClipSynthesizer().ensure_all(
        sorted(set(wanted.values())), progress_every=100)

    config.CLIPS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    lengths: dict[str, float] = {}
    for name, key in wanted.items():
        data = clips.encode_clip(recorded[key])
        (config.CLIPS_OUT_DIR / f"{name}.mp3").write_bytes(data)
        lengths[name] = clips.seconds(data)
    (config.CLIPS_OUT_DIR / "silence.mp3").write_bytes(clips.silent_frame())
    for old in config.CLIPS_OUT_DIR.glob("*.mp3"):
        if old.stem not in wanted and old.stem != "silence":
            old.unlink()

    catalog = {
        "version": 1,
        "timing": catalog_timing(
            lengths["instruction"],
            round(lengths["outro-listen"] + lengths["outro-recognise"], 3)),
        "words": [{
            "id": wid, "es": word["es"], "en": word["en"],
            "esSeconds": lengths[f"{wid}-es"],
            "enSeconds": lengths[f"{wid}-en"],
        } for word in words for wid in [songs.word_id(word)]],
        "songs": [{
            **song, "titleSeconds": lengths[f"title-{song['id']}"],
        } for song in song_list],
    }
    config.SONG_CATALOG_PATH.write_text(
        json.dumps(catalog, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8")
    size = sum(f.stat().st_size for f in config.CLIPS_OUT_DIR.glob("*.mp3"))
    print(f"wrote {config.SONG_CATALOG_PATH} and {size / 1e6:.1f} MB of clips")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run()))
