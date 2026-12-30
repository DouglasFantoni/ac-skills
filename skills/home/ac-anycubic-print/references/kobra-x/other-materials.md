# Other materials and drying (0.4 mm nozzle)

Officially supported alone: all PLA types, PETG, TPU, PVA, ABS. Stock presets also exist for ASA, PLA-CF and PETG-CF. There is no preset for nylon (PA) or PC: treat them as unsupported.

## Stock presets, as actually sliced

The plain preset fields show other numbers; see "Real temperatures" in `before-slicing.md`.

| Preset | Nozzle °C | Bed °C | Flow limit mm³/s | Fan min-max % | Layers without fan |
|---|---|---|---|---|---|
| PETG | 230 | 75 | 8 | 30-50 | 3 |
| Generic PETG | 255 | 75 | 8 | 30-50 | 3 |
| PETG High Speed | 240 | 70 | 26 | 30-50 | 3 |
| PETG Translucent | 230 | 70 | 8 | 30-100 | 3 |
| PETG-CF | 250 | 75 | 8 | 30-50 | 3 |
| TPU 95A | 215 first, 210 rest | 60 | 3.2 | 100 | 1 |
| TPU for ACE | 220 | 60 | 8 | 100 | 1 |
| ABS | 270 | 100 | 10 | 10-30 | 3 |
| ASA | 270 | 100 | 8 | 10-30 | 3 |
| PVA | 240 | 60 | 5 | 60-90 | 1 |

## PETG

- Slow on purpose: 8 mm³/s is about 100 mm/s at 0.2 mm. Use the High Speed preset only with filament sold as high-speed PETG.
- Other brands: `Anycubic PETG` (230) and `Generic PETG` (255) differ by 25 °C. Choose by the range on the spool.
- Official bed range 70-85 °C.
- It can bond too hard to PEI and pull the coating off. Let the plate cool below about 40 °C before removing the part. For large flat parts, a thin glue-stick layer helps release [general].
- A faint friction noise at the feed inlet is normal and harmless.
- Retraction alone does not cure stringing. Dry it and lower the temperature a little.
- Clear parts: slow (20-50 mm/s), little fan, 0.1 mm layers, dry filament. Source: the Anycubic wiki article "Transparent PETG Printing Tips" (Knowledge Sharing).

## TPU

- One colour: 95A or harder. 85A and softer: not supported.
- Multicolour, or mixed with PLA/PETG: 68D or harder only. PLA/PETG + 95A is not supported.
- 95A: use the `TPU 95A` preset and keep its 3.2 mm³/s. `TPU for ACE` (8 mm³/s, retraction 1.2 mm) matches Anycubic's recommended table, which does not say which hardness it is for.
- Loading: it cannot be pushed through the PTFE tube. Start it in the channel, take the tube off, feed by hand until the beep, refit the tube. Then set the type to TPU on the screen.
- Use the spool holder on the printer, keep it dry, avoid high speed, clean the nozzle and silicone wiper afterwards.
- From an ACE 2 Pro, TPU and PVA must bypass the return detection module: tube straight to the 4-in-1 hub.

Source: https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/tpu-printing-guide

## ABS and ASA

- The stock 0.4 preset is fine at 270 °C **[test]**. Do not "correct" the 205 °C seen in the preset file.
- **Bed: never above 100 °C.** Anycubic's generic ABS range says up to 110, the slicer accepts it, and `diagnose_print` may suggest 105-115. The printer's maximum is 100.
- **Fumes:** ABS gives off relatively high levels of styrene and ultrafine particles; assume the same for ASA [general]. Tell the user before slicing: only in a ventilated room that nobody is staying in, ideally with air exhausted outside. PLA emits less, but not zero. https://www.lung.org/clean-air/indoor-air/indoor-air-pollutants/3d-printers
- The printer is open, so large parts warp. Keep parts small, add a brim, block draughts. No official enclosure was found. If the user improvises one, the 15-40 °C ambient limit still applies.
- For outdoor or warm places, consider PETG first: easier and less smelly [general].

## PVA

Support material for PLA (an officially supported pair). Very moisture sensitive. Use the maker's drying figures.

## Carbon- or particle-filled

The hardened 0.4 nozzle is suitable, with more clog risk; 0.6 is safer [general]. Never use the brass 0.25 nozzle.

## Drying

The spool label wins. Never exceed the spool's own temperature limit.

| Material | Anycubic wiki |
|---|---|
| PLA, PLA+, High Speed | 45-50 °C, 6-8 h |
| PETG | 55-60 °C, 6-8 h |
| TPU | 45-50 °C, 4-6 h |
| ABS | 70-80 °C, 6-8 h (too hot for an ACE 2 Pro, which stops at 65 °C) |

- Signs of damp filament: popping, bubbles, new stringing. Stringing alone does not prove it.
- The printer has no built-in dryer. Store spools sealed with desiccant.
- Brittle filament can snap inside the head: cut off the brittle part or change the spool.
