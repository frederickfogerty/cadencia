"""CLI gate tests for scripts/build-words.py (docs/PLAN.md coverage gate)."""

import json
import sys
from pathlib import Path

import pytest

BUILD_WORDS = Path(__file__).resolve().parents[1] / "build-words.py"


def run_cli(argv, monkeypatch, capsys, expect_exit):
    """Import build-words as a module (hyphenated path) and run main()."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("build_words_cli", BUILD_WORDS)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    monkeypatch.setattr(sys, "argv", ["build-words.py"] + argv)
    if expect_exit is None:
        return mod.main()
    with pytest.raises(SystemExit) as exc:
        mod.main()
    assert exc.value.code == expect_exit
    return capsys.readouterr()


@pytest.fixture
def env(monkeypatch, tmp_path):
    """Redirect all repo paths into a temp sandbox."""
    from pipeline import config
    monkeypatch.setattr(config, "ROOT", tmp_path)
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(config, "PHRASES_PATH", tmp_path / "data" / "phrases.json")
    monkeypatch.setattr(config, "WORDS_PATH", tmp_path / "data" / "words.json")
    monkeypatch.setattr(config, "FREQUENCIES_SALSA_PATH",
                        tmp_path / "data" / "frequencies-salsa.json")
    monkeypatch.setattr(config, "CORPUS_DIR", tmp_path / "data" / "corpus")
    monkeypatch.setattr(config, "COVERAGE_REPORT_JSON",
                        tmp_path / "data" / "corpus" / "coverage-report.json")

    (tmp_path / "data").mkdir()
    phrases = {"phrases": [
        {"es": "¡Dale!", "en": "Go on!", "pos": "phrase"},
        {"es": "asere", "en": "mate", "pos": "phrase"},
    ]}
    (tmp_path / "data" / "phrases.json").write_text(json.dumps(phrases))
    freq = {"frequencies": {"bailar": 100, "casa": 50}}
    (tmp_path / "data" / "frequencies-salsa.json").write_text(json.dumps(freq))
    backbone = tmp_path / "es_50k.txt"
    backbone.write_text("de\nla\ncasa\nque\nel\npor\nbailar\n", encoding="utf-8")
    return tmp_path


def test_refuses_without_backbone(env, monkeypatch, capsys):
    run_cli(["--write"], monkeypatch, capsys, expect_exit=2)


def test_preview_writes_nothing(env, monkeypatch, capsys):
    code = run_cli(["--backbone", str(env / "es_50k.txt")],
                   monkeypatch, capsys, expect_exit=None)
    assert code == 0
    out = capsys.readouterr().out
    assert "preview only — nothing written." in out
    assert not (env / "data" / "words.json").exists()


def test_write_blocked_without_confirmation_flag(env, monkeypatch, capsys):
    err = run_cli(["--backbone", str(env / "es_50k.txt"), "--write"],
                  monkeypatch, capsys, expect_exit=2).err
    assert "--confirm-corpus-coverage" in err
    assert not (env / "data" / "words.json").exists()


def test_write_succeeds_with_confirmation_flag(env, monkeypatch, capsys):
    code = run_cli(
        ["--backbone", str(env / "es_50k.txt"),
         "--confirm-corpus-coverage", "--write"],
        monkeypatch, capsys, expect_exit=None)
    assert code == 0
    doc = json.loads((env / "data" / "words.json").read_text(encoding="utf-8"))
    assert doc["version"] == 1
    assert {e["pos"] for e in doc["entries"]} == {"word", "phrase"}


def test_write_refuses_overwrite_without_force(env, monkeypatch, capsys):
    run_cli(["--backbone", str(env / "es_50k.txt"),
             "--confirm-corpus-coverage", "--write"],
            monkeypatch, capsys, expect_exit=None)
    err = run_cli(["--backbone", str(env / "es_50k.txt"),
                   "--confirm-corpus-coverage", "--write"],
                  monkeypatch, capsys, expect_exit=2).err
    assert "--force" in err
