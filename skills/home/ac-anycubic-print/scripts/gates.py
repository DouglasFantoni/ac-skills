"""Safety gates for sliced Kobra X files. Standard library only; anycubic.py runs them.

A hard gate always blocks. A soft gate blocks until it is accepted by name (--accept NAME).
"""
import re
import zipfile
from xml.etree import ElementTree

PRINTER = "Anycubic Kobra X"
MAX_NOZZLE, MAX_BED = 300, 100
SIZE = (260, 260, 260)
MAX_HOURS, MAX_GRAMS = 72, 1000  # official limit for one continuous print; one full spool

# Highest bed temperature in Anycubic's published range (None: no published figure found).
MATERIALS = {"PLA": 65, "PLA-CF": 65, "PETG": 85, "PETG-CF": 85, "TPU": 60, "PVA": None, "ABS": 100, "ASA": 100}
FUMES = {"ABS", "ASA"}

SOFT = {
    "override-unlisted": "a --set key outside the reviewed list",
    "override-ignored": "a --set value that is not in the sliced file",
    "not-watertight": "the model has holes or bad edges",
    "tiny-model": "largest side under 5 mm, often a unit mistake",
    "supports": "large overhangs and no supports in the slice",
    "bed-contact": "almost nothing touches the bed",
    "material-temp": "temperature outside the filament's range",
    "material-unknown": "material without a reviewed Kobra X preset",
    "fumes": "ABS or ASA: ventilated room that nobody is staying in",
    "slicer-warning": "a slicer warning that is not on the known-harmless list",
    "unknown-command": "G-code command not seen in normal Kobra X files",
    "long-print": f"over {MAX_HOURS} h",
    "heavy-print": f"over {MAX_GRAMS} g",
    "extra-plates": "the parts don't fit on one plate",
    "spool-low": "the recorded spool has less left than the job needs",
}

BED_PAIRS = [(k + "_initial_layer", k) for k in ("textured_plate_temp", "hot_plate_temp")]
NOZZLE_KEYS = ("nozzle_temperature_initial_layer", "nozzle_temperature")
OVERRIDES = {
    *(k for pair in BED_PAIRS for k in pair), *NOZZLE_KEYS,
    "wall_loops", "sparse_infill_density", "sparse_infill_pattern", "top_shell_layers", "bottom_shell_layers",
    "enable_support", "support_type", "support_on_build_plate_only", "support_threshold_angle",
    "brim_type", "brim_width", "outer_wall_speed", "seam_position", "ironing_type",
    "xy_contour_compensation", "xy_hole_compensation", "filament_retraction_length",
}
# The gates read these from the sliced file to know what the spool is; changing them would switch the gates off.
SPOOL_KEYS = {"filament_type", "nozzle_temperature_range_low", "nozzle_temperature_range_high"}
HARMLESS_WARNINGS = {"bed temperature too high than filament", "not support traditional timelapse",
                     "not generate timelapse"}
KNOWN_COMMANDS = set("""G0 G1 G2 G3 G4 G9111 G17 G21 G90 G91 G92 M73 M75 M82 M83 M84 M104 M106 M107 M109 M117 M140
M190 M201 M203 M204 M205 M220 M221 M400 M900 EXCLUDE_OBJECT_DEFINE EXCLUDE_OBJECT_START EXCLUDE_OBJECT_END
SET_VELOCITY_LIMIT""".split())
# Heating commands this scan does not measure. Never seen in Kobra X files, so they block.
OTHER_HEAT = {"M141", "M191", "M301", "M303", "M304", "M568", "G10"}

COMMAND = re.compile(r"\s*(?:N\d+\s*)?([GMT]\d+(?:\.\d+)?|[A-Z_][A-Z0-9_]*)(.*)", re.I)
WORD = re.compile(r"([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))")
SETTING = re.compile(r"; ([A-Za-z][^=;]*?)\s*=\s*(.*)")


class Findings:
    def __init__(self):
        self.hard, self.soft = [], []

    def block(self, gate, message):
        self.hard.append((gate, message))

    def ask(self, gate, message, part=None):
        """part (a model's position) makes the key gate:N, so that a yes for one model doesn't cover another."""
        assert gate in SOFT, gate
        self.soft.append((gate if part is None else f"{gate}:{part}", message))


def parse_overrides(items):
    """['a=1'] -> {'a': '1'}, with true/false in the form the slicer stores."""
    out = {}
    for item in items or []:
        key, sep, value = item.partition("=")
        key, value = key.strip(), value.strip()
        if not sep or not key or not value:
            raise ValueError(f"--set {item!r}: use key=value")
        if key in out:
            raise ValueError(f"--set {key} was given twice")
        out[key] = {"true": "1", "false": "0"}.get(value.lower(), value)
    return out


def check_overrides(overrides, machine_keys, f):
    for key, value in overrides.items():
        if key in machine_keys:
            f.block("override-machine", f"{key} is a printer setting; it describes the machine and is not changed per print")
        elif key in SPOOL_KEYS:
            f.block("override-spool", f"{key} describes the spool; choose the matching preset with --filament instead")
        elif key not in OVERRIDES:
            f.ask("override-unlisted", f"{key}={value}")
        if "_temp" in key and "range" not in key:
            limit = MAX_NOZZLE if key.startswith("nozzle") else MAX_BED
            try:
                ok = 0 < float(value) <= limit
            except ValueError:
                ok = False
            if key in OVERRIDES and not ok:
                f.block("temperature-limit", f"{key}={value}: must be a number above 0 and at most {limit}")
    for pair in (*BED_PAIRS, NOZZLE_KEYS):
        given = [k for k in pair if k in overrides]
        if len(given) == 1:
            missing = next(k for k in pair if k not in overrides)
            f.block("temperature-pair", f"{given[0]} needs {missing} too, or part of the print keeps the old temperature")


def hot_settings(value):
    """Temperature settings above the printer's limits, or unreadable, anywhere inside a tool's arguments."""
    bad = []
    if isinstance(value, list):
        for item in value:
            bad += hot_settings(item)
    elif isinstance(value, dict):
        for key, item in value.items():
            if "_temp" not in key or "range" in key:
                bad += hot_settings(item)
                continue
            limit = MAX_NOZZLE if key.startswith("nozzle") else MAX_BED
            try:
                texts = item if isinstance(item, list) else str(item).split(",")
                ok = all(float(t) <= limit for t in texts)
            except (TypeError, ValueError):
                ok = False
            if not ok:
                bad.append(f"{key}={item}: at most {limit} C")
    return bad


def check_model(info, overhangs, support_used, f, part=None, label=""):
    if not info["watertight"]:
        f.ask("not-watertight", f"{label}{info['open_edges']} open and {info['overshared_edges']} overshared edges; "
              "the slicer may repair it, look for missing walls in the previews", part)
    if max(info["size_mm"]) < 5:
        f.ask("tiny-model", f"{label}size {info['size_mm']} mm", part)
    if overhangs["overhang_area_mm2"] > 100 and not support_used:
        f.ask("supports", f"{label}about {overhangs['overhang_area_mm2']:.0f} mm2 faces down at a shallow angle and "
              "nothing supports it (bridges count too)", part)
    if overhangs["bed_contact_mm2"] < 20:
        f.ask("bed-contact", f"{label}only {overhangs['bed_contact_mm2']:.1f} mm2 rests on the bed; "
              "check the orientation", part)


def part_number(name):
    """The position of the model an object came from: staged files are named <N>_<stem>.stl."""
    m = re.match(r"(\d+)_", name or "")
    return int(m[1]) if m else None


def check_parts(parts, models, copies, staged, f):
    """The slicer silently drops a part that doesn't fit. parts: every object name, over all plates."""
    if not staged:  # what a single 3MF holds is unknown, but each copy of it is at least one object
        if (copies > 1 or not models[0].lower().endswith(".3mf")) and len(parts) < copies:
            f.block("parts-missing", f"{models[0]}: wanted {copies}, the sliced file has {len(parts)}")
        return
    numbers_found = [part_number(p) for p in parts]
    for n, model in enumerate(models, 1):
        found = numbers_found.count(n)
        if found != copies:
            f.block("parts-missing", f"model {n} ({model}): wanted {copies}, the sliced file has {found}. "
                    "It probably does not fit on the bed that way")


def check_plates(facts, is_3mf, f):
    """More than one plate is fine for a 3MF laid out by its author, otherwise it may be a surprise."""
    if len(facts) > 1 and not is_3mf:
        lines = "; ".join(f"plate {i}: {', '.join(p.get('parts') or ['?'])}" for i, p in enumerate(facts, 1))
        f.ask("extra-plates", f"{len(facts)} plates instead of one. {lines}")


def scan(lines):
    """Read what one G-code file really does: temperatures, extrusion area, commands, settings."""
    s = {"nozzle": set(), "bed": set(), "first": {}, "later": {"nozzle": set(), "bed": set()}, "bad": [],
         "unknown": set(), "settings": {}, "extruding_moves": 0, "min": [1e9] * 3, "max": [-1e9] * 3, "objects": 0,
         "supported": set()}
    pos, relative, layers, part = [0.0, 0.0, 0.0], False, 0, None

    def heat(kind, value):
        s[kind].add(value)
        if layers == 0:
            s["first"][kind] = value
        elif value:
            s["later"][kind].add(value)

    for line in lines:
        if line.startswith(";"):
            if line.startswith(";LAYER_CHANGE"):
                layers += 1
            elif line.startswith(";TYPE:Support"):
                if part:
                    s["supported"].add(part)
            else:
                m = SETTING.match(line)
                if m:
                    s["settings"][m[1]] = m[2].strip().strip('"')
            continue
        m = COMMAND.match(line.split(";", 1)[0].upper())
        if not m:
            if line.split(";", 1)[0].strip():
                s["unknown"].add(line.strip()[:40])
            continue
        cmd, rest = m[1], m[2]
        if cmd in ("G0", "G1", "G2", "G3"):
            words = dict(WORD.findall(rest))
            for i, axis in enumerate("XYZ"):
                if axis in words:
                    pos[i] = float(words[axis]) + (pos[i] if relative else 0)
            if pos[2] < 0:
                s["min"][2] = min(s["min"][2], pos[2])
            if layers and float(words.get("E", 0)) > 0 and ("X" in words or "Y" in words):
                s["extruding_moves"] += 1
                for i in range(3):
                    s["min"][i] = min(s["min"][i], pos[i])
                    s["max"][i] = max(s["max"][i], pos[i])
        elif cmd in ("G90", "G91"):
            relative = cmd == "G91"
        elif cmd in ("M104", "M109", "M140", "M190"):
            values = [float(v) for k, v in WORD.findall(rest) if k in "SR"]
            if not values:
                s["bad"].append(line.strip()[:60])
            for v in values:
                heat("nozzle" if cmd in ("M104", "M109") else "bed", v)
        elif cmd == "G9111":
            for kind, name in (("bed", "BEDTEMP"), ("nozzle", "EXTRUDERTEMP")):
                v = re.search(name + r"\s*=\s*(\d+(?:\.\d+)?)(?=\s|$)", rest)
                if v:
                    heat(kind, float(v[1]))
                else:
                    s["bad"].append(line.strip()[:60])
        elif cmd in OTHER_HEAT or "HEATER" in cmd or "TEMP" in cmd:
            s["bad"].append(line.strip()[:60])
        elif cmd == "G92" and re.search("[XYZ]", rest):
            s["unknown"].add("G92 with X/Y/Z (shifts the coordinates)")
        elif cmd == "EXCLUDE_OBJECT_DEFINE":
            s["objects"] += 1
        elif cmd == "EXCLUDE_OBJECT_START":
            name = re.search(r"NAME=(.*)", line, re.I)  # the raw line: cmd and rest are upper case
            part = name[1].strip() if name else None
        elif cmd == "EXCLUDE_OBJECT_END":
            part = None
        elif cmd not in KNOWN_COMMANDS and not re.fullmatch(r"T\d+", cmd):
            s["unknown"].add(cmd)
    return s


def split(value):
    return [v.strip().strip('"') for v in re.split(r"[,;]", value or "") if v.strip()]


def numbers(value):
    return [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", value or "")]


def hours(text):
    units = {"d": 24, "h": 1, "m": 1 / 60, "s": 1 / 3600}
    return sum(float(n) * units[u] for n, u in re.findall(r"([\d.]+)\s*([dhms])", text or ""))


def same(a, b):
    a, b = a.strip().rstrip("%"), b.strip().rstrip("%")
    try:
        return float(a) == float(b)
    except ValueError:
        return a.lower() == b.lower()


def check_gcode(name, s, material, overrides, f):
    """Gates on one scanned file. Returns the facts to report."""
    cfg = s["settings"]
    if cfg.get("printer_model") != PRINTER:
        f.block("wrong-printer", f"{name}: sliced for {cfg.get('printer_model') or 'an unknown printer'}, not {PRINTER} "
                "(or the file is cut short)")
    for kind, limit in (("nozzle", MAX_NOZZLE), ("bed", MAX_BED)):
        hot = [t for t in s[kind] if t > limit]
        if hot:
            f.block("temperature-limit", f"{name}: {kind} {max(hot):g} C, the printer's maximum is {limit} C")
        if not any(s[kind]):
            f.block("temperature-unreadable", f"{name}: no {kind} temperature found, so the limit can't be checked")
    if s["bad"]:
        f.block("temperature-unreadable", f"{name}: heating command that can't be checked: {s['bad'][0]}")
    if not s["extruding_moves"]:
        f.block("empty-slice", f"{name}: nothing is printed")
    elif min(s["min"]) < -0.1 or any(hi > size + 0.1 for hi, size in zip(s["max"], SIZE)):
        f.block("off-bed", f"{name}: moves outside {SIZE[0]} x {SIZE[1]} x {SIZE[2]} mm, X/Y/Z from "
                f"{[round(v, 1) for v in s['min']]} to {[round(v, 1) for v in s['max']]} (model, brim or prime tower)")
    if s["unknown"]:
        f.ask("unknown-command", f"{name}: {', '.join(sorted(s['unknown'])[:8])}")

    grams = numbers(cfg.get("filament used [g]"))
    types = [t.upper() for t in split(cfg.get("filament_type"))]
    used = [i for i, g in enumerate(grams) if g > 0 and i < len(types)] or list(range(len(types)))
    used_types = sorted({types[i] for i in used})
    wanted = sorted({m.upper() for m in split(material)})
    if used_types != wanted:
        f.block("material-mismatch", f"{name}: sliced for {'+'.join(used_types) or 'unknown'}, but the loaded spool is "
                f"{'+'.join(wanted)}. Slice again with the matching --filament preset. Use the base type: PLA for PLA+, Silk or Matte")
    for t in used_types:
        if t not in MATERIALS:
            f.ask("material-unknown", f"{name}: {t}")
        elif MATERIALS[t] and any(MATERIALS[t] < b <= MAX_BED for b in s["bed"]):
            f.ask("material-temp", f"{name}: bed {max(s['bed']):g} C, {t} range ends at {MATERIALS[t]} C")
        if t in FUMES:
            f.ask("fumes", f"{name}: {t} gives off harmful fumes; tell the user before going on")
    low, high = numbers(cfg.get("nozzle_temperature_range_low")), numbers(cfg.get("nozzle_temperature_range_high"))
    if low and high:
        lo, hi = (pick([v[i] for i in used if i < len(v)] or v) for pick, v in ((min, low), (max, high)))
        odd = sorted(t for t in s["nozzle"] if t and not lo <= t <= hi and t <= MAX_NOZZLE)
        if odd:
            f.ask("material-temp", f"{name}: nozzle {odd[0]:g} C, the filament preset's range is {lo:g}-{hi:g} C")

    for key, value in overrides.items():
        actual = split(cfg.get(key)) or [cfg.get(key) or "missing"]
        kind = "nozzle" if key in NOZZLE_KEYS else "bed"
        if key.endswith("_initial_layer") and key in OVERRIDES:
            actual = [f"{s['first'].get(kind, 0):g}"]
        elif any(key == later for _, later in (*BED_PAIRS, NOZZLE_KEYS)):
            actual = [f"{t:g}" for t in s["later"][kind] or {s["first"].get(kind, 0)}]
        if not any(same(value, a) for a in actual):
            f.ask("override-ignored", f"{name}: {key}={value} was requested, the file has {', '.join(actual)}")

    time = cfg.get("estimated printing time (normal mode)")
    total = sum(grams)
    if hours(time) > MAX_HOURS:
        f.ask("long-print", f"{name}: {time}")
    if total > MAX_GRAMS:
        f.ask("heavy-print", f"{name}: {total:.0f} g")
    return {"file": name, "time_normal": time, "grams": round(total, 2), "material": used_types,
            "filaments": [{"slot": i + 1, "type": types[i], "grams": round(grams[i], 2)}
                          for i in used if i < len(grams) and grams[i] > 0],
            "filament_preset": cfg.get("filament_settings_id"), "process_preset": cfg.get("print_settings_id"),
            "nozzle_mm": cfg.get("nozzle_diameter"), "plate_type": cfg.get("curr_bed_type"),
            "brim": cfg.get("brim_type"), "objects": s["objects"],
            "nozzle_c": sorted(t for t in s["nozzle"] if t), "bed_c": sorted(t for t in s["bed"] if t)}


def check_file(path, material, overrides, f):
    """Gates on a .gcode or .gcode.3mf. Returns one facts dict per plate."""
    if path.name.lower().endswith(".gcode"):
        with open(path, encoding="utf-8", errors="replace") as fh:
            facts = check_gcode(path.name, scan(fh), material, overrides, f)
        return [facts | {"slicer_warnings": "not stored in a .gcode; check the .gcode.3mf for them"}]
    facts = []
    try:
        with zipfile.ZipFile(path) as z:
            names = sorted(n for n in z.namelist() if re.fullmatch(r"Metadata/plate_\d+\.gcode", n))
            if not names:
                raise ValueError("no sliced plate inside")
            plates = {p.find("metadata[@key='index']").get("value"): p
                      for p in ElementTree.fromstring(z.read("Metadata/slice_info.config")).findall("plate")}
            for n in names:
                with z.open(n) as fh:
                    scanned = scan(b.decode("utf-8", "replace") for b in fh)
                one = check_gcode(n.split("/")[1], scanned, material, overrides, f)
                plate = plates[re.findall(r"\d+", n)[0]]
                meta = {m.get("key"): m.get("value") for m in plate.findall("metadata")}
                if meta.get("outside") == "true":
                    f.block("off-bed", f"{one['file']}: the slicer says part of it is outside the printable area")
                one["support_used"] = meta.get("support_used") == "true"
                one["parts"] = [o.get("name", "") for o in plate.findall("object")]
                one["supported_parts"] = sorted(scanned["supported"])
                one["slicer_warnings"] = [w.get("msg", "").replace("_", " ") for w in plate.findall("warning")]
                for w in one["slicer_warnings"]:
                    if w not in HARMLESS_WARNINGS:
                        f.ask("slicer-warning", f"{one['file']}: {w}")
                facts.append(one)
    except (OSError, KeyError, ValueError, AttributeError, zipfile.BadZipFile, ElementTree.ParseError) as exc:
        f.block("unreadable-file", f"{path.name}: {exc!r}")
    return facts


def verdict(f, accepted):
    """Lines describing what blocks; empty when the file may be used."""
    lines = [f"BLOCKED {g}: {m}" for g, m in f.hard]
    lines += [f"NEEDS THE USER'S OK {g}: {m}  (then add --accept {g})" for g, m in f.soft if g not in accepted]
    fired = {g for g, _ in f.soft}
    if not f.hard:
        lines += [f"BLOCKED accept: --accept {g} was given but that gate did not fire; remove it"
                  for g in accepted if g not in fired]
    return lines
