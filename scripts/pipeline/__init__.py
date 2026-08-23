"""Cadencia audio/data pipeline shared library.

Importable package used by the thin CLIs in scripts/build-corpus/,
scripts/build-words.py and scripts/generate-lessons/. The hyphenated
directory names required for the CLIs are not valid in `import`
statements, hence this underscore-named package.

See scripts/README.md for commands, input formats and blocked gates.
"""
