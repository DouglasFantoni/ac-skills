"""The log of prepared print jobs, one JSON object per line. Standard library only; anycubic.py uses it.

It records what was prepared, not what was printed. Every function takes the log's path.
"""
import hashlib
import json
import os
import pathlib
import sys

FILE_NAME = "ac-anycubic-print-log.jsonl"


def sha256(file):
    h = hashlib.sha256()
    with open(file, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _entry(line):
    try:
        entry = json.loads(line)
    except ValueError:
        return None
    return entry if isinstance(entry, dict) and "id" in entry else None


def _lines(path):
    try:
        return pathlib.Path(path).read_bytes().split(b"\n")
    except FileNotFoundError:
        return []


def append(path, entry):
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(entry).encode("utf-8") + b"\n"
    with open(path, "a+b") as fh:
        if fh.seek(0, os.SEEK_END):
            fh.seek(-1, os.SEEK_END)
            if fh.read(1) != b"\n":  # don't glue the new entry to a cut-off line
                line = b"\n" + line
        fh.write(line)


def read(path):
    """Newest first. A broken line is skipped with a warning."""
    entries = []
    for number, line in enumerate(_lines(path), 1):
        if line.strip():
            entry = _entry(line)
            if entry:
                entries.append(entry)
            else:
                print(f"NOTE: line {number} of the print log can't be read and was skipped.", file=sys.stderr)
    return entries[::-1]


def find(path, text):
    """The entry with that id, otherwise those with the text in their name, file names or material."""
    entries = read(path)
    exact = [e for e in entries if e["id"] == text]
    if exact:
        return exact
    wanted = text.lower()

    def words(e):
        files = [pathlib.PureWindowsPath(x["path"]).name for x in [*e.get("models", []), *e.get("files", [])]]
        return [e.get("name") or "", e.get("material") or "", *files]

    return [e for e in entries if any(wanted in w.lower() for w in words(e))]


def update(path, entry_id, **fields):
    """Rewrite one entry through a temporary file. Lines that can't be read stay as they are."""
    path = pathlib.Path(path)
    lines, found = _lines(path), False
    for i, line in enumerate(lines):
        entry = _entry(line)
        if entry and entry["id"] == entry_id:
            lines[i] = json.dumps(entry | fields).encode("utf-8")
            found = True
    if not found:
        raise KeyError(f"No log entry {entry_id}")
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(b"\n".join(lines))
    os.replace(tmp, path)


def state(items):
    """'ready', 'changed' or 'missing' for a list of {"path", "sha256"}."""
    result = "ready"
    for item in items:
        try:
            if sha256(item["path"]) != item["sha256"]:
                result = "changed"
        except OSError:
            return "missing"
    return result
