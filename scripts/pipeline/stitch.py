"""Stitch per-segment clips + computed silences into ONE lesson mp3.

Per ADR-0002: clips are converted to 24 kHz mono WAV, silences are
generated to the computed lengths, concatenated via the ffmpeg concat
demuxer, and encoded ONCE to 64 kbps mono mp3.
"""

from __future__ import annotations

import subprocess
from dataclasses import dataclass
from pathlib import Path

from . import config

#: Upper bound for a single ffmpeg invocation (convert/silence/concat).
#: A wedged ffmpeg must fail loudly instead of hanging the pipeline forever.
FFMPEG_TIMEOUT_S = 300.0


def _run(cmd: list[str]) -> None:
    try:
        subprocess.run(cmd, check=True, capture_output=True,
                       timeout=FFMPEG_TIMEOUT_S)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"ffmpeg timed out after {FFMPEG_TIMEOUT_S:.0f}s: "
            f"{' '.join(cmd)}") from exc


@dataclass
class Part:
    kind: str  # "clip" | "silence"
    path: Path | None = None  # for clips
    seconds: float = 0.0  # for silences


def stitch(parts: list[Part], dst: Path) -> None:
    """Concatenate parts into dst (64 kbps mono mp3)."""
    tmp = dst.parent / f".stitch-{dst.stem}"
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        wavs: list[Path] = []
        for i, part in enumerate(parts):
            wav = tmp / f"{i:04d}.wav"
            if part.kind == "clip":
                _run(["ffmpeg", "-y", "-i", str(part.path),
                      "-ar", str(config.SAMPLE_RATE_HZ), "-ac", "1",
                      str(wav)])
            else:
                _run(["ffmpeg", "-y",
                      "-f", "lavfi",
                      "-i", f"anullsrc=r={config.SAMPLE_RATE_HZ}:cl=mono",
                      "-t", f"{part.seconds:.3f}", str(wav)])
            wavs.append(wav)
        listing = tmp / "concat.txt"
        listing.write_text("".join(f"file '{w.resolve()}'\n" for w in wavs),
                           encoding="utf-8")
        _run(["ffmpeg", "-y", "-f", "concat", "-safe", "0",
              "-i", str(listing),
              "-codec:a", "libmp3lame",
              "-b:a", f"{config.MP3_BITRATE_KBPS}k",
              "-ac", "1", "-ar", str(config.SAMPLE_RATE_HZ),
              str(dst)])
    finally:
        for f in tmp.iterdir():
            f.unlink()
        tmp.rmdir()


def lesson_parts(segments: list[dict],
                 clips: dict[tuple[str, str, str], Path]) -> list[Part]:
    """Map a finalized script onto stitchable parts incl. lead-in/tail."""
    parts = [Part("silence", seconds=config.LEAD_IN_S)]
    for seg in segments:
        if seg["type"] == "pause":
            parts.append(Part("silence", seconds=seg["seconds"]))
        else:
            key = (seg["text"], seg["voice"], seg["rate"])
            parts.append(Part("clip", path=clips[key]))
    parts.append(Part("silence", seconds=config.TAIL_S))
    return parts
