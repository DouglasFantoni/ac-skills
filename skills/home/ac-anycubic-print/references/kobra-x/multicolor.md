# Multicolour and mixed materials

The printer holds 4 colours. With ACE 2 Pro units one head inlet is given up, so the maximum is 3 + 4 per unit (19 with four).

## Allowed mixes

- Several colours of the same material: fine.
- PLA + PVA, PLA or PETG + TPU 68D or harder: supported. With TPU 95A: not supported.
- Any other mix: small test first. PLA and PETG do not bond well to each other [general].

## Reduce waste, biggest effect first

1. Fewer layers that contain more than one colour: rotate the model, or keep the accent colour in a few layers.
2. Print several copies together. Purge is per colour change, not per copy.
3. Print colours as separate parts and assemble them.

Settings that look useful but were not **[test]** (two-colour slices, grams reported by the slicer):

- `flush_into_infill=1` changed nothing (48.54 g with and without). Do not promise savings from it.
- `flush_into_objects=1` removed every colour change, so the print would lose its colours. Do not use it.
- `purge_in_prime_tower=1`, one of the strategies MCP `optimize_multicolor` tries, used more filament and time.

`optimize_multicolor` still helps to measure the waste of a model. It needs one model file per colour. Treat its grams as relative: headless slices use one fixed purge volume for every colour pair, while the slicer window calculates it from the real colours.

Keep the prime tower on (30 mm wide). Removing it saves little and risks smeared colour changes. Put it **behind** the model so the head does not cross the part after purging. "Smooth" timelapse needs the tower.

**Slice multicolour in the slicer window, not headless.** In every headless slice with colour changes and the tower on, the prime tower ended up past the back edge of the bed (Y 270 to 299 of 260 mm) and the slicer gave no warning; setting `wipe_tower_x` / `wipe_tower_y` had no effect **[test]**. `anycubic.py check` blocks such files.

## Colour bleed

1. Slicer 2.0.0.7 and later have better PLA/PETG purge volumes for the Kobra X, so ignore older advice to raise everything. `anycubic.py status` shows the version (`slicer_version`).
2. Print a small two-colour sample with the default volumes.
3. If only dark to light bleeds, raise only that pair in **Volumes de Purga**, in steps of about 20-30% [general]. White after a dark colour needs the most.

Exact community numbers (550, 700-1000, or 35) contradict each other and have no traceable source: do not quote them.

## Loading and colour assignment

- Cut the tip at about 45°, straighten it, insert it, then Load on the screen.
- Anycubic spools with a tag: tap the empty slot, hold the label at the lower-left reader and turn it slowly, wait for the result, then insert.
- Other brands: set type and colour by hand. The slot keeps showing the previous spool until changed. A wrong type can stop the print (11840, 11841).
- Before the user prints, check that each slicer colour maps to the right slot.
- If the slicer syncs the wrong colours, check which printer is selected in the **Bancada de trabalho** (Workbench) **[community]**.

## Filament backup (automatic spool change)

Two spools of the same material and colour, with type and colour set identically. Turn on at the printer before starting: Control > Smart Assist > Print Assist > Filament Backup. Useful for long single-colour prints.

## Tangles

Movement of the top spool holder is by design. Loose coils from its vibration can still tangle **[community]**: wind the spool tight, make sure it turns freely, and look at it from time to time on long prints.
