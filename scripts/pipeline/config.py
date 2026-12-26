"""Single source of truth for every pipeline constant.

docs/AUDIO-PIPELINE.md: "Pause/rate constants are tuned by ear on real
lessons." Everything tunable lives here; nothing else in the pipeline
hardcodes timings, voices, sizes or paths.

Voice lineup is normative per docs/adr/0002-tts-edge-voice-bank-stitch.md.
"""

from __future__ import annotations

from pathlib import Path

# --- Repo layout -------------------------------------------------------------

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
PHRASES_PATH = DATA_DIR / "phrases.json"
WORDS_PATH = DATA_DIR / "words.json"
SONG_WORDS_PATH = DATA_DIR / "song-words.json"
SONGS_PATH = DATA_DIR / "songs.json"
FREQUENCIES_SALSA_PATH = DATA_DIR / "frequencies-salsa.json"
CORPUS_DIR = DATA_DIR / "corpus"
LYRIC_SOURCES_PATH = CORPUS_DIR / "lyric-sources.json"
PLAYLISTS_GLOB = CORPUS_DIR / "playlists" / "*.json"
LYRICS_DIR = CORPUS_DIR / "lyrics"  # gitignored — raw lyrics never enter git
COVERAGE_REPORT_JSON = CORPUS_DIR / "coverage-report.json"
COVERAGE_REPORT_MD = CORPUS_DIR / "coverage-report.md"

TTS_CACHE_DIR = ROOT / ".cache" / "tts"  # gitignored, regenerable
LESSONS_OUT_DIR = ROOT / "public" / "audio" / "lessons"
CLIPS_OUT_DIR = ROOT / "public" / "audio" / "clips"
SONG_CATALOG_PATH = ROOT / "public" / "audio" / "songs.json"
LESSONS_MANIFEST_PATH = ROOT / "public" / "audio" / "lessons.json"

# --- Voices (ADR-0002) ---------------------------------------------------------

NARRATOR = "en-GB-RyanNeural"  # fixed English narrator, native rate

#: Rotating Spanish bank: CU/MX/CO/ES/PR x 2 genders, Caribbean-weighted by
#: listing order (CU first). Each ES occurrence draws one voice from this bank.
ES_VOICE_BANK = [
    # Cuba (the corpus is Cuban-timba-heavy, so CU voices are listed first)
    "es-CU-BelkysNeural",
    "es-CU-ManuelNeural",
    # Mexico
    "es-MX-DaliaNeural",
    "es-MX-JorgeNeural",
    # Colombia
    "es-CO-SalomeNeural",
    "es-CO-GonzaloNeural",
    # Spain
    "es-ES-ElviraNeural",
    "es-ES-AlvaroNeural",
    # Puerto Rico
    "es-PR-KarinaNeural",
    "es-PR-VictorNeural",
]

#: Wildcard narrator voices (ADR-0002 easter egg): occasionally an English
#: segment is spoken by a wildcard instead of Ryan. Purely delight; Spanish
#: words always come from the native bank.
WILDCARD_EN_VOICES = [
    "en-AU-WilliamMultilingualNeural",
    "en-AU-NatashaNeural",
    "en-NZ-MitchellNeural",
    "en-NZ-MollyNeural",
]
WILDCARD_PROBABILITY = 0.05  # ~1 in 20 EN segments

ES_RATE = "-10%"  # learner-friendly Spanish rate, per ADR-0002
EN_RATE = "+0%"  # narrator at native rate

# --- Course shape (docs/AUDIO-PIPELINE.md + docs/PLAN.md) ----------------------

PHRASES_PER_LESSON = 12  # phrase lessons: 12 entries each
WORD_LESSON_SIZE = 20  # word lessons: 15 new + 5 review
NEW_PER_WORD_LESSON = 15
REVIEW_PER_WORD_LESSON = 5

#: Light SRS ladder: days until an entry is due again after its n-th viewing.
#: After introduction the entry is due once after LADDER[0] days; after that
#: review, gaps follow LADDER[1], LADDER[2], ... and stay at the last value.
REVIEW_LADDER_DAYS = [1, 3, 7, 14]

#: Build-time simulation clock: one lesson per simulated day.
DAYS_PER_LESSON = 1

# Deterministic build seed. Lesson membership must be reproducible from data +
# scripts (AUDIO-PIPELINE.md "Reproducibility"); within-lesson order is a
# seeded fresh shuffle.
SEED = 20260808

#: A song with fewer taught words than this is not offered as a favourite.
MIN_WORDS_PER_SONG = 10

# --- Timing rules (AUDIO-PIPELINE.md) ------------------------------------------
#
# Recall pause (after the Spanish clip): proportional to the ACTUAL spoken
# duration of the synthesized clip (measured with ffprobe), replacing the old
# syllable-count estimate from scripts/tts-bakeoff/.
#
# These seconds are the INSERTED silence. The clips carry about 1 s of their
# own silence around the speech, so the gap a learner hears is ~1 s longer:
# about 4 s for a typical phrase.
RECALL_PAUSE_BASE_S = 0.0
RECALL_PAUSE_RATIO = 1.75  # seconds of recall time per second of ES clip
RECALL_PAUSE_MIN_S = 1.0
RECALL_PAUSE_MAX_S = 4.25

# Repeat pause (after the English translation): fixed, sized for saying the
# translation out loud once, unhurried.
REPEAT_PAUSE_S = 6.0

# Playback safety margins stitched at the very start/end of a lesson.
LEAD_IN_S = 0.5
TAIL_S = 1.0

# Lesson duration target (AUDIO-PIPELINE.md). Phrase lessons run ~3 minutes.
LESSON_TARGET_MIN_S = 150.0
LESSON_TARGET_MAX_S = 600.0

INSTRUCTION_TEXT = (
    "You will hear a Spanish word or phrase. Think of the English meaning. "
    "You will then hear the correct English. Finally, say the English out loud."
)

#: Song lessons end with these two lines around the song's spoken title.
OUTRO_LISTEN_TEXT = "Well done. Now go and listen to"
OUTRO_RECOGNISE_TEXT = "See if you can recognise the words from this lesson."

# --- Audio encoding (ADR-0002) ---------------------------------------------------

SAMPLE_RATE_HZ = 24000
MP3_BITRATE_KBPS = 64
CHANNELS = 1  # mono

# --- Word-list builder (docs/VOCABULARY.md) ---------------------------------------

WORDS_TARGET_TOTAL = 500  # v1 target entries (~33 lessons at 15 new/lesson)
PHRASE_SHARE_MAX = 0.10  # ~10% of entries are pos:"phrase"
SALSA_FORM_MIN_COUNT = 20  # min corpus count for an inflected song-form entry
MAX_FORM_ENTRIES = 25  # cap on inflected song-form entries
W_GENERAL = 0.5  # blend weight: general-Spanish backbone rank
W_SALSA = 0.5  # blend weight: salsa-corpus frequency rank


def harmonic_rank_score(rank: int | None) -> float:
    """Rank -> score in (0, ~1.45]; rank None (absent) -> 0.0.

    1/log1p keeps the top of a list from dominating the way 1/rank would
    while still decaying fast enough that early ranks matter most.
    """
    import math

    if rank is None or rank < 1:
        return 0.0
    return 1.0 / math.log1p(rank)
