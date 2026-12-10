# Report: 05 Sim

Branch `night/05-sim`, from `66ee282`. The work is in `ax/src/apps/sim.ts`, with a small hook in `ax/src/ax/issues.ts`, one optional field in `ax/src/ax/hub.ts` and a block of styles in `ax/src/ax/linked.css`. pi (Muse Ember 1.1) reviewed three rounds, which are summarized at the end.

## What was built

### Finding diagrams

`Finding` has an optional `art` key. `AxIssues` takes a `painters` map keyed by `art`, and each painter has the form `(g, w, h, k, f)`. The painter block in `issues.ts` stands on its own:

- A row whose finding has a painter gets a 26 by 14 glyph between its metric and its location. Hovering the row plays the glyph once over 300 ms, in three steps, since a smooth draw-in at that size does not read as motion.
- An opened row shows a 150 by 54 diagram beside its facts, which draws itself in over 650 ms.
- `redrawArt()` redraws the open diagram. Sim calls it when the pass, phase or second under the playhead changes, so the diagram bolds the pass under the playhead.
- `AxIssues` fires `pin` with the finding that a click or key pins, or null when the pin comes off. Sim starts the lock-on from it.
- Each glyph and diagram is a small `AxCanvas`, so it gets the pixel ratio, the print fills and the theme for free.

Sim registers one painter per rule, next to `simJobs()`:

| Rule | Diagram |
|---|---|
| rock | the hard patch from above as a dashed disc, a point per pass that dug near it, and red stall ticks where the cylinders hit relief, with the number of stalled passes |
| spot | the swing wedge: the dig ray, a dashed ray at the median truck's swing, the ADT-05 ray, a warn band sweeping from one to the other, and a tick per pass |
| wait | the exchange bar: a tick where each truck was spotted, the median, the hatched gap past it, and the late truck sliding into its spot |
| payload | a column per truck with a fill tick at each dump, against the rated line and the 92 to 105 % band |
| spill | a heaped bucket with dots falling past the lip, and a tick per spilling pass sized by its volume |
| rate | a tick strip of every pass's cycle time with the median |

### Lock-on replay

Pinning a finding runs four stages:

1. The camera eases over 600 ms. It turns to face the hard patch or the bucket head on, or for a truck finding it returns to the angle the tab opens at, where both machines show their long sides. It then slides the view so the evidence sits near the middle. Each finding has its own zoom.
2. Corner brackets close on the evidence from wide to tight as the camera settles: the patch, the truck bed, or the bucket. A short code such as `SPOT` appears once they close. Meanwhile the component callouts dim to 45%, and the rock's note tag drops out.
3. From 380 ms, the playhead flies to a second before the evidence pass.
4. After a 150 ms hold, the pass replays once at 1x, and the replay holds on its last frame. The transport shows 1x while it runs.

The pass comes from the evidence in the episode on screen if there is one. For a late truck the replay covers its arrival, and the camera takes in the middle of its approach. A drag or wheel on the scene stops the camera, a scrub or a press of play stops the replay, and unpinning or leaving the tab stops both. Unpinning eases the view slide back out and keeps the angle and zoom. A new pin retargets from the current camera and playhead.

### Playhead flight

Every seek from a click flies the playhead. That covers a press on the timeline, a truck picked in the table, the replay restarting from the end, and the lock-on. The flight lasts from 240 to 600 ms depending on the distance. Two ghost hairlines trail it by 70 and 140 ms in S2 and S3. A drag on the timeline moves the playhead with the pointer directly, without ghosts. While a flight runs, playback waits.

### Evidence ink

While a finding is pinned, S2 and S3 dim their traces to 65% and re-ink the finding's time windows at full strength. The windows are its passes. For a wide spot they are the swings, for an off payload the passes, and for a late truck the wait before it, which S2 leaves out because its traces are flat there.

- In S2, the actual angle draws in white over its command, the gap between them is hatched, the pressure draws at full strength, and a white rule marks each window on the time axis.
- In S3, the trace rows draw at full strength inside the windows, the bucket fill brightens, and a severity rule runs along the pass row.
- During a lock-on, the ink grows with the playhead's flight, reaches the replay's first frame as the playhead lands, and then follows the playhead through the replay. It covers the axis once the replay holds or a scrub ends it. A finding without a lock-on inks over 700 ms.
- Hovering a row no longer changes S2 or S3.
- The dimmed traces and the ink are each a `layer()`, so a frame only copies them under a clip.

### Scene events

These are functions of the frame alone, so a scrub shows the same state:

- **Relief.** The cylinder of the joint named in a relief event turns alert for 0.3 s, off for 0.15 s and on for 0.5 s of replay time. Corner brackets close on its middle. With reduced motion it stays alert for the whole window.
- **Spill.** Dots drop from the bucket and lie where they land for 6 s. Falling dots draw white with a warn core, and landed ones warn with a white core.
- **Dump.** A stream of dots runs from the bucket down to the body rim. The number of dots grows with the dumped volume.
- **Spot.** With the spot finding open, the swing ring draws a warn band from the median truck's heading to this pass's truck heading. The diagram's wedge is drawn in the scene as well: a dashed ray from the turret to the median heading and a warn ray to the truck's heading. A backed tag reads `+21° THIS PASS` in the open ground between the machines.

### Rules

- All durations scale with the dialect, and the stepped dialect quantizes the camera, the flights and the timed ink sweep. Painters get linear progress for snap and glide, because each painter eases its own steps.
- With reduced motion, a pin lands on the final camera, the pass's last frame and the full ink at once, and the frames after it are pixel-identical.
- With live data off, the camera and the playhead still travel, because they answer the click. The 1x replay does not run, because live off freezes playback as the transport does. The playhead flies straight to the pass's last frame instead. The final frame matches reduced motion pixel for pixel, and the frames after it are identical.
- The `updates` setting is left alone, since none of this motion is data arriving.
- One ticker subscription drives the flights and redraws the three views on the shared 30 Hz grid. It ends with the last motion. A held replay costs what a paused tab costs, as the load section shows.
- P2 keeps its print fills, and the hatch and the diagrams print. P4 keeps the reticle, the tag and the diagrams legible.

`ax/README.md` and `ax/COMPONENTS.md` describe `art`, `painters`, `redrawArt()` and the `pin` event.

## Left out

- **Holding on the evidence moment.** pi asked to hold the replay on the stall, the spill or the widest swing. The plan fixes the hold on the pass's last frame, so the cameras and the reticle were framed for that frame instead.
- **Metric decode, hover ghost thumbnails, the cut wavefront, the hover chain, pen heads and the truck exchange ghost.** These are brainstorm §3 and §9 to §13, which the plan does not list. The hover chain belongs to plan 02.
- **A lock-on for findings without an episode in their evidence.** The production finding has no evidence, and the payload finding has none while every truck is inside the band. Pinning them draws their diagram only.
- **Restoring the camera angle on unpin.** The plan and the brainstorm keep the camera where it landed. Only the view slide eases back, since nothing else in the UI can undo it.
- **A flat rock disc.** The disc drapes over the cut ground. Drawing it at one height would float it over the cut face.
- **Plan 02's changes.** Plan 02 was merged into `main` while this branch ran, and it also edits `issues.ts` and `hub.ts`. I did not merge `main`. My edits there are a field on `Finding`, a `pin` dispatch, a glyph and diagram slot in `paint()`, and one self-contained block at the end of `issues.ts`, so the merge should stay mechanical.

## Load

`BASE=http://localhost:5305/ node tools/ax_load.mjs sim`, at 1440 x 900, task time as a share of the main thread.

Before, at `66ee282`, two 5 s runs at the start of the night:

| | run 1 | run 2 |
|---|---|---|
| live off, task | 1.3% | 0.7% |
| live on, task | 14.2% | 13.7% |
| live on, script | 10.5% | 10.2% |

Single runs drifted by up to 5 points, because other plans were capturing on the same machine. To compare like with like, I served the base commit's four changed files from this worktree and measured them against the branch back to back, four 8 s runs each, alternating:

| | base, runs | base, mean | branch, runs | branch, mean |
|---|---|---|---|---|
| live off, task | 1.2, 0.9% | 1.1% | 0.8, 0.7% | 0.8% |
| live on, task | 11.2, 9.4, 10.2, 15.0% | 11.5% | 14.5, 15.3, 12.5, 11.0% | 13.3% |

With live data on, the branch costs about 1.8 points more on average, inside the 2-point budget. The scene redraws at 30 Hz while it plays in both versions. The new per-frame work is a scan of the episode's events for reliefs, spills and dumps, and a few dozen projected dots while material is in the air.

The plan asks for the scene to cost no more at rest after a replay than with replay paused. With live data on, I paused the tab, measured 5 s, then pinned "spotted wide", waited for the replay to hold and measured 5 s again. The base cannot lock on, so it got the same finding opened while paused:

| | paused | finding open, at rest |
|---|---|---|
| base | 8.2%, 11.8% | 9.8%, 12.0% |
| branch, after the replay holds | 9.6%, 10.9% | 9.2%, 11.1% |

Both stay within run-to-run noise of the paused tab. The paused scene still redraws at 30 Hz with live data on, as the base does.

## Capture sheets

Copies are next to this report:

- `docs/plans/reports/05-sim/lockon.png`: pinning "spotted wide". The camera turns as the reticle closes, the playhead flies with the ink growing behind it, and the pass replays at 1x with the ink following the playhead.
- `docs/plans/reports/05-sim/diagrams.png`: the six finding diagrams at 2x, after they have drawn in.
- `docs/plans/reports/05-sim/cameras.png`: the end cameras for rock, spot, wait and spill.
- `docs/plans/reports/05-sim/relief.png`: a frame inside a relief flash on ADT-07, with both alert cylinders.

The full sets are in the session scratchpad under `night/05/`, which may not last: `r4/pinspot/pin-sheet.png`, `r3/pinrock/pin-sheet.png`, `r4/events/events-sheet.png`, `r3/glyph/glyph-sheet.png`, `r2/scrub/scrub-sheet.png` and the boot, idle and interaction sheets in `r3/cap/`.

## Review rounds with pi

**Round 1** found every piece present but said the motions did not land:

- Two of the four lock-on cameras missed their evidence. The late truck was cropped at the frame edge, the spot camera made the truck a hero and hid the excavator, and every lock-on zoomed further in.
- Five motions started at once.
- The ink dimmed S2 and S3 to 38% even on hover, so scanning the list strobed both panels.
- The hatch read as scribble.
- The rock and payload diagrams were mush, and the diagrams repeated their headline numbers.
- Spill dots were invisible.
- The drag scrub lagged the pointer and drew ghosts.
- The reticle label collided with the callouts.

In response, I gave each finding its own aim point and zoom preset and brought the truck findings back to the opening angle. The ink now waits for the playhead. Dimming is pin-only at 65%, the hatch is at half strength, and the drag is a direct seek. The rock diagram is zoomed to the patch, payload got fill ticks, the repeated numbers came out, and diagram text went up. The dots are larger with a white core. The relief flash got brackets and stays static under reduced motion, and the callouts dim during a lock-on. I declined five requests:

- Holding on an apex frame, because the plan fixes the hold on the last frame.
- Delaying the diagram, because the eye is on the clicked row when it draws.
- Dropping three glyphs, because the plan needs a glyph on every finding. The location truncation pi saw comes from the existing 16-character cap.
- Gating the new motion on `updates`, because the README limits that setting to data arrival.
- A different live-off behaviour. I documented the current behaviour, verified that it lands on the reduced-motion frame, and showed that table select already pauses playback during a flight.

pi accepted all five in round 2 and withdrew the last as its own error.

**Round 2** left two major points:

- The ink still swept the whole axis in 700 ms while the replay took 11 s.
- The spot evidence could not be found in the scene, and the reticle stayed unnamed until the hold.

The ink now follows the playhead through the replay. The scene draws the spot wedge from the turret with a backed `+21° THIS PASS` tag, and the reticle brackets the truck bed and names itself as soon as it closes. I also took its smaller points:

- the wait framing;
- the rock labels under other lock-ons;
- the payload band edges and the full-white rated line;
- rock's leader labels in place of its cycle bars;
- spill dots that fall nearly straight down;
- the stepped glyph replay;
- 7.5-unit diagram text.

I declined a flat rock disc, restoring the camera angle on unpin, a thresholded hatch and easing the painters' outer clock. pi accepted all four.

**Round 3** found nothing above minor and approved the branch. I took two of its points: the ink now grows during the playhead's flight as well, and falling spill dots draw white so they show over the orange returns of the dig face. Its remaining points were matters of taste:

- the wait frame's empty lower third;
- the subtle payload band, which has no trucks outside it in this data;
- the stepped glyph replay, which a capture cannot confirm.
