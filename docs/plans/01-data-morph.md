# 01 Data morph

Every live view in AX swaps one still picture for the next when data arrives. In the references, data arrives as motion: a trace slides, a bar grows segment by segment, a cell warms up. This plan adds that to the toolkit, then uses the data tab (`#demo2`) to make the series table stop looking like a stock ticker.

Sources: `brainstorm/data.md` §1, §2, §4, §5, §6, §7, §13, and `brainstorm/general.md` P1, P5, P8.

## Build

1. **A tween primitive** in `core.ts`. Data setters on `AxCanvas` subclasses keep the previous values and a start time. While progress is under 1, `draw()` interpolates and the canvas invalidates on the ticker. At 1 the canvas goes idle. Easing and duration come from the dialect, and progress is 1 under reduced motion or with updates off.
2. **Plots** in `plots.ts`:
   - `AxLine` slides the trace by a fractional sample as each sample arrives, and the pen head draws the newest segment as it goes (data §5). End tags slide to their new values.
   - `AxBars` interpolates bin heights. Segments light bottom-up when a bin grows (data §6).
   - `AxHeat` fades the new column in from a bright step to its value in three steps (data §7).
3. **Text helpers** in `motion.ts`:
   - `decode(node, text)` resolves a short value or code through random glyphs from its own alphabet in about 40 ms steps, for at most 240 ms. The width stays fixed.
   - `countTo(node, value)` counts a number to its new value when the jump is larger than a digit tail can show (general P5).
4. **Table** in `table.ts` and `ax.css` (data §2, §13, §4):
   - Number cells write through `setNum`, so changed digits get the digit tail.
   - Δ% stays in neutral ink and shows its up or down colour only while the cell's `data-age` is counting down.
   - An optional `bar` flag on a numeric `Column` draws a faint share-of-range bar behind the value with a CSS gradient.
   - An optional `groupBy` on `AxTable` inserts subhead rows with the group name, the row count and one summary value.
   - A status change plays a short sequence:
     1. the pip inverts;
     2. a rail grows down the row's left edge in the new status colour;
     3. the code decodes.

     A row that flaps twice within a second gets only the pip blink.
   - Sorting and filtering move rows to their new places with FLIP transforms instead of rebuilding in place. This covers the visible rows only.
   - `seg` cells light cell by cell from the old level, like `ax-seg`.
5. **The data tab** in `demo/sections.html` and `demo.ts`: group the registry by region, turn on the bars for latency and rows, and give the scatter (P2) slow data motion so it isn't the one frozen panel (data §8, the orbit and spawn part only). Speed up the timeline playhead (P4) so it visibly moves.

## Out of scope

Cross-panel lock-on on the data tab belongs to plan 02. The tab-entry assembly belongs to plan 07.

## Done when

- The idle sheet for `#demo2` shows every live panel in motion between frames, while text stays sharp in every frame.
- Train, Perf and Sim pick up the plot tweens with no change to their own code, and their load stays inside the budget in the README.
- The table reads as a grouped registry. Colour on it appears only for changes and for status.
