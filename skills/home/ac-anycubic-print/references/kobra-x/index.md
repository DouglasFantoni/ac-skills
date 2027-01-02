# Kobra X reference files: what to read when

Read only the file that matches. An ordinary PLA print with the stock preset usually needs none of them.

| Situation | File |
|---|---|
| Choosing quality, strength, supports or brim; PLA variants; which `--set` key; Portuguese names of settings | `before-slicing.md` |
| Creating or changing a part: which pattern to suggest (honeycomb, ribs, fluting, voronoi, knurling, fuzzy skin, infill) | `patterns.md` |
| Filament is not PLA (PETG, TPU, ABS/ASA, PVA, carbon-filled), or needs drying | `other-materials.md` |
| Two or more colours or materials, purge waste, colour bleed, filament backup | `multicolor.md` |
| Print came out bad or stopped, and there is no code on the screen | `print-failed.md` |
| A result looks bad, or the part has lettering: what earlier sessions learned | `../lessons.md` |
| The printer shows a numeric code | `error-codes.md` |
| New filament brand, dimensions or flow off, after moving or servicing the printer | `calibration.md` |
| Cleaning, lubrication, changing the nozzle | `maintenance.md` |
| Firmware, USB drive, network, timelapse, electrical, specs, other nozzle sizes, accessories | `printer-facts.md` |

## Rules that always apply

- Ask the user before any change to printer or slicer settings. Values here are for `--set` on one slice, or for the user to enter in the slicer.
- **Hard limits: nozzle 300 °C, bed 100 °C. The slicer does not enforce the bed limit**: a 110 °C bed sliced with no complaint **[test]**, and MCP `diagnose_print` can suggest up to 115 °C for ABS. The script blocks files above the limits; values typed in the slicer window or used through direct MCP tools are not blocked, so check those yourself.
- Before advising a temperature change, read the real temperature from the sliced G-code (`before-slicing.md`, "Real temperatures").
- Never suggest a firmware downgrade (`printer-facts.md`) or leaving clog/runout detection off (`error-codes.md`, 11518).
- Burning smell, smoke, breaker tripping when the printer heats, code 10415, 11813, 10123 or 10124: switch off, unplug, do not retry.

Marks: no mark = official Anycubic page or the installed profiles; **[test]** = checked by slicing with Slicer Next 2.0.0.8 and MCP 1.4.2 on Windows (2026-12-30), not by printing; other versions may differ; **[community]** = owners or reviews, not confirmed; **[general]** = ordinary 3D-printing practice, not Kobra X specific. Slicer names are given as in its Brazilian Portuguese interface; for another language, find the setting by its key.
