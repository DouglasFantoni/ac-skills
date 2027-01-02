---
name: ac-anycubic-print
description: Prepare and check 3D prints for the Anycubic Kobra X on Windows with Slicer Next and the Anycubic Slicer MCP (anycubic-slicer) - slice STL/3MF/OBJ/STEP behind safety checks, several parts on one plate, preview, what was prepared before, help with settings, materials, multicolour, failed prints, error codes and maintenance, and fix the MCP when it loses the selected printer. Use whenever the user wants to print, slice or check a 3D model, mentions Anycubic, Kobra X, Slicer Next, filament or slicer_status, or says "imprimir em 3D", "fatiar", "impressora 3D", "filamento", "bico entupiu", "a peça não gruda", "código de erro da impressora", "imprimir igual à última vez", "repete a última impressão", "imprime de novo aquela peça" or "quanto filamento sobrou", even without naming the MCP. Not for paper printers.
metadata:
  category: home
  version: 0.4.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-anycubic-print/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Anycubic printing

Goal: get from one or more model files to a checked plate in as few steps as possible. Nothing prints without the user's yes.

**Only for Windows and the Kobra X.** The limits, presets and error codes here belong to that printer, and the script blocks files sliced for another one. It runs with Windows Python (not inside WSL) and needs Slicer Next, `uv` and MCP 1.4.2 (see "Install or repair"). Slicer buttons are named as in its Brazilian Portuguese interface.

## Safety

A print or a printer setting can damage the machine or waste material, so these need the user's explicit yes each time: starting or sending, pausing, resuming or stopping a print, turning LAN mode on, changing printer or slicer settings, and closing or restarting the slicer (unsaved work).

## Reference files

For anything beyond a plain PLA print (settings, other materials, multicolour, a failed print, an error code, calibration, maintenance, firmware), read `references/kobra-x/index.md` and then only the file it points to.

## Print a model

Ask which filament is loaded if the user hasn't said; the slicer only knows what is selected, not what is on the spool. Then run the bundled script. It does model check, slice, safety gates and previews in one call, and needs no MCP connection in the current app:

```powershell
python "<skill dir>\scripts\anycubic.py" prep "C:\path\left.stl" "C:\path\right.stl" "C:\path\clip.stl" "C:\path\clip.stl" --rotate 1:x=90 --rotate 2:x=-90 --material PLA --name shelf-kit
```

- One or more models, before the options; they share a plate. Repeat a path for two of it. A `.3mf` only alone and unrotated.
- `--rotate N:x=90` turns model N (its position, or `all`). If neither the user nor the model page says how it lies, run `tool find_best_orientation model="..."`, use `ranked[0].rotation`, then look at the preview. Mirrored parts need opposite turns (left `x=90`, right `x=-90`).

- `--material` is what the user says is loaded, not what the slicer has selected. Give the base type: `PLA` also for PLA+, Silk or Matte. For two materials: `PLA,PVA`. If the slicer has another type selected, add `--filament "<preset name>"`, and tell the user to select it in the window too.
- Output goes to `<name>-sliced\` next to the first model (`--name`, default from the model): `.gcode`, `.gcode.3mf`, preview PNGs and the rotated STLs. Each run first deletes its earlier output there. The server log is `~/.anycubic-skill.log`.
- Add `--set key=value` for overrides (e.g. `--set sparse_infill_density=30%`), `--copies N` for more copies of every model.
- It only slices by default. Add `--open` only when the user wants it opened in the slicer. The script refuses if the slicer is already running, because that can duplicate objects or load nothing.
- `python "<skill dir>\scripts\anycubic.py" status` shows the printer, process and filament selected in the slicer.

### Gates

The sliced files are usable only if the script ends with `PASSED` (exit code 0). Otherwise it leaves no `.gcode` or `.gcode.3mf`.

- `BLOCKED`: fix the cause. There is no override: bed over 100 °C or nozzle over 300 °C anywhere in the G-code, only one of a temperature pair set, printing outside the bed, a part the slicer left out because it doesn't fit (`parts-missing`), a `--set` key that describes the printer or the spool, wrong printer or material, MCP patch missing. Don't get around it with another tool.
- `NEEDS THE USER'S OK`: tell the user what it says, look at the previews, and fix it or get a yes. Then repeat with `--accept <gate>`, as printed: with several models it is like `supports:2` and covers only that model. `extra-plates` means the parts went onto more than one plate. The script can't tell whether you asked, so never add `--accept` on your own. `anycubic.py --help` lists these gates.

**What the gates don't cover.** The script only gates what `prep` and `check` see. Other slicing tools and the slicer window bypass it:

- Order of choice: `prep`; then `anycubic.py tool NAME key=value` (also when the MCP is not connected; `tool --help` lists them); direct MCP tools only if neither can. Don't write your own script to call the MCP. Every file a slicing tool made needs `check` before mentioning it as ready, copying it to USB or passing it to `send_print`:

  ```powershell
  python "<skill dir>\scripts\anycubic.py" check "C:\path\file.gcode.3mf" --material PLA
  ```

  If `check` fails, tell the user not to print that file. It is still on disk.
- Run `status` before MCP tools that save presets: with the patch missing they can overwrite account presets.
- The window slices again with its own settings, so nothing the script checked applies there. The user has to check it (step 4). To have that slice checked by code, the user exports the G-code from the window and you run `check` on it.

Then:

1. Look at the preview PNGs the script lists (first layer, middle layer, side view). They cover only part of the print, so don't promise nothing floats; the user checks the full preview in the slicer.
2. Report every part and its size, time (say it is normal speed mode), grams, filament preset, temperatures, supports, brim, plate type and nozzle size (`nozzle_mm`; must match the fitted nozzle), accepted gates, and everything under `notes`.
3. Only after `--open`, check the plate in the slicer (a screenshot is enough): the tool reports success even when nothing loaded or an object is there twice. Tell the user; don't delete objects for them. If nothing loaded, use **Preparar** > add object.
4. Give the user the remaining clicks. If you didn't open it: start a new project in Slicer Next (save any open work first) and import the files in `import_in_window`, each as often as listed times `copies` (the originals are not rotated). Then: remove extra objects, check that printer and filament are right and **Tipo de mesa** (plate type) matches the sheet, **Fatiar 1 placa** (the window re-slices with its own settings), check there that the bed is at most 100 °C and the nozzle at most 300 °C, check preview, bed clear and filament loaded, **Impressão remota**. If `--set` was used, also list the values to enter in the window, with the Portuguese names from `references/kobra-x/before-slicing.md`.

## Parts that must fit

When something has to fit (lid, peg, slot, something the user puts inside), suggest a small test piece with only the critical section first. Slice it and give its time and grams. After the user says it fits, prepare the whole part; each of the two prints needs its own yes.

## Creating or changing a model

Suggest a pattern that fits the part, not honeycomb by default: pick it from `references/kobra-x/patterns.md`.

- Repeated patterns (honeycomb dividers): one cell size on every wall, with as many columns as each width takes. A different column count for a similar width looks like a mistake.
- Where cells on the two faces of a wall don't line up, use a shallow blind relief instead of through holes, and keep at least 0.9 mm solid between the faces (0.6 mm deep on both sides needs a wall of about 2.1 mm).
- After each change, show the new picture or 3D view.

## Review a long print

Before a print of several hours, have a sub-agent (if there is one) review it read-only: meshes are single watertight bodies, the `.gcode.3mf` matches the current files, thin walls, clearances, bridges, everything inside the bed, brim where it can warp and where a brim landed (inside lettering or pockets). Tell the user the blockers and risks before asking to print.

## Watch a complex print

When the plate has more than one part or the print is long or risky, offer to check it through the camera for a while (for example a photo every 5 minutes during the first hour). It needs LAN mode: if the printer is in cloud mode, suggest the phone app instead, and don't propose switching modes during a print. Watch only after a yes, with the limits in "Camera photo" in `references/kobra-x/printer-facts.md`. Report what the photo shows and what it can't; never pause or stop without a yes.

## Print the same again

Run `last` (or `last TEXT`; `history` lists more), tell the user what and when, and that the log shows what was prepared, not printed. Ask whether the same material is loaded. With `files_state` `ready`, run `check_command` and look at the previews again; otherwise run `prep_command`. Accepted gates are asked again. Only `prep` is logged: jobs made with `check`, `tool` or the slicer window are not.

## Print later

When the user wants to keep a project for another day ("salva para imprimir depois"), save it: `later add "NAME" --link URL --license "..." --note "..." --file "C:\\path\\part.stl"`. Put in the note what is still missing (download, measure, scale, test piece) and any safety limit, such as the smallest scale safe for a child. Give only files that stay on this computer: copy uploads out of temporary folders first.

"What do I have to print?": `later list` (or `later list TEXT`; `done` is null while pending). `later done ID` only after the user says it was printed. Saving is not a yes to print. The list is `Documents\\ac-anycubic-print\\print-later.jsonl`, on the user's computer, never in a repository.

## Spools

Record one with `tool add_spool material=PLA remaining_g=600`. `prep` assumes the spool only when one fits; otherwise ask and add `--spool ID` (one per filament, in slot order). Only after the user says the job was printed, run `used ID` (`--grams G` for a partial print, `--grams 0` if it never was). After weighing: `tool update_spool spool_id=ID remaining_g=...`; `remove=true` only when asked. The numbers are estimates.

## When the model comes from ac-3d-model-finder

Its material, supports and orientation are the author's advice, not facts. The user still says what is loaded: compare, and ask if they differ. Use the orientation for `--rotate`, then check the preview.

## "bed temperature too high than filament"

The slicer compares the bed temperature with the temperature where the material starts to soften. It appears with every stock 0.4 mm filament preset, so on its own it is no reason to change anything. Mention it and keep the profile. If the base of the part comes out deformed or flared, suggest a bed about 5 °C cooler. Set both keys, or the first layer stays at 60 °C: `--set textured_plate_temp_initial_layer=55 --set textured_plate_temp=55`. This changes only the sliced file; a print started from the slicer window needs the change made there, by the user.

## How to send a print

- Simplest: the user starts it from the slicer window. Works in cloud mode, so the phone app keeps working.
- Exactly the sliced file, `--set` values included, without LAN mode: copy the `.gcode` (not `.gcode.3mf`) to a USB drive, file name without accents (`references/kobra-x/printer-facts.md`).
- From chat, in LAN mode (turns off cloud and phone control): `send_print` has worked on real prints with the Kobra X. The rules stay: only a `.gcode.3mf` that passed `prep` or `check`; first the preview (`tool send_print file="..."`, or the MCP tool without `confirm`); show it and ask whether the bed is empty; `confirm=True` only after an explicit yes to that print, every time. The script refuses `confirm`: use the connected `send_print` tool. If the MCP is not connected in this app, offer to register it or the USB drive. A yes to one print, or to repeating a job, is not a yes to the next.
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

Then run the patch script. That is all the bundled script needs (ffmpeg is only for camera photos, see `references/kobra-x/printer-facts.md`). The version is fixed because the script uses internals of 1.4.2.

Only if the user also wants the MCP tools in an app: register `anycubic-slicer` in that app's MCP settings with the full path to `anycubic-slicer-mcp.exe` (`uv tool dir --bin` shows the folder). Back that file up first and keep the other servers.
