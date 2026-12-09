# Motion references: digest

These notes cover the clips in `references/motion/`. I read each clip as a 12-frame contact sheet, plus denser strips of the amber gauge clip, the orange pentagon recording and two of the suit diagnostics GIFs. The second half maps what the clips do onto the AX toolkit.

## The clips

| Clip | Length | Content |
|---|---|---|
| `1*tTpPmSAkAbZf2JXNkKCf0A.gif` | 3.0 s | Amber radial gauge cluster that powers up |
| `IMG_4456.GIF` | 4.4 s | Red helmet HUD over a face, rings turning, panels swapping |
| `IMG_4457.GIF` | 6.3 s | Grey and red suit diagnostics ring at rest |
| `IMG_4458.GIF` | 3.1 s | Blue helmet HUD that zooms out, then assembles around a core |
| `IMG_4459.GIF` | 1.8 s | Blue suit diagnostics ring with a blinking ONLINE plate |
| `IMG_4460.GIF` | 2.3 s | City hologram that spins into place, then lights a red chase |
| `IMG_4462.GIF`, `IMG_4463.GIF` | 4.8 s, 4.4 s | Helmet HUD widgets that fly in beside a face |
| `ScreenRecording_….mov` | 14.3 s | Orange tactical display with a turning pentagon and orbiting markers |

## What they do

### Power-up

In the amber gauge clip, the dim wireframe of the whole instrument is on screen from the first frame at about a fifth of full brightness. Nothing fades in from black. Light then travels through the structure:

1. At 0.1 s the core dot lights.
2. From 0.25 s, petals around the core light in sequence around the ring.
3. Around 0.5 s, a curve traces outward from the core with a bright head, and a chain of dots lights along it.
4. From 1.0 s to 2.0 s, a segmented arc fills cell by cell.

Each element overshoots when it lights: it goes white-hot with a bloom, then cools to its resting amber within about 300 ms. The city hologram uses the same chase, as a row of red segments that light one after another at roughly 40 ms per segment.

### Assembly and view changes

The helmet clips (4456, 4458, 4462, 4463) move whole widgets. Panels slide and scale into place with motion blur, rings counter-rotate, and the camera pulls back to show the assembled HUD. In 4458 the view collapses to a small core before the new layout grows out of it.

### Rest

At rest the screens move very little:

- In 4457 the speed readout steps from 234 to 232, 238, 223, 242 and 258 over six seconds with no transition, and small chevrons blink on the inner ring.
- In 4459 the ONLINE plate blinks. It is on for most of each cycle and off for a short beat.
- In the pentagon recording, the pentagon turns to a new angle about every 1.2 s and settles. Several faint copies of its outline trail behind at intermediate angles, like phosphor persistence. One bright marker orbits each large ring, and the red arc lengths change.

### Linking

In the `IMG_4942` clip (see `IMG_4942.md`), a secondary panel branches off the primary one along orthogonal leader lines, and its rows wipe in after the line arrives. A target then gets an outline lock.

## How AX uses this

The author constraints from `docs/critiques/synthesis-2ec5fd6.md` still apply: no added glow, no background grid, and no decorative loops by default. The clips use bloom freely, so AX swaps bloom for brightness steps and short flickers.

| Seen in | AX version | Where |
|---|---|---|
| Wireframe present from frame one, then lit by a travelling front | Ignite boot: faint outlines first, then a diagonal front from the top left | `bootTree()`, `ax-ghost` |
| Curve traced with a bright head | Panel edges trace top edge first, then the sides; plots reveal behind a bright leading edge | `ax-trace`, `AxCanvas.sweep` |
| Overshoot to white, cool to resting tone | Panel body switches on bright and flickers once; new segment cells light white, then take their tone | `ax-ignite`, `ax-seg-in` |
| Segment chase at about 40 ms per cell | Segment bars light new cells one after another at 28 ms per cell | `AxSeg.set` |
| Readouts that step without transition | Changed digits keep a tint and underline that fade over four data ticks | `setNum()`, `tail()` |
| Phosphor trail behind the turning pentagon | Swing heading leaves fading echoes on the Sim ring; bucket tip leaves a 4 s path | `SimScene.ring`, `SimScene.trail` |
| Leader branches out, then target lock | Evidence leader traces out, then corner brackets close on the target with an overshoot and hold | `AxLinks.leader` |
| View collapses to a core before the new layout | Old view folds to a bright line, then the new one boots | `.is-leaving` |
| ONLINE plate blink | Optional alert blink, off by default | `syncBlink()` |

I left out the motion-blurred fly-ins and the camera pull-back. On a dense analysis screen they would move every panel at once, and the reader would lose their place in the data for half a second. The orbiting ring markers are also out, since they carry no data. The 3D views already turn slowly while live data is on.
