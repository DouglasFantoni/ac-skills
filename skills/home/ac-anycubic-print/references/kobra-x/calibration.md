# Calibration

Do not calibrate by routine. Use the row that matches; the stock values are a good start with Anycubic filament.

| Situation | Do this |
|---|---|
| New filament brand or type | Temperature tower, then flow |
| Bad first layer everywhere | Clean nozzle, wiper pad and sock, then auto-level |
| Nozzle changed | Nozzle size on screen, PID, auto-level (`maintenance.md`) |
| Printer moved [general], or belts adjusted | Vibration compensation and auto-level |
| Walls rough or thin only at high speed | Maximum volumetric flow test |
| Bulging corners, gaps after corners | Pressure advance test |
| Holes too tight or parts slightly big | Small tolerance test, then `xy_hole_compensation` (holes) or `xy_contour_compensation` (outside), steps of 0.05 mm [general] |

Do not touch or move the printer while it calibrates.

## Order when doing it all

Temperature > maximum volumetric flow > flow ratio > pressure advance > retraction. Published guides differ on the order; what matters is temperature first, because it changes all the others.

## How

- Slicer menu **Calibração**: temperature, flow, pressure advance (choose direct drive), retraction, maximum flow, tolerance. Guide: https://wiki.anycubic.com/en/software-and-app/new-page-anycubic-slicer-beta(orca-version)/calibration
- MCP `make_calibration_print`: `temperature_tower`, `flow`, `retraction` or `first_layer`. It only creates files; the user prints them. Ignore its hint about adjusting Z offset.
- Temperature tower: use the range on the spool (`values=[...]`, at most 8; hottest block at the bottom). Choose the block with the best mix of little stringing, clean bridge and layers that do not split.
- Flow (Orca two-step test in the slicer): new ratio = old × (100 + block number) / 100.
- Maximum flow: limit = start + height in mm where walls degrade × step. Then set about 10% less.
- Results go in a **copy** of the filament preset, saved by the user. System presets are read-only.

## Stock starting values (0.4 mm)

| Filament | Flow ratio | Pressure advance | Retraction mm |
|---|---|---|---|
| PLA | 0.96 | 0.036 | 1.3 |
| PLA+ | 0.98 | 0.05 | 0.8 |
| PLA High Speed | 0.95 | 0.03 | 0.4 |
| PLA Silk | 0.95 | 0.04 | 0.6 |
| PLA Matte | 0.96 | 0.03 | 0.8 |
| PETG | 0.96 | 0.04 | 0.8 |
| TPU 95A | 1.00 | off | 0.8 |

Unknown: whether the printer's own dynamic flow calibration replaces the slicer's pressure advance. If a pressure advance change has no effect, check that option in the print dialog.

No Z-offset menu or manual input-shaper values were found in the Kobra X documentation. Do not send the user looking for them; clean and re-level instead.
