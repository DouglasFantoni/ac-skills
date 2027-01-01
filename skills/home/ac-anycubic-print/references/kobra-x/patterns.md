# Patterns for new or changed parts (0.4 mm nozzle)

When creating or changing a part, suggest one pattern that fits the need (plus one alternative), say what it costs in grams and time by slicing both, and let the user choose. Plain is a valid answer.

[S#] = the page was read; [search] = only a search summary; [inference] = reasoning, not tested (cell sizes are starting points); [measured] = one real print.

| Need | Suggest |
|---|---|
| Lighter wall or divider, looks matter | Honeycomb or diamond cut-outs (check print time) |
| Vent or see-through, fast and clean | Slots, or diamonds in a vertical wall |
| Stiffer large flat panel or lid | Ribs (isogrid, triangle) |
| Grip on a knob or handle | Diamond knurl, or vertical ribs |
| Hide layer lines on walls | Fluting, or fuzzy skin |
| Decorative organic openwork | Voronoi |
| Airy or translucent shade without CAD work | Exposed gyroid |
| Nice visible top face | Monotonic (plus ironing); concentric for round parts |
| Internal strength | Gyroid, cubic or grid infill |
| Save inside material, non-structural | Lightning or adaptive cubic infill |

## General rules
- Walls: at least 2 extrusions, about 0.9 mm; smallest feature about 1.8 mm; holes 2 mm or more [S4].
- Unsupported bridge up to 10 mm; overhang up to 50 degrees from vertical (many modern printers reach about 70) [S4].
- Cut-outs save filament but can add time. [measured] Honeycomb dividers in a box: 76 g less of 508 g, 2h13 longer.
- Flat horizontal faces have no overhang issue; in vertical walls, check the roof of each opening [inference].

## Modelled patterns
- **Honeycomb** - dividers, side walls, trays. Not for watertight parts or when time matters more than grams. In vertical walls prefer a flat top edge (short bridge, sides 30 degrees from vertical); vertex-up makes roofs 60 degrees from vertical, past the 50-degree limit, that may only print on small cells [inference]. Start with ribs 0.9-1.2 mm and cells 8 mm or more.
- **Diamond lattice** - vents and openwork in vertical walls; edges 45 degrees or steeper need no bridge, taller than wide is safer [inference]. Small objects may fall through.
- **Square grid** - lids, floors, drain trays. In vertical walls every roof is a bridge: keep under 10 mm or rotate 45 degrees [inference].
- **Triangle / isogrid ribs** - stiffen flat panels and brackets with little mass [search]. Print flat, ribs up [inference].
- **Round perforations** - speaker or vent fields, drain holes. Large holes in vertical walls need a pointed (teardrop) top [inference].
- **Slots / louvres** - simplest ventilation. Vertical slots bridge only their width; horizontal slots bridge their whole length [inference]. Avoid long unbraced bars under load.
- **Voronoi** - decorative shells and lamps; test before any load; random overhangs and many travels, keep struts 0.9 mm or more [inference].
- **Fluting / vertical ribs** - vases, pots, enclosure sides; runs vertically, so no overhang. Not on mating faces; flutes about 1.8 mm wide or more [inference].
- **Waves / seigaiha** - coasters, lids, tray faces, as relief or second colour on a flat face; multicolour over many layers wastes purge [inference].
- **Knurling** - knobs, grips, caps, on vertical faces, relief under 0.9 mm [inference from the emboss rule in S4]. Surface texture can weaken highly stressed parts [search].
- **Embossed / engraved motif** - vertical face: emboss wider than 0.9 mm and under 0.9 out; engrave wider than 0.5 and under 0.9 deep [S4].

## Slicer patterns
- **Fuzzy skin** - matte, rough look that can mask wall defects; it affects dimensional accuracy, and Displacement mode weakens the shell and slows printing [S3]. So not on fits, threads or sealing faces [inference].
- **Exposed infill** (walls, top or bottom set to 0) - gyroid shades and panels; not structural, keep a rim so the infill stays attached [search].
- **Top and bottom surface** - monotonic is uniform; concentric follows the outline; Archimedean chords spiral; Hilbert and octagram are decorative and slower [S2]. Ironing adds a pass for smooth flat tops [search].
- **Sparse infill** (relative, [S1]): gyroid, cubic and grid are strong all-rounders; triangles strong in XY; honeycomb strong but about 25% more material and up to twice the time [S2]; adaptive cubic saves material; lightning only holds top surfaces.

## Sources
- S1 https://www.orcaslicer.com/wiki/print_settings/strength/strength_settings_patterns
- S2 https://help.prusa3d.com/article/infill-patterns_177130
- S3 https://www.orcaslicer.com/wiki/print_settings/others/others_settings_fuzzy_skin
- S4 https://www.hydraresearch3d.com/design-rules
