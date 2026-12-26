#!/usr/bin/env python3
"""Generate the Cadencia course: per-lesson mp3s + public manifest.

Usage:
    # phrase lessons only (default while data/words.json doesn't exist):
    python3 scripts/generate-lessons/generate.py

    # full course including word lessons (refuses without words.json):
    python3 scripts/generate-lessons/generate.py --words

Pipeline (docs/AUDIO-PIPELINE.md): build deterministic course -> lesson
scripts (segments + pauses) -> edge-tts clips cached by (text, voice,
rate) -> ffprobe-measured ES clip durations set recall pauses ->
ffmpeg stitch to one 64 kbps mono mp3 per lesson -> lessons.json.

Needs network access to the Azure neural voices edge-tts uses; no API
key. Clips are cached under .cache/tts/ so regeneration is cheap.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import random
import subprocess
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_DIR))

#: Upper bound for a single ffprobe call; a wedged ffprobe must fail
#: loudly instead of hanging lesson generation forever.
FFPROBE_TIMEOUT_S = 60.0

from pipeline import config, manifest as manifest_mod  # noqa: E402
from pipeline import course as course_mod  # noqa: E402
from pipeline import lesson_script, stitch, tts  # noqa: E402


def load_phrases() -> dict:
    return json.loads(config.PHRASES_PATH.read_text(encoding="utf-8"))


def load_words_or_none(wanted: bool) -> dict | None:
    if not config.WORDS_PATH.exists():
        if wanted:
            print(
                "error: word lessons require data/words.json, which does not "
                "exist yet.\n\nIt is BLOCKED pending corpus-coverage "
                "approval (docs/PLAN.md):\n"
                "  1. fetch lyrics   scripts/build-corpus/fetch-lyrics.py"
                "  (GENIUS_ACCESS_TOKEN)\n"
                "  2. review         data/corpus/coverage-report.md\n"
                "  3. get explicit coverage approval\n"
                "  4. build words    scripts/build-words.py --backbone … "
                "--confirm-corpus-coverage --write\n",
                file=sys.stderr)
            raise SystemExit(2)
        return None
    return json.loads(config.WORDS_PATH.read_text(encoding="utf-8"))


def probe_duration(path: Path) -> float:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "csv=p=0", str(path)],
            check=True, capture_output=True, text=True,
            timeout=FFPROBE_TIMEOUT_S).stdout.strip()
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"ffprobe timed out after {FFPROBE_TIMEOUT_S:.0f}s probing "
            f"{path} — is the file wedged/corrupt?"
        ) from exc
    return float(out)


def probe_audio_props(path: Path) -> dict:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a:0",
             "-show_entries", "stream=codec_name,sample_rate,channels,bit_rate",
             "-of", "json", str(path)],
            check=True, capture_output=True, text=True,
            timeout=FFPROBE_TIMEOUT_S).stdout
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"ffprobe timed out after {FFPROBE_TIMEOUT_S:.0f}s probing "
            f"{path} — is the file wedged/corrupt?"
        ) from exc
    stream = json.loads(out)["streams"][0]
    return stream


async def run(args) -> int:
    phrases_doc = load_phrases()
    words_doc = load_words_or_none(wanted=args.words)

    course = course_mod.build_course(phrases_doc, words_doc, seed=args.seed)
    kinds = [l.kind for l in course.lessons]
    n_phrase = kinds.count("phrases")
    n_word = kinds.count("words")
    print(f"course: {len(course.lessons)} lessons "
          f"({n_phrase} phrase, {n_word} word), seed={args.seed}")
    for note in course.notes:
        print(f"note: {note}")

    # 1. build all lesson scripts (voices assigned deterministically here)
    scripts: dict[str, list[dict]] = {}
    for spec in course.lessons:
        rng = random.Random(f"{args.seed}:{spec.id}")
        scripts[spec.id] = lesson_script.build_segments(spec.entries, rng)

    # 2. synthesize every unique clip once
    all_keys = sorted({k.cache_name(): k
                       for segs in scripts.values()
                       for k in lesson_script.clip_keys(segs)}.values(),
                      key=lambda k: k.cache_name())
    print(f"{len(all_keys)} unique clips to synthesize "
          f"(cache dir {config.TTS_CACHE_DIR})")
    synth = tts.ClipSynthesizer(cache_dir=config.TTS_CACHE_DIR)
    clips = await synth.ensure_all([(k.text, k.voice, k.rate)
                                    for k in all_keys])

    # 3. measure clip durations (ffprobe) -> finalize recall pauses.
    # Recall pauses read only the ES entries, but expected-duration math
    # needs EVERY clip measured, so probe all of them once here.
    durations_by_key: dict[tuple[str, str, str], float] = {}
    for key in clips:
        durations_by_key[key] = probe_duration(clips[key])
    finalized: dict[str, list[dict]] = {
        lid: lesson_script.finalize_timings(segs, durations_by_key)
        for lid, segs in scripts.items()}

    # 4. stitch one mp3 per lesson
    config.LESSONS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    durations: dict[str, float] = {}
    for spec in course.lessons:
        dst = config.LESSONS_OUT_DIR / f"{spec.id}.mp3"
        parts = stitch.lesson_parts(finalized[spec.id], clips)
        stitch.stitch(parts, dst)
        durations[spec.id] = probe_duration(dst)
        expected = lesson_script.script_duration_seconds(
            finalized[spec.id], durations_by_key)
        drift = abs(durations[spec.id] - expected)
        status = "ok" if drift < 1.5 else "DRIFT!"
        flag = ""
        if durations[spec.id] < config.LESSON_TARGET_MIN_S or \
                durations[spec.id] > config.LESSON_TARGET_MAX_S:
            flag = (" ⚠ outside duration target — tune RECALL_PAUSE_* / "
                    "REPEAT_PAUSE_S in pipeline/config.py")
        print(f"  {spec.id}: {durations[spec.id]:7.1f}s  "
              f"(expected {expected:.1f}s, drift {drift:.2f}s {status})"
              f"{flag}")

    # 5. manifest
    def intro_seconds(segments: list[dict]) -> float:
        opening = segments[0]
        return config.LEAD_IN_S + durations_by_key[
            (opening["text"], opening["voice"], opening["rate"])]

    intros = {lid: intro_seconds(segs) for lid, segs in finalized.items()}
    doc = manifest_mod.build_manifest(
        course, durations, intros,
        {lid: lesson_script.entry_times(segs, durations_by_key)
         for lid, segs in finalized.items()})
    manifest_mod.write_manifest(doc, config.LESSONS_MANIFEST_PATH)
    total_min = sum(durations.values()) / 60
    print(f"\nwrote {config.LESSONS_OUT_DIR}/lesson-*.mp3 and "
          f"{config.LESSONS_MANIFEST_PATH}")
    print(f"total audio: {total_min:.1f} min across {len(durations)} lessons")
    props = probe_audio_props(config.LESSONS_OUT_DIR / "lesson-01.mp3")
    print(f"lesson-01.mp3: {props.get('codec_name')} "
          f"{props.get('bit_rate', '?')} bps, {props.get('channels')}ch @ "
          f"{props.get('sample_rate')} Hz")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--words", action="store_true",
                    help="include word lessons (requires data/words.json)")
    ap.add_argument("--seed", type=int, default=config.SEED,
                    help=f"deterministic build seed (default {config.SEED})")
    args = ap.parse_args()
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
