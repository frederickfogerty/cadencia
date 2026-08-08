#!/usr/bin/env python3
"""Generate self-describing voice lineup clips for the edge-tts bake-off.

Each candidate voice is announced (name + accent) by a fixed announcer, then
speaks the test material — so one listen per file covers the whole shortlist.

    python3 lineup.py   → output/lineup/lineup-spanish.mp3, lineup-english.mp3
"""

from pathlib import Path

from bakeoff import EN_RATE, ES_RATE, WORDS, concat_encode, edge_synth, silence, to_wav

OUT = Path(__file__).parent / "output" / "lineup"
ANNOUNCER = "en-GB-RyanNeural"

# (voice, spoken label) — the settled Spanish voice bank + EN shortlist
SPANISH = [
    ("es-CU-BelkysNeural", "Belkys. Cuban."),
    ("es-CU-ManuelNeural", "Manuel. Cuban."),
    ("es-MX-DaliaNeural", "Dalia. Mexican."),
    ("es-MX-JorgeNeural", "Jorge. Mexican."),
    ("es-CO-SalomeNeural", "Salome. Colombian."),
    ("es-CO-GonzaloNeural", "Gonzalo. Colombian."),
    ("es-ES-ElviraNeural", "Elvira. Spanish."),
    ("es-ES-AlvaroNeural", "Alvaro. Spanish."),
    ("es-PR-KarinaNeural", "Karina. Puerto Rican."),
    ("es-PR-VictorNeural", "Victor. Puerto Rican."),
]
ENGLISH = [
    ("en-GB-RyanNeural", "Ryan. British."),
    ("en-GB-ThomasNeural", "Thomas. British."),
    ("en-GB-SoniaNeural", "Sonia. British."),
    ("en-GB-LibbyNeural", "Libby. British."),
    ("en-GB-MaisieNeural", "Maisie. British."),
    ("en-US-GuyNeural", "Guy. American."),
    ("en-US-AndrewNeural", "Andrew. American."),
    ("en-US-AriaNeural", "Aria. American."),
    ("en-AU-WilliamMultilingualNeural", "William. Australian."),
    ("en-AU-NatashaNeural", "Natasha. Australian."),
    ("en-NZ-MitchellNeural", "Mitchell. New Zealand."),
    ("en-NZ-MollyNeural", "Molly. New Zealand."),
    ("en-IE-ConnorNeural", "Connor. Irish."),
]
EN_SAMPLE = "You will hear a Spanish word. Think of the English translation."


def build(voices: list[tuple[str, str]], sample: str, dst: Path) -> None:
    tmp = dst.parent / "_tmp"
    tmp.mkdir(parents=True, exist_ok=True)
    parts: list[Path] = []
    gap = tmp / "gap.wav"
    for i, (voice, label) in enumerate(voices):
        ann = tmp / f"ann{i}.mp3"
        seg = tmp / f"seg{i}.mp3"
        edge_synth(label, ANNOUNCER, EN_RATE, ann)
        rate = ES_RATE if voice.startswith("es-") else EN_RATE
        edge_synth(sample, voice, rate, seg)
        parts += [to_wav(ann, tmp / f"ann{i}.wav"), silence(tmp / f"s{i}a.wav", 0.4),
                  to_wav(seg, tmp / f"seg{i}.wav"), silence(tmp / f"s{i}b.wav", 1.2)]
    concat_encode(parts, dst)
    for f in tmp.iterdir():
        f.unlink()
    tmp.rmdir()
    print("built", dst)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    es_sample = " ... ".join(es for es, _, _ in WORDS)
    build(SPANISH, es_sample, OUT / "lineup-spanish.mp3")
    build(ENGLISH, EN_SAMPLE, OUT / "lineup-english.mp3")


if __name__ == "__main__":
    main()
