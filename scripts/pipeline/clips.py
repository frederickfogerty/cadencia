"""Single-word recordings that the app joins into song lessons.

The app joins these files byte by byte (src/lib/song-audio.ts), which works
only because every one is a plain row of equal, independent MP3 frames: same
format, constant bitrate, no Xing/ID3 header, no bit reservoir.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from . import config

#: MPEG-2 Layer III has 576 samples a frame.
FRAME_SECONDS = 576 / config.SAMPLE_RATE_HZ
FRAME_BYTES = round(config.MP3_BITRATE_KBPS * 1000 / 8 * FRAME_SECONDS)


def encode(ffmpeg_input: list[str]) -> bytes:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", *ffmpeg_input,
         "-map_metadata", "-1", "-ac", str(config.CHANNELS),
         "-ar", str(config.SAMPLE_RATE_HZ),
         "-codec:a", "libmp3lame", "-b:a", f"{config.MP3_BITRATE_KBPS}k",
         "-reservoir", "0", "-write_xing", "0", "-id3v2_version", "0",
         "-f", "mp3", "-"],
        check=True, capture_output=True, timeout=60).stdout
    if not out or len(out) % FRAME_BYTES or any(
            out[i] != 0xFF for i in range(0, len(out), FRAME_BYTES)):
        raise RuntimeError(f"unexpected MP3 framing for {ffmpeg_input}")
    return out


def encode_clip(src: Path) -> bytes:
    return encode(["-i", str(src)])


def silent_frame() -> bytes:
    source = f"anullsrc=r={config.SAMPLE_RATE_HZ}:cl=mono"
    frames = encode(["-f", "lavfi", "-t", "0.5", "-i", source])
    middle = len(frames) // FRAME_BYTES // 2 * FRAME_BYTES
    return frames[middle:middle + FRAME_BYTES]


def seconds(clip: bytes) -> float:
    return round(len(clip) / FRAME_BYTES * FRAME_SECONDS, 3)
