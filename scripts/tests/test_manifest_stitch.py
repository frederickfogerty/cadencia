"""Manifest schema tests + stitch/TTS cache behavior (ffmpeg integration)."""

import json
import subprocess
import wave
from pathlib import Path

import pytest

from pipeline import config
from pipeline import course as course_mod
from pipeline import manifest as m
from pipeline import stitch
from pipeline.tts import ClipSynthesizer, MIN_VALID_MP3_BYTES


@pytest.fixture
def manifest_doc():
    import json as _json
    phrases = _json.loads(
        config.PHRASES_PATH.read_text(encoding="utf-8"))
    words = {"entries": [
        {"id": f"word-w{i}", "es": f"p{i}", "en": f"t{i}"} for i in range(20)]}
    course = course_mod.build_course(phrases, words)
    durations = {l.id: 321.5 for l in course.lessons}
    intros = {l.id: 11.5 for l in course.lessons}
    times = {l.id: [(11.5 + 14 * i, 17.0 + 14 * i)
                    for i in range(len(l.entries))] for l in course.lessons}
    return m.build_manifest(course, durations, intros, times), course


def test_manifest_shape_and_course_order(manifest_doc):
    doc, course = manifest_doc
    assert doc["version"] == 1
    assert [l["index"] for l in doc["lessons"]] == list(
        range(1, len(course.lessons) + 1))
    assert doc["course"]["totalLessons"] == len(doc["lessons"])
    first = doc["lessons"][0]
    assert first["kind"] == "phrases"
    assert len(first["entries"]) == config.PHRASES_PER_LESSON
    assert set(first["entries"][0]) >= {"id", "es", "en", "pos"}
    assert first["audioPath"] == "/audio/lessons/lesson-01.mp3"
    assert first["durationSeconds"] == 321.5
    assert first["introSeconds"] == 11.5
    assert first["entries"][1]["startSeconds"] == 25.5
    assert first["entries"][1]["meaningSeconds"] == 31.0
    assert m.validate_manifest(doc) == []


def test_manifest_spare_ids_and_notes(manifest_doc):
    doc, _ = manifest_doc
    assert len(doc["course"]["spareEntryIds"]) == 4
    assert any("words.json" in n or "v1 grading" in n
               for n in doc["course"]["notes"])


def test_manifest_validator_catches_breakage(manifest_doc):
    doc, _ = manifest_doc
    broken = json.loads(json.dumps(doc))
    broken["version"] = 2
    broken["lessons"][0]["audioPath"] = "/somewhere-else.mp3"
    del broken["lessons"][1]["durationSeconds"]
    broken["lessons"][2]["kind"] = "phrased"
    broken["course"]["totalLessons"] = 999
    errors = m.validate_manifest(broken)
    assert any("version" in e for e in errors)
    assert any("audioPath" in e for e in errors)
    assert any("durationSeconds" in e for e in errors)
    assert any("kind" in e for e in errors)
    assert any("totalLessons" in e for e in errors)

    with pytest.raises(ValueError):
        m.write_manifest(broken, path=None)  # refuses invalid docs


# --- TTS cache ---------------------------------------------------------------------


def test_clip_cache_reuse_and_retry(tmp_path):
    calls = []

    async def fake_synth(text, voice, rate, dst):
        calls.append((text, voice))
        dst.write_bytes(b"x" * 2048)  # a "valid" clip

    synth = ClipSynthesizer(cache_dir=tmp_path, synth=fake_synth)
    p1 = asyncio_run(synth.ensure_clip("hola", "es-CU-BelkysNeural", "-10%"))
    assert p1.exists() and calls == [("hola", "es-CU-BelkysNeural")]
    # second call with same key: served from cache, no new synthesis
    p2 = asyncio_run(synth.ensure_clip("hola", "es-CU-BelkysNeural", "-10%"))
    assert p1 == p2 and len(calls) == 1
    # different rate -> different cache entry
    asyncio_run(synth.ensure_clip("hola", "es-CU-BelkysNeural", "+0%"))
    assert len(calls) == 2 and len(list(tmp_path.iterdir())) == 2


def test_clip_cache_rejects_and_retries_tiny_files(tmp_path):
    attempts = []

    async def flaky(text, voice, rate, dst):
        attempts.append(1)
        if len(attempts) < 2:
            dst.write_bytes(b"")  # simulate edge-tts failure
        else:
            dst.write_bytes(b"x" * MIN_VALID_MP3_BYTES + b"!")

    synth = ClipSynthesizer(cache_dir=tmp_path, synth=flaky, attempts=3)
    dst = asyncio_run(synth.ensure_clip("adios", "es-MX-JorgeNeural", "-10%"))
    assert len(attempts) == 2
    assert dst.stat().st_size > MIN_VALID_MP3_BYTES


def test_clip_cache_exhausts_attempts(tmp_path):
    async def always_fail(text, voice, rate, dst):
        raise ConnectionError("network down")

    synth = ClipSynthesizer(cache_dir=tmp_path, synth=always_fail, attempts=2)
    with pytest.raises(RuntimeError, match="edge-tts failed"):
        asyncio_run(synth.ensure_clip("x", "v", "-10%"))


def asyncio_run(coro):
    import asyncio
    return asyncio.run(coro)


# --- stitch (ffmpeg integration) ------------------------------------------------------


def make_wav(path: Path, seconds: float, freq_hz: int = 440) -> None:
    rate = 24000
    frames = int(rate * seconds)
    import math
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(
            int(12000 * math.sin(2 * math.pi * freq_hz * i / rate)
                ).to_bytes(2, "little", signed=True)
            for i in range(frames)))


def test_stitch_produces_64kbps_mono_mp3_with_expected_duration(tmp_path):
    clip_a, clip_b = tmp_path / "a.wav", tmp_path / "b.wav"
    make_wav(clip_a, 1.0)
    make_wav(clip_b, 0.5)
    parts = [stitch.Part("silence", seconds=config.LEAD_IN_S),
             stitch.Part("clip", path=clip_a),
             stitch.Part("silence", seconds=config.REPEAT_PAUSE_S),
             stitch.Part("clip", path=clip_b),
             stitch.Part("silence", seconds=config.TAIL_S)]
    dst = tmp_path / "lesson-test.mp3"
    stitch.stitch(parts, dst)

    expected = (config.LEAD_IN_S + config.TAIL_S + config.REPEAT_PAUSE_S
                + 1.0 + 0.5)
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
         "stream=codec_name,sample_rate,channels,bit_rate",
         "-show_entries", "format=duration", "-of", "json", str(dst)],
        check=True, capture_output=True, text=True).stdout
    probe = json.loads(out)
    stream = probe["streams"][0]
    duration = float(probe["format"]["duration"])
    assert abs(duration - expected) < 1.0  # mp3 padding tolerance
    assert stream["codec_name"] == "mp3"
    assert stream["channels"] == 1
    assert stream["sample_rate"] == str(config.SAMPLE_RATE_HZ)
    assert int(stream["bit_rate"]) // 1000 == config.MP3_BITRATE_KBPS
