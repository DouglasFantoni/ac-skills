# Lessons from past sessions

What real prints and sessions taught. Newest first. Read it before preparing a part like one described here, and when the user reports a bad result.

To add one, edit this file in the `ac-skills` repository (never the installed copy), with the user's ok: date, what was seen, likely cause, what to do, and how sure it is (confirmed by a new print, or only read from a photo). The repository is public: no names, paths or personal data.

## 2027-01-01 - Outline lettering engraved on a face printed down

Seen in a photo of a finished PLA part; the slice settings and the plate were not checked. The face had the even grain of the textured plate, so it was printed down.

**Seen:** engraved letters drawn as outlines (narrow grooves around each stroke) came out with small blobs where lines start and end, a curved stray mark inside one letter and grooves narrowed by first-layer spread. Diagonal lines at the bottom of the grooves are the layer that closes over them, and are expected.

**Likely cause:** outline lettering cuts the first layer into thin islands with many starts, stops and travels.

**When a part has lettering on the face that goes on the plate:** warn before slicing, and suggest, in this order:

1. Filled (solid) letters instead of outlines, if the model can be changed. Expected to help most.
2. A freshly washed plate.
3. A slower first layer and more elephant foot compensation. The stock 0.20mm Standard preset of the Kobra X has `initial_layer_speed=50`, `initial_layer_infill_speed=100` and `elefant_foot_compensation=0.1`; try `--set initial_layer_speed=25 --set initial_layer_infill_speed=50 --set elefant_foot_compensation=0.15`.
4. Dry filament, if blobs remain.

Text facing up avoids these first-layer defects but loses the plate texture and may need supports.

**Not yet confirmed:** no new print has tested these fixes.
