"""Make MCP 1.4.2 read Slicer Next's Windows .conf (upstream issue 8). Use --check to only report
(exit code 1 when the patch is missing).

Each file is replaced, not edited in place, because uv may hardlink installed files to its cache.
"""
import argparse
import os
import pathlib
import shutil
import subprocess
import sys

MARK = "# MD5 checksum "

ap = argparse.ArgumentParser(description="Make MCP 1.4.2 read Slicer Next's Windows settings file.")
ap.add_argument("--check", action="store_true", help="only report, change nothing")
only_check = ap.parse_args().check

uv = shutil.which("uv") or str(pathlib.Path.home() / ".local/bin/uv.exe")
try:
    root = pathlib.Path(subprocess.run([uv, "tool", "dir"], capture_output=True, text=True, check=True).stdout.strip())
except OSError:
    sys.exit("uv was not found. See 'Install or repair' in SKILL.md.")
found = list((root / "anycubic-slicer-mcp").glob("**/site-packages/anycubic_slicer_mcp"))
if not found:
    sys.exit("anycubic-slicer-mcp is not installed.")
pkg = found[0]

PRESETS_OLD = ["data = json.load(fh)"]
PRESETS_NEW = [
    "text = fh.read()",
    "# Local patch: Slicer Next on Windows ends its .conf with a checksum line, which isn't JSON.",
    f'head, marker, tail = text.rpartition("\\n{MARK}")',
    "if marker and len(tail.split()) == 1:",
    "    text = head",
    "data = json.loads(text)",
]
WINDOW_OLD = ['conf = json.loads(conf_path.read_text(encoding="utf-8"))']
WINDOW_NEW = [
    "from .presets import _read_json  # local patch: handles the Windows checksum line",
    "conf = _read_json(conf_path)",
    "if conf is None:",
    '    raise WindowError("The slicer\'s settings file couldn\'t be read.")',
]


def plan(name, old, new, done_marker):
    path = pkg / name
    text = path.read_bytes().decode("utf-8")
    if done_marker in text:
        return path, None
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.split(nl)
    hits = [i for i, line in enumerate(lines) if line.strip() == old[0]]
    if len(hits) != 1:
        sys.exit(f"{name}: the code changed, nothing was modified. Check upstream issue 8 and the release notes.")
    i = hits[0]
    indent = lines[i][: len(lines[i]) - len(lines[i].lstrip())]
    lines[i : i + 1] = [indent + line for line in new]
    return path, nl.join(lines)


plans = [
    plan("presets.py", PRESETS_OLD, PRESETS_NEW, "rpartition(\"\\n" + MARK),
    plan("window.py", WINDOW_OLD, WINDOW_NEW, "from .presets import _read_json"),
]
missing = False
for path, text in plans:
    if text is None:
        print(f"{path.name}: already patched")
    elif only_check:
        print(f"{path.name}: NOT patched")
        missing = True
    else:
        backup = path.with_name(path.name + ".orig")
        shutil.copy2(path, backup)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_bytes(text.encode("utf-8"))
        os.replace(tmp, path)
        print(f"{path.name}: patched (original in {backup.name})")
if missing:
    sys.exit(1)
