"""Tests for the skill's scripts. No MCP, slicer or printer; everything is written to temporary folders."""
import argparse
import contextlib
import io
import pathlib
import sys
import tempfile
import types
import unittest
import zipfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import anycubic  # noqa: E402  (must import without the MCP installed)
import gates  # noqa: E402
import printlog  # noqa: E402


def gcode(body=""):
    return ("; printer_model = Anycubic Kobra X\n; filament_type = PLA;PETG\n; filament used [g] = 12.3,0\n"
            "M104 S210\nM140 S60\n;LAYER_CHANGE\nG1 X10 Y10 Z0.2 E1\n" + body)


def obj(name, body=""):
    return f"EXCLUDE_OBJECT_START NAME={name}\n{body}G1 X20 Y20 E1\nEXCLUDE_OBJECT_END NAME={name}\n"


class Temp(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = pathlib.Path(tmp.name)


class GatesTest(Temp):
    def pack(self, plates):
        """A small .gcode.3mf: plates is [(object names, gcode text)]."""
        path = self.dir / "job.gcode.3mf"
        config = "<config>"
        with zipfile.ZipFile(path, "w") as z:
            for i, (names, text) in enumerate(plates, 1):
                objects = "".join(f'<object name="{n}"/>' for n in names)
                config += f'<plate><metadata key="index" value="{i}"/>{objects}</plate>'
                z.writestr(f"Metadata/plate_{i}.gcode", text)
            z.writestr("Metadata/slice_info.config", config + "</config>")
        return path

    def test_support_lines_go_to_their_object(self):
        body = obj("1_part_a.stl_id_0_copy_0") + obj("2_part_a.stl_id_0_copy_0", ";TYPE:Support interface\n")
        f = gates.Findings()
        facts = gates.check_file(self.pack([(["1_part_a.stl", "2_part_a.stl"], gcode(body))]), "PLA", {}, f)
        self.assertEqual(f.hard, [])
        self.assertEqual(facts[0]["parts"], ["1_part_a.stl", "2_part_a.stl"])
        self.assertEqual(facts[0]["supported_parts"], ["2_part_a.stl_id_0_copy_0"])
        self.assertEqual(gates.part_number(facts[0]["supported_parts"][0]), 2)
        self.assertEqual(facts[0]["filaments"], [{"slot": 1, "type": "PLA", "grams": 12.3}])

    def test_support_after_an_object_ends_is_nobodys(self):
        s = gates.scan(io.StringIO(obj("1_a.stl_id_0_copy_0") + ";TYPE:Support\n"))
        self.assertEqual(s["supported"], set())

    def test_plain_gcode_keeps_its_facts(self):
        path = self.dir / "a.gcode"
        path.write_text(gcode(), encoding="utf-8")
        facts = gates.check_file(path, "PLA", {}, gates.Findings())
        self.assertNotIn("parts", facts[0])
        self.assertEqual(facts[0]["filaments"][0]["grams"], 12.3)

    def test_accept_covers_only_its_model(self):
        info = {"watertight": True, "size_mm": [10, 10, 10]}
        over = {"overhang_area_mm2": 500, "bed_contact_mm2": 100}
        f = gates.Findings()
        gates.check_model(info, over, False, f, 1, "model 1 (a.stl): ")
        gates.check_model(info, over, False, f, 2, "model 2 (b.stl): ")
        self.assertEqual([k for k, _ in f.soft], ["supports:1", "supports:2"])
        self.assertTrue(f.soft[1][1].startswith("model 2 (b.stl): "))
        lines = gates.verdict(f, ["supports:1"])
        self.assertEqual(len(lines), 1)
        self.assertIn("--accept supports:2", lines[0])
        self.assertEqual(gates.verdict(f, ["supports:1", "supports:2"]), [])

    def test_accept_that_did_not_fire_blocks(self):
        f = gates.Findings()
        f.ask("supports", "x", 1)
        lines = gates.verdict(f, ["supports:1", "supports"])
        self.assertEqual([l.split(":")[0] for l in lines], ["BLOCKED accept"])

    def parts_missing(self, parts, models, copies, staged=True):
        f = gates.Findings()
        gates.check_parts(parts, models, copies, staged, f)
        self.assertEqual({g for g, _ in f.hard} - {"parts-missing"}, set())
        return [m for _, m in f.hard]

    def test_parts_missing(self):
        two = ["a.stl", "b.stl"]
        dropped = self.parts_missing(["2_b.stl"], two, 1)
        self.assertEqual(len(dropped), 1)
        self.assertIn("model 1 (a.stl): wanted 1, the sliced file has 0", dropped[0])
        self.assertIn("has 1", self.parts_missing(["1_a.stl", "2_b.stl", "2_b.stl"], two, 2)[0])
        self.assertEqual(self.parts_missing(["1_a.stl", "2_b.stl", "1_a.stl", "2_b.stl"], two, 2), [])
        self.assertTrue(self.parts_missing(["a.stl"], ["a.stl"], 2, staged=False))
        self.assertEqual(self.parts_missing(["x", "y"], ["a.step"], 1, staged=False), [])
        self.assertEqual(self.parts_missing([], ["a.3mf"], 1, staged=False), [])
        self.assertTrue(self.parts_missing(["x"], ["a.3mf"], 2, staged=False))
        self.assertEqual(self.parts_missing(["x", "y"], ["a.3mf"], 2, staged=False), [])

    def test_parts_over_two_plates_and_extra_plates(self):
        f = gates.Findings()
        facts = gates.check_file(self.pack([(["1_a.stl"], gcode()), (["2_b.stl"], gcode())]), "PLA", {}, f)
        parts = [p for plate in facts for p in plate["parts"]]
        self.assertEqual(self.parts_missing(parts, ["a.stl", "b.stl"], 1), [])
        gates.check_plates(facts, False, f)
        self.assertEqual(f.soft[-1][0], "extra-plates")
        self.assertIn("plate 2: 2_b.stl", f.soft[-1][1])
        for one_plate, is_3mf in ((facts[:1], False), (facts, True)):
            quiet = gates.Findings()
            gates.check_plates(one_plate, is_3mf, quiet)
            self.assertEqual(quiet.soft, [])


class PrintLogTest(Temp):
    def entry(self, entry_id, name, material="PLA"):
        return {"id": entry_id, "name": name, "material": material, "models": [{"path": r"C:\m\knob.stl"}],
                "files": [], "used": []}

    def test_append_read_find_update_and_broken_line(self):
        log = self.dir / "sub" / "log.jsonl"
        self.assertEqual(printlog.read(log), [])
        printlog.append(log, self.entry("aaaaaa", "kit"))
        with open(log, "ab") as fh:
            fh.write(b'{"id": "cut')  # a write that was cut off
        printlog.append(log, self.entry("bbbbbb", "Suporte \u00e1", "PETG"))
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertEqual([e["id"] for e in printlog.read(log)], ["bbbbbb", "aaaaaa"])
            self.assertIn("line 2", err.getvalue())
            self.assertEqual([e["id"] for e in printlog.find(log, "aaaaaa")], ["aaaaaa"])
            self.assertEqual([e["id"] for e in printlog.find(log, "petg")], ["bbbbbb"])
            self.assertEqual(len(printlog.find(log, "KNOB")), 2)
            self.assertEqual(printlog.find(log, "nothing"), [])
            printlog.update(log, "aaaaaa", used=[1])
            self.assertEqual(printlog.find(log, "aaaaaa")[0]["used"], [1])
        self.assertIn(b'\n{"id": "cut\n', log.read_bytes())
        with self.assertRaises(KeyError):
            printlog.update(log, "cccccc", used=[])

    def test_file_states(self):
        a, b = self.dir / "a", self.dir / "b"
        a.write_bytes(b"1")
        b.write_bytes(b"2")
        items = [{"path": str(p), "sha256": printlog.sha256(p)} for p in (a, b)]
        self.assertEqual(printlog.state(items), "ready")
        a.write_bytes(b"3")
        self.assertEqual(printlog.state(items), "changed")
        b.unlink()
        self.assertEqual(printlog.state(items), "missing")


class FakeInventory:
    def __init__(self, **spools):
        self.spools = {k: {"id": k, "remaining_g": v, "material": "PLA"} for k, v in spools.items()}

    def list(self):
        return {"spools": [dict(s) for s in self.spools.values()]}

    def update(self, spool_id, use_g):
        self.spools[spool_id]["remaining_g"] -= use_g
        return self.spools[spool_id]


class LaterTest(Temp):
    def run_later(self, *words):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            anycubic.later(anycubic.parser().parse_args(["later", *words]), self.dir / "later.jsonl")
        return out.getvalue()

    def test_add_list_done(self):
        key = self.run_later("add", "Screw board", "--link", "https://example.org/m", "--note", "scale up").split()[1]
        self.assertIn('"done": null', self.run_later("list", "screw"))
        self.run_later("done", key)
        self.assertNotIn('"done": null', self.run_later("list"))
        self.assertIn("No saved project matches", self.run_later("list", "boat"))

    def test_refuses_what_it_cant_save(self):
        for words in (["add"], ["add", "x", "--file", str(self.dir / "no.stl")], ["done", "nope"]):
            with self.assertRaises(anycubic.Stop):
                self.run_later(*words)


class ArgumentTest(unittest.TestCase):
    def test_rotate(self):
        self.assertEqual(anycubic.parse_rotations(["1:x=90", "2:x=-90", "3:z=45,x=90"], 4),
                         [{"x": 90}, {"x": -90}, {"x": 90, "z": 45}, None])
        self.assertEqual(anycubic.parse_rotations(["all:y=180"], 2), [{"y": 180}] * 2)
        self.assertEqual(anycubic.parse_rotations(["1:x=0,y=0"], 1), [None])
        for bad in (["9:x=90"], ["0:x=90"], ["1:w=5"], ["1:x=abc"], ["1:x=inf"], ["1:x=nan"], ["1:x=361"],
                    ["1:x=1,x=2"], ["x=90"], ["1:"], ["all:x=90", "1:x=90"], ["1:x=0", "1:y=90"]):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                anycubic.parse_rotations(bad, 2)

    def test_name_and_accept(self):
        self.assertEqual(anycubic.name_arg("Kit \u00e1; 2"), "Kit \u00e1; 2")
        for bad in ("", "  ", "..", "a/b", "a\\b", "a:b", "a*", "a\nb", "x" * 101):
            with self.subTest(bad=bad), self.assertRaises(argparse.ArgumentTypeError):
                anycubic.name_arg(bad)
        self.assertEqual(anycubic.default_name(["a"]), "a")
        self.assertEqual(anycubic.default_name(["a", "b", "c"]), "a-and-2-more")
        for good in ("supports", "supports:3", "spool-low"):
            self.assertEqual(anycubic.accept_arg(good), good)
        for bad in ("nope", "supports:0", "supports:x", "parts-missing", "spool-count"):
            with self.subTest(bad=bad), self.assertRaises(argparse.ArgumentTypeError):
                anycubic.accept_arg(bad)

    def test_acting_arguments_are_refused(self):
        for name, items, from_file in (("send_print", ["confirm=true"], {}), ("send_print", ["confirm=1"], {}),
                                       ("send_print", [], {"confirm": True}), ("send_print", [], {"confirm": "false"}),
                                       ("send_print", ["confirm=false"], {"confirm": True}),
                                       ("create_filament_profile", ["save=true"], {}),
                                       ("create_filament_profile", [], {"overwrite": 1}),
                                       ("control_print", ["action=pause"], {}), ("save_user_preset", [], {}),
                                       ("slicer_screenshot", [], {}), ("model_info", ["path"], {})):
            with self.subTest(name=name, items=items, from_file=from_file), self.assertRaises(anycubic.Stop):
                anycubic.prepare_tool(name, items, from_file)
        self.assertEqual(anycubic.prepare_tool("send_print", ["file=a=b", "confirm=false"], {}),
                         [("file", "a=b"), ("confirm", "false")])

    def test_argument_types(self):
        schema = {"properties": {
            "confirm": {"type": "boolean"}, "file": {"type": "string"}, "plate": {"type": "integer"},
            "scale": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "issues": {"anyOf": [{"type": "array", "items": {"type": "string"}}, {"type": "null"}]},
            "slots": {"type": "array", "items": {"type": "integer"}},
            "load_axis": {"anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "number"}},
                                    {"type": "null"}]},
            "overrides": {"anyOf": [{"type": "object"}, {"type": "null"}]},
            "variants": {"type": "array", "items": {"type": "object"}}}}

        def typed(*pairs, from_file={}, name="x"):
            return anycubic.type_args(name, schema, list(pairs), from_file)

        self.assertEqual(typed(("plate", "2"), ("scale", "1.5"), ("file", "true"), ("confirm", "true")),
                         {"plate": 2, "scale": 1.5, "file": "true", "confirm": True})
        self.assertEqual(typed(("issues", "a, b"))["issues"], ["a, b"])
        self.assertEqual(typed(("slots", "1"), ("slots", "2"))["slots"], [1, 2])
        self.assertEqual(typed(("load_axis", "z"))["load_axis"], "z")
        self.assertEqual(typed(("load_axis", "0"), ("load_axis", "1"))["load_axis"], [0.0, 1.0])
        self.assertEqual(typed(from_file={"overrides": {"a": 1}}), {"overrides": {"a": 1}})
        self.assertIs(typed(name="send_print")["confirm"], False)
        self.assertIs(anycubic.type_args("create_filament_profile", {"properties": {}}, [], {})["save"], False)
        for bad in ((("plate", "x"),), (("scale", "nan"),), (("confirm", "yes"),), (("foo", "1"),),
                    (("file", "a"), ("file", "b")), (("overrides", "a"),), (("variants", "a"),)):
            with self.subTest(bad=bad), self.assertRaises(anycubic.Stop):
                typed(*bad)
        with self.assertRaises(anycubic.Stop):
            typed(("file", "a"), from_file={"file": "b"})
        with self.assertRaises(anycubic.Stop):
            typed(from_file={"foo": 1})

    def test_tool_temperature_limits(self):
        obj = {"anyOf": [{"type": "object"}, {"type": "null"}]}
        schema = {"properties": {"overrides": obj, "variants": {"type": "array", "items": {"type": "object"}},
                                 "kind": {"type": "string"}, "values": {"type": "array", "items": {"type": "number"}}}}

        def typed(name, from_file, pairs=()):
            return anycubic.type_args(name, schema, list(pairs), from_file)

        for bad in ({"overrides": {"hot_plate_temp": 101}}, {"overrides": {"nozzle_temperature": ["220", "301"]}},
                    {"overrides": {"textured_plate_temp_initial_layer": "60,120"}},
                    {"overrides": {"nozzle_temperature": "nan"}}, {"overrides": '{"hot_plate_temp": 120}'},
                    {"variants": [{"label": "a", "overrides": {"hot_plate_temp": "110"}}]}):
            with self.subTest(bad=bad), self.assertRaises(anycubic.Stop):
                typed("slice_model", bad)
        typed("slice_model", {"overrides": {"nozzle_temperature": 300, "hot_plate_temp": "100",
                                            "nozzle_temperature_range_high": 350}})
        tower = [("kind", "temperature_tower"), ("values", "200")]
        typed("make_calibration_print", {}, tower)
        with self.assertRaises(anycubic.Stop):
            typed("make_calibration_print", {}, [*tower, ("values", "320")])

    def test_powershell_quoting_and_prep_command(self):
        self.assertEqual(anycubic.ps_quote("it's"), "'it''s'")
        self.assertEqual(anycubic.ps_quote("a\u2019b"), "'a\u2019\u2019b'")
        line = anycubic.prep_command({"models": [{"path": r"C:\a b.stl", "rotate": None},
                                                 {"path": "c.stl", "rotate": {"x": -90.0, "z": 45.0}}],
                                      "material": "PLA", "set": {"wall_loops": "3"}, "copies": 2, "name": "kit",
                                      "filament": None, "accepted": ["supports:1: x"], "spools": [{"id": "abc"}]})
        self.assertIn(r" prep 'C:\a b.stl' 'c.stl' --material 'PLA' --set 'wall_loops=3' --copies 2 "
                      "--rotate '2:x=-90,z=45' --name 'kit'", line)
        self.assertNotIn("--accept", line)
        self.assertNotIn("--spool", line)

    def test_base_type_and_spools(self):
        self.assertEqual([anycubic.base_type(m) for m in ("PLA+", "pla silk", "PLA-CF")], ["PLA", "PLA", "PLA-CF"])
        pla = {"slot": 1, "type": "PLA", "grams": 10}
        a = {"id": "a", "material": "PLA+", "remaining_g": 10}
        b = {"id": "b", "material": "PETG", "remaining_g": 500}
        used, notes = anycubic.choose_spools([pla], [a, b], [])
        self.assertEqual(used, [{"id": "a", "slots": [1], "grams": 10}])
        self.assertIn("Assumed", notes[0])
        self.assertEqual(anycubic.choose_spools([pla], [b], []), ([], []))
        used, notes = anycubic.choose_spools([pla], [a, a | {"id": "c"}], [])
        self.assertEqual((used, len(notes)), ([], 1))
        used, notes = anycubic.choose_spools([pla, pla | {"slot": 2}], [a], [])
        self.assertEqual((used, len(notes)), ([], 1))
        self.assertIn("PETG", anycubic.choose_spools([pla], [b], ["b"])[1][0])
        used, _ = anycubic.choose_spools([pla, pla | {"slot": 2}], [a], ["a", "a"])
        self.assertEqual(used, [{"id": "a", "slots": [1, 2], "grams": 20}])

    def test_spool_low_margin(self):
        for left, fires in ((10.4, True), (10.5, False)):
            f = gates.Findings()
            anycubic.check_spools([{"id": "a", "grams": 10}], [{"id": "a", "remaining_g": left}], f)
            self.assertEqual([k for k, _ in f.soft], ["spool-low"] if fires else [])

    def test_pending_note(self):
        entries = [{"id": "new", "spools": [{"id": "a"}], "used": []}, {"id": "done", "spools": [{"id": "a"}], "used": [1]},
                   {"id": "other", "spools": [{"id": "b"}], "used": []}]
        self.assertEqual(anycubic.pending_note([{"id": "a"}], entries),
                         ["1 earlier jobs with spool a are not subtracted (new)."])
        self.assertEqual(anycubic.pending_note([{"id": "c"}], entries), [])

    def test_job_filaments_sum_the_plates(self):
        plate = {"filaments": [{"slot": 1, "type": "PLA", "grams": 1.25}]}
        self.assertEqual(anycubic.job_filaments([plate, plate, {}]), [{"slot": 1, "type": "PLA", "grams": 2.5}])


class UsedTest(Temp):
    def run_used(self, inventory, entry_id, grams=None, spool=None, again=False):
        ns = types.SimpleNamespace(id=entry_id, grams=grams, spool=spool, again=again)
        with contextlib.redirect_stdout(io.StringIO()):
            anycubic.used(ns, self.dir / "log.jsonl", inventory)

    def test_used(self):
        filaments = [{"slot": 1, "type": "PLA", "grams": 10}]
        for entry_id, spools in (("one", [{"id": "a", "slots": [1], "grams": 10}]), ("none", [])):
            printlog.append(self.dir / "log.jsonl", {"id": entry_id, "grams": 10, "filaments": filaments,
                                                     "spools": spools, "used": []})
        inv = FakeInventory(a=100)
        left = lambda: inv.spools["a"]["remaining_g"]
        self.run_used(inv, "one")
        self.assertEqual(left(), 90)
        with self.assertRaises(anycubic.Stop):
            self.run_used(inv, "one")
        self.run_used(inv, "one", grams=4, again=True)
        self.assertEqual(left(), 86)
        for bad in ({}, {"spool": "zz"}, {"grams": -1, "spool": "a"}):
            with self.subTest(bad=bad), self.assertRaises(anycubic.Stop):
                self.run_used(inv, "none", **bad)
        self.run_used(inv, "none", grams=0)
        self.assertEqual(left(), 86)
        self.run_used(inv, "none", spool="a", again=True)
        self.assertEqual(left(), 76)
        self.assertEqual(len(printlog.find(self.dir / "log.jsonl", "none")[0]["used"]), 2)

    def test_used_partial_failure_is_not_repeated(self):
        class Broken(FakeInventory):
            def update(self, spool_id, use_g):
                if spool_id == "b":
                    raise OSError("disk")
                return super().update(spool_id, use_g)

        printlog.append(self.dir / "log.jsonl", {"id": "two", "grams": 20, "used": [],
                                                 "filaments": [{"slot": 1}, {"slot": 2}],
                                                 "spools": [{"id": "a", "slots": [1], "grams": 10},
                                                            {"id": "b", "slots": [2], "grams": 10}]})
        inv = Broken(a=100, b=100)
        for _ in range(2):
            with self.assertRaises(anycubic.Stop):
                self.run_used(inv, "two")
        self.assertEqual(inv.spools["a"]["remaining_g"], 90)


if __name__ == "__main__":
    unittest.main()
