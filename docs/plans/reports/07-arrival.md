# Report: 07 Arrival

Branch `night/07-arrival`, from `4e5c746`, which already holds plans 01 to 04. The work follows `docs/plans/07-arrival.md`, with changes from three rounds of review by pi (Muse Ember 1.1), summarized at the end. All three parts are built, and each has its own toggle in the Motion section of the dev panel: Tab entry (`arrive`), Heartbeat (`beat`) and Tab transition (`swap`). All three are on by default.

## What was built

### A: tab-entry assembly

`assemble(stage)` in `layout.ts` runs after every app mount in `apps/main.ts`, including the first page load. It groups the top-level panels into rows by their top edge and starts the rows 60 ms apart, and the panels within a row 20 ms apart, left to right. Each panel then plays this sequence, in ms at the snap dialect:

| Time | What happens |
|---|---|
| 0 to 180 | The frame's top edge traces from the code corner, 2px and white, then the sides follow and the trace fades. The header band wipes open from the same corner, lit 24% toward the text ink, and settles to its ink. Then the code chip blinks. |
| 60 to 240 | The title decodes through `decode()`. Unresolved characters show as `=-/\` at 45% ink, so a title never reads as another word on the way. |
| 80 to 460 | Canvases reveal, the first six table rows slide in 16 ms apart, and other contents fade in. |

On Demo 2, the screen is at rest about 700 ms after the tab select. About 230 ms of that is the app's own mount, which was there before this branch.

Canvases reveal through two new members on `AxCanvas` in `core.ts`:

- `assemble()` sets `arriveAt` on each canvas.
- The canvas reads its progress from `arrival()`, which runs on `since()` and the shared ticker.

What a canvas does with that progress depends on its kind:

- By default a canvas wipes on from the left, with short ticks at the top and bottom of the edge that fade as it goes.
- `ax-line` draws on from the left, axes, grid, threshold and tick labels included, behind a pen head on its first series.
- `ax-bars` raises its bins from the left, and its axes stop just past the newest rising bin.
- `ax-heat` lands its columns one after another at their final values, with a hairline on the landing edge.
- The 3D views (`AxView3D`, which includes the Sim scene) fade up, since a wipe sliced their solids.

Apps with entry sequences of their own play them as their part:

- **Interp.** `LensGrid` and `PatternView` set `arrive = "own"`. On the stage's `assemble` event, `interp.ts` starts the prompt re-acquisition sequence at the time I1's contents start, and the lens and pattern stay blank until then.
- **RE.** `CfgView` sets `arrive = "own"` and starts its ignition wave when the graph's panel reveals its contents.

A pointer press, key or wheel ends the assembly on its final state through `endAssembly()`. That settles the decodes, calls `arrived()` on every canvas and ends RE's ignition. The assembly does not run under reduced motion or with live data off.

`decode()` in `motion.ts` gained an options argument with three fields: `delay`, `arrive`, which decodes new text even with updates off, and `noise`. `settle()` is now exported. `AxPanel` keeps its title in `span.ax-panel__name` and `b`, and exposes them as `titleParts`.

### B: heartbeat

`heartbeat()` in `motion.ts` gives each titled top-level band panel a 24x2 px dash at 70% ink along the foot of its header band. `AxPanel` registers each panel while it is connected.

- The dash leaves the code chip once every 8 s, each panel at a random phase, and steps 32 px on each tick of the 10 Hz data clock. It goes out of sight before it would pass the panel's right edge.
- The chip inverts for the first two ticks.
- The dash is red on each tick that the panel holds content in the alert state, such as Perf's P3 insights.
- It runs only with live data on and without reduced motion. Each moving dash costs one transform write per tick, through a shared `ResizeObserver` and the existing data clock, with no new animation loop.

### C: tab transitions

`swap(stage, parts, change)` in `layout.ts` runs the app switch as a view transition. The stage and the status line get their own transition names. The header and tab bar stay live, so the tab indicator glides across meanwhile.

- When the new app assembles, its stage stands at full strength from the first frame, and the old one fades out in 60 ms, before the first frames trace.
- With tab entry off, or with live data off, the two stages crossfade over 300 ms.
- While the new app loads, `open()` keeps the old one on screen. Only a load longer than 150 ms clears the stage to LOADING.

### Rules

- Durations scale with `--ax-mdur` in CSS and `DIALECTS[dialect].dur` in script. `revealEase()` in `core.ts` gives canvas reveals a gentler curve than the snap easing, which finished most of a wipe in its first third. The stepped dialect quantizes reveals into six steps and DOM fades into three.
- Reduced motion skips all three parts, and a tab switch cuts.
- Live data off skips the assembly and the heartbeat. The 300 ms crossfade still runs, since it answers a click.
- P1, P4 and P2 were captured. On P4 the lit band and the trace draw in the dark text ink. On P2 the halftones are unchanged at rest.

`ax/README.md` has a new Arrival section and notes on `decode()` options and reduced motion. `ax/COMPONENTS.md` describes the panel's heartbeat and `titleParts`.

## Left out

- **A persistent corner tick after the frame trace.** pi asked for one in round 1. It would change the resting panel design, which this plan does not cover.
- **Labels ahead of their marks in bars, heat and strip plots.** Their axis and row labels sit left of the plot area and stand from the start, while the marks reveal. pi rated this minor in round 3.
- **The ignition grammar of RE's CFG.** Blocks appear as empty frames before their rows unfold. That belongs to plan 03, and this plan only moves its start.
- **The mount time before the new tab paints**, about 230 ms on Demo 2. It is the apps' own mount cost.
- **A shorter assembly under the glide dialect.** It runs to about 1.1 s from the click, since durations scale with the dialect as the plan's rules require.

The plan says the assembly should not run on later data. It runs on every tab switch, and on nothing else.

## Load

`BASE=http://localhost:5307/ node tools/ax_load.mjs train perf interp re demo2`, at 1440 x 900, task and script time as a share of the main thread over 5 s.

Before, at `4e5c746`:

| | train | perf | interp | re | demo2 |
|---|---|---|---|---|---|
| live off, task | 0.7% | 0.6% | 0.6% | 0.8% | 2.0% |
| live on, task | 17.6% | 0.6% | 1.6% | 0.8% | 6.2% |
| live on, script | 13.6% | 0.1% | 0.3% | 0.3% | 1.4% |

After, at `b10dc6b`:

| | train | perf | interp | re | demo2 |
|---|---|---|---|---|---|
| live off, task | 0.6% | 0.6% | 0.6% | 0.7% | 0.6% |
| live on, task | 12.4% | 1.8% | 1.1% | 1.3% | 8.0% |
| live on, script | 9.4% | 0.2% | 0.2% | 0.4% | 1.8% |

With live data off, every tab stays under 1%, since neither the assembly nor the heartbeat runs and nothing redraws at rest.

With live data on, the heartbeat is the only standing cost. The quiet tabs (perf, interp, re) gained 0.5 to 1.2 points, and their style recalculations went from 0 to between 30 and 60 over 5 s. To isolate it, a copy of the tool that also sets the heartbeat setting measured three pairs of 8 s runs, alternating the heartbeat off and on:

| live on, task | heartbeat off | heartbeat on |
|---|---|---|
| perf | 1.4%, 1.4%, 1.3% (mean 1.4%) | 3.4%, 3.2%, 2.8% (mean 3.1%) |
| demo2 | 12.1%, 15.3%, 13.1% (mean 13.5%) | 11.6%, 12.9%, 13.3% (mean 12.6%) |

On a tab that is otherwise still, such as Perf, the dash makes the browser produce a frame on each data tick, and that frame's style and composite work is the cost the plan warned about. It comes to about 1.8 points, inside the 2-point budget. On Demo 2 the data already produces those frames, and the difference is inside the run-to-run noise of this machine, which also ran another agent's browser and server.

## Capture sheets

Copies are next to this report. Labels give ms after the tab select. Each app first spends about 150 to 250 ms mounting, during which the old tab stays on screen.

- `docs/plans/reports/07-arrival/demo2-entry.jpg`: Train to Demo 2. The rows assemble from the top, the P1 line draws on behind its pen head, the bars rise, the heat columns land, and the screen is at rest by about 700 ms.
- `docs/plans/reports/07-arrival/demo2-417ms.jpg`: a full-resolution frame from the same switch. Row 1 is done, row 2 is mid-reveal and row 3's bands are wiping open, with dim decode glyphs in their titles.
- `docs/plans/reports/07-arrival/re-entry.jpg`: Interp to Binary, with the CFG ignition starting when its panel reveals.
- `docs/plans/reports/07-arrival/heartbeat.jpg`: the heads of Perf's P2, P3 and P4 over 8 s at 100 ms steps. The chips invert as the dashes leave them, and P3, which holds alert content, crosses red. The frames stuck at 571 ms come from a stall in the screencast, not from the page.

The full sets, including Interp, Train, Perf and Sim switches, the cut at 330 ms, reduced motion, live off, P4, P2, stepped and glide, are in the session scratchpad under `night/07/r1`, `r2` and `r3`, which may not last.

## Review rounds with pi

**Round 1** found the interrupt and the P1 pen trace right, and most of the rest wrong. Its ranked points:

1. The middle of the assembly was a screen of hollow panels. `ax-line` stood its full axes and a red threshold over an empty plot.
2. The tab transition faded to black and then assembled, which charged twice for one beat.
3. The title decode wrote fake words, such as `CHUCAKO RESOOMFE`.
4. The frame trace and band wipe could not be seen, and per-series pen heads read as stray pixels.
5. The heartbeat dash sat in the gutter and could not be found. The chip inversion was never caught, and the red check was cached per crossing.
6. Panels ran as one chord instead of a sequence, and Interp and RE ran on clocks of their own.
7. Rows slid too far, heat columns passed through false values, and the generic wipe's hairline looked like a glitch.

pi asked to cut the tab transition, the title decode and the heartbeat. I changed these things:

- the timeline now runs row by row and starts bodies at 80 ms;
- `ax-line` clears its furniture behind the edge and keeps one pen head;
- the frame trace is 2px and the band wipe is lit;
- titles decode through glyphs only;
- six rows slide 6 px;
- heat lands at final values;
- the wipe edge shows ticks only;
- Interp's sequence waits for its panel;
- the swap overlaps the assembly without a sink;
- the dash moved under the band, from the chip.

I declined to cut B, C, the decode and the row slide, since the plan names them and the author wants to judge each on screen behind its toggle. I also declined the persistent corner tick, the CFG's empty frames and the mount delay, for the reasons under Left out.

**Round 2** accepted the declines and found one point above minor: for 120 ms on each switch, the old tab showed through the new frames as a second document. Its minor points were these:

- the dash overhung the panel edge;
- the lit band read as a skeleton bar;
- full-ink decode glyphs looked redacted;
- the wipe sliced the Sim scene in half;
- glide ran long.

I cut the old stage's fade to 60 ms, clamped the dash inside the panel at 70% ink, dropped the lit band to 24%, dimmed the noise glyphs to 45%, and made 3D views fade up. I left glide to the dialect rule and captured a red crossing on Perf's P3.

**Round 3** found nothing above minor and verified each fix. Of its optional points, I shortened the lit band's hold. I left the others as they are:

- labels ahead of their marks in bars and heat;
- the rows after the sixth arriving as a group;
- the dash passing under title words, which pi would also leave;
- the first 100 ms of the Sim fade.
