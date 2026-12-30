# Before slicing (0.4 mm nozzle, PLA)

Default: preset `0.20mm Standard` plus the filament preset that matches the spool. Change something only for a reason below.

## Quality and speed

| Goal | Process preset |
|---|---|
| Normal part | `0.20mm Standard` |
| Better-looking walls | `0.20mm High Quality` or `0.16mm High Quality`: outer wall 60 mm/s instead of 200, gyroid infill |
| Fine detail or shallow curves | `0.12mm High Quality` or `0.08mm Standard` (slow) |
| Fast draft | `0.24mm` or `0.28mm Standard` |

- All 0.4 presets: 2 walls, 15% infill, first layer 0.2 mm, supports off, automatic brim, aligned seam.
- The filament's flow limit often sets the pace, not the preset speed. Plain `Anycubic PLA` (13 mm³/s) tops out around 165-180 mm/s at 0.2 mm although the preset says 200-300 **[test]**. Raising speed changes little. Do not pick a "High Speed" filament preset for ordinary PLA.
- Orientation comes first: largest flat face down, layers across the direction of load, fewer overhangs [general]. MCP `find_best_orientation` can compare.

## Changing a setting for one print

`--set` changes only the file the script slices. If the user prints from the slicer window, it re-slices with its own settings, so **give them the Portuguese name and value to enter there too**. (To print the script's file itself, see "USB drive" in `printer-facts.md`.)

| Need | `--set` | Name in the slicer (pt-BR) |
|---|---|---|
| Stronger part [general]: walls first | `wall_loops=4` | Voltas da parede |
| then infill | `sparse_infill_density=25%` | Densidade do preenchimento esparso |
| Supports (stock type: tree, from the plate only) | `enable_support=1` | Ativar suporte |
| Supports that may rest on the model | `support_on_build_plate_only=0` | Apenas na placa de impressão (off) |
| Small base, tall or warping part | `brim_type=outer_only` and `brim_width=8` | Tipo de borda: Somente borda externa; Largura da borda |
| Smoother outside | `outer_wall_speed=60` | Velocidade da parede externa |
| Seam at the back | `seam_position=back` | Posição da costura: Atrás |
| Smooth flat top (slower) | `ironing_type=top` | Tipo de Alisamento |
| Base flares out | bed 5 °C cooler, see below | Temperatura da mesa |

- All keys above were accepted **[test]**; the values are judgement. Unknown keys stop with an error. Find others with MCP `get_preset(search=...)`; the script asks for the user's OK for keys outside its reviewed list (`OVERRIDES` in `scripts/gates.py`) and refuses printer settings.
- Anycubic recommends plate-only supports. Check in the preview that overhangs above other parts of the model are really supported.

### Bed and nozzle temperature need two keys each **[test]**

| | First layer | Other layers |
|---|---|---|
| Bed (textured plate) | `textured_plate_temp_initial_layer` | `textured_plate_temp` |
| Nozzle | `nozzle_temperature_initial_layer` | `nozzle_temperature` |

Setting only the second one leaves the first layer unchanged. A bed change for adhesion or a flared base therefore needs **both** bed keys, and the script refuses one key without the other. `diagnose_print` suggests only the second.

## Stock PLA presets, as actually sliced

| Preset | Nozzle first / rest °C | Bed °C | Flow limit mm³/s |
|---|---|---|---|
| PLA | 220 / 205 | 60 | 13 |
| PLA+ | 220 / 210 | 60 | 18 |
| PLA High Speed | 220 / 220 | 60 | 18 |
| PLA Matte | 220 / 210 | 60 | 12 |
| PLA Silk | 230 / 230 | 65 | 12 |
| PLA Metal | 220 / 210 | 65 | 16 |
| PLA Translucent | 220 / 205 | 65 | 16 |
| PLA Glow | 200 / 195 | 60 | 12 |
| PLA Wood | 215 / 215 | 60 | 13 |
| PLA-CF | 220 / 220 | 65 | 8 |

Other brands: use the closest preset and stay inside the range printed on the spool. Official PLA bed range: 50-65 °C.

## Real temperatures

Most Kobra X filament presets hold extra copies of some values: `..._HS` (hardened nozzles: 0.4, 0.6, 0.8) and `..._BRASS` (0.25). The matching copy wins over the plain field, which can be badly wrong: ABS shows 205 but slices at 270 **[test]**.

- First layer: the `G9111 bedTemp=... extruderTemp=...` line near the top of the `.gcode`. Later layers: the next `M104 S...` and `M140 S...`. If the only `M104` is `S0` (switch off at the end), the nozzle temperature stays the same.
- MCP `get_preset` and `diagnose_print` read the plain field, so do not apply their temperature suggestions without this check. `--set` does update the copies **[test]**.

## "bed temperature too high than filament"

Shown whenever the bed is at or above the softening temperature stored in the filament preset: 54 °C for plain PLA, so 55 and 60 warn, 53 does not **[test]**. It appears with every stock 0.4 preset, PETG and ABS included. Alone it is no reason to change the bed. "not support traditional timelapse" only matters if the user wants a timelapse.

## Check before the user prints

- Plate clean and seated on both locating pins. Slicer plate type matches the sheet.
- Filament dry, tip cut at about 45°, spool turning freely.
- Room 15-40 °C (recommended) and no draughts. If it is below 10 °C anyway, Anycubic suggests preheating the bed to about 70 °C first.
- Watch the first layer. Official maximum for one continuous print: 72 h.
