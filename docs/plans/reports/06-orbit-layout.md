# 06 Orbit layout: report

Branch `night/06-orbit-layout`, from `ebfa4ac`, which already holds plans 01 to 05 and 07. The work follows `docs/plans/06-orbit-layout.md`, with changes from two rounds of review by pi (Muse Ember 1.1), summarized at the end.

## What was built

### Toolkit

`Orbit` in `layout.ts` gives a stage of split panes a second layout. An app builds one with `new Orbit(root, key, slots)`. `root` is the outermost `ax-split`, and `slots` maps each panel's index code to `[x, y, w, h, frame?]`, its place as fractions of the stage. In orbit mode:

- The splits switch to `display: contents` and their gutters hide, so each panel floats at its slot as an absolutely placed box.
- Each panel takes the `rail` frame, or `bare` where its slot says so, without fill. A bare panel now shows a short tick at each corner, which the brief describes and which no app used before.
- A drag on a panel head moves the panel, snapped to 1/400 of the stage. The panel takes a 92% fill while it moves, so it reads clean over the panels it passes. When a drop would cover more than a quarter of another panel, the panel morphs back to where it was. Otherwise the place persists under `ax.orbit.<key>.slots`.
- Panel heads take keyboard focus. The arrow keys move the focused panel by 1/100 of the stage, or by 1/500 with Shift, and Home puts it back in its slot. A double click on the empty stage puts every panel back.
- Zoom still works. `Zoom.panels()` accepts orbit panels, and `Zoom.clear()` drops a zoom at once inside the mode switch.
- The heartbeat dash of a panel framed as a rail runs along its rail. A bare panel has no dash.

`set(mode)` switches between `grid` and `orbit` through `morph()`, so the panels fly between their boxes, and the choice persists per app under `ax.orbit.<key>`. While the stage is narrower than `Orbit.MIN` (1150 px) it shows the grid whatever the choice, and it switches back when it widens. The stage fires `orbit` with the layout it shows, and `document` gets `ax-layout` whenever panels move. `Orbit.in(scope)` finds the orbit on a stage.

`main.ts` puts a `GRID | ORBIT` segment in the header, beside the FPS readout. It shows only for apps that build an orbit. When the stage is too narrow, the ORBIT chip loses its fill and keeps an outline.

### Assembly in orbit

`assemble()` from plan 07 reads the orbit positions. In orbit, the panels start one after another from the middle of the stage outwards, 40 ms apart, in place of the row order. Bare panels trace their ticks in with the same `ax-type` wipe as rails. Interp's prompt sequence and RE's CFG ignition start with their panels, as before.

### Persistent leaders

`AxLinks` has a `persist` property, which `main.ts` sets while an orbit shows. A select still plays plan 02's ripple: the leaders trace from the gesture, the brackets close, and the leaders fade. In orbit, faint leaders at 12% then fade in between the views that show the selection. They start from the view whose panel sits nearest the middle of the screen, so they converge on the work and keep the same origin from one selection to the next. They take plan 02's gutter routes and its 40% mask over panels. Opening a finding draws its full leaders in their place. The overlay also redraws on `ax-layout`, so leaders follow a dragged panel with live data off.

### Interp orbit

| Panel | Slot | Frame |
|---|---|---|
| I1 prompt | across the top right, 0.655 x 0.19 | rail |
| I2 lens | top left, 0.32 x 0.64 | rail |
| I3 thumbnails | middle left, 0.18 x 0.33 | rail |
| I5 pattern | middle, 0.25 x 0.43 | bare |
| I4 findings | right, 0.185 x 0.43 | rail |
| I6, I7, I8 grids | three clusters along the bottom, 0.2 x 0.28 each | rail |

- `PatternView`, `HeadThumbs` and `HeadGrid` centre their matrix horizontally when the canvas is wider than it. This applies in the grid too, where I5 used to leave its right half empty.
- `PatternView` answers for the head it shows at the head's name. Linked views now lead to I5 as well, and in orbit the faint leaders of a head selection start there.
- The prompt slot holds the two token rows and the NEXT line of INDUCT and CODE.

### RE orbit

| Panel | Slot | Frame |
|---|---|---|
| B4 listing | left column, 0.3 x 0.64 | rail |
| B5 CFG | middle, 0.36 x 0.64 | bare |
| B7 source | right column, 0.28 x 0.64 | rail |
| B1, B2, B3 lists | bottom rail | rail |
| B6 bookmarks and hex | bottom right | rail |

`CfgView` has an `orbit` property, which the mount sets from the stage's `orbit` event. In orbit the graph's annotations leave the blocks and float beside the graph:

- **CALLS**, on the left: one callout per callee, with the number of calls the binary makes to it.
- **NOTES**, on the right: one callout per finding note, such as the exit codes and tags like `CANARY` or `DISPATCH`. Each stamps in as plan 03's tags do, and the block headers show their instruction count again.
- Each callout stands at the height of the first row it names, pushed below the callout above. A spine of its own runs beside the column and branches into every block that the callout names, ending in a 3 px dot at the block's edge. The leaders draw under the blocks, so a leader crossing another block passes behind it.
- A leader traces out from its block once the block lights during the ignition, and the label appears when it arrives.
- The columns follow the graph as it pans, and rows out of view drop out. When the graph is wider than the view, a column held at the view's edge stands on an opaque backdrop with a hairline edge, so the blocks pass under it.
- A click on a callout selects its instruction, and hovering one lights the block whose row is nearest the pointer.

`ax/README.md` documents `Orbit`, the bare ticks and the RE and Interp orbits. `ax/COMPONENTS.md` documents `persist`, `ax-layout`, the bare ticks and the heartbeat on rails.

### Rules

- The morph, the moves back after a drop and Home, and the leader traces scale with the dialect through `--ax-mdur`. The callout traces use the CFG's `steps()` under the stepped dialect.
- Under reduced motion, `morph()` applies the switch at once. A capture of the switch had the same pixels in its first frame after the click and in its last frame. The assembly does not run, and the leaders appear complete.
- With live data off, the switch still morphs, since it answers a click, and nothing redraws at rest.
- Idle frames of RE in orbit with live data on differ only by the heartbeat dash.
- P4 and P2 keep the rails, ticks, callouts and backdrops legible, and P2's halftones are unchanged.

## Left out

- **A hint for the drag and the reset.** pi asked for microtext such as `DRAG PANELS`. The author's rule is that UI never carries text explaining how the UI works, so the drop revert and Home cover recovery instead.
- **A wider fallback threshold.** The plan fixes about 1150 px. At I2's 0.32 of the stage, the lens has room for token text in its cells only above about 1390 px of stage width. Between 1150 and 1390 px the orbit lens shows its column heads and colours without cell tokens, while the grid keeps them.
- **RE tier B.** The brainstorm's open plane without any chrome and the drift-in from the stage edges were left out. The CFG keeps a bare frame, and the assembly plays its usual trace.
- **Overlapping clusters.** The brainstorm suggested panel corners overlapping by 6 to 10 px. Without fill, overlapping text reads double, so the slots keep gaps.
- **pi's remaining minor points:** a faint leader that crosses I7's head on its way to a cell, since the route comes from plan 02's router; spine runs that grow brighter where several branches retrace them; silent arrow-key steps against a neighbour; empty space below the findings list; and the head name in I5 fading linearly under the stepped dialect.
- **Keyboard access to callouts.** They take clicks and hovers. The same instructions are in the listing and the lists, which take keys.

## Load

`BASE=http://localhost:5306/ node tools/ax_load.mjs interp re`, 1440 x 900, task and script time as a share of the main thread over 5 s. The orbit rows come from a copy of the tool that also sets `ax.orbit.interp` and `ax.orbit.re` to orbit.

Before, at `ebfa4ac`:

| | interp | re |
|---|---|---|
| live off, task | 1.2% | 1.9% |
| live on, task | 2.2% | 3.7% |
| live on, script | 0.3% | 0.9% |

After, at `ead6211`:

| | interp grid | re grid | interp orbit | re orbit |
|---|---|---|---|---|
| live off, task | 1.6% | 2.6% | 1.2% | 1.9% |
| live on, task | 2.3% | 3.7% | 1.9% | 2.9% |
| live on, script | 0.3% | 0.9% | 0.3% | 0.8% |

Single runs drift by about half a point on this machine. To compare like with like, the changed files of `ebfa4ac` were checked out into the worktree and measured against the branch, alternating, two 8 s runs each (`SECS=8`):

| task | base | branch, grid | branch, orbit |
|---|---|---|---|
| interp, live off | 1.4, 1.3% | 1.3, 1.3% | 1.2, 1.2% |
| re, live off | 1.9, 1.8% | 2.2, 1.7% | 1.8, 1.7% |
| interp, live on | 2.4, 2.4% | 2.4, 2.3% | 2.2, 2.3% |
| re, live on | 3.1, 3.3% | 3.3, 3.3% | 3.2, 3.2% |

Both modes cost what the base costs, within noise. RE with live data off measures about 1.8% in the base as well, above the 1% the README expects of a still tab, so that cost predates this branch. The orbit adds no redraw at rest. The persistent leaders are static SVG between hub changes, and the callouts recompute only when the CFG draws.

## Capture sheets

Copies are next to this report, at half scale unless noted. Labels give ms after the gesture.

- `docs/plans/reports/06-orbit-layout/interp-switch.jpg`: Interp from grid to orbit and back. The panels fly to their slots, the bands give way to rails, and the reverse morph outlines the band panels as they travel.
- `docs/plans/reports/06-orbit-layout/interp-orbit.jpg`: Interp in orbit at full scale with L10H4 selected. Faint leaders run from the head name in I5 to the thumbnail in I3 and the cells in I6, I7 and I8.
- `docs/plans/reports/06-orbit-layout/re-orbit.jpg` and `re-run-vm-callouts.jpg`: RE in orbit at full scale on `_main`, and the CFG on `_run_vm` with both columns on their backdrops.
- `docs/plans/reports/06-orbit-layout/interp-entry.jpg`: Perf to Interp in orbit. I3 and I5 start first and the panels follow outwards.
- `docs/plans/reports/06-orbit-layout/drag-keys.jpg`: a drop over I5 that moves back, I6 moved with the arrow keys and its focus outline, then Home.

The full sets, with boot, idle and interaction sheets, reduced motion, live off, P2, P4, the 1100 px fallback and zoom in orbit, are in the session scratchpad under `night/06/r0` to `r3`, which may not last.

## Review rounds with pi

**Round 1** found that the orbit read as unboxed clusters but not as clusters around the work. Its ranked points:

1. The prompt slot clipped the NEXT line of INDUCT and CODE, which was a data loss.
2. Square grids sat top left in wider slots, so I5's corner ticks framed empty space.
3. The slots tiled a lattice, I5 was off centre, no leader ended on I5, and the bottom right of the stage was empty.
4. I3's thumbnails had shrunk, and the lens lost its cell tokens below about 1200 px of stage.
5. Dropped panels overlapped as unreadable double text and persisted that way. The reset could not be found, and panels could not be moved by keyboard.
6. In RE, CALLS repeated `_puts 5x` five times, the NOTES leaders were too faint, and callouts for rows out of view still took places in the columns.
7. The origin of the persistent leaders was arbitrary.

In response:

- The prompt slot grew to 0.19, and the slots were retuned, with I3 wider, I4 shorter and I8 under I4.
- The three Interp grid views centre horizontally, and I5 answers for its head.
- The persistent leaders converge on the point nearest the middle of the screen.
- A moving panel takes a fill, an overlapping drop moves back, and heads take focus for arrow keys and Home.
- In RE, there is one callout per callee or note with a spine of its own, leaders are stronger with end dots, rows out of view drop out, and a column over a wide graph stands on a backdrop.

I declined the hint text, under the author's rule. I also declined raising `Orbit.MIN` to 1250, since the plan fixes about 1150, and changing plan 07's lead-in or the snap on a window resize.

**Round 2** found nothing above minor and accepted all four declines. It noted that the origin of the faint fan could switch between I3 and I5 from one head to the next. Leaders now start from the view whose panel sits nearest the middle, which keeps I5 as the origin in Interp and the CFG in RE. Hovering a callout with several rows now lights the nearest block. Its other points are listed under Left out.
