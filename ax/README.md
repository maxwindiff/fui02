Any element with a `tip` attribute gets a tooltip after 320ms of hover. `tip.ts` tries the side from the nearest `tip-at` first, then the other sides, and takes the first with room. The tooltip carries a title from `tip-title` or the element's label, the tip text, and an optional `tip-code` line. Canvas views show hover cards in the same style through `showCard()` in `src/ax/card.ts`: a band header with a tone chip, key/value rows on dotted leaders and, where relevant, a share bar or a segment meter. The card is a DOM overlay positioned at the pointer, so a short canvas can show a card taller than itself.

Tooltips, cards and the plots' readout chips appear as a chain:

1. The mark or control under the pointer lights at once.
2. After 80 ms, a short leader extends from it toward the readout.
3. The readout fades in at about 140 ms, and its digits decode.

Leaving reverses the chain within 150 ms. While a card or chip shows, moving to another mark only moves it and decodes the new values in place.

# AX // analyst toolkit

AX is a dark FUI toolkit for data analysis applications. Its text runs at 8 to 11px, and its screens are dense with tables, plots and numbers. It is built from plain custom elements and has no framework dependency.

The design brief is `library/briefs/ax-analyst.md`, and the reference analysis behind it is `library/themes/dark.md`. Motion references and their mapping to AX are in `library/motion/references.md`.

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/
```

The keys 1 to 9 switch tabs, the backtick key opens the dev panel, and `/` focuses the filter on the current tab. The demo tabs show each element once, and their markup is in `src/demo/sections.html`.

## Using AX in another app

The toolkit lives in `src/ax`, and the apps in `src/apps` import it the way another app would. `npm run build:lib` builds it into `lib/` as ES modules with type declarations, one module per source file, plus `lib/ax.css`:

```ts
import "ax-analyst/ax.css";
import "ax-analyst/fonts"; // optional: bundles Barlow Semi Condensed, JetBrains Mono and the other faces
import { define, type AxLine } from "ax-analyst";

define("ax-screen", "ax-panel", "ax-line", "ax-track");
const line = document.querySelector("ax-line")!;
line.data = { series: [[0.2, 0.4, 0.3, 0.6]], labels: ["P95"] };
```

`defineAll()` registers every element, and `define()` registers only the named ones. Both install the tooltip layer. A page without the fonts module falls back to the system faces, or it can load the `@fontsource` packages, which the library lists as optional peer dependencies. A module such as `ax-analyst/scale` can be imported on its own.

### Settings per screen

The page-wide `store` styles the whole document and saves its settings to `localStorage`. To show two palettes on one page, give a screen its own store:

```ts
import { Store } from "ax-analyst";

screen.store = new Store({ key: null, initial: { palette: "p2" } });
```

With `key: null` the store keeps its settings in memory only. The screen then carries its own `ax-*` classes and custom properties, and the canvases, alert motion and changed-value effects inside it read from that store. `storeOf(node)` finds the store for any element, and `theme(node)` the resolved theme. `mountDevPanel(host, { store })` binds a dev panel to it.

### Versioning

The package is private at version 0.1.0, and its API can still change between commits. A release would follow semver: element names, attributes, properties and events under minor versions, and removals or renames under major ones. Class names inside elements, such as `.ax-seg__cell`, are styling details and fall outside that promise.

## Building a view

An app view is an element or a panel of elements fed from script. Components take their data through properties and redraw on the next frame, so a view keeps its data in plain arrays and assigns them when they change:

1. Put the markup in a panel, without `sample`, so every view starts empty.
2. Assign `data`, `rows` or `entries` once the data arrives, and call `push()` for streaming samples.
3. Listen for `select`, `brush`, `layer` or `data` to drive the other views.

[COMPONENTS.md](COMPONENTS.md) lists each element's attributes, properties and events.

To link views, register records with the `hub` from `src/ax/hub.ts`. A view calls `hub.select()` and `hub.setHover()` with record ids such as `rank:3`, redraws on the hub's `change` event, and registers an anchor with `hub.anchor()` so `ax-links` can draw leaders to its records. The hub outlives the views, so their listeners have to come off when the views go:

- Inside an element, `this.listen(hub, "change", fn)` adds the listener while the element is in the document, and `this.whileConnected()` does the same for any subscription with an undo function, such as `onData()`.
- Code that builds a set of views passes `{ signal: hub.signal }` to `addEventListener`. The app calls `hub.endViews()` before it replaces the views, which removes those listeners and the hovered record. Findings from an `Analyzer` go to the hub too, and `markRow()`, `cornerMark()` and `noteTag()` mark the records they cite.

A finding can carry a diagram. The app gives the finding an `art` key and registers a painter under that key in the `painters` map of its `ax-issues`. A painter has the form `(g, w, h, k, f)`: it draws finding `f` into a cleared context `w` by `h` CSS px, at draw-in progress `k` from 0 to 1. The list calls it at 96 by 22 for the glyph on each row, which plays once on hover, and at 150 by 54 for the diagram of an opened row, which plays when the row opens. A row with a glyph is taller and has no location column, so the glyph writes the location itself, such as the trucks a finding names, beside the marks it belongs to. While the pointer rests on an opened row, its diagram plays again and again with a 1.2 s hold on the final frame between plays, and it stops on the final frame when the pointer leaves. A painter that shows the state of a view, such as the pass under a playhead, asks for a redraw with `redrawArt()`. The Sim app registers one painter per rule.

A custom canvas view extends `AxCanvas` and implements `draw(th)`. The base class sizes the backing store, tracks the pointer in `this.hover` and redraws only after `invalidate()`. `describe()` returns the text a screen reader announces for the canvas.

The status line's right side reports on the canvas under the pointer, or on the last one the pointer was over, which the base class keeps in `AxCanvas.focus`. It reads the canvas's `stateName()`, by default its panel's title, and `state()`, a list of short keys and values. The default gives the pointer's position in pixels. A view overrides `state()` with its camera, window or scroll and with what lies under the pointer in the data's own terms: the 3D views give yaw, altitude and zoom, the run terrain adds its preset, pan, heatmap morph and the rack and step under the pointer, and the trace gives its window, zoom, scroll and the time and lane under the pointer. The app checks the focused view every frame, so a drag reads live.

The scale module holds the pieces most plots need:

- `linear()` and `log10()` map data to pixels and back.
- `niceTicks()`, `tickText()`, `stepFor()` and `stepTicks()` pick and format axis ticks.
- `cellAt()` finds the grid cell under the pointer.
- `rangeDrag()` handles the press, edge grab, move and release of a window on an overview strip.

`showCard()` from `src/ax/card.ts` shows a hover card at the pointer, with a leader from the pointer unless the view passes `lead` false to place the card and draw its own leader, and `heatColor()`, `hatchPattern()` and `solid()` cover the shared fills.

## Visual design

### Color

Every color comes from a palette of thirteen inks, written to `:root` as `--ax-*` custom properties:

- ground: `void`, `panel`, `band`, `line`
- text: `text`, `accent`
- series: `s1` to `s4`
- status: `ok`, `warn`, `alert`

The text ink also comes at fixed strengths (`--ax-t70`, `--ax-t45`, `--ax-t22`, `--ax-t08`), so muted text and empty cells stay inside the palette. An element with `tone="s3"` or `tone="warn"` sets `--ax-tone`, and its meters, chips and edges draw in that ink.

P1 to P5 are presets. P2 and P4 are light palettes. On a light ground additive halos wash out, so the store sets glow to zero there. Canvas views read the same inks through `theme()`, which also reports `light`, so a view can darken pale inks where single-pixel marks would vanish.

P2 imitates spot-color print. Ultramarine is the main ink, and pink, teal and orange carry the other series, all on pale gray paper. The palette sets `print`, so the store adds the `ax-print` class to the root element. The CSS under that class:

- replaces the haze with paper grain
- draws panel borders and header rules in solid ink
- gives cards and tooltips an opaque paper background with a hard offset shadow
- raises the muted text strengths, `t70` to 81% and `t45` to 71%, and keeps the system's stem darkening on text, since pale tints of thin type are hard to read on paper

Canvas text under a print palette prints a weight heavier, and its alpha is raised to the power 0.6, which lifts muted labels the same way.

### Type

Labels and headings use Barlow Semi Condensed in uppercase with wide tracking. Numbers and code use JetBrains Mono with tabular figures. Chakra Petch's digits stay proportional even with `font-variant-numeric: tabular-nums`, so live values in that face would shift sideways on every tick.

Five tiers cover every screen:

| Tier | Size at scale 1 | Use |
|---|---|---|
| `--ax-t1` | 32px | hero readouts in `ax-stat` |
| `--ax-t2` | 11px | panel titles |
| `--ax-t3` | 10px | table cells, values |
| `--ax-t4` | 8.5px | keys, column heads, tabs |
| `--ax-t5` | 8px | units, axis ticks, stamps |

The text-size setting (`size`, 1 by default) sets the scale. Most of the screen draws at 1.1 times the size, the `TEXT` constant in `core.ts`. Two kinds of view read a step larger:
- The findings list draws at 1.2 times the size. `ax-issues` derives the five tiers again from `--ax-size`, and its glyphs grow with their slots.
- The Perf trace's slices draw at 1.2, and the Binary disassembly and control-flow graph at 1.3. A canvas sets `textZoom` to its scale over `TEXT`, and `fs()`, `font()` and the theme passed to `draw()` follow it. The trace sizes its lanes to the slice labels, and the listing spreads its rows and columns. The graph measures its text when it lays out a function: rows stand a little taller than the type, the operands start after the widest mnemonic, and each block takes the width of its longest row, within limits.

Units are set a tier down from their values and dimmer. Text never glows.

### Panels and background

`ax-screen` lays a fixed haze behind everything: a vignette and two soft radial pools in the band and accent inks, with no background grid. The haze has its own compositor layer, so live updates above it do not repaint it.

`ax-panel` comes in three variants:

- band (default): a glass fill inside a 1px rule. The fill is a gradient from `--ax-panel` at the glass strength down to about half of it. The head is a solid band, with the index code in a tinted chip.
- rail: no box. A 1px rule runs along the top, with a short bar in the tone ink at its left end.
- bare: no box and no rule, with a short tick at each corner, for loose readouts and for work that floats in an orbit layout.

An `active` panel gets a solid code chip and a 2px edge in the tone ink along its left side. With lifted depth it also gets a tinted outline.

The depth setting adds a lifted look to band panels: a faint specular line along the top edge, and plot wells recessed one step darker than the panel. Both scale with the elevation slider.

Row density sets `--ax-row` (15, 18 or 22px) and the panel padding together, so tables, key/value rows and logs change height in step.

### Fills and lines

Bars, meters and matrix cells avoid flat blocks of full white:

- Segment bars (`ax-seg`) split their track into cells with 1px gaps, over a dim track for the full scale.
- With graded fill, lit cells take the tone at the fill-dim strength, so only peaks reach full tone.
- Line plots can hatch the area under a series. `hatchPattern()` draws a 7px diagonal tile once per color and pixel ratio, caches it as a `CanvasPattern`, and scales it back to CSS pixels.

Under a print palette, `AxCanvas` wraps `fillRect()` and `fill()` on its context, so translucent fills behave like ink on paper:

- Both composite with multiply. Where two inks cross, the result darkens instead of covering.
- Rects, such as heat cells and trace slices, keep a flat tint, so labels on them stay sharp.
- Path fills below 60% opacity, such as areas under lines and the Sim heading ring, become a halftone screen. `screen()` draws a tile of dots on a 45 degree grid, sized to cover the fill's opacity, and caches a pattern for each ink and each of ten coverage steps.
- Inside `solid(g, draw)`, path fills stay flat. The Sim scene draws its lidar cloud through it, since the points are dots already, and its machine faces too, since stacked screens on overlapping faces read as noise.

Line plots fill the area under a series with a screen in place of the hatch.

Glow is a second, wider stroke under a plotted line. `AxCanvas.line()` strokes the path at four times its width with `lighter` compositing and a low alpha from the glow setting, then strokes it again at full width. Status pips and lit meter cells get a small `box-shadow` at the same strength.

`hair()` snaps hairlines to device pixels, so a 1px rule covers one row of pixels instead of blurring across two.

Marks drawn inside `AxCanvas.blend(draw)` add up where they overlap. On a dark palette the context composites with `lighter`, so crossings brighten toward white. On a light palette it composites with multiply, so they darken like overprinted ink. `additive(g, th, draw)` does the same for code drawing outside a view, such as the Sim scene. The apps draw many partial-strength marks this way, so brightness shows how many of them meet:
- Sim's joints panel folds every pass of every truck onto one cycle beside the tracking plot, and the scene draws the bucket-tip paths of the last eight passes, each at two thirds of the strength of the one after it.
- The Binary graph's edges and the listing's branch lines brighten where they converge, and the rings beside Train's update ratio history where they cross.

The leader overlay draws its lines without blending, since a blend mode on a full-screen overlay makes the browser composite the whole page under it on every frame of a leader's animation.

### Canvas and 3D views

Plots draw on canvas through `AxCanvas`. Each plot has a dirty flag, and the shared ticker redraws only flagged plots, once per frame. A plot is flagged when a sample arrives, the pointer moves over it, it resizes, or a setting changes. Otherwise it stays idle. Backing stores run at the device pixel ratio, capped at 2.

A view animates a data change through `tween(key, ms)`, `progress(key)` and `eased(key)` on `AxCanvas`. `tween()` starts a transition and keeps the canvas redrawing until it ends, and `draw()` reads its progress and draws the state in between. On a restart, the view takes the state it drew last as the new starting point, so a new sample retargets a running transition instead of queuing behind it. The duration scales with the dialect, `ease()` from `core.ts` applies the dialect's easing in script, and reduced motion, updates off and an offscreen canvas skip the transition. The line plot slides by a sample per push, the histogram moves its bins, and the heat map slides its field and lifts its new column, then steps it down to its values. A heat map given new data of the same shape morphs every cell to its new value over 180 ms.

A view with a large static part and a small moving part, such as a timeline under a playhead, draws the static part through `layer(name, key, paint)`. The layer is an offscreen canvas inside the element, so its text picks up the same CSS as the visible canvas, such as tabular figures. It repaints only when its key, the size or the theme changes, and each frame copies it with one `drawImage()` before drawing the moving part on top. The Sim timeline and joint plots use it for their traces.

The 3D views (`ax-terrain`, `ax-globe`, `ax-schematic`, `ax-network` and the Sim scene) project points with Canvas 2D instead of WebGL. Drag orbits the camera and the wheel zooms. While live data is on, a view turns slowly and redraws at up to 30 Hz. With live data off it redraws only on interaction.

The Sim scene shows the techniques that keep a dense 3D view legible:

- Translucent faces sort back to front and fill at low alpha, and edges draw over them.
- Depth fade dims geometry with distance from the camera.
- The lidar cloud batches its dots into height and depth buckets, one `Path2D` per bucket, so thousands of points cost a few dozen fills. Bucketing grades the fade evenly instead of cutting a hard edge where a threshold would drop dots.

## Effects

### Clocks

All motion runs from two clocks in `core.ts`:

- `ticker` runs once per animation frame, capped by the frame-rate setting, and scales `dt` by the data-speed setting.
- `onData()` runs a 10 Hz data clock on top of the ticker. Every feed on a page updates on the same tick, so the browser composites one frame per tick. Separate timers would each force their own frame, and on a 120 Hz display that adds up to a composite on nearly every vsync.

No CSS animation loops. Each one is finite and starts when data or the view changes, so a screen of static charts uses no GPU time between updates.

The dialect setting (snap, stepped, glide) sets `--ax-mdur` and `--ax-mease`, the duration multiplier and easing for every motion rule in `ax.css`. Script-driven motion reads the same multiplier from `DIALECTS`.

### Changed values

`setNum()` writes a readout and wraps each changed digit in `span.ax-d`. The updates setting picks what happens next:

- roll, the default: the digit drops into place with a short CSS animation.
- tail: `tail()` sets `data-age="4"` on the digit, and each data tick lowers it by one. CSS maps each age to a dimmer tint, so every step falls on a frame the data clock produces anyway.
- off: the digit changes in place.

Segment bars and table seg cells light new cells one after another at 28ms per cell, white first, then settle to their tone (`ax-seg-in`). Changed matrix cells get an outline, stepped down through the same `data-age` mechanism. A table number changed through `update()` gets the digit tail, and a changed delta cell shows its arrow and its direction's color for nine data ticks, through the same `data-age` mechanism, so a streaming table repaints at the data rate instead of on every display frame. While live data is on, a faint highlight sweeps along each sparkline on screen from the left, each row at a phase and a period of 8 to 12 seconds of its own. It steps on the data clock, and a row gets a write only while its highlight moves.

Two more helpers in `motion.ts` write text:

- `countTo(node, value, format)` counts a number to its new value over 400 ms when it jumps by more than 5%, since a digit tail cannot show a jump that large. Smaller changes go through `setNum()`.
- `decode(node, text, scramble?)` resolves a short value or code from the left through random glyphs, each drawn from the alphabet of the character it replaces, in six 40 ms steps. Only the characters in `scramble` change, so a status code can keep its letter. The node holds the width of the final text meanwhile. With `{ delay }`, the node stays blank for that long before the decode starts, and with `{ arrive: true }` it decodes text that is new to the screen even with updates off. `settle(node)` ends a decode or count at once on its final text.

Both run from one ticker subscription, which ends with the last job, and both write the final text at once under reduced motion or with updates off. A table status change uses `decode()` together with a pip blink and a status-colored rail down the row's left edge, which fades out on the data clock. Sorting and filtering a table move the rows in view from their old places with FLIP transforms, and a row that passes others dims to a ghost on leaving and comes back up on arriving, so crossing text never stacks at full strength.

Replays advance their position every frame, including fractions of a step, so plots grow and rescale continuously. Readouts follow on the data clock.

### Alerts

The alert setting moves every element in the alert state. `syncAlert()` in `motion.ts` collects alert cells, rows, tags and pips at the start of each cycle:

- blink toggles `.is-blink`, a short dip in opacity, once every 1.3 s, sampled at 20 Hz.
- pulse sets inline opacity on a sine between full and 40% over 1.6 s, sampled at 30 Hz.

The loop runs only while blink or pulse is on, and stops for reduced motion.

### Linked views

Views in an app share records by id, such as `rank:3`, `slice:1:0:812` or `head:9:6`, through `src/ax/hub.ts`. Hovering or selecting a record lights it in every view showing it. Each view registers an anchor, a function from a record id to a viewport point. `AxLinks` draws SVG leader lines between the points:

1. Between panels, a leader leaves the source panel by the edge facing the target, runs along the gutter, and turns into the target. A target below or above takes the gutter under or over the source first, since layouts split into rows of panels. Within a panel, a leader leaves sideways and bends at 45 degrees.
2. The stretches of a leader that cross a panel draw at 70% strength through an SVG mask, so lines over plots and small text stay quieter. Gutter stretches draw at full strength. All the lines share one masked group, since a mask on each line costs a pass over the whole screen per line.
3. With `pathLength="1"` and `stroke-dasharray: 1`, the line traces out from the source over 90 ms, with a short white pulse at its head.
4. A lock closes on the target by scaling in toward it over 120 ms, then holds still. It keeps inside its panel and the viewport.

An anchor gives the `kind` of element at its point, and the lock takes a shape for that kind. Each shape stands clear of the element, so a small point or the text in a cell stays legible:

| `kind` | Element | Lock |
|---|---|---|
| `point` | a point on a line or a scatter, an event on a track | a ring with four ticks |
| `cell` | a cell in a matrix, a heat map or a hex dump, a block in a graph | four corners just outside the cell |
| `row` | a row in a table or a list, a span on a timeline, a row's label | an open bracket under the row, rising from below |
| `text` | a token or a label | two chevrons pointing in from the sides, closing in sideways |
| `object` | an object in a 3D scene | a diamond with a dot on the point |

A point or an object can give the radius `r` of the mark drawn there, and the lock then clears it. The other kinds give the width `w` and height `h` of the box centred on the point. Without a `kind`, an anchor with a width counts as a row and any other as a point. Leaders stop at the outside of the lock, on the side facing the other end.

The hub plays each gesture as a ripple, so a selection reaches the views one after another instead of all at once. On a select, an opened finding or a hover, it stamps the time and the point of the gesture and asks every anchor where the records are. Then it times a lock for each point:

- Points in the panel the gesture came from lock at once.
- On a select, the other points lock in order of distance from the gesture, 30 ms apart.
- On an opened finding, the evidence locks in list order, at most 40 ms apart and within 120 ms in all, so its leaders draw one after another.
- On a hover, every point locks at once, so the locks keep up with a sweep across records.

The steps scale with the dialect. `hub.lock` and `hub.hovered` hold the current ripples. A change that code makes, without a click, key or pointer move in the last 600 ms, gets no ripple and lands at once, and so does every change under reduced motion.

`AxLinks` draws from the ripple. Each leader traces so that it reaches its target as the target's lock lands. A select's leaders fade once they have landed, and its brackets stay on the selected records. Hovered records get soft dashed leaders, and an opened finding keeps its leaders. A finding previewed on hover gets its leaders and brackets at once, without the trace. The lines of a hover or a preview go at once when the pointer moves on, so the next one replaces them without a wait. Other lines and brackets that go away fade out over 150 ms.

A canvas view can mark the moment a ripple reaches it. `hub.reached(node)` gives the time the first lock lands inside the node's box, and `since(at, ms)` on `AxCanvas` turns it into a one-shot progress from 0 to 1 and keeps the canvas drawing until the mark ends. Unlike `tween()`, it runs with updates off, since it answers a gesture. The heat map and strip outline their lit rows this way, and the line plot draws its ghost trace on.

The overlay draws only while something is lit, and it leaves the DOM alone while nothing moves, so it costs nothing at rest. Anchors are dropped on every tab switch.

### Arrival

Two settings cover the motion when a tab opens and the motion on a screen at rest.

**Tab change** (`tabs`) picks how the workbench moves from one app to the next:
- `entry`, the default: the old stage fades out quickly while the new one assembles over it, as described below.
- `crossfade`: the two stages crossfade, and the new one shows without an assembly.
- `none`: the switch cuts, also without an assembly.

`swap(stage, parts, change)` runs a tab switch as a view transition. With `entry`, the new stage stands at full strength from its first frame and assembles, while the old one fades out in 60 ms, before the first frames trace. With `crossfade`, or with `entry` while live data is off, the two crossfade over 300 ms. The header, tab bar and status line stay live, so the tab indicator glides across meanwhile. While the new app loads, the old one stays on screen, and only a load longer than 150 ms shows LOADING. With `none`, with reduced motion or without view transitions, the switch cuts.

With `entry`, after an app mounts, `assemble(stage)` in `layout.ts` builds its panels up in about 700 ms. It groups the top-level panels into rows by their top edge and starts the rows 60 ms apart, and the panels within a row 20 ms apart, left to right. For each panel:

1. Its frame's top edge traces from the code corner as a 1px line at 45% ink, then the sides follow and the trace fades. The header band wipes open from the same corner, lit toward the text ink, and settles to its ink before the code chip blinks.
2. From 60 ms, its title decodes through `decode()`, with dim `=-/\` glyphs standing in for unresolved characters, so that a title never reads as another word on the way.
3. From 80 ms, its canvases reveal, its first six table rows slide in one after another, and its other contents fade in.

The script sets `AxCanvas.arriveAt` on each canvas, and the canvas reads its reveal from `arrival()`. By default a canvas wipes on from the left behind short ticks at the edge, and the 3D views fade up instead, since a wipe would slice their solids. `ax-line` draws on from the left, axes and all, behind a pen head on its first series. `ax-bars` raises its bins from the left, and `ax-heat` lands its columns one after another, each lifted toward the text ink while it lands. A view with an entry sequence of its own sets `arrive = "own"` and listens for `assemble` on the stage, whose `detail.at(node)` gives the time the contents of the node's panel start. Interp plays its prompt sequence from then, and RE starts its CFG ignition then. A pointer press, key or wheel ends the assembly on its final state, through `endAssembly()`. It does not run under reduced motion or with live data off, since live off asks for the still document.


### Layout changes

`morph(scope, change)` runs `change`, a DOM update moving or resizing panels, inside a view transition. Before the update, it gives each top-level panel under `scope` a view transition name. The browser then snapshots each panel separately and moves its group from the old box to the new one.

- The snapshots keep their natural size, pinned to the top left and clipped by the moving group, so text never stretches.
- Band panels changing box get a hairline outline while they move. Rail and bare panels move without one, since they have no box.
- Rendering pauses while the browser waits for the new state, so `morph()` resizes and redraws every canvas synchronously with `AxCanvas.flushAll()` before the capture.
- With reduced motion, or without view transitions, the change applies at once.

`Zoom` adds a zoom control to each titled top-level panel on a stage. Zooming a panel fills the stage with it and docks the other titled panels as header strips along the bottom. Clicking a strip zooms that panel instead. The control, a double click on the head, or Escape restores the layout. Head items marked `data-dock` stay visible in a docked strip.

`Orbit` gives a stage of split panes a second layout, after the holo-tablet in Ender's Game. An app builds one with `new Orbit(root, key, slots)`, where `root` is the outermost split and `slots` maps each panel's index code to its place as fractions of the stage, `[x, y, w, h, frame?]`. In orbit mode:

- The splits step aside, and each panel floats at its slot as a rail panel without fill, or as a bare one where the slot says so.
- Dragging a panel by its head moves it, snapped to 1/400 of the stage, and the place persists under `key`. The panel takes a fill while it moves. A drop that covers more than a quarter of another panel puts the panel back where it was.
- Panel heads take keyboard focus. The arrow keys move the focused panel, in finer steps with Shift, and Home puts it back in its slot. A double click on the empty stage puts every panel back.
- `ax-links` keeps faint leaders between the views that show the selection. They run from the view whose panel sits nearest the middle of the screen, so they converge on the work.
- The tab-entry assembly starts the panels one after another from the middle of the stage outwards, 40 ms apart.
- Zoom still works, and the zoomed panel keeps its orbit frame.

`set(mode)` switches between `grid` and `orbit` through `morph()`, so the panels fly between their boxes, and the choice persists per app. The stage shows the grid while it is narrower than `Orbit.MIN` (1150 px), whatever the choice, and switches back when it widens. The stage fires `orbit` with `detail` true or false whenever the layout it shows changes. RE has an orbit. In RE's orbit the graph's callees and notes leave its blocks and float in two callout columns beside it. Each callout runs a spine of its own into every block it names, and a column pinned over a graph wider than the view stands on a backdrop.

`Collage` lays out parts that overlap and cut into each other. An app builds one with `new Collage(root, places)`, where `places` maps each child's `data-at` name to a box `[x, y, w, h]` or a disc `[cx, cy, r]` in px of a 1428 by 833 stage. On every resize the collage scales the places to the root:

- Boxes stretch with each axis. Discs scale with the smaller axis, so they stay round.
- A part listed later sits above the parts listed before it.
- A part marked `data-bite` cuts a notch out of each panel below it that it overlaps, 6 px wider than the part, through a `clip-path`. The lower panel's frame then stops short of the part, and the void shows around it.
- The lower panel's contents step back from the edge that the part comes in over least deeply, so the notch falls on empty frame. When that edge would lose nearly half the panel, the contents stay and the part covers them.
- Zoom still works, and a zoomed or docked panel drops its notch.
- The tab-entry assembly starts the panels from the middle of the stage outwards, as in an orbit.
- `set(places)` moves the parts to new places. Run inside `morph()`, it flies the panels there.

The workbench header carries a layout segment for any app that offers layout modes. An app offers them by passing an object with `options`, `mode`, `active`, `persist` and `set()` to `offerLayouts(root, ...)`, and an orbit offers GRID | ORBIT this way. An app whose modes need a different set of views builds its stage for the chosen mode and fires `ax-reopen` on the stage from `set()`, and the workbench then opens the app again.

Interp has a single layout built from overlapping parts. It offers two prompts, CODE and then IOI:

- A hero panel at the top left or upper centre switches between attention arcs, attention chords, answer rings and the logit lens.
- The findings panel and the prompt never move. A dock row of plain panels stands under or around the hero.
- Two or three floats cascade beside the hero without a frame of their own, each with a tag for the selected head's value in it.
- A disc sits on a seam of the hero: the selected head's attention as a polar disc, or all 144 heads' scores in one metric as a wheel.

Opening a finding moves the panels through `morph()` to a scene for its kind. The leader overlay hides while the panels fly, and the finding's ripple plays again once they land:

| Finding | Hero | Floats | Disc |
|---|---|---|---|
| none open | logit lens, top left | output logits, DLA, pattern | polar |
| induction heads, previous-token heads | chords, upper centre | head scores, pattern | wheel of that score |
| heads that write the answer or the foil | arcs, top left | DLA, ablation, output logits | wheel of DLA |
| heads the answer depends on | arcs, top left | ablation, DLA, pattern | wheel of ablation |
| answer appears at layer N | rings, upper centre | output logits, answer by layer | none |
| low-confidence prediction | logit lens, top left | output logits, DLA, answer by layer | none |

The other panels dock or hide, among them the attention thumbnails and the DLA, ablation and induction grids. A finding about heads also selects its first head.

The views share the hub's record ids, so a head, token or layer lit in one lights in every other. On a stage of another size the collage scales the places from its 1428 by 833 reference.

`unfold(node)` types the children of `node` in row by row. Each row wipes in from the left in six steps, 28ms after the row above it. Opened findings and dev panel sections use it.

Panels with `foldable` collapse to their header through `morph()`. `ax-split` panes resize by dragging the gutters, and a double click on a gutter restores the default sizes.

### Tooltips

Any element with a `tip` attribute gets a tooltip after 320ms of hover. `tip.ts` tries the side from the nearest `tip-at` first, then the other sides, and takes the first with room. The tooltip carries a title from `tip-title` or the element's label, the tip text, and an optional `tip-code` line. Canvas views show hover cards in the same style through `showCard()` in `src/ax/card.ts`: a band header with a tone chip, key/value rows on dotted leaders and, where relevant, a share bar or a segment meter. The card is a DOM overlay positioned at the pointer, so a short canvas can show a card taller than itself.

## Settings

`store` keeps the settings, saves the ones that differ from the defaults to `localStorage`, so a later change of default reaches every saved page, and writes them to `:root` as CSS custom properties and as `ax-*` classes on the root element. The dev panel binds a control to each setting, and Copy CSS copies the current values as a `:root` block.

## Accessibility

Every canvas is an image to screen readers. The toolkit plots label it with a summary of their data, such as the series count and latest values of a line plot, and app canvases use their panel's title. An `aria-label` on the element replaces the summary. Segment bars, bullets and rings are meters with their value and range.

The table, overview track, strip, timeline, network view and findings list take keyboard focus. Arrow keys move the selection, window or playhead, as each entry in COMPONENTS.md describes. A focus ring in the accent ink appears on keyboard focus only.

With reduced motion, data still updates, and all of this motion stops:
- the tab-entry assembly and the view transitions
- alert loops, rolling digits, segment fills and canvas tweens
- text decodes, table row moves, and log and findings entrances
- finding diagram draw-ins
- linked-view ripples and hover chains
- the slow turn of the 3D views

Contrast ratios of each ink on the panel ground, against the WCAG thresholds of 4.5 for body text and 3 for large text and marks:

| Palette | text | t70 | t45 | s1 | s2 | s3 | s4 | ok | warn | alert |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 | 15.2 | 7.9 | 5.4 | 16.6 | 6.5 | 9.4 | 7.8 | 11.2 | 11.1 | 5.6 |
| P2 | 8.8 | 6.1 | 4.8 | 8.8 | 3.0 | 2.8 | 2.1 | 3.0 | 2.1 | 3.3 |
| P3 | 15.2 | 8.0 | 5.6 | 13.4 | 8.9 | 10.0 | 8.1 | 7.7 | 11.1 | 5.3 |
| P4 | 14.8 | 5.7 | 3.7 | 7.1 | 3.8 | 2.7 | 3.0 | 2.9 | 2.7 | 3.6 |
| P5 | 14.7 | 7.6 | 5.3 | 10.8 | 14.6 | 17.1 | 8.8 | 12.5 | 10.6 | 5.7 |

The dark palettes pass for every ink. On P4, the `t45` strength falls under 4.5, so small muted labels there read below the body-text threshold. On both light palettes, the orange, teal and warn inks fall under 3. The `t22` and `t08` strengths are for rules and empty cells, not text, and their ratios are under 3 on every palette.

## Components

The full reference is in [COMPONENTS.md](COMPONENTS.md).

- **Frame:** `ax-screen`, `ax-panel` (band, rail or bare, with an index code, a two-tone title, meta text and `slot="head"` controls), `ax-rule`, `ax-tabs`, `ax-split`
- **Type:** `ax-stat` (hero value with an optional sparkline), `ax-kv`, `ax-tag`, `ax-pip`, `ax-code`, `ax-clock`
- **Meters:** `ax-seg`, `ax-bullet`, `ax-matrix`
- **Table:** `ax-table`. Set `columns` and `rows` from script. Column types are `id`, `text`, `num`, `delta`, `seg`, `spark` and `status`.
- **Plots:** `ax-line`, `ax-track` (overview brush for a line), `ax-bars`, `ax-heat`, `ax-scatter`, `ax-strip`, `ax-field`
- **Controls:** `ax-button`, `ax-toggle`, `ax-segment`, `ax-slider`, `ax-range`, `ax-search`
- **Log:** `ax-log`
- **Dense:** `ax-tiles`, `ax-ring`, `ax-dump`, `ax-timeline`
- **3D:** `ax-terrain`, `ax-globe`, `ax-schematic`, `ax-network`
- **Linked views:** `ax-issues`, `ax-links`
