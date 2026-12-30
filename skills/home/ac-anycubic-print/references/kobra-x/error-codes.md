# Error codes

Page for most codes: `https://wiki.anycubic.com/en/error-codes/<code>-code/kx`. If it does not exist, drop `/kx`. For a code missing here, open that page; the general list (https://wiki.anycubic.com/en/error-codes) lacks many newer ones.

**Export the log before restarting.** A restart erases it. With the error still on screen: USB drive in the right-side port, General > Export Log. Skip this for the codes in the first table, where safety comes first.

## Danger: switch off and unplug

| Code | Meaning | Action |
|---|---|---|
| 10415 | Bed over 110 °C: heating control or thermal protection fault | Unplug. Do not restart to test. Support |
| 11813 | Power supply fault | Unplug. Support, or a qualified person for the wiring |
| 10123 / 10124 | Bed / nozzle temperature sensor fault | Do not use the printer. Support, or wiring check with power off |
| No code, but the breaker trips when it heats | Electrical fault | Stop using it. Support |

## Heating and motors: stop the print

One restart is allowed to test. If the code returns, stop using the printer and go to support.

| Code | Meaning | Note |
|---|---|---|
| 10121 / 10122 | Bed / nozzle does not heat properly | After the restart, heat only that part (bed 60, nozzle 200) and watch it |
| 10410 | Nozzle too hot | Same test, nozzle 200 |
| 11836 / 11837 | Bed / nozzle temperature unstable | Let it cool, check the reading looks like room temperature. 11837: then PID |
| 10411 | Head motor driver too hot | Let it cool; brush dust off the board behind the head cover (unplugged) |
| 11814-11817 | Possible short in motor X / Y / Z / extruder | 11818-11820 are related motor faults |

## Filament

| Code | Meaning | First action |
|---|---|---|
| 10107 | Filament not detected in the active slot | Refill or reinsert; check for a snapped piece |
| 10402 | Filament status abnormal while loading or changing | Cut the tip, check for tangle or resistance, reload |
| 11511; 11847-11850 | Not feeding (11847-11850: channel 1-4) | Push the filament in until it resists; cut the tip; check that channel's tube |
| 11855-11858 | Feeding problem, channel 1-4 ("insufficient") | Same |
| 11512; 11851-11854 | Retraction failed (11851-11854: channel 1-4) | Take off that PTFE tube (press the ring), tap Resume, wait for heating, pull the filament out by hand |
| 11833 / 11842 | Tangle or too much resistance | Free the spool; then the feed path |
| 11518; 11843-11846 | Clog detected (11843-11846: channel 1-4) | See below |
| 11840 / 11841 | Filament type not set / differs from the sliced file | Set type and colour on the screen to match the slicer |
| 11861 / 11863 | Spool tag not read | Turn the label slowly at the reader, or set type and colour by hand |

ACE 2 Pro only: 11519 tangle; 11521 motor (switch the ACE off for 20-30 s); 11504 leftover filament in the head; 11509 / 10536 connection; 11529 / 11530 dryer sensor or heater: stop drying, unplug before any check.

### 11518, clog detected (sometimes a false alarm)

1. Note the slot. Take the filament out, inspect and cut the tip, reload, Resume.
2. Does filament come out normally at the purge position?
   - **No, or thin:** real clog. Stop and follow "Nothing or too little comes out" in `print-failed.md`.
   - **Yes, and the error appears only when the head moves to the bed centre to probe:** Anycubic's workaround is to pause, disable *Filament Clogging Detection* and *Filament Runout Detection*, resume, and enable both again after the print.
3. That workaround is for this case and this print only. The user must agree and stay near the printer, because a real clog or empty spool will not stop the print. Remind them afterwards to turn both back on.
4. If it repeats: check the damping spring plate in the upper channel for dirt or wear, then contact support. Owners still report clog warnings on firmware 2.0.1.9 and 2.0.2.2 **[community]**. Official notes do not say whether 2.0.2.8 or 2.0.3.0 fixes it. Do not downgrade.

## Movement and levelling

| Code | Meaning | First action |
|---|---|---|
| 10108 / 10132 | Nozzle scraping the plate or the part | Stop; do not continue. Nozzle seating and latches, plate on its pins |
| 10118 / 10119 | X / Y homing failed | Obstruction; does the axis move from the screen? Then motor and head cables. Do not keep forcing homing |
| 10120 / 10130 | Z homing failed | Do not print. New printer: transport screws removed? Then motor and strain gauge cables |
| 10126 / 10127 | Vibration compensation: X / Y belt | Rail and belt tension, then recalibrate |
| 10128 | Vibration compensation: sensor in the head | Head cable, **not** the belt |
| 10237 / 11532 / 11534 | Levelling failed or missing | Clean nozzle and plate, nozzle seated, level again |

## File and storage

| Code | Meaning | First action |
|---|---|---|
| 10109 / 10115 | Copy failed / cannot read the file | USB rules in `printer-facts.md`; re-slice, copy again |
| 10116 / 10133 | Wrong printer profile or missing start commands | Re-slice in Slicer Next for the Kobra X. For 10133 do not press "continue" |
| 10242-10244 | Part outside the X / Y / Z limit | Size, position, printer profile; re-slice |
| 10537 | Nozzle size mismatch | Make the size on screen (Printing > Non-Standard Nozzle) match the slicer and the fitted nozzle, then re-slice |
| 11531 | More than 19 colours | Reduce colours (the general list still says 8; the Kobra X page says 19) |
| 11834 / 11835 | Bed / nozzle temperature in the file too high | Remove the override; re-slice with stock values |
| 11839 | Flow in the file too high | Lower the maximum volumetric speed |
| 10106 / 10803 | Printer memory full | Delete old files and videos on the printer or in the app |
| 11868 | Internal SD card not read | Power off, reseat it. **Never let Windows format it** (it uses ext4). No hot swapping |

## Connection and camera

| Code | Meaning | First action |
|---|---|---|
| 10111 | Unknown task error | Log, restart, print a model stored on the printer |
| 10131 / 10409 / 11407 / 11412 | Internal connection lost | Log, restart. If it repeats: unplug, reseat cables; support |
| 11101 / 11402 | Wi-Fi failed / network timeout | "Network" in `printer-facts.md` |
| 11801 / 11812 | Possible spaghetti | Look at the print. If false, set detection sensitivity to Low |
| 11802 | Object on the bed | Clear the bed, seat the standard black plate; if false, sensitivity Low |
| 11810 / 11811 | Too dark / camera blocked | Light on; clean the lens |
| 10134-10137 | Camera or USB drive missing or full, for timelapse | Camera cable; FAT32 drive with more than 800 MB free |
