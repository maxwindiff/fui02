# Process references

Each brief here studies one video or reel. It notes how the screens were built and draws lessons for VX and AX. The videos live in `references/process/` (ignored by git), and every brief starts with a contact sheet of 36 frames across its video and the original URL. The sheets are ignored by git like the other doc images. Palette is left out of the lessons on purpose, because the toolkits' colors are our own choice.

## Film UI reels

These set the bar for detail density. `oblivion-gfx.md` is the benchmark.

- `oblivion-gfx.md`: GMUNK, Oblivion. Photo base under a two-layer grid, status rows that each carry their own mini-chart, layered plots.
- `tron-ares-computer-vision.md`: GMUNK, TRON: Ares. Persistent edge chrome with an escalating countdown, quadtree subdivision, dossier tags with fans of leaders.
- `bladerunner2049-ui.md`: Territory, Blade Runner 2049. State marks per cell, brightness ramps, accent tips on ladder ticks, doubled step lines.
- `martian-ui.md`: Territory, The Martian. Range bars under values, strokes that change weight at the value, plots drawn like textbook figures.
- `guardians-ui.md`: Territory, Guardians of the Galaxy. A tiled module kit, a hero ring with a different mark type per band, recycled index strings.
- `ghost-in-the-shell-concepts.md`: Territory, Ghost in the Shell concepts. Forms built from small marks with their own brightness, doubled strokes with dim back copies.
- `age-of-ultron-gfx.md`: Cantina, Age of Ultron. Ghost copies behind big readouts, ring stacks, mirrored layouts.
- `enders-game-ui.md`: Ash Thorp, Ender's Game. Values in two type sizes, opacity at the reveal front, ranking rows with three kinds of mini-chart.
- `iron-man-3-hud-process.md`: Cantina, Iron Man 3. Visible build passes from proxy boxes to lit wireframe, value plates that slide along a ladder.

## Tool timelapses

These are lighter in detail. The part of them worth keeping is the idea of a parts library.

- `hologram-terrain.md`: Houdini terrain, with every layer derived from a single noise field.
- `illustrator-fui-elements.md`: three Illustrator parts. A ring made by bending a flat strip, a background grid from a dimmed pattern tile, and a data window drafted in grayscale and tied to the ring by a leader line.
- `hud-design-timelapse.md`, `hud-speed-design.md`, `concept-to-ue5-ui.md`: building a parts catalog first, then composing screens from it.

## Techniques across the film reels

- **Brightness varies inside a mark.** Grids come in a major and a minor layer. Outlines dim step by step. Rows, segments and dots each get their own brightness. Ticks have a bright body and a short accent tip. Strokes thicken or brighten past the value point.
- **Small charts multiply.** Status rows, ranking rows and dossier tags each carry a glyph-sized chart, and the kind of chart varies from row to row.
- **Every value has a second readout.** Range bars, bracketed units, half-size decimals and corner micro codes on value plates add a second number or state next to the main one.
- **Depth comes from copies.** Dim offset copies sit behind big readouts. Dim back copies run beside bright strokes. Ghost trails follow icons.
- **Chrome persists and recycles.** Edge frames, index strings and header skeletons repeat across screens while the center content changes.
- **The accent is punctuation.** A second hue covers a few dots, tips, slivers or cells per component, and never an area.
- **Filler text is real text.** Scraped HTML, crash dumps and software error logs fill the micro-text blocks at low brightness.
- **Reveals show their front.** Headings stop mid-word, the newest row is nearly invisible, and a staircase front splits states during a scan.
