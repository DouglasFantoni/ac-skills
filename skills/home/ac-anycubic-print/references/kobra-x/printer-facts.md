# Printer facts: USB, network, firmware, electrical, specs, accessories

## USB drive (also: printing the script's own file without LAN mode)

The user can copy the sliced `.gcode` to a USB drive and start it from the printer's screen. That prints exactly the file that was checked, `--set` values included, and works in cloud or LAN mode.

- Copy the `.gcode`. The Kobra X pages say it reads only `.gcode` from USB, so not the `.gcode.3mf`.
- Simple file name: letters without accents, and numbers. At most two folders deep.
- FAT32, from 8 GB; 16 GB or less works best, 64 GB at most.
- Save to the PC first, then copy, and eject before removing it.

## Network

- Cloud and LAN mode exclude each other. LAN mode (Settings > Network > LAN Mode on the printer) turns off cloud and the phone app. Third-party tools (KX-Bridge, Home Assistant) and MCP `send_print` need it; `send_print` has been used on real prints. The choice is the user's.
- Cannot connect, codes 11101 / 11402: test with a phone hotspot first. Settings > Network > Region = Global. Prefer 2.4 GHz (the FAQ also lists 5 GHz, the network page only 2.4). A Wi-Fi password with spaces or symbols, or an open network, can fail.
- https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/device-cannot-connect-to-the-network

## Last job when idle

- `printer_status` takes `last_job`, and usually "idle (last print finished)", from the `last_project` field the printer itself reports. It can be stale: on firmware 2.0.3.0, after a print sent with `send_print`, it still showed an older clip **[test, seen once]**. The cause is not known; LAN sends not being recorded is a guess.
- Don't take it as proof that the latest print ran or finished. Compare the file name and layer count with what was sent; if they differ, say so, look with the camera or ask the user.

## Camera photo

- `printer_camera_snapshot` works over LAN. It needs ffmpeg: `winget install --id Gyan.FFmpeg.Essentials -e`, only with the user's yes, then restart the app so it finds it.
- Close the slicer's camera view first (one viewer at a time). According to the MCP code, opening the stream turns the camera light on, and the tool turns it off again if it was off before. Don't count on that light: at night in an unlit room the photos were black, in daylight they were clear; the cause is not known.
- **Dark or black photos:** ask the user to turn the room light on and check that the lens is clean and uncovered. Stop watching while photos are dark.
- The camera is fixed. The bed moves while printing, so several photos a few seconds apart show more of the parts. Back corners, low parts behind tall ones and the top stay hidden: say so, and ask for a phone photo if needed.
- A photo never proves that the bed is empty before a print: ask the user.
- Take photos only when asked, or after the user accepts the offer to watch a print (SKILL.md).
- ffmpeg installed but not found: restart the app. Without restarting, set `$env:ANYCUBIC_MCP_FFMPEG` to the full path of `ffmpeg.exe` and, in the same PowerShell command, run `anycubic.py tool printer_camera_snapshot`.

## Timelapse

Plug in the USB drive and camera before starting the print, then tick timelapse in the print dialog. The video is saved on the printer; export it to the USB drive from the screen.

## Firmware

- Slicer Next 2.0.x needs printer firmware 2.0.0 or later. Newest version listed on 2026-12-30: 2.0.3.0.
- Check at Settings > Device > Printer Information. After updating, switch off for at least 10 s.
- **Do not downgrade from 2.x to 1.x.** An owner's mainboard was bricked going from 2.0.2.2 to 1.2.0.6, although support had suggested it **[community]** https://forum.drucktipps3d.de/forum/thread/50010-kobra-x-update-auf-version-2-x-x-x/ . Older blog advice to "roll back to 1.1.5.9" predates this and would also break Slicer 2.0. If support asks for a downgrade, get their replacement commitment in writing first.
- Useful fixes: 2.0.3.0 part fan jumping to 100% after resume, and disconnects while homing; 2.0.2.8 filament usage readings; 2.0.2.2 bed scraping on some single-colour files.
- Custom firmware (Rinkhals) does not support the Kobra X.
- A researcher claims remote vulnerabilities, tested only on a Kobra 4, with no vendor reply seen **[community]** https://github.com/rinkhals-community/Rinkhals/issues/231 . Sensible either way: keep firmware updated, never open router ports to the printer.
- Updates: https://wiki.anycubic.com/en/fdm-3d-printer/anycubic-kobra-x/firmware-update-guide

## Electrical

- Rated 1,450 W on 220 V while heating: grounded wall outlet, no thin extension lead or shared strip. The official pages list only 220 V; the user should check the label on the printer before using another voltage (127 V areas in Brazil).
- A slight tingle when touching the metal usually means a badly grounded outlet. Stop using it until an electrician has checked the grounding; if it continues on a good outlet, contact support.
- Breaker trips when this printer heats: stop using it and contact support.
- Keep flammable things away from the printer.

## Specs

- Open frame, moving bed, direct drive, 260 × 260 × 260 mm.
- Nozzle up to 300 °C, bed up to 100 °C. 0.4 mm hardened steel nozzle, layers 0.08-0.28 mm.
- Recommended 300 mm/s and 10,000 mm/s². The advertised 600 / 20,000 are peaks; the stock profile caps at 450 mm/s.
- Space needed including spool and bed travel: about 456 × 635 × 685 mm, plus clearance.

## Other nozzle sizes

| Nozzle | Material | Layers mm | Use |
|---|---|---|---|
| 0.25 | brass | 0.05-0.18 | Tiny text and detail. Very slow (PLA 2.5 mm³/s). No abrasive filament |
| 0.6 | hardened steel | 0.12-0.42 | Bigger, stronger parts, filled filament |
| 0.8 | hardened steel | 0.16-0.56 | Large, rough parts |

- Stock 0.8 PLA slices at 220 / 205 °C **[test]**; the 260 °C visible in the preset file is not used.
- The slicer may warn about nozzle hardness (HRC) with the 0.25 brass nozzle and PLA **[test]**: harmless for plain PLA.
- Set the same size on the printer and in the slicer. A blog suggests leaving 0.4 on the printer for a 0.25 nozzle; that contradicts Anycubic's instructions, so avoid it.

## Accessories

- Most useful: purge waste bin, spool holder for wide spools, dry box or filament dryer.
- Printed add-ons are community models: check that they clear the moving bed and head.
- The older ACE Pro is reported as incompatible **[community]**; ACE 2 Pro is the supported unit.
- Third-party plates: check size, locating-pin notches and that auto-level still works. A different-looking plate can trigger 11802.
