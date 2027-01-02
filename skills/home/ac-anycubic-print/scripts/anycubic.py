"""Slice with the Anycubic Slicer MCP and pass the result through the safety gates (gates.py).

    python anycubic.py status
    python anycubic.py prep MODEL [MODEL ...] --material PLA [--rotate N:AXIS=DEG[,AXIS=DEG] ...] [--name NAME]
                                  [--filament PRESET] [--copies N] [--set key=value ...] [--spool ID ...]
                                  [--accept GATE[:N] ...] [--open]
    python anycubic.py check FILE.gcode|FILE.gcode.3mf --material PLA [--accept GATE ...]
    python anycubic.py tool NAME [key=value ...] [--args-file FILE.json]
    python anycubic.py history [TEXT] [--limit 10]
    python anycubic.py last [TEXT]
    python anycubic.py used ID [--grams G] [--spool ID] [--again]
    python anycubic.py later add NAME [--link URL] [--license TEXT] [--note TEXT] [--file PATH ...]
    python anycubic.py later list [TEXT]
    python anycubic.py later done ID

Any blocked gate ends with exit code 1, and prep then leaves no sliced file behind.
Never starts, pauses or stops a print.
"""
import argparse
import asyncio
import base64
import contextlib
import glob
import hashlib
import json
import math
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

sys.dont_write_bytecode = True  # no __pycache__ in the skill folder
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import gates
import printlog

# MCP tools that "tool" may call. plan and slice need the patched MCP (check_conf).
TOOLS = {
    **dict.fromkeys(("list_presets", "get_preset", "model_info", "gcode_summary", "preview_gcode", "animate_layers",
                     "print_card", "find_best_orientation", "analyze_strength", "check_bed_fit", "estimate_cost",
                     "diagnose_print", "create_filament_profile"), "plan"),
    **dict.fromkeys(("add_spool", "list_spools", "update_spool"), "spool"),
    **dict.fromkeys(("slice_model", "compare_slices", "make_calibration_print", "optimize_multicolor",
                     "plan_project", "slice_project"), "slice"),
    **dict.fromkeys(("find_printers", "printer_status", "printer_camera_snapshot", "send_print"), "printer"),
}
REFUSED = {
    "control_print": "pausing, resuming or stopping a print is not done from this script",
    "print_from_slicer": "it starts a print through the slicer window",
    "slicer_click": "it presses buttons in the slicer window, which can start a print",
    "restart_slicer": "it closes the slicer and can lose unsaved work",
    "save_user_preset": "it changes the user's presets",
    "open_in_slicer": "use prep --open, which checks the file first",
}
# Arguments that make a tool act instead of preview. Only false passes, and the first one is always sent as false.
ACTING = {"send_print": ("confirm",), "create_filament_profile": ("save", "overwrite")}


class Stop(Exception):
    """Ends the run with a message and exit code 1."""


def tool_python() -> pathlib.Path:
    """The interpreter of the uv tool install, which has the MCP client library."""
    uv = shutil.which("uv") or str(pathlib.Path.home() / ".local/bin/uv.exe")
    try:
        root = subprocess.run([uv, "tool", "dir"], capture_output=True, text=True, check=True).stdout.strip()
    except OSError:
        sys.exit("uv was not found. See 'Install or repair' in SKILL.md.")
    exe = pathlib.Path(root) / "anycubic-slicer-mcp" / "Scripts" / "python.exe"
    if not exe.is_file():
        sys.exit("anycubic-slicer-mcp is not installed (uv tool install --python 3.13 anycubic-slicer-mcp==1.4.2)")
    return exe


def server_command() -> str:
    name = "anycubic-slicer-mcp.exe"
    beside = pathlib.Path(sys.executable).with_name(name)
    return str(beside) if beside.is_file() else name


def check_conf(library):
    """Without the local patch the MCP reads no selection and does not see (or protect) account presets."""
    if not library.conf:
        raise Stop("BLOCKED mcp-patch: the MCP can't read the slicer's settings file. "
                   "Run patch_checksum.py --check (see 'Printer missing in slicer_status' in SKILL.md).")
    if not library.selection()["machine"]:
        raise Stop("BLOCKED no-printer: no printer is selected in the slicer.")


def check_slicer_closed(exe_name):
    """Opening a file in a running slicer can duplicate objects or silently load nothing."""
    out = subprocess.run(["tasklist", "/FO", "CSV", "/NH", "/FI", f"IMAGENAME eq {exe_name}"],
                         capture_output=True, text=True, errors="replace", check=True).stdout
    if exe_name.lower() in out.lower():
        raise Stop("BLOCKED slicer-running: --open is only for a closed slicer. Run again without --open; "
                   "the user imports the model in the window.")


def finish(findings, accepted):
    lines = gates.verdict(findings, accepted)
    if lines:
        raise Stop("\n".join(lines))


def accepted_findings(findings, accepted):
    return [f"{key}: {message}" for key, message in findings.soft if key in accepted]


# ---- arguments ----

def parse_rotations(items, count):
    """['2:x=-90,z=45'] -> one entry per model: None, or the non-zero angles by axis."""
    rotations, done = [None] * count, set()
    for item in items or []:
        target, sep, axes = item.partition(":")
        if not sep or not (target == "all" or re.fullmatch(r"[0-9]+", target)):
            raise ValueError(f"--rotate {item!r}: use N:AXIS=DEG[,AXIS=DEG], N is the model's position or 'all'")
        positions = range(1, count + 1) if target == "all" else [int(target)]
        if any(not 1 <= n <= count for n in positions):
            raise ValueError(f"--rotate {item!r}: model positions go from 1 to {count}")
        angles, seen = {}, set()
        for part in axes.split(","):
            axis, equals, degrees = part.partition("=")
            axis = axis.strip().lower()
            if axis not in ("x", "y", "z") or not equals:
                raise ValueError(f"--rotate {item!r}: the axes are x, y and z, as x=90")
            if axis in seen:
                raise ValueError(f"--rotate {item!r}: {axis} is given twice")
            seen.add(axis)
            try:
                value = float(degrees)
            except ValueError:
                raise ValueError(f"--rotate {item!r}: {degrees!r} is not a number")
            if not math.isfinite(value) or abs(value) > 360:
                raise ValueError(f"--rotate {item!r}: degrees go from -360 to 360")
            if value:
                angles[axis] = value
        for n in positions:
            if n in done:
                raise ValueError(f"--rotate {item!r}: model {n} is rotated twice")
            done.add(n)
            rotations[n - 1] = {a: angles[a] for a in "xyz" if a in angles} or None
    return rotations


def name_arg(text):
    if not text.strip(" .") or len(text) > 100 or re.search(r'[<>:"/\\|?*\x00-\x1f\x7f]', text):
        raise argparse.ArgumentTypeError(f"{text!r}: 1 to 100 characters, none of <>:\"/\\|?* or control characters")
    return text


def default_name(stems):
    return stems[0] if len(stems) == 1 else f"{stems[0]}-and-{len(stems) - 1}-more"


def accept_arg(text):
    m = re.fullmatch(r"([a-z-]+)(:[1-9][0-9]*)?", text)
    if not m or m[1] not in gates.SOFT:
        raise argparse.ArgumentTypeError(f"{text!r} is not a gate that can be accepted: {', '.join(gates.SOFT)}")
    return text


# ---- tool ----

def read_args_file(path):
    try:
        data = json.loads(pathlib.Path(path).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        raise Stop(f"--args-file: {exc}")
    if not isinstance(data, dict):
        raise Stop("--args-file must hold a JSON object")
    return data


def prepare_tool(name, items, from_file):
    """The checks that need no server. Returns the key=value items as (key, value)."""
    if name in REFUSED:
        raise Stop(f"{name} is refused: {REFUSED[name]}.")
    if name not in TOOLS:
        raise Stop(f"{name} is not allowed. Allowed: {', '.join(sorted(TOOLS))}")
    pairs = []
    for item in items:
        key, sep, value = item.partition("=")
        if not sep or not key:
            raise Stop(f"{item!r}: use key=value")
        pairs.append((key, value))
    for flag in ACTING.get(name, ()):
        if any(k == flag and v != "false" for k, v in pairs) or from_file.get(flag, False) is not False:
            raise Stop(f"{name} {flag} is refused: this script only previews. After the user's yes, "
                       f"use the connected {name} tool.")
    return pairs


def _kinds(schema):
    """The JSON types a parameter takes, and the schema of its array items."""
    options = [schema, *schema.get("anyOf", [])]
    kinds = {o["type"] for o in options if "type" in o} - {"null"}
    items = next((o["items"] for o in options if "items" in o), {})
    return kinds, items


def _scalar(key, kinds, value):
    if "boolean" in kinds and value in ("true", "false"):
        return value == "true"
    for kind, convert in (("integer", int), ("number", float)):
        if kind in kinds:
            try:
                result = convert(value)
            except ValueError:
                continue
            if math.isfinite(result):
                return result
    if "string" in kinds:
        return value
    raise Stop(f"{key}={value}: expected {' or '.join(sorted(kinds)) or 'an object (use --args-file)'}")


def type_args(name, input_schema, pairs, from_file):
    """Turn key=value text into what the tool's own input schema asks for."""
    known = input_schema.get("properties", {})
    given = {}
    for key, value in pairs:
        given.setdefault(key, []).append(value)
    unknown = sorted(k for k in {*given, *from_file} if k not in known)
    if unknown:  # the server would ignore them without a word
        raise Stop(f"{name} has no argument {', '.join(unknown)}. It takes: {', '.join(known) or 'none'}")
    twice = sorted(set(given) & set(from_file))
    if twice:
        raise Stop(f"{', '.join(twice)}: given both as key=value and in --args-file")
    args = dict(from_file)
    for key, value in from_file.items():
        kinds = _kinds(known[key])[0]
        # the server parses JSON held in a string, which would hide it from the temperature check
        if isinstance(value, str) and kinds & {"object", "array"} and "string" not in kinds:
            raise Stop(f"{key}: write it as JSON {' or '.join(sorted(kinds))} in --args-file, not as a string")
    for key, values in given.items():
        kinds, items = _kinds(known[key])
        item_kinds = _kinds(items)[0] if items else {"string"}
        if "object" in kinds or ("array" in kinds and (not item_kinds or item_kinds & {"object", "array"})):
            raise Stop(f"{key} takes objects: put it in a JSON file and use --args-file")
        if "array" in kinds and not ("string" in kinds and len(values) == 1):
            args[key] = [_scalar(key, item_kinds, v) for v in values]
        elif len(values) > 1:
            raise Stop(f"{key} is given more than once and is not a list")
        else:
            args[key] = _scalar(key, kinds, values[0])
    if name in ACTING:
        args[ACTING[name][0]] = False
    hot = gates.hot_settings(args)
    if name == "make_calibration_print" and args.get("kind") == "temperature_tower":
        hot += [f"{t:g} C: the nozzle goes to at most {gates.MAX_NOZZLE} C"
                for t in args.get("values") or [] if t > gates.MAX_NOZZLE]
    if hot:
        raise Stop("BLOCKED temperature-limit: " + "; ".join(hot))
    return args


# ---- spools and the log ----

def base_type(material):
    """PLA+ and PLA Silk are PLA; PLA-CF stays."""
    return re.split(r"[ +]", (material or "").strip().upper(), maxsplit=1)[0]


def job_filaments(facts):
    """The used filaments of the whole job, grams summed over the plates."""
    slots = {}
    for plate in facts:
        for f in plate.get("filaments", []):
            total = slots.setdefault(f["slot"], {"slot": f["slot"], "type": f["type"], "grams": 0.0})
            total["grams"] = round(total["grams"] + f["grams"], 2)
    return [slots[s] for s in sorted(slots)]


def choose_spools(filaments, spools, ids):
    """Which recorded spool each used filament comes from. With ids (one per filament, in slot order) that is
    given; without, only a single possible spool is assumed. Returns ([{"id", "slots", "grams"}], notes)."""
    picked, notes = [], []
    by_id = {s["id"]: s for s in spools}
    if ids:
        for filament, spool_id in zip(filaments, ids):
            picked.append((spool_id, filament))
            kind = base_type(by_id[spool_id].get("material"))
            if kind != base_type(filament["type"]):
                notes.append(f"Spool {spool_id} is recorded as {kind}, but slot {filament['slot']} of this file "
                             f"is {filament['type']}.")
    else:
        types = [base_type(f["type"]) for f in filaments]
        for filament, kind in zip(filaments, types):
            matches = [s["id"] for s in spools if base_type(s.get("material")) == kind]
            if len(matches) == 1 and types.count(kind) == 1:
                picked.append((matches[0], filament))
                notes.append(f"Assumed spool {matches[0]}, the only {kind} spool recorded.")
            elif matches:
                note = f"{len(matches)} spools of {kind} are recorded; ask which one is loaded and add --spool ID"
                if note not in notes:
                    notes.append(note)
    used = {}
    for spool_id, filament in picked:
        one = used.setdefault(spool_id, {"id": spool_id, "slots": [], "grams": 0.0})
        one["slots"].append(filament["slot"])
        one["grams"] = round(one["grams"] + filament["grams"], 2)
    return list(used.values()), notes


def check_spools(used, spools, findings):
    left = {s["id"]: s.get("remaining_g", 0) for s in spools}
    for one in used:
        if left[one["id"]] < one["grams"] * 1.05:  # the MCP's own margin
            findings.ask("spool-low", f"spool {one['id']} has {left[one['id']]:g} g left, the job needs "
                         f"{one['grams']:g} g plus 5%")


def pending_note(used, entries):
    notes = []
    for one in used:
        ids = [e["id"] for e in entries
               if not e.get("used") and any(s["id"] == one["id"] for s in e.get("spools", []))]
        if ids:
            notes.append(f"{len(ids)} earlier jobs with spool {one['id']} are not subtracted ({', '.join(ids)}).")
    return notes


def ps_quote(text):
    """A PowerShell single-quoted string. PowerShell also takes the curly quotes as single quotes."""
    return "'" + re.sub("(['\u2018\u2019\u201a\u201b])", r"\1\1", str(text)) + "'"


def script_command(command, *words):
    return " ".join(["python", ps_quote(pathlib.Path(__file__).resolve()), command, *words])


def prep_command(entry):
    words = [ps_quote(m["path"]) for m in entry["models"]]
    words += ["--material", ps_quote(entry["material"])]
    if entry.get("filament"):
        words += ["--filament", ps_quote(entry["filament"])]
    for key, value in (entry.get("set") or {}).items():
        words += ["--set", ps_quote(f"{key}={value}")]
    if entry.get("copies", 1) > 1:
        words += ["--copies", str(entry["copies"])]
    for n, model in enumerate(entry["models"], 1):
        if model.get("rotate"):
            angles = ",".join(f"{a}={v:g}" for a, v in model["rotate"].items())
            words += ["--rotate", ps_quote(f"{n}:{angles}")]
    words += ["--name", ps_quote(entry["name"])]
    return script_command("prep", *words)


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def log_path():
    from anycubic_slicer_mcp.install import state_dir
    return state_dir() / printlog.FILE_NAME


def later_path():
    # Documents, not the MCP's AppData folder: a packaged app gets a private AppData that uninstalling deletes.
    return pathlib.Path.home() / "Documents" / "ac-anycubic-print" / "print-later.jsonl"


def history(ns, path):
    entries = (printlog.find(path, ns.text) if ns.text else printlog.read(path))
    if not entries:
        print("No prepared job matches." if ns.text else "The print log is empty.")
        return
    print("Prepared jobs. This does not show whether they were printed.")
    for e in entries[:max(ns.limit, 0)]:
        print("  ".join([e["id"], e["time"], e["name"], f"{len(e['models'])} x {e['copies']}", e["material"],
                         f"{e['grams']:g} g", " + ".join(t or "?" for t in e["time_normal"]),
                         "used" if e.get("used") else "-"]))


def last(ns, path):
    entries = (printlog.find(path, ns.text) if ns.text else printlog.read(path))
    if not entries:
        raise Stop("No prepared job matches." if ns.text else "The print log is empty.")
    entry = entries[0]
    report = entry | {"files_state": printlog.state(entry["files"]), "models_state": printlog.state(entry["models"])}
    if entry.get("accepted"):
        report["accepted_then"] = "Gates were accepted for this job; ask the user again."
    print(json.dumps(report, indent=2))
    # Outside the JSON, which would double the backslashes, so that the lines can be pasted as they are.
    if report["files_state"] == "ready":
        for item in entry["files"]:
            if item["path"].lower().endswith(".gcode.3mf"):
                print("check_command: "
                      + script_command("check", ps_quote(item["path"]), "--material", ps_quote(entry["material"])))
    print("prep_command: " + prep_command(entry))


def later(ns, path):
    """Projects saved to print another day, in a file next to the print log."""
    if ns.action == "add":
        if not ns.text:
            raise Stop("later add needs a name.")
        files = [pathlib.Path(f).resolve() for f in ns.file]
        missing = [str(f) for f in files if not f.is_file()]
        if missing:
            raise Stop("File not found: " + ", ".join(missing))
        entry = {"id": secrets.token_hex(3), "time": now(), "name": ns.text, "link": ns.link, "license": ns.license,
                 "note": ns.note, "files": [{"path": str(f)} for f in files], "done": None}
        printlog.append(path, entry)
        print(f"SAVED {entry['id']} in {path}")
    elif ns.action == "done":
        try:
            printlog.update(path, ns.text, done=now())
        except KeyError:
            raise Stop(f"No saved project {ns.text}. See later list.")
        print(f"{ns.text} marked as done.")
    else:
        entries = printlog.find(path, ns.text) if ns.text else printlog.read(path)
        if not entries:
            print("No saved project matches." if ns.text else "No project saved yet.")
        for e in entries:
            print(json.dumps(e))


def used(ns, path, inventory):
    """Subtract a printed job from its spool(s). Only after the user says it was printed."""
    entry = next((e for e in printlog.read(path) if e["id"] == ns.id), None)
    if not entry:
        raise Stop(f"No log entry {ns.id}. See history.")
    if entry.get("used") and not ns.again:
        raise Stop(f"{ns.id} is already marked as used. Add --again only if the same file was printed once more.")
    if ns.grams is not None and not (math.isfinite(ns.grams) and ns.grams >= 0):
        raise Stop("--grams must be 0 or more")
    recorded = entry.get("spools") or []
    one_filament = len(entry.get("filaments") or []) == 1
    targets, unassigned = [], []
    if ns.grams != 0:
        if ns.spool:
            if not one_filament:
                raise Stop("--spool is only for a job with one filament.")
            targets = [{"id": ns.spool, "grams": entry["grams"]}]
        elif recorded:
            targets = [{"id": s["id"], "grams": s["grams"]} for s in recorded]
            covered = {slot for s in recorded for slot in s.get("slots", [])}
            unassigned = [f["slot"] for f in entry.get("filaments", []) if f["slot"] not in covered]
        elif one_filament:
            raise Stop("No spool is recorded for this job: add --spool ID (see tool list_spools).")
        else:
            raise Stop("No spool is recorded for this job and it uses several filaments: "
                       "subtract by hand with tool update_spool.")
        if ns.grams is not None:
            if len(targets) != 1 or unassigned:
                raise Stop("--grams is only for a job with one spool.")
            targets = [{"id": targets[0]["id"], "grams": ns.grams}]
    known = {s["id"] for s in inventory.list()["spools"]}
    missing = [t["id"] for t in targets if t["id"] not in known]
    if missing:
        raise Stop(f"No spool {', '.join(missing)}; nothing was subtracted.")
    done, left = [], []
    for target in targets:
        try:
            spool = inventory.update(target["id"], use_g=target["grams"])
        except (OSError, KeyError, ValueError) as exc:
            if done:  # logged, so that running it again doesn't subtract these a second time
                with contextlib.suppress(OSError, KeyError):
                    printlog.update(path, ns.id, used=[*entry.get("used", []), {"time": now(), "spools": done}])
            raise Stop(f"Subtracting from {target['id']} failed: {exc}. Already subtracted, don't repeat: "
                       f"{done or 'nothing'}")
        done.append(target)
        left.append(f"spool {target['id']}: {target['grams']:g} g subtracted, {spool['remaining_g']:g} g left")
    try:
        printlog.update(path, ns.id, used=[*entry.get("used", []), {"time": now(), "spools": done}])
    except (OSError, KeyError) as exc:
        if done:
            raise Stop(f"SUBTRACTED ({done}), but the print log could not be updated: {exc}. "
                       "Do not run used again for this job.")
        raise Stop(f"The print log could not be updated: {exc}")
    print("\n".join(left) or f"{ns.id} marked; nothing was subtracted.")
    if unassigned:
        print(f"NOTE: no spool is recorded for slot(s) {unassigned}; nothing was subtracted for them.")


# ---- MCP ----

async def call(session, tool_name, /, **args):
    res = await session.call_tool(tool_name, args)
    texts = [c.text for c in res.content if c.type == "text"]
    if res.isError:
        raise Stop(f"{tool_name} failed: {' '.join(texts)}")
    return res, (texts[0] if texts else "")


async def prep(session, ns, server):
    models = [pathlib.Path(m).resolve() for m in ns.models]
    for model in models:
        if not model.is_file():
            raise Stop(f"File not found: {model}")
    try:
        rotations = parse_rotations(ns.rotate, len(models))
    except ValueError as exc:
        raise Stop(str(exc))
    name = ns.name or default_name([m.stem for m in models])
    out = models[0].parent / f"{name}-sliced"
    # Remove this script's earlier output first, so a blocked run can't leave an old file that looks current.
    stem = glob.escape(name[:100].strip(" ."))
    for pattern in (f"{stem}.gcode", f"{stem}_plate*.gcode", f"{stem}.gcode.3mf", "plate*-first-layer.png",
                    "plate*-middle-layer.png", "plate*-side.png", "rotated-*.stl"):
        for old in out.glob(pattern):
            if old.resolve() not in models:
                old.unlink()

    staging = len(models) > 1 or any(rotations)
    if staging:
        for model in models:
            if model.suffix.lower() == ".3mf":
                raise Stop(f"BLOCKED 3mf-alone: {model.name} can only be prepared alone and unrotated. "
                           "Use its STL files, or export them from the slicer.")
    check_conf(server.LIB)
    if ns.open:
        check_slicer_closed(server.INSTALL.executable.name)
    findings = gates.Findings()
    try:
        overrides = gates.parse_overrides(ns.set)
    except ValueError as exc:
        raise Stop(str(exc))
    gates.check_overrides(overrides, server.LIB.known_keys("machine"), findings)
    if findings.hard:
        finish(findings, ns.accept)
    spools = server.INVENTORY.list()["spools"]
    unknown = [i for i in ns.spool if i not in {s["id"] for s in spools}]
    if unknown:
        raise Stop(f"No spool {', '.join(unknown)}. See tool list_spools.")

    selection = server.LIB.selection()
    with tempfile.TemporaryDirectory(prefix="anycubic-skill-") as tmp:
        inputs = models
        if staging:
            from anycubic_slicer_mcp.mesh import rotation
            staged = pathlib.Path(tmp) / "staged"
            staged.mkdir()
            inputs = []
            for n, (model, angles) in enumerate(zip(models, rotations), 1):
                try:
                    mesh = server._model_mesh(str(model))
                    if angles:
                        mesh = mesh.transformed(rotation(*(angles.get(a, 0) for a in "xyz")))
                    # the number identifies the part in the sliced file
                    inputs.append(mesh.on_bed().save_stl(staged / f"{n}_{model.stem[:60]}.stl"))
                except Exception as exc:
                    raise Stop(f"{model.name} can't be read: {exc}")

        groups = {}  # identical model and rotation -> positions
        for n, (model, angles) in enumerate(zip(models, rotations), 1):
            groups.setdefault((str(model), tuple(sorted((angles or {}).items()))), []).append(n)
        measured = {}
        for positions in groups.values():
            path = str(inputs[positions[0] - 1])
            info = json.loads((await call(session, "model_info", path=path))[1])
            measured[positions[0]] = (info, server._model_mesh(path).overhangs(threshold_deg=60))
        sizes = {n: measured[positions[0]][0]["size_mm"] for positions in groups.values() for n in positions}

        args = {"models": [str(p) for p in inputs], "output_dir": str(pathlib.Path(tmp) / "sliced"),
                "output_name": name, "copies": ns.copies}
        if overrides:
            args["overrides"] = overrides
        if ns.filament:
            args["filaments"] = [ns.filament]
        sliced = json.loads((await call(session, "slice_model", **args))[1])
        packed = pathlib.Path(sliced["gcode_3mf"] or "missing.gcode.3mf")
        facts = gates.check_file(packed, ns.material, overrides, findings)
        if not findings.hard:  # the plain .gcode files must be the ones just checked inside the 3MF
            with zipfile.ZipFile(packed) as z:
                for plate in sliced["plates"]:
                    inside = z.read(f"Metadata/plate_{plate['plate']}.gcode")
                    plain = pathlib.Path(plate["gcode"]).read_bytes()
                    if hashlib.sha256(inside).digest() != hashlib.sha256(plain).digest():
                        findings.block("file-mismatch", "the .gcode and the .gcode.3mf differ")
        if facts:
            gates.check_parts([p for plate in facts for p in plate.get("parts", [])], [m.name for m in models],
                              ns.copies, staging, findings)
            laid_out = not staging and models[0].suffix.lower() == ".3mf" and ns.copies == 1
            gates.check_plates(facts, laid_out, findings)
        supported = {gates.part_number(p) for plate in facts for p in plate.get("supported_parts", [])}
        for positions in groups.values():
            n = positions[0]
            info, overhangs = measured[n]
            if len(models) == 1:
                gates.check_model(info, overhangs, any(p.get("support_used") for p in facts), findings)
            else:
                also = f", also covers positions {', '.join(map(str, positions[1:]))}" if positions[1:] else ""
                gates.check_model(info, overhangs, all(i in supported for i in positions), findings, n,
                                  f"model {n} ({models[n - 1].name}){also}: ")

        filaments = job_filaments(facts)
        job_spools, spool_notes = [], []
        if ns.spool and len(ns.spool) != len(filaments):
            findings.block("spool-count", f"{len(ns.spool)} --spool given, the job uses {len(filaments)} filament(s); "
                           "give one per filament, in slot order")
        else:
            job_spools, spool_notes = choose_spools(filaments, spools, ns.spool)
            check_spools(job_spools, spools, findings)
        if findings.hard:
            finish(findings, ns.accept)

        out.mkdir(exist_ok=True)
        previews = []
        for plate in sliced["plates"]:
            views = (("first-layer", {"layer": 1}), ("middle-layer", {"layer": max(1, plate["layers"] // 2)}),
                     ("side", {"view": "side"}))
            for label, view in views:
                res, _ = await call(session, "preview_gcode", path=plate["gcode"], **view)
                for c in res.content:
                    if c.type == "image":
                        png = out / f"plate{plate['plate']}-{label}.png"
                        png.write_bytes(base64.b64decode(c.data))
                        previews.append(str(png))
        notes = list(sliced["warnings"]) + spool_notes
        try:
            notes += pending_note(job_spools, printlog.read(log_path()))
        except OSError as exc:
            notes.append(f"The print log can't be read: {exc}")
        # 4 is Textured PEI and 3 Smooth in the slicer's settings file, which can lag behind the window.
        if facts[0]["plate_type"] == "Textured PEI Plate" and str(selection["bed_type"]) != "4":
            notes.append("The slicer window's saved plate type is not Textured PEI, but this file is. "
                         "The user must check 'Tipo de mesa' before slicing there.")
        if sliced["filaments"][:1] != selection["filaments"][:1]:
            notes.append(f"The slicer window has {selection['filaments']} selected; this file uses {sliced['filaments']}.")
        accepted = accepted_findings(findings, ns.accept)
        report = {"models": [{"n": n, "file": str(m), "rotate": r, "size_mm": sizes[n]}
                             for n, (m, r) in enumerate(zip(models, rotations), 1)],
                  "plates": facts, "previews": previews, "notes": notes, "spools": job_spools, "accepted": accepted}
        if not gates.verdict(findings, ns.accept):
            # the window has to import the rotated copies, the originals lie the old way
            window = []
            for model, angles, path in zip(models, rotations, inputs):
                if angles:
                    copy = out / f"rotated-{path.name}"
                    shutil.copyfile(path, copy)
                    window.append(str(copy))
                else:
                    window.append(str(model))
            report |= {"import_in_window": window, "copies": ns.copies}
        print(json.dumps(report, indent=2), flush=True)
        finish(findings, ns.accept)

        files = [shutil.move(p, out / pathlib.Path(p).name)
                 for p in [*(p["gcode"] for p in sliced["plates"]), str(packed)]]
    print("PASSED " + json.dumps([str(p) for p in files]), flush=True)
    try:
        entry = {"id": secrets.token_hex(3), "time": now(), "name": name,
                 "models": [{"path": str(m), "sha256": printlog.sha256(m), "rotate": r}
                            for m, r in zip(models, rotations)],
                 "copies": ns.copies, "material": ns.material, "filament": ns.filament,
                 "filament_preset": facts[0]["filament_preset"], "process_preset": facts[0]["process_preset"],
                 "set": overrides, "accepted": accepted, "plates": len(facts),
                 "time_normal": [p["time_normal"] for p in facts],
                 "grams": round(sum(p["grams"] for p in facts), 2), "filaments": filaments, "spools": job_spools,
                 "files": [{"path": str(p), "sha256": printlog.sha256(p)} for p in files], "used": []}
        printlog.append(log_path(), entry)
        print(f"LOGGED {entry['id']}", flush=True)
    except Exception as exc:  # the files are good either way
        print(f"NOTE: not written to the print log: {exc}", flush=True)
    if ns.open:
        try:
            check_slicer_closed(server.INSTALL.executable.name)
            print((await call(session, "open_in_slicer", path=str(files[-1])))[1])
        except Stop as exc:
            raise Stop(f"The files above passed the gates and can be used; only opening them failed.\n{exc}")


async def tool(session, ns, server):
    from_file = read_args_file(ns.args_file) if ns.args_file else {}
    pairs = prepare_tool(ns.name, ns.pairs, from_file)
    schema = next((t.inputSchema for t in (await session.list_tools()).tools if t.name == ns.name), None)
    if schema is None:
        raise Stop(f"This MCP version has no tool {ns.name}.")
    args = type_args(ns.name, schema, pairs, from_file)
    if TOOLS[ns.name] in ("plan", "slice"):
        check_conf(server.LIB)
    res, _ = await call(session, ns.name, **args)
    for c in res.content:
        if c.type == "text":
            print(c.text)
        elif c.type == "image" and ns.name == "preview_gcode":  # the other image tools write their own file
            png = pathlib.Path(tempfile.mkdtemp(prefix="anycubic-preview-")) / "preview.png"
            png.write_bytes(base64.b64decode(c.data))
            print(png)
    if TOOLS[ns.name] == "slice" and ns.name != "plan_project":
        print('NOT CHECKED: run "check" on every .gcode.3mf above before it is used.')


async def run(ns):
    from anycubic_slicer_mcp import server
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    stopped = None
    # The client passes only a few variables on; the server's own settings must reach it too.
    env = {k: v for k, v in os.environ.items() if k.startswith("ANYCUBIC_")}
    with open(pathlib.Path.home() / ".anycubic-skill.log", "w", encoding="utf-8") as log:
        async with stdio_client(StdioServerParameters(command=server_command(), env=env), errlog=log) as (r, w):
            async with ClientSession(r, w) as session:
                await session.initialize()
                try:
                    if ns.command == "status":
                        print((await call(session, "slicer_status"))[1], flush=True)
                        check_conf(server.LIB)
                    elif ns.command == "tool":
                        await tool(session, ns, server)
                    else:
                        await prep(session, ns, server)
                except Stop as exc:  # kept inside: the client library would wrap it in an exception group
                    stopped = exc
    if stopped:
        raise stopped


def log_command(ns):
    from anycubic_slicer_mcp import server

    if ns.command == "later":
        later(ns, later_path())
    elif ns.command == "used":
        used(ns, log_path(), server.INVENTORY)
    else:
        (history if ns.command == "history" else last)(ns, log_path())


def check(ns):
    path = pathlib.Path(ns.file).resolve()
    if not path.is_file() or not path.name.lower().endswith((".gcode", ".gcode.3mf")):
        raise Stop(f"Not a .gcode or .gcode.3mf file: {path}")
    findings = gates.Findings()
    facts = gates.check_file(path, ns.material, {}, findings)
    print(json.dumps({"plates": facts, "accepted": accepted_findings(findings, ns.accept)}, indent=2), flush=True)
    finish(findings, ns.accept)
    print("PASSED")


def parser():
    ap = argparse.ArgumentParser(epilog="Soft gates for --accept: " + "; ".join(f"{k} ({v})" for k, v in gates.SOFT.items()))
    sub = ap.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="printer, process and filament selected in the slicer")
    p = sub.add_parser("prep", help="model files to a checked plate")
    p.add_argument("models", nargs="+", metavar="MODEL", help="STL, 3MF, OBJ or STEP; repeat a path for two of it. "
                   "A 3MF only alone and unrotated")
    p.add_argument("--rotate", action="append", default=[], metavar="N:AXIS=DEG[,AXIS=DEG]",
                   help="turn model N (its position, from 1, or 'all'): X, then Y, then Z, about fixed axes")
    p.add_argument("--name", type=name_arg, help="base name of the output, default from the first model")
    p.add_argument("--filament", help="filament preset, default: the one selected in the slicer")
    p.add_argument("--open", action="store_true")
    p.add_argument("--copies", type=int, default=1, help="copies of every model")
    p.add_argument("--set", action="append", metavar="key=value")
    p.add_argument("--spool", action="append", default=[], metavar="ID",
                   help="recorded spool used, one per filament in slot order")
    c = sub.add_parser("check", help="run the gates on an already sliced file")
    c.add_argument("file")
    for q in (p, c):
        q.add_argument("--material", required=True, help="base type of the loaded spool as the user states it, e.g. PLA (also for PLA+ or Silk), PETG, PLA,PVA")
        q.add_argument("--accept", action="append", default=[], type=accept_arg, metavar="GATE[:N]")
    t = sub.add_parser("tool", help="an MCP tool the other commands don't cover",
                       epilog="Allowed: " + ", ".join(TOOLS))
    t.add_argument("name")
    t.add_argument("pairs", nargs="*", metavar="key=value", help="repeat a key for a list")
    t.add_argument("--args-file", help="JSON object, for object arguments")
    h = sub.add_parser("history", help="jobs prepared before (not whether they were printed)")
    h.add_argument("text", nargs="?")
    h.add_argument("--limit", type=int, default=10)
    sub.add_parser("last", help="the newest prepared job, and how to repeat it").add_argument("text", nargs="?")
    w = sub.add_parser("later", help="projects saved to print another day")
    w.add_argument("action", choices=("add", "list", "done"))
    w.add_argument("text", nargs="?", help="add: the name; list: words to look for; done: the id")
    w.add_argument("--link")
    w.add_argument("--license")
    w.add_argument("--note")
    w.add_argument("--file", action="append", default=[], metavar="PATH", help="model file already on this computer")
    u = sub.add_parser("used", help="subtract a printed job from its spool; only after the user says it was printed")
    u.add_argument("id")
    u.add_argument("--grams", type=float, help="grams really used; 0 = never printed")
    u.add_argument("--spool", metavar="ID")
    u.add_argument("--again", action="store_true", help="the same file was printed once more")
    return ap


def main():
    ns = parser().parse_args()
    sys.stdout.reconfigure(errors="backslashreplace")  # a piped Windows console may not be UTF-8
    try:
        if ns.command == "tool":  # refusals come first, before anything is started
            prepare_tool(ns.name, ns.pairs, read_args_file(ns.args_file) if ns.args_file else {})
        if ns.command != "check":
            if sys.platform != "win32":
                sys.exit(f"{ns.command} needs Windows Python, next to the slicer. Only check works elsewhere.")
            try:
                import anycubic_slicer_mcp  # noqa: F401
            except ImportError:
                exe = tool_python()
                if pathlib.Path(sys.executable).resolve() == exe.resolve():
                    sys.exit("anycubic-slicer-mcp is damaged; reinstall it.")
                # -I ignores PYTHONUTF8 and the like, so hand on what this output is encoded in
                utf8 = ["-X", "utf8"] if "utf" in (sys.stdout.encoding or "").lower() else []
                sys.exit(subprocess.run([str(exe), "-I", *utf8, __file__, *sys.argv[1:]]).returncode)
        if ns.command == "check":
            check(ns)
        elif ns.command in ("history", "last", "used", "later"):
            log_command(ns)
        else:
            asyncio.run(run(ns))
    except Stop as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
