#!/usr/bin/env bash
#
# Generate the P0 playback-spike track: public/audio/spike/spike-10min.mp3.
#
# Ten minutes of near-silence with a soft tone burst every 30 seconds, so a
# listener can confirm audio kept playing while the iPhone screen was locked
# (the ADR-0003 amended gate). Deterministic: same inputs, same bytes-ish
# output, regenerated any time with this script.
#
# Encoding matches lesson audio (AUDIO-PIPELINE.md): 64 kbps mono mp3.
# Sample rate is 48 kHz because 10 min * 48000 Hz = 28,800,000 samples is an
# exact multiple of the MPEG frame size (1152), keeping duration at exactly
# 600 s instead of drifting a frame past it.

set -euo pipefail

FFMPEG="${FFMPEG:-/opt/homebrew/bin/ffmpeg}"
FFPROBE="${FFPROBE:-/opt/homebrew/bin/ffprobe}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$REPO_ROOT/public/audio/spike/spike-10min.mp3"

mkdir -p "$(dirname "$OUT")"
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

# One 30-second period: soft 440 Hz tone (~-9 dBFS) for the first second,
# fade in/out so it never clicks, silence for the remaining 29 s.
# Sample-exact: 30 s x 48 kHz = 1,440,000 frames.
"$FFMPEG" -hide_banner -loglevel error -y \
  -filter_complex "sine=frequency=440:sample_rate=48000:duration=1,\
volume=0.35,\
afade=t=in:st=0:d=0.25,\
afade=t=out:st=0.55:d=0.45,\
apad=whole_dur=30[a]" \
  -map "[a]" -frames:a 1440000 -c:a pcm_s16le "$WORKDIR/segment.wav"

# Twenty periods -> exactly 600 s. Enforce the frame count again so the mp3
# lands on 10:00 even if an ffmpeg build rounds somewhere.
"$FFMPEG" -hide_banner -loglevel error -y \
  -stream_loop 19 -i "$WORKDIR/segment.wav" \
  -frames:a 28800000 -c:a libmp3lame -b:a 64k -ac 1 "$OUT"

echo "Wrote $OUT:"
"$FFPROBE" -v error -show_entries \
  format=duration,size,bit_rate:stream=codec_name,sample_rate,channels,bit_rate \
  -of default=noprint_wrappers=1 "$OUT"
