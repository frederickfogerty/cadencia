"""Song matching and the clip format, offline."""

import shutil

import pytest

from pipeline import clips, config, lrclib, songs

WORDS = [
    {"es": "corazón", "en": "heart", "forms": ["corazones"]},
    {"es": "quiero", "en": "I want", "forms": ["quieres"]},
    {"es": "sí", "en": "yes"},
]


def test_words_in_song_counts_forms_and_orders_by_repeats():
    index = songs.index_forms(WORDS)
    lyrics = "[Coro]\nQuiero, quieres\nQuiero tu corazón si puedes"
    assert songs.words_in_song(lyrics, index) == [
        "song-word-quiero", "song-word-corazon"]  # "si" is not "sí"


def test_a_form_cannot_belong_to_two_words():
    with pytest.raises(ValueError, match="belongs to"):
        songs.index_forms(WORDS + [{"es": "querer", "en": "to want",
                                    "forms": ["quiero"]}])


def test_build_songs_merges_spellings_and_drops_thin_songs(monkeypatch):
    monkeypatch.setattr(config, "MIN_WORDS_PER_SONG", 2)
    docs = [
        {"title": "Ya Lo Sé - Remasterizado", "artist": "Calle real, X",
         "lyrics": "quiero corazón"},
        {"title": "Ya Lo Se", "artist": "Calle Real", "lyrics": "quiero sí"},
        {"title": "Intro", "artist": "Mola", "lyrics": "sí sí"},
    ]
    built = songs.build_songs(docs, WORDS, {"Calle real": "Calle Real"},
                              {("Ya Lo Sé - Remasterizado", "Calle real, X"): "id1"})
    assert built == [{
        "id": "calle-real-ya-lo-se", "title": "Ya Lo Sé",
        "artist": "Calle Real",
        "words": ["song-word-corazon", "song-word-quiero"],
        "spotifyId": "id1"}]


def hit(title, artist, lyrics="la la", id=1):
    return {"id": id, "trackName": title, "artistName": artist,
            "plainLyrics": lyrics}


def test_lrclib_needs_the_same_title_a_shared_artist_and_lyrics():
    results = [
        hit("Pasaporte", "Somebody Else", id=1),
        hit("Pasaporte al Cielo", "Havana D'Primera", id=2),
        hit("Pasaporte", "Havana D'Primera", lyrics=None, id=3),
        hit("Pasaporte (En Vivo)", "Havana D' Primera", id=4),
    ]
    client = lrclib.Lrclib(search=lambda params: results)
    song = client.search_song("Pasaporte - Remasterizado",
                              "Alexander Abreu, Havana D'Primera")
    assert song.id == 4


def test_lrclib_one_shared_first_name_is_not_the_same_artist():
    client = lrclib.Lrclib(
        search=lambda params: [hit("Negativo", "Louki, Pablo Chill-E")])
    assert client.search_song(
        "Negativo", "Pablo Timba y su Timbacalle, Lele Van Van") is None


def test_lrclib_ignores_band_words_that_everyone_uses():
    client = lrclib.Lrclib(
        search=lambda params: [hit("Llegué", "La Orquesta de Cuba")])
    assert client.search_song("Llegué", "Orquesta Salsa Cuba Maykel") is None


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_clips_are_whole_equal_frames():
    assert clips.FRAME_BYTES == 192  # mirrored in src/lib/song-audio.ts
    tone = clips.encode(["-f", "lavfi", "-t", "0.7", "-i", "sine=440"])
    assert len(tone) % 192 == 0
    assert clips.seconds(tone) == pytest.approx(0.75, abs=0.05)
    assert len(clips.silent_frame()) == 192


def test_lrclib_uses_a_record_chosen_by_hand():
    client = lrclib.Lrclib(
        search=lambda params: [],
        record=lambda record_id: hit("Buey", "Los Van Van", id=record_id),
        known={("El Buey Cansao", "Formell, Telmary"): 7})
    assert client.search_song("El Buey Cansao", "Formell, Telmary").id == 7
    assert client.search_song("El Buey Cansao", "Mola") is None
