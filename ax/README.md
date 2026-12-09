# AX // analyst toolkit

AX is a dark FUI toolkit for data analysis applications. Its text runs at 8 to 11px and its screens are dense with tables, plots and numbers. It is built from plain custom elements and has no framework dependency.

The design brief is `library/briefs/ax-analyst.md`, and the reference analysis behind it is `library/themes/dark.md`.

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/
```

The page has five apps followed by nine demo tabs. The keys 1 to 9 jump to the first nine tabs, the backtick key opens the dev panel, and `/` focuses the filter on the current tab.

## Apps

The five apps are built on AX. Each one reads real data that the scripts in `../datagen` produced, so the screens can be judged for usability rather than looks alone.

- **Train** replays a data-parallel training run step by step:
  - loss with a fitted forecast band, gradient norm and learning rate on one axis
  - per-rank step timing with the phase split
  - update ratio per parameter group, attention entropy per head, and eval samples

  Dwelling on the loss plot opens a loupe with every rank's raw loss at full step resolution.
- **Perf** shows the profiler traces of four steps from all four ranks:
  - a nested slice timeline with flow and collective arrows, an overview strip, an op table by self time and a slice inspector
  - a roofline from measured CPU times and FLOPs derived from input shapes

  The wheel scrolls, Ctrl or Cmd with the wheel zooms, Shift with the wheel pans, and W, A, S, D move as in Perfetto.
- **Interp** runs on GPT-2 small: per-token surprisal, the logit lens with the answer's rank by layer, attention patterns for all 144 heads, direct logit attribution, a mean-ablation sweep, and induction and previous-token scores.
- **Binary** disassembles an arm64 Mach-O: a linear listing with branch arrows, the control-flow graph, a hex view, and the source from the debug info. All four are linked by address and source line.
- **Sim** replays MuJoCo pick-and-place episodes: the 3D scene with contact forces and the reach envelope, joint tracking and torque, a phase and contact timeline, and the episode table.

## Demo tabs

The demo tabs show the toolkit's elements with generated data. Their markup is in `src/demo/sections.html`, and `src/demo/demo.ts` fills in tables, legends and linked views when a tab opens.

1. Overview: a composed analyst screen
2. Frame: panel variants, rules, tabs, tags, pips, a table and a log
3. Type: the type levels, readouts, a dense table and a log
4. Table: a filterable registry with a selection detail
5. Plot: a series comparison, a latency distribution, a feature scatter and an overview track
6. Field: a site field map, a heatmap, an event strip and a log
7. Spatial: a terrain survey with a scan profile and elevation bars, an orbital globe and an assembly schematic
8. Model: a transformer diagram with its config and attention pattern
9. Control: buttons, toggles, sliders and a composed query builder

Links to the old gallery sections, such as `#overview`, open the matching demo tab.

The apps share a linked data layer in `src/apps/hub.ts`. Views name records by id, such as `rank:3`, `slice:1:0:812` or `head:9:6`. Hovering or selecting a record lights it in every view that shows it.

Each app also runs rules over its data (`src/apps/issues.ts`). A rule is a generator that returns findings. Each finding has a severity, a title, a headline number, a location, a few key-value facts, and the records it cites as evidence. Findings can also attach short notes to particular records, such as `LATE +48 ms` on a trace slice or `FNV PRIME` on an instruction.

The views draw these results where the data is:
  - Train shades flagged step ranges on the loss plot and outlines them in the rank heatmap.
  - Perf underlines cited slices and tags them in the trace, and flags rows in the op table.
  - Interp marks cited heads in the attention, attribution, ablation and induction grids.
  - Binary puts notes in the listing and the CFG, and tags functions in the function list.
  - Sim flags episodes in the table and tags boxes in the scene.

Each app also lists its findings in a tab of one of its panels: Alerts in Train, Insights in Perf, Findings in Interp, Bookmarks in Binary and Issues in Sim. Hovering a row lights its evidence and draws leader lines to it. Clicking a row pins it, selects the evidence and expands the row to its facts, and the arrow keys then move the pin. Train reruns its rules every 250 steps of the replay, so its findings change as the run progresses.

Panels with `foldable` collapse to their header, and `ax-split` panes resize by dragging the gutters. A double-click on a gutter restores the default sizes. An `ax-lineage` strip in a panel header shows how the panel's data was produced.

## Components

- **Frame:**
  - `ax-panel`: a band, rail or bare frame. It takes an index code, a two-tone title, meta text and `slot="head"` controls.
  - `ax-rule`, `ax-tabs`
- **Type:** `ax-stat` (hero value), `ax-kv`, `ax-tag`, `ax-pip`, `ax-code`, `ax-clock`
- **Meters:** `ax-seg` (segmented bar), `ax-bullet`, `ax-matrix`
- **Table:** `ax-table`. Set `columns` and `rows` from script. Column types are `id`, `text`, `num`, `delta`, `seg`, `spark` and `status`. Users sort by clicking a header and select by clicking a row. With `live`, changed cells flash once.
- **Plots** (canvas): `ax-line`, `ax-track` (overview brush for a line), `ax-bars`, `ax-heat`, `ax-scatter` (drag brush), `ax-strip` (track rows with a playhead), `ax-field` (dot-matrix site map)
- **Controls:** `ax-button`, `ax-toggle`, `ax-segment`, `ax-slider`, `ax-range`, `ax-search`
- **Log:** `ax-log`
- **Dense:**
  - `ax-tiles`: boxed number tiles
  - `ax-ring`: a small ring gauge
  - `ax-dump`: a block of grouped numerals
  - `ax-timeline`: multi-track timeline with track headers, event blocks, waveform and mark lanes, a draggable range and a playhead
- **3D** (Canvas 2D projection; drag to orbit, wheel to zoom):
  - `ax-terrain`: heightfield point cloud with a scan plane. It fires `scan` with the profile under the plane.
  - `ax-globe`: wireframe globe with sites, great-circle routes and an orbit
  - `ax-schematic`: exploded assembly with part callouts
  - `ax-network`: decoder-only transformer, `arch="gpt2"` or `arch="llama3"`. Clicking a layer fires `layer`.

## Settings

`store` keeps the settings, saves them to `localStorage` and writes them to `:root` as CSS custom properties. The settings are:

- palette (p1 to p5)
- text scale
- row density
- glow
- panel glass
- rule strength
- background grid
- zebra rows
- live data
- data speed
- frame rate

Plots read the same values through `theme()`.

## Rendering

The plots stay idle until something changes. A plot redraws only when one of these happens:

- a sample arrives
- the pointer moves over it
- it resizes
- a setting changes

Demo feeds push samples at a few hertz through `every()`, which runs on a shared 10 Hz data clock (`onData()`). Every feed on a page then updates on the same tick, so the browser composites one frame per tick. Separate timers would each force their own frame, which on a 120 Hz display adds up to a composite on nearly every vsync.

The background (haze plus masked grid) sits on its own compositor layer. Otherwise each live update repaints the masked grid under it; that repaint cost as much as everything else on the Overview combined.

3D views turn slowly and redraw at up to 30 Hz, but only while live data is on. Nothing loops in CSS, so a screen of static charts uses no GPU time between updates. With live data on, the Overview stayed under 10% GPU utilization in Chrome on a 120 Hz display, and the Spatial page, with three turning 3D views, measured about 7%.

Text never glows. Plotted lines and status pips can glow, controlled by the glow setting.

Numbers are set in JetBrains Mono. Chakra Petch's digits stay proportional even with `font-variant-numeric: tabular-nums`, so live values in that face would shift sideways on every tick.

## Motion

The Motion section of the dev panel has these settings, with the default first:

- **Dialect** (snap, stepped, glide) sets `--ax-mdur` and `--ax-mease`, the duration multiplier and easing that every motion rule in `ax.css` uses.
- **Updates** (tail, roll, off). `setNum()` writes a readout and wraps each digit that changed in `span.ax-d`.
  - With tail, the digit gets a tint and an underline that fade over four data ticks.
  - With roll, the digit drops into place.
  - Either way, changed matrix cells get a fading outline, and segment bars light their new cells one after another, white first.
- **Live heads** marks the newest sample of each live `ax-line` with a pen point.
- **View change** (collapse, cut). With collapse, the old view folds to a bright line before the new one appears.
- **Layout change** (morph, frame, cut) sets how panels move when a panel zooms, docks or folds, or when the dev drawer opens. See below.
- **Alert** (still, blink, pulse) moves everything in the alert state.
  - With blink, alert elements dip for a short beat every 1.3 s.
  - With pulse, their opacity rises and falls on a sine between full and 40% over 1.6 s.

### Layout changes

`morph(scope, change)` runs `change`, a DOM update that moves or resizes panels, inside a view transition. Before the update, it gives each top-level panel under `scope` a view transition name, so the browser snapshots each panel on its own and moves its group from the old box to the new one.

- The snapshots keep their natural size, pinned to the top left and clipped by the moving group, so text never stretches.
- Panels that change box get a hairline outline while they move.
- In frame mode, the contents of moved panels stay hidden while the outline travels. They wipe in from the top once it settles.
- Rendering pauses while the browser waits for the new state, so `morph()` resizes and redraws every canvas synchronously before the capture.

`Zoom` adds a zoom control to each titled top-level panel on a stage. Zooming a panel fills the stage with it and docks the other titled panels as header strips along the bottom. A click on a strip zooms that panel instead. The control, a double click on the head, or Escape restores the layout. The Workbench stage and the fixed-height gallery sections use it.

`unfold(node)` types the children of `node` in row by row. Opened findings and dev panel sections use it.

### Other motion

When a finding is open in the Workbench, its evidence leaders trace out from the finding, and corner brackets close on each target with a small overshoot. Both then hold still.

The Sim section adds **Motion trails**, which draws the bucket tip's path over the last 4 s and fading echoes of the swing heading on the ring.

Decay tails count down on the data clock. `tail()` sets `data-age` on a node, each data tick lowers it by one, and CSS maps each age to a dimmer step. Every step therefore happens on a frame that the data clock produces anyway. Roll, segment, link and view-change animations are short CSS animations that start only when something changes. Alert motion runs from the ticker, at 20 Hz for blink and 30 Hz for pulse, and only while an alert setting other than still is on.
