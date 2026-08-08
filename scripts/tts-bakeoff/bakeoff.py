#!/usr/bin/env python3
"""TTS bake-off: generate comparable lesson clips across engines.

Usage:
    python3 bakeoff.py edge                  # keyless, always runnable
    python3 bakeoff.py openai                # needs OPENAI_API_KEY
    python3 bakeoff.py google                # needs GOOGLE_APPLICATION_CREDENTIALS
    python3 bakeoff.py elevenlabs            # needs ELEVENLABS_API_KEY
    python3 bakeoff.py all

Every engine produces, under output/<engine>/:
  words/            one mp3 per test word + the instruction snippet
  lesson-stitched.mp3   per-word clips + formula-computed silences, concatenated
  lesson-single.mp3     whole lesson in one synthesis call (engines that support
                        multi-voice or multilingual single-voice generation)

All output is normalized to 24 kHz mono 64 kbps mp3 for fair listening tests.
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / "output"


def load_dotenv() -> None:
    """Load KEY=value lines from the repo-root .env (already gitignored)."""
    env_file = ROOT.parents[1] / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()

# --- Test corpus (fixed across engines) -------------------------------------

INSTRUCTION = (
    "You will hear a Spanish word. Think of the English translation. "
    "You will then hear the correct translation. Finally, say the English "
    "translation out loud."
)
WORDS = [  # (spanish, english, syllables)
    ("corazón", "heart", 3),
    ("bailar", "to dance", 2),
    ("sabor", "flavor", 2),
]
ES_RATE = "-10%"  # learner-friendly Spanish rate, per Q2.4
EN_RATE = "+0%"


def recall_pause(syllables: int) -> float:
    return 1.2 + 0.35 * syllables  # Q5 formula


REPEAT_PAUSE = 2.5

# --- ffmpeg helpers ----------------------------------------------------------


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, capture_output=True)


def to_wav(src: Path, dst: Path) -> Path:
    run(["ffmpeg", "-y", "-i", str(src), "-ar", "24000", "-ac", "1", str(dst)])
    return dst


def silence(dst: Path, seconds: float) -> Path:
    run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
         "-t", f"{seconds:.3f}", str(dst)])
    return dst


def concat_encode(parts: list[Path], dst: Path) -> None:
    """Concatenate wav parts and encode once to 64 kbps mono mp3."""
    lst = dst.with_suffix(".txt")
    lst.write_text("".join(f"file '{p.resolve()}'\n" for p in parts))
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
         "-codec:a", "libmp3lame", "-b:a", "64k", "-ac", "1", "-ar", "24000",
         str(dst)])
    lst.unlink()


def stitch_lesson(word_audio: dict[str, Path], en_audio: dict[str, Path],
                  instruction_audio: Path, dst: Path) -> None:
    """Assemble a mini-lesson from per-segment audio + computed silences."""
    tmp = dst.parent / "_tmp"
    tmp.mkdir(exist_ok=True)
    parts = [to_wav(instruction_audio, tmp / "instruction.wav")]
    for i, (es, en, syl) in enumerate(WORDS):
        parts.append(to_wav(word_audio[es], tmp / f"es{i}.wav"))
        parts.append(silence(tmp / f"recall{i}.wav", recall_pause(syl)))
        parts.append(to_wav(en_audio[en], tmp / f"en{i}.wav"))
        parts.append(silence(tmp / f"repeat{i}.wav", REPEAT_PAUSE))
    concat_encode(parts, dst)
    for f in tmp.iterdir():
        f.unlink()
    tmp.rmdir()

# --- Engine: edge-tts (keyless) ----------------------------------------------

EDGE_ES_VOICES = ["es-MX-DaliaNeural", "es-US-PalomaNeural", "es-MX-JorgeNeural"]
EDGE_EN_VOICE = "en-US-GuyNeural"
EDGE_MULTILINGUAL = "en-US-AvaMultilingualNeural"  # one voice, both languages


def edge_synth(text: str, voice: str, rate: str, dst: Path) -> None:
    import edge_tts

    async def _go() -> None:
        await edge_tts.Communicate(text, voice, rate=rate).save(str(dst))

    asyncio.run(_go())


def run_edge(base: Path) -> None:
    words_dir = base / "words"
    words_dir.mkdir(parents=True, exist_ok=True)
    for voice in EDGE_ES_VOICES:
        for es, _, _ in WORDS:
            edge_synth(es, voice, ES_RATE, words_dir / f"{voice}--{es}.mp3")
    edge_synth(INSTRUCTION, EDGE_EN_VOICE, EN_RATE, words_dir / "instruction.mp3")
    for en in {en for _, en, _ in WORDS}:
        edge_synth(en, EDGE_EN_VOICE, EN_RATE, words_dir / f"en--{en}.mp3")

    # Stitched lesson per Spanish voice (region comparison, settles Q3 by ear)
    instruction = words_dir / "instruction.mp3"
    en_map = {en: words_dir / f"en--{en}.mp3" for _, en, _ in WORDS}
    for voice in EDGE_ES_VOICES:
        es_map = {es: words_dir / f"{voice}--{es}.mp3" for es, _, _ in WORDS}
        stitch_lesson(es_map, en_map, instruction,
                      base / f"lesson-stitched-{voice}.mp3")

    # Single-call probe: one multilingual voice does the whole lesson.
    # edge-tts takes one voice per request, so "single generation" here means
    # a single multilingual voice for both languages (pauses via punctuation).
    lines = [INSTRUCTION + "..."]
    for es, en, _ in WORDS:
        lines += [f"{es} ... {en} ..."]
    edge_synth(" ".join(lines), EDGE_MULTILINGUAL, "+0%",
               base / "lesson-single-multilingual.mp3")

# --- Engine: OpenAI (OPENAI_API_KEY) -----------------------------------------

OPENAI_VOICES = ["alloy", "nova", "onyx"]  # multilingual voices, no SSML


def openai_synth(text: str, voice: str, dst: Path, model: str = "gpt-4o-mini-tts") -> None:
    req = urllib.request.Request(
        "https://api.openai.com/v1/audio/speech",
        data=json.dumps({"model": model, "voice": voice, "input": text,
                         "response_format": "mp3"}).encode(),
        headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}",
                 "Content-Type": "application/json"})
    dst.write_bytes(urllib.request.urlopen(req).read())


def run_openai(base: Path) -> None:
    words_dir = base / "words"
    words_dir.mkdir(parents=True, exist_ok=True)
    es_voice, en_voice = "nova", "onyx"  # female ES / male EN narrator
    for es, _, _ in WORDS:
        openai_synth(es, es_voice, words_dir / f"{es_voice}--{es}.mp3")
    openai_synth(INSTRUCTION, en_voice, words_dir / "instruction.mp3")
    for en in {en for _, en, _ in WORDS}:
        openai_synth(en, en_voice, words_dir / f"en--{en}.mp3")
    es_map = {es: words_dir / f"{es_voice}--{es}.mp3" for es, _, _ in WORDS}
    en_map = {en: words_dir / f"en--{en}.mp3" for _, en, _ in WORDS}
    stitch_lesson(es_map, en_map, words_dir / "instruction.mp3",
                  base / "lesson-stitched.mp3")
    # Single-call: no SSML support, pauses via ellipsis, ONE voice both languages
    for voice in OPENAI_VOICES:
        lines = [INSTRUCTION + "..."]
        for es, en, _ in WORDS:
            lines += [f"{es} ... {en} ..."]
        openai_synth(" ".join(lines), voice,
                     base / f"lesson-single-{voice}.mp3")

# --- Engine: Google Cloud TTS -------------------------------------------------
# Auth: GOOGLE_TTS_API_KEY (simple REST, recommended) or
# GOOGLE_APPLICATION_CREDENTIALS (service-account JSON + client lib).

GOOGLE_ES = ("es-US-Neural2-A", "es-US")  # female
GOOGLE_EN = ("en-US-Neural2-D", "en-US")  # male narrator


def google_synth(text_or_ssml, voice, dst, *, ssml=False) -> None:
    name, lang = voice
    payload = {
        "input": {"ssml": text_or_ssml} if ssml else {"text": text_or_ssml},
        "voice": {"languageCode": lang, "name": name},
        "audioConfig": {"audioEncoding": "MP3",
                        "speakingRate": 0.9 if lang.startswith("es") else 1.0},
    }
    if os.environ.get("GOOGLE_TTS_API_KEY"):
        req = urllib.request.Request(
            "https://texttospeech.googleapis.com/v1/text:synthesize"
            f"?key={os.environ['GOOGLE_TTS_API_KEY']}",
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"})
        audio = json.loads(urllib.request.urlopen(req).read())["audioContent"]
        dst.write_bytes(base64.b64decode(audio))
        return
    from google.cloud import texttospeech as tts
    client = tts.TextToSpeechClient()
    resp = client.synthesize_speech(
        input=(tts.SynthesisInput(ssml=text_or_ssml) if ssml
               else tts.SynthesisInput(text=text_or_ssml)),
        voice=tts.VoiceSelectionParams(language_code=lang, name=name),
        audio_config=tts.AudioConfig(
            audio_encoding=tts.AudioEncoding.MP3,
            speaking_rate=payload["audioConfig"]["speakingRate"]))
    dst.write_bytes(resp.audio_content)


def google_lesson_ssml() -> str:
    """Whole lesson in ONE request: SSML <voice> switching + exact <break>s."""
    es_name, es_lang = GOOGLE_ES
    en_name, en_lang = GOOGLE_EN
    parts = [f'<voice name="{en_name}" language="{en_lang}">{INSTRUCTION}</voice>']
    for es, en, syl in WORDS:
        parts.append(f'<voice name="{es_name}" language="{es_lang}">{es}</voice>')
        parts.append(f'<break time="{recall_pause(syl):.2f}s"/>')
        parts.append(f'<voice name="{en_name}" language="{en_lang}">{en}</voice>')
        parts.append(f'<break time="{REPEAT_PAUSE:.2f}s"/>')
    return "<speak>" + "\n".join(parts) + "</speak>"


def run_google(base: Path) -> None:
    words_dir = base / "words"
    words_dir.mkdir(parents=True, exist_ok=True)
    for es, _, _ in WORDS:
        google_synth(es, GOOGLE_ES, words_dir / f"{GOOGLE_ES[0]}--{es}.mp3")
    google_synth(INSTRUCTION, GOOGLE_EN, words_dir / "instruction.mp3")
    for en in {en for _, en, _ in WORDS}:
        google_synth(en, GOOGLE_EN, words_dir / f"en--{en}.mp3")
    es_map = {es: words_dir / f"{GOOGLE_ES[0]}--{es}.mp3" for es, _, _ in WORDS}
    en_map = {en: words_dir / f"en--{en}.mp3" for _, en, _ in WORDS}
    stitch_lesson(es_map, en_map, words_dir / "instruction.mp3",
                  base / "lesson-stitched.mp3")
    google_synth(google_lesson_ssml(), GOOGLE_EN,
                 base / "lesson-single-ssml.mp3", ssml=True)

# --- Engine: ElevenLabs (ELEVENLABS_API_KEY) ---------------------------------
# v3 supports multi-voice dialogue but NOT SSML break tags (pacing via
# punctuation only). Dialogue API: one call, per-line voice_id.

EL_MODEL = "eleven_multilingual_v2"
EL_ES_VOICE = os.environ.get("EL_VOICE_ES", "")   # voice_id, set after browsing /v1/voices
EL_EN_VOICE = os.environ.get("EL_VOICE_EN", "")


def el_post(path: str, payload: dict) -> bytes:
    req = urllib.request.Request(
        f"https://api.elevenlabs.io{path}",
        data=json.dumps(payload).encode(),
        headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"],
                 "Content-Type": "application/json"})
    return urllib.request.urlopen(req).read()


def el_synth(text: str, voice_id: str, dst: Path) -> None:
    dst.write_bytes(el_post(f"/v1/text-to-speech/{voice_id}",
                            {"text": text, "model_id": EL_MODEL}))


def el_get(path: str) -> dict:
    req = urllib.request.Request(
        f"https://api.elevenlabs.io{path}",
        headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]})
    return json.loads(urllib.request.urlopen(req).read())


def el_list_spanish_voices() -> None:
    data = el_get("/v1/voices")
    for v in data.get("voices", []):
        labels = v.get("labels", {})
        if "spanish" in json.dumps(labels).lower():
            print(f"  {v['voice_id']}  {v['name']}  {labels}")


def run_elevenlabs(base: Path) -> None:
    if not (EL_ES_VOICE and EL_EN_VOICE):
        print("Set EL_VOICE_ES / EL_VOICE_EN. Spanish-capable voices on your account:")
        el_list_spanish_voices()
        sys.exit(2)
    words_dir = base / "words"
    words_dir.mkdir(parents=True, exist_ok=True)
    for es, _, _ in WORDS:
        el_synth(es, EL_ES_VOICE, words_dir / f"es--{es}.mp3")
    el_synth(INSTRUCTION, EL_EN_VOICE, words_dir / "instruction.mp3")
    for en in {en for _, en, _ in WORDS}:
        el_synth(en, EL_EN_VOICE, words_dir / f"en--{en}.mp3")
    es_map = {es: words_dir / f"es--{es}.mp3" for es, _, _ in WORDS}
    en_map = {en: words_dir / f"en--{en}.mp3" for _, en, _ in WORDS}
    stitch_lesson(es_map, en_map, words_dir / "instruction.mp3",
                  base / "lesson-stitched.mp3")
    # Single-call multi-voice dialogue (eleven_v3; no exact break control)
    inputs = [{"text": INSTRUCTION, "voice_id": EL_EN_VOICE}]
    for es, en, _ in WORDS:
        inputs += [{"text": es + " ...", "voice_id": EL_ES_VOICE},
                   {"text": en + " ...", "voice_id": EL_EN_VOICE}]
    (base / "lesson-single-dialogue.mp3").write_bytes(
        el_post("/v1/text-to-dialogue", {"inputs": inputs, "model_id": "eleven_v3"}))

# --- main --------------------------------------------------------------------

ENGINES = {
    "edge": (run_edge, []),
    "openai": (run_openai, ["OPENAI_API_KEY"]),
    "google": (run_google, ["GOOGLE_TTS_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]),
    "elevenlabs": (run_elevenlabs, ["ELEVENLABS_API_KEY"]),
}


def main() -> None:
    which = sys.argv[1:] or ["edge"]
    if which == ["all"]:
        which = list(ENGINES)
    for name in which:
        fn, env_vars = ENGINES[name]
        if env_vars and not any(os.environ.get(v) for v in env_vars):
            print(f"[{name}] skipped: set one of {', '.join(env_vars)}")
            continue
        print(f"[{name}] generating → output/{name}/")
        fn(OUT / name)
    print("done")


if __name__ == "__main__":
    main()
