# The print failed (no error code)

Ask for a photo, the material, and at what height it failed. Change one thing at a time. If a code is on the screen, read `error-codes.md` first, before the user restarts the printer.

Power off, unplug and let everything cool before removing the head cover, nozzle or any cable.

## Not sticking, corners lifting, bad first layer

1. Clean the cold plate: warm water and dish soap, dry fully, then isopropyl alcohol on a lint-free cloth. No wet wipes, no fingers on the surface.
2. Clean filament residue off the nozzle, the silicone wiper pad (upper-left corner of the bed) and the inside of the silicone sock. Anycubic names this as the usual cause when levelling "does not help".
3. Check the plate sits on both locating pins with nothing under it.
4. Run auto-level again.
5. Add a brim. Remove draughts. Raise the bed 5 °C (both bed keys, `before-slicing.md`), within PLA 50-65, PETG 70-85, TPU 45-60, ABS up to 100.
6. Still bad: dry the filament, then check for a partial clog. Thin glue stick is the last step.

Base flared or deformed ("elephant foot"): the opposite. Lower the bed about 5 °C, first layer included.

## Nozzle scrapes the plate

Pause at once; it damages the plate and nozzle. Then check: nozzle aligned with the heatsink and both latches closed; plate on its pins; head signal cable seated; home, then auto-level. Firmware 2.0.2.2 fixed one cause of scraping in single-colour files.

## Nothing or too little comes out

1. Look at the spool: tangled, brittle, thin, or bent tip? Cut the tip and reload.
2. Heat the nozzle to 230-250 °C for PLA and extrude from the screen. It should come out straight and steady. Anycubic's general unclogging page uses 280 °C, for stubborn clogs.
3. Only one slot fails: the problem is in that channel, not the nozzle. Often a broken piece of filament in the lower channel.
4. All slots fail: with the nozzle cold, take off the cover and sock; then heat and use the cleaning needle gently, straight up. Do not force it.
5. Still blocked: cool down, remove the nozzle and one PTFE tube, and push a short piece of filament through. If it comes out below the heatsink, the nozzle is blocked: clean or replace it. If not, the block is inside the head: follow https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/kobra-x-abnormal-printhead-clogging or contact support.

## Stringing or blobs

1. Dry the filament.
2. Lower the nozzle 5-10 °C from the temperature really in the G-code, staying in the spool's range.
3. Check that the slicer's nozzle size matches the printer.
4. Put separate objects closer together.
5. Only then retraction, in steps of 0.2 mm (`filament_retraction_length`). PLA already uses 1.3 mm; most others 0.8 mm.

## Layers shifted sideways

1. Look for a cause in the path: purge waste in the chute, a tube or cable pulling, a corner that curled up and was hit.
2. Print a model stored on the printer. If that is fine, the cause is in the slice: lower speed and acceleration, add a brim.
3. If it shifts too: move the head and bed by hand (power off), checking for binding; then belts and rails. https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/layer-shifting

## Regular horizontal lines (Z banding)

Clean and grease the Z screw, check the Z belt, then check that both ends of the X gantry are the same height above the bed. https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/kobra-x-z-axis-layer-lines-troubleshooting-guide

## Weak parts, gaps or rough walls at speed

Under-extrusion: rule out a partial clog, then lower the speed or raise the nozzle 5 °C. For weak parts, add walls before infill.

## Purge waste sticks or piles up

Empty the waste area before every multicolour print. With power off, remove debris from the purge wiper and check that it moves freely.

## If it keeps failing

Contact Anycubic support with firmware version, photo, video, filament details, the 3MF and the printer log (how to export: `error-codes.md`): https://www.anycubic.com/en/SupportCenter/HelpForm
