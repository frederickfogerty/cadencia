#!/usr/bin/env python3
"""Build data/words.json — hybrid word list per docs/VOCABULARY.md.

General-Spanish frequency backbone re-ranked by salsa-corpus frequency;
lemmas as entries; top inflected song forms as own `formOf` entries;
~10% phrases from data/phrases.json. v1 target: 500 entries.

Usage:
    # preview only (default): prints the blend + top entries, writes nothing
    python3 scripts/build-words.py --backbone es_50k.txt

    # write data/words.json — REQUIRES explicit corpus-coverage approval:
    python3 scripts/build-words.py --backbone es_50k.txt \
        --confirm-corpus-coverage --write

Backbone formats (auto-detected): .txt one-word-per-line rank list,
.tsv/.csv "word,count", .json dict/list. Recommended open dataset:
github.com/hermitdave/FrequencyWords -> content/Raw/es/es_50k.txt
(OpenSubtitles-derived; content CC BY-SA). Alternatives: Wiktionary
"Frequency lists/Spanish"; RAE CREA list transcribed to TSV.

BLOCKED GATE (docs/PLAN.md): writing words.json requires
--confirm-corpus-coverage, attesting that data/corpus/coverage-report.json
has been reviewed and its corpus coverage explicitly approved.

Optional inputs:
    --lemma-map lemma-map.json     {"baila": "bailar", ...} form->lemma;
                                   collapsed forms are counted onto the lemma,
                                   frequent ones may become `formOf` entries
    --translations translations.json  {"casa": "house", ...} English glosses;
                                   entries without one get "" and land in the
                                   needsTranslation diagnostic for curation
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_DIR))

from pipeline import config, wordlist  # noqa: E402


def load_salsa_counts() -> dict[str, int]:
    if not config.FREQUENCIES_SALSA_PATH.exists():
        print(
            f"error: {config.FREQUENCIES_SALSA_PATH} not found.\n"
            f"Build it first:\n"
            f"  1. python3 scripts/build-corpus/fetch-lyrics.py"
            f"   (needs GENIUS_ACCESS_TOKEN in .env)\n"
            f"  2. python3 scripts/build-corpus/build-frequencies.py",
            file=sys.stderr)
        raise SystemExit(2)
    doc = json.loads(config.FREQUENCIES_SALSA_PATH.read_text(encoding="utf-8"))
    return doc["frequencies"]


def load_phrases() -> list[dict]:
    doc = json.loads(config.PHRASES_PATH.read_text(encoding="utf-8"))
    return doc["phrases"]


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Build data/words.json (hybrid word list).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__)
    ap.add_argument("--backbone", metavar="PATH",
                    help="general-Spanish frequency list "
                         "(formats in --help epilog)")
    ap.add_argument("--lemma-map", metavar="PATH",
                    help="optional JSON {form: lemma}")
    ap.add_argument("--translations", metavar="PATH",
                    help="optional JSON {es: en}")
    ap.add_argument("--target", type=int, default=config.WORDS_TARGET_TOTAL,
                    help=f"target entry count "
                         f"(default {config.WORDS_TARGET_TOTAL})")
    ap.add_argument("--write", action="store_true",
                    help="write data/words.json (default: preview only)")
    ap.add_argument("--force", action="store_true",
                    help="overwrite an existing words.json")
    ap.add_argument("--confirm-corpus-coverage", action="store_true",
                    help="attest that the coverage report was reviewed and "
                         "approved (docs/PLAN.md gate); required with --write")
    args = ap.parse_args()

    if args.write and not args.backbone:
        ap.error("--write requires --backbone PATH")

    salsa_counts = load_salsa_counts()

    backbone = []
    if args.backbone:
        path = Path(args.backbone)
        if not path.exists():
            print(f"error: backbone file not found: {path}\n"
                  f"Get an open Spanish frequency list, e.g.\n"
                  f"  github.com/hermitdave/FrequencyWords -> "
                  f"content/Raw/es/es_50k.txt\n"
                  f"then pass it via --backbone.", file=sys.stderr)
            raise SystemExit(2)
        backbone = wordlist.load_backbone(path)

    lemma_map = (wordlist.load_json_map(Path(args.lemma_map))
                 if args.lemma_map else None)
    translations = (wordlist.load_json_map(Path(args.translations))
                    if args.translations else None)

    entries, diag = wordlist.build_wordlist(
        backbone, salsa_counts, load_phrases(),
        lemma_map=lemma_map, translations=translations,
        target_total=args.target)

    print("diagnostics:")
    for k, v in diag.items():
        print(f"  {k}: {v}")
    print("\ntop blended entries:")
    for e in [x for x in entries if x["pos"] == "word"][:15]:
        f = e["frequency"]
        print(f"  {e['es']:<20} gen#{f.get('generalRank', '—'):<6} "
              f"salsa:{f.get('salsaCount', '—'):<5} score={f['blendedScore']}")
    if diag["needsTranslation"]:
        print(f"\n{len(diag['needsTranslation'])} entries need English glosses "
              f"(pass --translations or curate afterwards).")
    if config.COVERAGE_REPORT_JSON.exists():
        cov = json.loads(config.COVERAGE_REPORT_JSON.read_text(encoding="utf-8"))
        t = cov["totals"]
        print(f"coverage report on disk: matched "
              f"{t['matched']}/{t['uniqueTracks']} unique tracks "
              f"({t['failed']} failed, {t['ambiguous']} ambiguous)")

    if not args.write:
        print("\npreview only — nothing written.")
        return 0

    # --- blocked gate -----------------------------------------------------
    if not args.confirm_corpus_coverage:
        print(
            "\nerror: refusing to write data/words.json.\n"
            "docs/PLAN.md blocks word-list generation until the corpus "
            "coverage report has been reviewed and its coverage EXPLICITLY "
            f"APPROVED ({config.COVERAGE_REPORT_JSON}).\n"
            "Once a human has approved it, rerun with:\n"
            "  --confirm-corpus-coverage --write",
            file=sys.stderr)
        raise SystemExit(2)

    if config.WORDS_PATH.exists() and not args.force:
        print(f"error: {config.WORDS_PATH} already exists "
              f"(use --force to overwrite).", file=sys.stderr)
        raise SystemExit(2)

    doc = {
        "version": 1,
        "source": {
            "backbone": Path(args.backbone).name if args.backbone else None,
            "salsaCorpus": "data/corpus/playlists via lyricsgenius",
            "method": ("general-frequency backbone re-ranked by salsa-corpus "
                       "frequency; lemmas as entries; frequent inflected "
                       "song forms as formOf entries; phrases from "
                       "data/phrases.json (docs/VOCABULARY.md)"),
        },
        "diagnostics": diag,
        "entries": entries,
    }
    config.WORDS_PATH.write_text(
        json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {config.WORDS_PATH}: {len(entries)} entries "
          f"({diag['phraseEntries']} phrases, {diag['formEntries']} "
          f"inflected forms)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
