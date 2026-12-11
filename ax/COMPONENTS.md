# AX component reference

Each entry lists the element's attributes, then its script properties and methods, then the events it fires. Attributes take strings in markup, and numbers parse from them. Properties take typed values from script. Typed event listeners come with the elements, so `line.addEventListener("data", ...)` and `track.addEventListener("brush", (e) => e.detail)` check without casts.

## Sample data

Data views start empty and wait for data from script. The `sample` attribute fills a view with generated data instead, for specimen sheets and layout work. With `sample`:

- `seed` picks the generated data, so a page renders the same way on every load.
- `live` adds generated motion while the live-data setting is on: new samples, drifting values or a moving playhead, depending on the element.
- Size attributes such as `series`, `points`, `rows`, `cols` or `bins` set how much data to generate.

Without `sample`, `seed` and the size attributes do nothing, and `live` only switches on pen heads in `ax-line`.

## Frame

**`ax-screen`** is the root of an AX page. It lays the background haze behind its children.

- `store` (property): a `Store` for this screen. Assigning one gives the screen its own palette and settings. Without one, the screen follows the page-wide `store`.

**`ax-panel`** frames a zone. Its children become the body.

- `code`: the index code in the header chip
- `title`, `sub`: the two-tone title
- `tone`: the ink for the chip and edges
- `variant`: `rail` or `bare`; the default is a band panel. A bare panel shows corner ticks only.
- `active`: a solid chip and a tone edge
- `flush`: no body padding, for tables and timelines
- `foldable`: a fold control that collapses the panel to its header
- Children with `slot="head"` go into the header after the title, and children with `slot="meta"` go to its right end.
- `titleParts` (property): the title's name and sub elements with their text, which the tab-entry assembly decodes.

**`ax-rule`** is a section rule with a label. `code` sets the index code and `meta` the text at the right end.

**`ax-tabs`** is a tab strip.

- `options`: `key=Label,...`
- `value`: the selected key; `start`: the first tab code, 0 by default
- `select(key)` (method) selects a tab.
- Fires `change` when the selection changes.

**`ax-split`** lays its children out in resizable panes.

- `dir`: `row` or `col`
- `sizes`: grow factors such as `40,30,30`
- Dragging a gutter moves space between its neighbors, and a double click restores `sizes`. The factors persist under the element's id. A child panel with `folded` drops to its header.

## Type

**`ax-stat`** shows a hero value.

- `label`, `unit`, `decimals`, `digits` (zero-padding), `delta`, `invert` (a falling delta reads as good), `foot`, `size` (`m` for the smaller size)
- `text`: a word in place of the number
- `spark`: a sparkline under the value
- `value` (attribute or property) sets the number, and `data` (property) sets the sparkline from an array of 0-1 values.
- With `sample`, `spark` draws a random walk from `seed`. With `sample` and `live`, the value drifts within `amp` of its start every `period` seconds.

**`ax-kv`** is a key / value row on a dotted leader. `k`, `v` and `u` set the key, value and unit. With `sample`, the value wanders by up to `jitter`.

**`ax-tag`** is a small text tag in its `tone`. **`ax-pip`** is a square status pip in its `tone`, and `pulse` flashes it at random intervals. **`ax-code`** shows `k` and `v` as a code pair.

**`ax-clock`** shows UTC time. `ms` adds milliseconds, and `span="10:05:00"` adds an elapsed / total pair.

## Meters

**`ax-seg`** is a segmented 0-1 bar.

- `k`: the key; `unit`, `scale` (100 by default), `decimals` for the readout
- `cells`: the cell count, 20 by default
- `warn`, `alert`: the shares of the range where cells change ink
- `bare`: the track only, with no key or readout
- `value` (attribute or property) sets the level. Lit cells come in one after another.
- With `sample` and `live`, the value drifts by up to `amp`.

**`ax-bullet`** is a bullet chart.

- `k`, `scale`, `decimals` as in `ax-seg`
- `bands`: band edges, `0.5,0.8,1` by default
- `target`: the target mark; `strict` draws a value under the target in the warn ink
- `value` (attribute or property) sets the bar. With `sample` and `live`, the value drifts.

**`ax-matrix`** is a `cols` x `rows` grid of status cells with states 0 (idle) to 4 (alert).

- `dots`: round cells
- `data` (property): every state at once, as an array
- `setCell(i, state)` (method): one cell, with a decay tail when the state changes
- With `sample`, the grid fills from `seed`, and `live` changes a random cell every few tenths of a second.

## Table

**`ax-table`** is a dense data grid.

- `columns` (property): an array of `Column`. Each column has a `key`, a `label` and a `type`:
  - `id`, `text`
  - `num`, with `decimals` and `unit`. With `bar`, a faint bar behind each value runs as far as the value's share of the column's range over all rows.
  - `delta`: a signed percentage
  - `seg`: a 0-1 meter, with `warn` and `alert` shares
  - `spark`: an array of values drawn as a sparkline. While live data is on, a faint highlight sweeps along each sparkline on screen from the left every 8 to 12 seconds, each row out of step with the others.
  - `status`: `tone:TEXT`, such as `warn:W12`. A status column sorts by severity (alert, warn, info, ok, idle), then by the number in the code.
- `rows` (property): an array of records keyed by column.
- `groupBy` (property): a `Grouping` or null. With `{ key, noun?, stat? }`, rows fall into groups by the value of `key`, in name order, under subheads with the group's name and row count. `stat` adds one summary of a num column, as `{ label, key, of }` with `of` one of `median`, `mean`, `sum` or `max`.
- Sorted by a column other than the group key, groups follow the order of their first rows.
- `sortBy(key, asc?)`, `filter(pred | null)`, `select(row | null)`, `update(row, key, value)` (methods). Sorting and filtering move the rows in view to their new places. `update` changes the cell in place:
  - a number goes through `countTo()`, so changed digits get a tail or a large jump counts
  - a delta keeps neutral ink and shows its arrow and its direction's color for nine data ticks
  - a seg meter lights its new cells one after another from the old level
  - a status change blinks the pip, grows a rail in the new status color down the row's left edge and decodes the code's digits. A row that changes status twice within a second gets only the blink.
- `visible` (property): the number of rows after the filter.
- `decorate` (property): a function called for each rendered row, for classes that survive sorting and filtering. `redecorate()` runs it again.
- `rowAt(node)` and `rowEl(row)` (methods): the row a node in the body belongs to, and the rendered element of a row, for hover wiring and anchors.
- A click on a header sorts by that column. A click on a row, or the up and down keys, select a row.
- Fires `select` with the row, or null.
- With `sample` and `live`, a random visible row changes its `jitter` columns every `period` seconds. A seg column with an `alert` share also raises and clears the row's status as it crosses that share.

## Plots

**`ax-line`** plots several series over sample index.

- `data` (property): `{ series, labels?, tones? }`, with one array of samples per series
- `push(values)` (method): appends a sample to each series and drops the oldest. The trace slides left by one sample while the pen head at the right edge moves to the new value.
- A new `data` with as many series and samples morphs from the values on screen. With no `min` and `max`, the y range rounds out to tick steps and changes only when the data leaves it or fills too little of it, and then it glides.
- `labels`, `tones`: defaults for data without its own
- `min`, `max`: a fixed y range; `threshold`: a dashed alert line
- `hatch`: a fill under the first series; `strip`: a heat strip of the first series under the axis
- `xstep`: the sample spacing of x ticks; `tags`: end-value tags; `live`: pen heads on the newest samples
- `ghost` (property): `{ values, label? }` or null, a faint dashed trace across the window, such as the trend of a record linked from another view. When a hub ripple reaches the plot, the trace draws on from the left behind a white pen point.
- `toClient(fx, v)` (method): the viewport point at fraction `fx` across the window and value `v`, for anchors.
- Fires `data` after each change to the samples.
- With `sample`, `series` walks of `points` samples come from `seed`, and `live` adds a sample every `period` seconds.

**`ax-track`** is an overview strip under an `ax-line`.

- `for`: the id of the line plot; the track draws its first series and sets the plot's window
- `from`, `to`: the starting window, as 0-1 fractions
- Dragging an edge resizes the window and dragging inside moves it. The left and right keys move it, and with shift they move its right edge.
- Fires `brush` with `[from, to]`.

**`ax-bars`** is a histogram of 0-1 bin heights drawn as stacks of segments.

- `data` (property): the heights. A new array of the same length moves each bin to its new height, a growing bin lights its new segments white at the leading edge, and the orange peak marker slides to the new highest bin.
- `tone`, `measure` (the hover label), `step` and `every` (bin numbering), `prefix` (bin names in place of ranges)
- With `sample`, `bins` bins of a two-peak distribution come from `seed`, and `live` makes the peaks wander and trade mass.

**`ax-heat`** is a matrix of 0-1 values.

- `data` (property): `{ cells, rows? }`, with `cells` as rows of values and `rows` as row names
- A new `data` of the same shape morphs every cell from the value on screen to its new value over 180 ms. A change during a morph starts from the cells as drawn, and reduced motion, updates off or a change of shape cut to the new values.
- `push(column)` (method): rolls in a column and drops the oldest. The field slides left by a column, and the new column arrives lifted toward the text ink and steps down to its values in three steps.
- `tone`, and `labels` for row names when the data has none
- `lit` (property): row indexes drawn with an outline and a full-strength label. When a hub ripple reaches the map, a second outline grows out from them once.
- `rowPoint(y)` (method): the viewport point at the left edge of a row's cells and the row's height `h`, for anchors.
- With `sample`, `rows` x `cols` waves come from `seed`, and `live` rolls in a column every `period` seconds.

`CellMorph` in `plots.ts` holds that morph for views that draw their own grid of cells, such as the attention pattern in Interp. `start(prev, next, e)` snapshots the cells as they stand at progress `e` of the running morph, `at(r, c, e)` reads a cell at the new morph's progress, and the view keeps the clock. A `map` passed to the constructor, such as `Math.sqrt`, applies to the values before they are interpolated.

**`ax-scatter`** is a clustered scatter on 0-1 axes with a drag brush.

- `data` (property): `{ points, clusters? }`. Each point is `{ x, y, c }`, with `c` indexing the cluster names.
- Fires `brush` with `{ n, total }`, the points inside the brush and the total.
- With `sample`, `points` points in three clusters come from `seed`. With `live` too, a point eases out from its cluster's centroid every 1.5 seconds, as a larger mark in the cluster's ink inside a ring of the same ink that closes on it and fades, with a short trace, while another falls back into its centroid.

**`ax-strip`** shows rows of per-sample intensity with a playhead.

- `data` (property): `{ rows, labels? }`. Values above 0.8 draw as peaks.
- `head` (property): the playhead's sample index
- `select`: the first selected row
- `lit` (property) and `trackPoint(y)` (method): lit tracks and anchor points, as on `ax-heat`
- A click selects a row and moves the playhead. The up and down keys select a row, and left and right move the playhead.
- With `sample`, `rows` x `points` values come from `seed`, and `live` advances the playhead every `period` seconds.

**`ax-field`** is a dot-matrix region map.

- `data` (property): `{ sites, routes }`. A site has a 0-1 position, a label, a code, a tone and a 0-1 reach. A route is `[from, to, bend]`.
- With `sample`, seven sites come from `seed`.

## Controls

**`ax-button`** is a push button with `tone`, `primary`, `active`, `disabled` and an optional `kbd` key hint. It fires `click`.

**`ax-toggle`** is a switch. `label` sets its label, and `on` and `off` the state words. `checked` (attribute or property) holds the state, and the toggle fires `change`.

**`ax-segment`** is a segmented choice.

- `options`: `key=Label,...`; `value`: the selected key; `label`
- The left and right keys move the selection. Fires `change`.

**`ax-slider`** is a single-value slider with `label`, `value`, `min`, `max`, `step`, `decimals` and `unit`. It fires `input` while dragging and `change` at the end.

**`ax-range`** is a two-handle slider with `lo` and `hi` in place of `value`. `value` reads as `[lo, hi]`. It fires `input` and `change`.

**`ax-search`** is a filter input with a match count.

- `placeholder`
- `value` (property), `count(n, total)` and `focusInput()` (methods)
- Fires `input`.

## Log

**`ax-log`** is an event stream, newest at the top.

- `entries` (property): an array of `{ time, level, tone, code, text }`. `time` is clock text or seconds since midnight.
- `push(entry)` (method): adds an entry at the top
- `lines`: the number of rows kept, 12 by default
- With `sample`, generated events fill the log, and `live` adds one every `period` seconds.

## Dense

**`ax-tiles`** is a strip of number tiles with fill bars.

- `items`: `91:DCS 056,99:DCS 057`, or `data` (property): an array of `{ value, code }` with values from 0 to 100
- With `sample` and `live`, a random tile drifts every second or so.

**`ax-ring`** is a ring gauge on a 0-100 scale. `label` sets its caption, and `value` (attribute or property) its level. With `sample` and `live`, the value drifts.

**`ax-rings`** is a gauge of concentric arcs around a centre readout, outermost first, with a key of labels and readings beside it. Each arc starts at the top, runs clockwise, and ends on a short tick in the text ink. With the `updates` setting on, arcs and ticks sweep to new values over 350 ms.

- `rings` (property): `{ value, label, text?, tone? }` per ring, `value` from 0 to 1. `text` replaces the percentage in the key. Rings without a `tone` step down from the text ink.
- `value` and `sub`: the centre number and the line under it.

**`ax-dump`** is a block of grouped numerals.

- `data` (property): lines of `{ text, hot? }` groups. Hot groups keep full ink.
- With `sample`, `lines` x `groups` fill from `seed` with a `hot` share, and `live` changes a group every quarter second.

**`ax-timeline`** is a multi-track timeline with a ruler, a selection and a playhead.

- `tracks` (property): an array of `TimelineTrack`. Each track has a `name`, a `tone`, a `status` and a `kind`:
  - `blocks`: labelled spans from `blocks`
  - `wave`: mirrored bars of `data`
  - `marks`: dots where `data` is high
  - `line`: `data` as a line
- `range` (property): the seconds the lanes span, for the timecodes
- `playhead`, `selection` (properties): 0-1 positions
- A drag across the lanes selects a range, and a click on the ruler moves the playhead. The left and right keys move the playhead, and with shift they grow or shrink the selection.
- With `sample`, five tracks come from `seed`, and `live` advances the playhead by `step` samples every `period` seconds.

## 3D

The 3D views orbit on drag and zoom on the wheel. `yaw` and `pitch` set the starting camera, and `still` stops the slow turn.

**`ax-terrain`** renders a height grid as a point cloud with a scan plane.

- `data` (property): `{ n, heights }`, with n x n heights row by row
- `histogram(bins)` (method): the height distribution, for an `ax-bars`
- Fires `scan` with `{ profile }`, the heights under the scan plane, a few times a second.
- With `sample`, a `grid` x `grid` ridge field comes from `seed`.

**`ax-globe`** is a wireframe globe. `data` (property) takes `{ sites, routes }`, with sites at `lat` and `lon` and routes as pairs of site indices. `sample` places six sites.

**`ax-schematic`** is an exploded assembly. `data` (property) takes an array of `Part`, bottom first, and `sample` shows a five-part mast.

**`ax-network`** lays out a decoder-only transformer.

- `arch`: a key of `ARCHS`, such as `gpt2` or `llama3`
- `activations` (property): one array per layer, with a 0-1 value per query head, per KV head, then per MLP cell
- `selected` (property): the selected layer
- A click on a slab, or the left and right keys, select a layer. Fires `layer` with its index.
- With `sample`, the activations come from a fixed seed.

## Linked views

**`ax-issues`** lists findings from `hub`, one row each. Hovering a row lights its evidence in every view, and a click pins it. The up and down keys move the pin. It fires `counts` with the number of findings per severity, and `pin` with the finding a click or key pins, or null when the pin comes off.
- `painters` (property): diagram painters keyed by a finding's `art`, each `(g, w, h, k, f) => void`. A row whose finding has a painter is 28 px tall and shows a 96 by 22 glyph in place of its location, which replays its draw-in on hover. The painter writes the location into the glyph. The opened row shows a 150 by 54 diagram beside its facts, which draws in over 650 ms and replays while the pointer rests on the row.
- `redrawArt()`: redraws the open diagram, for painters that follow a view's state.

**`ax-links`** draws leader lines and locks between the views that show a hovered, selected or opened record. Put one in the page, and it draws from the anchors that views register with `hub.anchor()`. The `kind` of an anchor point picks the shape of its lock, as the README describes under linked views. It plays each gesture as the hub's ripple: locks close one view after another, leaders trace toward them with a pulse at the head. The lines of a hover or of a finding previewed on hover appear and go at once. Its `source` property gives the point on an opened finding's row where the finding's leaders start. With its `persist` property set, as the apps set it while an orbit layout shows, faint leaders at about 12% strength keep joining the views that show the selection once the ripple's own leaders have faded. They run from the view whose panel sits nearest the middle of the screen. It also redraws on an `ax-layout` event on the document, which an orbit fires when panels move.
