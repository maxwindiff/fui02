# 01 Data morph: report

Branch `night/01-data-morph`, from `6ed7361`. The work follows `docs/plans/01-data-morph.md`, with changes from three rounds of review by pi (Muse Ember 1.1), summarized at the end.

## What was built

### Canvas transitions

`AxCanvas` in `core.ts` gained `tween(key, ms)`, `progress(key)` and `eased(key)`:

- A setter or `push()` calls `tween()`. The canvas then redraws until the transition ends, and goes idle after it.
- `draw()` reads the progress and draws the state in between.
- A new trigger restarts the clock. The view uses the state it drew last as the new starting point, so a new sample retargets a running transition instead of waiting behind it.
- Durations scale with `DIALECTS[dialect].dur`. `ease()` mirrors the three dialect easings in script, and `stepped` quantizes to five steps.
- Reduced motion, updates off and an offscreen canvas skip the transition, so `progress()` reads 1 at once.
- Frames that only advance a transition run at most 30 times a second, on a time grid that every canvas shares, so concurrent transitions fall on the same frames. A hover or a new sample still redraws at once.

The plots in `plots.ts` use it like this:

- `AxLine.push()` slides the trace left by one sample over 180 ms while the axes and tick labels stay put. The pen head stays at the right edge, and its y follows the value under that edge, so it draws the newest segment as the trace slides. End tags ride with their pen heads and change their number once, to the sample nearest the right edge. Without `min` and `max`, the y range rounds out to tick steps and changes only when the data leaves it or fills less than 55% of it, and then it glides. A new `data` with as many series and samples morphs from the values on screen.
- `AxBars` moves each bin to its new height over 250 ms. A growing bin draws its new segments white at the leading edge until the move ends, and an orange peak marker slides from the old peak bin to the new one. The `live` sample drifts the two peaks every 1.4 s, so the whole distribution moves together.
- `AxHeat.push()` slides the field left by one column over 220 ms, in whole pixels, so the 1 px gaps stay even. The new column arrives lifted 30% toward the text ink, with a hairline on its left edge, and steps down to its values in three steps over 360 ms.
- `AxScatter` with `live` draws a point out of its cluster's centroid every 1.5 s. The point starts as a 3 px white mark in a 9 px bracket on a knockout square, trails a short fading trace, and then settles to its cluster's ink. Another point shrinks back into its centroid. The resting points are kept in a `layer()`, so an arrival redraws one moving mark over a copy of the rest.
- `AxTimeline` takes a `step` attribute, the samples the playhead advances per tick. The demo uses 3 samples every 0.1 s.

### Text helpers

`motion.ts` gained two helpers, both run from one ticker subscription that ends with the last job:

- `decode(node, text, scramble?)` resolves text from the left through random glyphs, each from the alphabet of the character it replaces. It takes six 40 ms steps, scaled by the dialect, and holds the width of the final text. Only the characters in `scramble` change, so the table decodes a status code's digits and keeps its letter.
- `countTo(node, value, format)` counts to a new value over 400 ms when it jumps by more than 5%. Smaller changes go through `setNum()` and get the digit tail.

### Table

`table.ts` and `ax.css` changed as follows:

- Number cells write through `countTo()`, so changed digits get the digit tail. The old green and red cell tint on number cells is gone, since it doubled the digit tail and cost repaints.
- A delta keeps neutral ink. Its arrow and its up or down color show only for the nine data ticks after it changes.
- A `bar: true` column draws a faint bar from the cell's right edge under the digits, as long as the value's share of the column's range over all rows. The bar is a flat pseudo-element, because a gradient background cost about two points of load on the data tab.
- `groupBy = { key, noun?, stat? }` inserts subhead rows with the group's name, its row count and one summary of a num column (median, mean, sum or max). The summary counts on change. Sorted by another column, the groups follow their first rows, so the top row is the top of the whole sort.
- A status change runs a sequence:
  1. The pip flashes white for 240 ms.
  2. A 2 px rail in the new status color grows down the row's left edge and fades out over 2 s on the data clock.
  3. The code's digits decode.

  A row that changes status twice within a second gets only the pip flash. The `sample` loop raises a row to alert when its load crosses the alert share, clears it when it falls back, and now and then toggles ok and warn.
- Sorting and filtering move the visible rows from their old places with FLIP transforms over 240 ms. A row that passes others dims to a 22% ghost on the way, so crossing text overlaps only faintly and the table stays full. Rows that come into view fade in.
- `seg` cells change in place and light their new cells one after another from the old level, as `ax-seg` does.

### Data tab

In `demo.ts` and `sections.html`:

- The registry is grouped by region, with the median latency in each subhead, and its region column is gone.
- Rows and Latency have bars.
- The load meters keep their red alert share but lose the amber warn share, so color on the table means a change or a status.
- The scatter is live, the playhead steps three samples per tick, the line gets a sample every 0.6 s, and the bars use the grey-blue series ink, so their white leading edge reads.

`ax/README.md` and `ax/COMPONENTS.md` describe the new methods, attributes and behaviour.

## What was left out

- **The scatter orbit.** The plan asks for points that circle their homes. The first version did this at 15 Hz, and at panel size it read as fuzz on the cluster edges rather than motion, while it kept P2 redrawing for as long as live data was on. The arrivals carry the panel's motion instead.
- **Brainstorm extras outside the plan's list:** the line's afterglow and threshold events (data §5), hot brackets on the heat map (§7), the CDF ghost (§6), the expanding instrument row (§3), and crossing flashes on the timeline playhead (§9). pi named the playhead crossings as the largest remaining gap on the tab, and they fit plan 02 or a follow-up better.
- **Train, Perf and Sim.** These apps draw their own canvas classes and use no `AxLine`, `AxBars` or `AxHeat`, so they gain no plot transitions without changes to their own code. The primitive is on `AxCanvas` for them to use. Perf and Sim set their table rows once, so only the number formatting and the sort moves apply to them. Their load is unchanged within noise.
- **The overview track** under P1 still steps with each sample instead of sliding.
- **The spark column** stays, at half stroke strength. pi still reads it as the busiest texture in the table, but the plan does not cover it.

## Load

`BASE=http://localhost:5301/ node tools/ax_load.mjs demo2 train perf sim`, at 1440 x 900, task and script time as a share of the main thread over 5 s.

Before, at `6ed7361`:

| | demo2 | train | perf | sim |
|---|---|---|---|---|
| live off, task | 1.5% | 2.3% | 1.8% | 2.0% |
| live on, task | 9.3% | 19.3% | 1.1% | 16.6% |
| live on, script | 2.1% | 14.8% | 0.2% | 12.6% |

`6ed7361` again, measured on the same server just before the final run, to show the spread between runs:

| | demo2 | train | perf | sim |
|---|---|---|---|---|
| live off, task | 1.2% | 1.0% | 1.1% | 1.1% |
| live on, task | 8.5% | 18.0% | 1.2% | 13.9% |
| live on, script | 1.8% | 13.8% | 0.2% | 10.6% |

After, at the final commit:

| | demo2 | train | perf | sim |
|---|---|---|---|---|
| live off, task | 1.5% | 1.0% | 1.2% | 1.1% |
| live on, task | 10.6% | 15.9% | 0.8% | 15.0% |
| live on, script | 2.4% | 12.1% | 0.1% | 11.6% |

Single 5 s runs of demo2 with live data on vary by about two points, so demo2 was also measured three times over 8 s (`SECS=8`). The base commit gave 9.6%, 8.7% and 8.8% (mean 9.0%). The final commit gave 10.7%, 10.7% and 10.4% (mean 10.6%), a gain of about 1.6 points, inside the 2-point budget. With live data off, every tab stays at the 1 to 1.5% the base commit shows with this tool.

The table's repaints made up most of the cost. Before the last round, demo2 measured about 14% over 8 s, with the table feed alone at about 11% against 7% on the base commit. Most of that came from the number-cell tint, which stepped a background on every changed cell for nine ticks on top of the digit tail, and from bar gradients repainting with each cell. Dropping the tint and drawing bars as pseudo-elements brought the table back to about its base cost. The 30 Hz cap and the scatter layer took about a point of script time off the canvases.

## Checks

- `npm run build` passes, with its type check.
- Reduced motion (`prefers-reduced-motion: reduce` through `Emulation.setEmulatedMedia`): over 3 s on demo2, no transition starts and each canvas draws once per data arrival. Decode, FLIP and the seg, pip and rail animations are off.
- Live data off: no canvas draws at all over 3 s, and the table and plots hold their last state.
- Updates off: no transition starts, and canvases draw once per data arrival.
- P1, P4 and the print palette P2 were captured with live data. The heat landing lift prints as ink on P2 and as a dark step on P4, and the halftone fills on P2 are unchanged.
- Perf and Sim tables render as before.

## Capture sheets

Copies of the most telling sheets are next to this report:

- `docs/plans/reports/01-data-morph/idle-sheet.png`: the whole tab over 3.5 s. Each live panel differs between frames: rows and digits tick in T1, P1 slides, a point arrives in P2, the P3 peaks move, the P4 and P6 playheads advance, and a P5 column arrives.
- `docs/plans/reports/01-data-morph/status.png`: a status change from W20 to H91 at 2x: pip flash, red rail down the row's edge, digit decode and the load meter lighting its new cell.
- `docs/plans/reports/01-data-morph/heat.png`: a heat map push at 2x: the slide, the lifted column with its edge hairline, and the three steps down.
- `docs/plans/reports/01-data-morph/scatter.png`: a scatter arrival at 2x, with the bracketed point easing out of the CL-B centroid.

The full capture sets, including boot and interaction sheets and the sort strips, are in the session scratchpad under `night/01-cap/`, which may not last.

## Review rounds with pi

**Round 1.** pi found that the tab moved everywhere at once with no contrast, and listed the worst points:

- the scatter orbit read as static and broke the idle-cost rule
- the FLIP sort smeared crossing rows
- sorting a grouped table by latency showed only the first group
- the heat column landed nearly white and hid its values for half of every cycle
- the bars wandered without meaning, and their white leading edge vanished against white bars
- the Δ arrows and the spark column still read as a ticker, and the Rows bars looked like stray chips
- the status decode passed through codes such as J46

Changes after round 1:

- The orbit came out, and arrivals got a bracket.
- Groups follow their first rows under a sort, and crossing rows fade.
- Slides were shortened and the heat lift reduced.
- The bars drift less often with larger steps, use the grey-blue ink and gained a sliding peak marker.
- Δ arrows show only during the change tail, bars grow from the right, sparks are dimmer, and the decode keeps the code's letter.
- End tags change their number once.

I declined replacing FLIP with a fade and re-deal, since the plan asks for FLIP and a sort is a click rather than a moment of reading. I also declined moving the rail onto the status cell, since the plan puts it on the row edge with the selection edge, and restoring the warn color on load meters, since the plan limits table color to changes and status. pi had reported end tags detached from their lines, but 2x strips showed them attached throughout.

**Round 2.** pi accepted the declined points on the rail, the warn color and the tags, and withdrew the re-deal request as mostly met. New points:

- fully faded rows emptied the table for about 200 ms
- the scatter arrival and the heat landing could not be seen in the strips
- the status code seemed to lag its color
- P1 was in motion 44% of the time and drew the eye

Changes after round 2: moving rows keep a 22% ghost, the scatter bracket sits on a knockout square, the new heat column gained an edge hairline, the table pip flash was shortened to 240 ms, and the line slides over 180 ms with a sample every 0.6 s. Measuring the code's computed color showed alert red from the first frame. A 3x strip confirmed it, so the paler look in the 2x strip came from the white pip next to the code. I left out the timeline crossing flashes as outside this plan.

**Round 3.** pi found nothing broken and no fixed decision broken, and called the remaining points minor: a brief ghost overlap during a sort, a small bracket at 1x, and a one-frame edge hairline. The load work after round 3 changed no motion pi reviewed. It dropped the number-cell tint, which no round had commented on, and redrew the bars with the same geometry.
