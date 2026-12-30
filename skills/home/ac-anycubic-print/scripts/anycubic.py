"""Slice with the Anycubic Slicer MCP and pass the result through the safety gates (gates.py).

    python anycubic.py status
    python anycubic.py prep MODEL --material PLA [--filament PRESET] [--copies N] [--set key=value ...]
                                  [--accept GATE ...] [--open]
    python anycubic.py check FILE.gcode|FILE.gcode.3mf --material PLA [--accept GATE ...]

Any blocked gate ends with exit code 1, and prep then leaves no sliced file behind.
Never starts, pauses or stops a print.
"""
import argparse
import asyncio
import base64
import glob
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True  # no __pycache__ in the skill folder
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import gates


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


async def call(session, name, **args):
    res = await session.call_tool(name, args)
    texts = [c.text for c in res.content if c.type == "text"]
    if res.isError:
        raise Stop(f"{name} failed: {' '.join(texts)}")
    return res, (texts[0] if texts else "")


async def prep(session, ns, server):
    model = pathlib.Path(ns.model).resolve()
    if not model.is_file():
        raise Stop(f"File not found: {model}")
    out = model.parent / f"{model.stem}-sliced"
    # Remove this script's earlier output first, so a blocked run can't leave an old file that looks current.
    stem = glob.escape(model.stem[:100].strip(" ."))
    for pattern in (f"{stem}.gcode", f"{stem}_plate*.gcode", f"{stem}.gcode.3mf", "plate*-first-layer.png",
                    "plate*-middle-layer.png", "plate*-side.png"):
        for old in out.glob(pattern):
            old.unlink()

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

    selection = server.LIB.selection()
    info = json.loads((await call(session, "model_info", path=str(model)))[1])
    overhangs = server._model_mesh(str(model)).overhangs(threshold_deg=60)

    with tempfile.TemporaryDirectory(prefix="anycubic-skill-") as tmp:
        args = {"models": [str(model)], "output_dir": tmp, "output_name": model.stem, "copies": ns.copies}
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
        gates.check_model(info, overhangs, any(p.get("support_used") for p in facts), findings)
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
        notes = list(sliced["warnings"])
        # 4 is Textured PEI and 3 Smooth in the slicer's settings file, which can lag behind the window.
        if facts[0]["plate_type"] == "Textured PEI Plate" and str(selection["bed_type"]) != "4":
            notes.append("The slicer window's saved plate type is not Textured PEI, but this file is. "
                         "The user must check 'Tipo de mesa' before slicing there.")
        if sliced["filaments"][:1] != selection["filaments"][:1]:
            notes.append(f"The slicer window has {selection['filaments']} selected; this file uses {sliced['filaments']}.")
        print(json.dumps({"size_mm": info["size_mm"], "plates": facts, "previews": previews, "notes": notes,
                          "accepted": ns.accept}, indent=2), flush=True)
        finish(findings, ns.accept)

        files = [shutil.move(p, out / pathlib.Path(p).name)
                 for p in [*(p["gcode"] for p in sliced["plates"]), str(packed)]]
    print("PASSED " + json.dumps([str(p) for p in files]), flush=True)
    if ns.open:
        try:
            check_slicer_closed(server.INSTALL.executable.name)
            print((await call(session, "open_in_slicer", path=str(files[-1])))[1])
        except Stop as exc:
            raise Stop(f"The files above passed the gates and can be used; only opening them failed.\n{exc}")


async def run(ns):
    from anycubic_slicer_mcp import server
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    stopped = None
    with open(pathlib.Path.home() / ".anycubic-skill.log", "w", encoding="utf-8") as log:
        async with stdio_client(StdioServerParameters(command=server_command()), errlog=log) as (r, w):
            async with ClientSession(r, w) as session:
                await session.initialize()
                try:
                    if ns.command == "status":
                        print((await call(session, "slicer_status"))[1], flush=True)
                        check_conf(server.LIB)
                    else:
                        await prep(session, ns, server)
                except Stop as exc:  # kept inside: the client library would wrap it in an exception group
                    stopped = exc
    if stopped:
        raise stopped


def check(ns):
    path = pathlib.Path(ns.file).resolve()
    if not path.is_file() or not path.name.lower().endswith((".gcode", ".gcode.3mf")):
        raise Stop(f"Not a .gcode or .gcode.3mf file: {path}")
    findings = gates.Findings()
    facts = gates.check_file(path, ns.material, {}, findings)
    print(json.dumps({"plates": facts, "accepted": ns.accept}, indent=2), flush=True)
    finish(findings, ns.accept)
    print("PASSED")


def main():
    ap = argparse.ArgumentParser(epilog="Soft gates for --accept: " + "; ".join(f"{k} ({v})" for k, v in gates.SOFT.items()))
    sub = ap.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    p = sub.add_parser("prep")
    p.add_argument("model")
    p.add_argument("--filament", help="filament preset, default: the one selected in the slicer")
    p.add_argument("--open", action="store_true")
    p.add_argument("--copies", type=int, default=1)
    p.add_argument("--set", action="append", metavar="key=value")
    c = sub.add_parser("check")
    c.add_argument("file")
    for q in (p, c):
        q.add_argument("--material", required=True, help="base type of the loaded spool as the user states it, e.g. PLA (also for PLA+ or Silk), PETG, PLA,PVA")
        q.add_argument("--accept", action="append", default=[], choices=gates.SOFT, metavar="GATE")
    ns = ap.parse_args()
    sys.stdout.reconfigure(errors="backslashreplace")  # a piped Windows console may not be UTF-8
    if ns.command != "check":
        if sys.platform != "win32":
            sys.exit(f"{ns.command} needs Windows Python, next to the slicer. Only check works elsewhere.")
        try:
            import anycubic_slicer_mcp  # noqa: F401
        except ImportError:
            exe = tool_python()
            if pathlib.Path(sys.executable).resolve() == exe.resolve():
                sys.exit("anycubic-slicer-mcp is damaged; reinstall it.")
            sys.exit(subprocess.run([str(exe), "-I", __file__, *sys.argv[1:]]).returncode)
    try:
        check(ns) if ns.command == "check" else asyncio.run(run(ns))
    except Stop as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
