---
name: ac-anycubic-print
description: Prepare and check 3D prints for the Anycubic Kobra X on Windows with Slicer Next and the Anycubic Slicer MCP (anycubic-slicer) - slice STL/3MF/OBJ/STEP behind safety checks, preview, help with settings, materials, multicolour, failed prints, error codes and maintenance, and fix the MCP when it loses the selected printer. Use whenever the user wants to print, slice or check a 3D model, mentions Anycubic, Kobra X, Slicer Next, filament or slicer_status, or says "imprimir em 3D", "fatiar", "impressora 3D", "filamento", "bico entupiu", "a peça não gruda" or "código de erro da impressora", even without naming the MCP. Not for paper printers.
metadata:
  category: home
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-anycubic-print/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Anycubic printing

Goal: get from a model file to a checked plate in Slicer Next in as few steps as possible. The user presses Print.

**Only for Windows and the Kobra X.** The limits, presets and error codes here belong to that printer, and the script blocks files sliced for another one. It runs with Windows Python (not inside WSL) and needs Slicer Next, `uv` and MCP 1.4.2 (see "Install or repair"). Slicer buttons are named as in its Brazilian Portuguese interface.

## Safety

A print or a printer setting can damage the machine or waste material, so these need the user's explicit yes each time: starting, pausing, resuming or stopping a print, turning LAN mode on, changing printer or slicer settings, and closing or restarting the slicer (unsaved work).

## Reference files

For anything beyond a plain PLA print (settings, other materials, multicolour, a failed print, an error code, calibration, maintenance, firmware), read `references/kobra-x/index.md` and then only the file it points to.

## Print a model

Ask which filament is loaded if the user hasn't said; the slicer only knows what is selected, not what is on the spool. Then run the bundled script. It does model check, slice, safety gates and previews in one call, and needs no MCP connection in the current app:

```powershell
python "<skill dir>\scripts\anycubic.py" prep "C:\path\model.stl" --material PLA
```

- `--material` is what the user says is loaded, not what the slicer has selected. Give the base type: `PLA` also for PLA+, Silk or Matte. For two materials: `PLA,PVA`. If the slicer has another type selected, add `--filament "<preset name>"`, and tell the user to select it in the window too.
- Output goes to `<model name>-sliced\` next to the model: `.gcode`, `.gcode.3mf` and preview PNGs. Each run first deletes its earlier output there. The server log is `~/.anycubic-skill.log`.
- Add `--set key=value` for overrides (e.g. `--set sparse_infill_density=30%`), `--copies N` for more copies.
- It only slices by default. Add `--open` only when the user wants it opened in the slicer. The script refuses if the slicer is already running, because that can duplicate objects or load nothing.
- `python "<skill dir>\scripts\anycubic.py" status` shows the printer, process and filament selected in the slicer.

### Gates

The sliced files are usable only if the script ends with `PASSED` (exit code 0). Otherwise it leaves no `.gcode` or `.gcode.3mf`.

- `BLOCKED`: fix the cause. There is no override: bed over 100 °C or nozzle over 300 °C anywhere in the G-code, only one of a temperature pair set, printing outside the bed, a `--set` key that describes the printer or the spool, wrong printer or material, MCP patch missing. Don't get around it with another tool.
- `NEEDS THE USER'S OK`: tell the user what it says, look at the previews, and fix it or get a yes. Then repeat with `--accept <gate>`. The script can't tell whether you asked, so never add `--accept` on your own. `anycubic.py --help` lists these gates.

**What the gates don't cover.** The script only controls its own files. Direct MCP tools (`slice_model`, `make_calibration_print`, `slice_project`, `send_print`...) and the slicer window bypass it:

- Use the script even when the MCP tools are loaded. Use a direct slicing tool only for what the script can't do, and check every file it makes before mentioning it as ready, copying it to USB or passing it to `send_print`:

  ```powershell
  python "<skill dir>\scripts\anycubic.py" check "C:\path\file.gcode.3mf" --material PLA
  ```

  If `check` fails, tell the user not to print that file. It is still on disk.
- Run `status` before MCP tools that save presets: with the patch missing they can overwrite account presets.
- The window slices again with its own settings, so nothing the script checked applies there. The user has to check it (step 4). To have that slice checked by code, the user exports the G-code from the window and you run `check` on it.

Then:

1. Look at the preview PNGs the script lists (first layer, middle layer, side view). They cover only part of the print, so don't promise nothing floats; the user checks the full preview in the slicer.
2. Report size, time (say it is normal speed mode), grams, filament preset, temperatures, supports, brim, plate type and nozzle size (`nozzle_mm`; must match the fitted nozzle), accepted gates, and everything under `notes`.
3. Only after `--open`, check the plate in the slicer (a screenshot is enough): the tool reports success even when nothing loaded or an object is there twice. Tell the user; don't delete objects for them. If nothing loaded, use **Preparar** > add object.
4. Give the user the remaining clicks. If you didn't open it: start a new project in Slicer Next (save any open work first) and import the model file. Then: remove extra objects, check that printer and filament are right and **Tipo de mesa** (plate type) matches the sheet, **Fatiar 1 placa** (the window re-slices with its own settings), check there that the bed is at most 100 °C and the nozzle at most 300 °C, check preview, bed clear and filament loaded, **Impressão remota**. If `--set` was used, also list the values to enter in the window, with the Portuguese names from `references/kobra-x/before-slicing.md`.

## "bed temperature too high than filament"

The slicer compares the bed temperature with the temperature where the material starts to soften. It appears with every stock 0.4 mm filament preset, so on its own it is no reason to change anything. Mention it and keep the profile. If the base of the part comes out deformed or flared, suggest a bed about 5 °C cooler. Set both keys, or the first layer stays at 60 °C: `--set textured_plate_temp_initial_layer=55 --set textured_plate_temp=55`. This changes only the sliced file; a print started from the slicer window needs the change made there, by the user.

## How to send a print

- Simplest: the user starts it from the slicer window. Works in cloud mode, so the phone app keeps working.
- Exactly the sliced file, `--set` values included, without LAN mode: copy the `.gcode` (not `.gcode.3mf`) to a USB drive, file name without accents (`references/kobra-x/printer-facts.md`).
- From chat: needs LAN mode (turns off cloud and phone control). Only a `.gcode.3mf` that passed `prep` or `check`. `send_print` without `confirm` only previews: show that, ask whether the bed is empty, and pass `confirm=True` only after a yes to that print.
- `print_from_slicer`, `cloud_printer_status` and the window tools are documented as macOS only. Don't rely on them on Windows.
- `find_printers` finding nothing is normal with LAN mode off. A selected printer in `slicer_status` does not prove the machine is reachable.

## Printer missing in slicer_status

On Windows, Slicer Next ends its `.conf` with `# MD5 checksum <hex>`, which MCP 1.4.2 can't parse. Effects: no selection, account presets invisible, `overwrite=False` not protecting them, `restart_slicer` closing the slicer without reopening. Upstream issue: https://github.com/pri-te-sh/anycubic-slicer-mcp/issues/8

The bundled patch edits two files of the installed MCP package (the originals stay beside them as `.orig`), so get the user's yes before applying it. Upgrading or reinstalling removes it; `prep` and `status` then stop with `mcp-patch`. Check (exit code 1 = missing), then apply:

```powershell
python "<skill dir>\scripts\patch_checksum.py" --check
```

```powershell
python "<skill dir>\scripts\patch_checksum.py"
```

If the script says the code changed, read the issue and the new release before touching anything: it may be fixed upstream. After patching, restart any app that has this MCP running.

## Install or repair

Tell the user what will be installed and wait for a yes. Slicer Next must be installed and opened once with the Kobra X selected. Then:

```powershell
uv tool install --python 3.13 anycubic-slicer-mcp==1.4.2
```

Then run the patch script. That is all the bundled script needs. The version is fixed because the script uses internals of 1.4.2.

Only if the user also wants the MCP tools in an app: register `anycubic-slicer` in that app's MCP settings with the full path to `anycubic-slicer-mcp.exe` (`uv tool dir --bin` shows the folder). Back that file up first and keep the other servers.
