# 02 Linked motion: report

Branch `night/02-linked-motion`, from `84c7ef8`, which already holds plans 01 and 03. The work follows `docs/plans/02-linked-motion.md`, with changes from three rounds of review by pi (Muse Ember 1.1), summarized at the end.

## What was built

### Ripples in the hub

`hub.ts` now times each gesture as a ripple. When a select, an opened finding or a hover changes the hub, it stamps the time and the point of the gesture, asks every anchor where the records are, and times a lock for each point:

- Points in the panel the gesture came from lock at once.
- On a select, the other points lock in order of distance from the click, 70 ms apart. A hover uses 45 ms.
- On an opened finding, the evidence locks in list order, 120 ms apart, capped so a long list finishes in about 1.4 s. This is the evidence tour.

Each step scales with the dialect. `hub.lock` holds the ripple of the last select or opened finding, and `hub.hovered` the ripple of the hovered record. A change that code makes gets no ripple and lands at once. The hub tells the two apart by the last pointer press, pointer move or key press, which must be under 600 ms old and newer than the last `endViews()`, so the click on a tab does not ripple the views it mounts. Reduced motion also lands at once. The updates setting does not affect ripples, since they answer a gesture.

Anchors may now return the radius `r` of the mark at their point, or the width `w` and height `h` of a table row centred on it.

### Overlay

`AxLinks` in `links.ts` draws from the ripples:

- A leader traces for 220 ms so that it reaches its target as the target's lock lands, with a short white pulse at its head.
- Four corner brackets close on the target with an overshoot. They clear the mark by 3px and keep inside their panel and the viewport. On a row they sit in the row's corners and close from just outside it.
- Between panels, a leader leaves the source panel by the edge facing the target, runs along the gutter, and turns into the target. A target below or above takes the gutter under or over the source first, since the layouts split into rows of panels. The stretches over panels draw at 40% through an SVG mask, so lines over plots and small text stay quiet.
- A select keeps its brackets on the selected records, and its leaders fade once they have landed. A hover gets dashed leaders, and an opened finding keeps its leaders.
- Lines and brackets that go away fade out over 150 ms.
- While a select or finding ripple runs, panels that hold none of its records dim to 55% and come back once the last lock has landed.
- The overlay compares what it would draw with what it drew last and leaves the DOM alone when nothing moved. With a selection held and live data off, it made no DOM mutations over 3 s.

On Interp, clicking a head in I3 closes brackets in I6, I7 and I8 one after another, while I1, I2, I4 and I5 dim and come back. This works through Interp's existing anchors, and `interp.ts` is unchanged. On Perf, opening a finding draws its leaders one op row after another, and the finding's facts type in as the first lock lands instead of at the click.

### Canvas marks

`AxCanvas` gained `since(at, ms)`. A canvas passes it `hub.reached(this)`, the time the newest ripple's first lock lands inside the canvas, and gets a one-shot progress from 0 to 1. The canvas keeps drawing on the shared ticker until the mark ends. In `plots.ts`:

- `AxHeat` and `AxStrip` take `lit` rows, drawn as a faint wash with a 2px edge bar and a full-strength label. When a ripple reaches them, an outline grows 6px out from the lit rows over 260 ms and fades. `rowPoint()` and `trackPoint()` give anchors.
- `AxLine` takes a `ghost`, a dashed trace across the window with a label. When a ripple reaches the plot, the trace draws on from the left behind a white pen point. `toClient()` gives anchors.

### Hover chain

Chips in `plots.ts`, tooltips in `tip.ts` and cards in `card.ts` appear as a chain:

1. The mark or control under the pointer lights at once, as before.
2. After 80 ms, a short leader extends from it toward the readout.
3. The readout appears at about 100 ms, and its digits decode at 150 ms, once it is opaque.

Leaving reverses the chain within 150 ms. While a chip or card shows, moving to another mark writes the new values plainly, so a sweep does not flash scrambled digits.

### Data tab

`demo.ts` links the registry to the other views in its own function, `linkRegistry()`. P5's rows and P6's tracks are now the six regions. Hovering or clicking a row sets the hub's hover or selection, and anchors in four views answer for it:

- the row itself, as a row-sized lock;
- its region's row in P5;
- its region's track in P6;
- its trend as a ghost trace in P1, locked just inside the plot's right edge.

Hovering a row lights its heat row, track and trend, and moving off clears them within 150 ms. A click does the same with solid leaders, dims P2, P3 and P4, and keeps the lock. `AxTable` gained `rowAt()` and `rowEl()` for this wiring.

`ax/README.md` and `ax/COMPONENTS.md` describe the ripple, `since()`, the anchor sizes, the new plot and table members, and the hover chain.

## Left out

- **Gradual emphasis inside app canvases.** Interp's grids draw their white outline on a lit cell at once, before the bracket closes. Changing that needs `interp.ts`, which the plan rules out. `since()` is there for the apps to adopt.
- **Expanding outlines in Train, Perf, RE and Sim canvases.** These canvases live in the app files. The overlay's brackets give every app the sequenced lock without them.
- **Leaders routed through gaps inside a panel.** A leader leaving a cell in the I3 matrix crosses the matrix on its way to the gutter. Routing it along the matrix's own gaps would need knowledge of each view's layout that anchors do not carry. The 40% mask keeps that stretch quiet.
- **Dimming on hover.** Only selects and opened findings dim panels. Sweeping the pointer over a table would otherwise flicker the whole screen.
- **A rest delay before a hover ripple.** A hover ripples at once. A newer ripple replaces the older one in `hub.reached()`, so a sweep does not leave outlines behind.
- **Card placement.** `showCard()` still places a card 14px from the pointer and flips it at the viewport edge, which can cover nearby marks.
- **The dim strength.** The plan asks for about 70%. That was hard to see on the dark palettes, so panels dim to 55%.

A one-line change in `apps/perf.ts` gives its op-row anchors a row size, so their locks clear the op names.

## Load

`BASE=http://localhost:5302/ node tools/ax_load.mjs interp perf demo2 train re sim`, 1440 x 900, task and script time as a share of the main thread over 5 s.

Before, at `84c7ef8`:

| | interp | perf | demo2 | train | re | sim |
|---|---|---|---|---|---|---|
| live off, task | 1.7% | 1.1% | 1.6% | 1.7% | 1.4% | 0.6% |
| live on, task | 0.6% | 0.8% | 7.0% | 13.1% | 1.0% | 13.2% |
| live on, script | 0.1% | 0.2% | 1.3% | 10.1% | 0.2% | 10.0% |

After, at `6bac5b5`:

| | interp | perf | demo2 | train | re | sim |
|---|---|---|---|---|---|---|
| live off, task | 0.7% | 0.7% | 2.1% | 1.6% | 1.8% | 1.1% |
| live on, task | 1.2% | 1.2% | 11.8% | 15.6% | 1.3% | 9.4% |
| live on, script | 0.2% | 0.2% | 2.5% | 11.9% | 0.5% | 7.1% |

Single runs of demo2 with live data vary by several points on this machine, which ran other agents' servers and browsers at the same time. Three 8 s runs (`SECS=8`) gave 11.1%, 12.2% and 10.4% at `84c7ef8` and 11.9%, 6.3% and 11.5% at `6bac5b5`, so the data tab costs the same within noise. With nothing lit, the overlay does no work. With a selection held, it reads anchor positions on each data tick and writes nothing unless one moved.

## Checks

- `npm run build` passes, with its type check.
- Reduced motion (`prefers-reduced-motion: reduce` through `Emulation.setEmulatedMedia`): a click on Interp shows the final brackets at once, with no leader trace and no dimming. A hover on the data tab shows the full ghost trace and lit rows at once.
- Live data off: ripples, brackets and the hover chain still run, since they answer gestures. Nothing redraws afterwards.
- P1, P4 and P2 were captured on the data tab. Dimming and leaders read on P4, and the P2 halftones are unchanged.
- Train and RE were clicked through: selections ripple and dim panels, and the pages report no errors.

## Capture sheets

Copies are next to this report. The labels give milliseconds after the gesture, and screencast frames lag it by about 60 to 100 ms.

- `docs/plans/reports/02-linked-motion/interp-select.png`: a click on L3H5 in I3. Brackets close in I6, I7 and I8 one after another, and I1, I2, I4 and I5 dim and come back.
- `docs/plans/reports/02-linked-motion/perf-tour.png`: opening "Five ops hold most self time". Leaders run from the finding to each op row in turn, and the facts type in as the first lock lands.
- `docs/plans/reports/02-linked-motion/demo2-hover.png`: a hover on a registry row. The heat row and track light, their outlines grow once, and the trend draws on in P1.
- `docs/plans/reports/02-linked-motion/chip.png`: the hover chain on a P3 bar at 2x.

The full sets, with boot, idle and interaction sheets, are in the session scratchpad under `night/02/`, which may not last.

## Review rounds with pi

**Round 1** found the timing model right and the look wrong. It asked for:

- brackets larger than the views' own highlights, since the lock was the quietest event on screen;
- leaders that run through gutters instead of across text and plots;
- dimming that can be seen, or none at all;
- a hover chain without a slow fade, a missing leader and scrambled values on every sweep;
- one bracket language, brackets kept inside their panels, and quieter settled screens.

In response, the brackets grew and gained a stronger overshoot and clamping. Leaders now take gutter routes and draw at 40% over panels. Panels dim to 55%, readouts appear faster and decode only on first appearance, and lit rows became a wash with an edge bar. pi's luminance check had read the dimming as absent. I measured the computed opacity at 0.7 during the ripple and said so, and pi later found its own measurement at fault. I also explained three other readings:

- The "stale" second outline was the data tab's initial selection. The tab no longer starts with one.
- The ghost trace draws on once per gesture, not once per redraw.
- The card's clipped title came from my crop.

I declined white brackets, since a finding's brackets carry its severity colour, and moving cards, which `showCard()` places outside this plan.

**Round 2** judged what remained minor. It flagged:

- the gutter run reading close to panel borders;
- outlines that seemed to trail a hover sweep;
- an empty facts box on Perf;
- brackets over op names;
- outline rectangles that lingered.

The lingering rectangle was a bug: the outline drew at zero size before the ripple arrived. It now draws only after arrival and lasts 260 ms. The tint pi read as a trailing outline was the strip's own selected track. Row-sized anchors now put Perf's and the data tab's locks in the row corners, and the facts stay hidden until they type in. I declined the gutter change, since the run is centred in an 11px gap, and routing inside the matrix, which needs per-view layout knowledge.

**Round 3** found nothing left above minor, nothing broken and no fixed decision broken. It accepted the declines, and it confirmed that the row locks, the outline fix and a fast hover sweep look right. It noted that the trend's bracket in P1 overlapped the end-value tags. The last commit moves that lock just inside the plot.
