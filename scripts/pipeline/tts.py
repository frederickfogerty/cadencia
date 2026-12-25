"""edge-tts synthesis with a per-(text, voice, rate) clip cache.

Cache layout (gitignored, regenerable — docs/AUDIO-PIPELINE.md: "The TTS
cache exists to save time, not to hold state"):

    .cache/tts/<sha256[:32]>-<voice-slug>.mp3

The synthesizer function is injectable so tests run fully offline.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

from . import config

MIN_VALID_MP3_BYTES = 512  # edge-tts failure modes produce tiny/empty files


async def edge_synth(text: str, voice: str, rate: str, dst: Path) -> None:
    import edge_tts
    # edge-tts connects over a websocket, for which it does not pick up
    # HTTPS_PROXY from the environment by itself.
    proxy = os.environ.get("HTTPS_PROXY")
    await edge_tts.Communicate(text, voice, rate=rate, proxy=proxy).save(
        str(dst))


class ClipSynthesizer:
    def __init__(self, cache_dir: Path = config.TTS_CACHE_DIR,
                 synth=edge_synth, concurrency: int = 4,
                 attempts: int = 3):
        self.cache_dir = Path(cache_dir)
        self.synth = synth
        self.semaphore = asyncio.Semaphore(concurrency)
        self.attempts = attempts
        # (text, voice, rate) -> Path, populated by ensure_all
        self.clips: dict[tuple[str, str, str], Path] = {}

    async def ensure_clip(self, text: str, voice: str, rate: str,
                          on_generate=None) -> Path:
        from .lesson_script import ClipKey
        dst = self.cache_dir / ClipKey(text, voice, rate).cache_name()
        if dst.exists() and dst.stat().st_size >= MIN_VALID_MP3_BYTES:
            self.clips[(text, voice, rate)] = dst
            return dst
        dst.parent.mkdir(parents=True, exist_ok=True)
        last_exc: Exception | None = None
        for attempt in range(1, self.attempts + 1):
            try:
                async with self.semaphore:
                    await self.synth(text, voice, rate, dst)
                if dst.stat().st_size < MIN_VALID_MP3_BYTES:
                    raise RuntimeError(
                        f"suspiciously small clip ({dst.stat().st_size} B)")
                if on_generate:
                    on_generate(text, voice)
                self.clips[(text, voice, rate)] = dst
                return dst
            except Exception as exc:  # noqa: BLE001 - retry then re-raise
                last_exc = exc
                await asyncio.sleep(0.5 * attempt)
        raise RuntimeError(
            f"edge-tts failed after {self.attempts} attempts for "
            f"voice={voice!r} text={text[:40]!r}: {last_exc}") from last_exc

    async def ensure_all(self, keys: list, on_generate=None,
                         progress_every: int = 10) -> dict[
                             tuple[str, str, str], Path]:
        total = len(keys)
        done = 0

        def tick(text: str, voice: str) -> None:
            nonlocal done
            done += 1
            if progress_every and (done % progress_every == 0 or done == total):
                print(f"  synthesized {done}/{total} clips…")

        await asyncio.gather(*(self.ensure_clip(t, v, r, on_generate=tick)
                               for t, v, r in keys))
        return dict(self.clips)
