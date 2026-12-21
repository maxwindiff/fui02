# Process reference: Oblivion GFX UI/HUD montage

![Contact sheet: 36 frames across the video](oblivion-gfx/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=j3r4GE1KDtk (local copy `references/process/TheCGBros - CGI & VFX Breakdowns： ＂Oblivion： GFX UI⧸HUD Montage＂ by - GM [j3r4GE1KDtk].mp4`). The montage runs 155 s with no narration. It strings together finished screens from Oblivion (2013) by GMUNK and the Oblivion GFX team: the Light Table, the drone console, the bubbleship HUD and the bike HUD, cut with film footage of the same screens. The video shows no software, so the notes below describe the screens as built objects. Where a note covers how a screen was made, it is inferred.

This is the strongest reference in `docs/process/` for detail density. Almost every region carries a second and third level of detail when a viewer looks closer, and that detail varies in opacity and brightness so that it stays legible.

## How the screens are built

1. **Photographic base layer: the Light Table map.** A satellite image of terrain sits in a stepped, pixel-cell outline on black. The image itself is only the bottom stratum. On top of it:
   - The grid has two layers. Major lines are bright hairlines with small square brackets at every intersection. A much fainter minor grid of dots and short crosses fills each cell. The two layers differ in opacity, so the major grid reads first and the minor grid only as texture.
   - Row letters A to G and column numbers 1 to 13 sit on the major lines and interrupt them. The lines stop short on each side of every letter, so the labels replace a stretch of line and are never drawn over it.
   - The outer frame is a set of bracketed rectangles offset from the image edge, with corner marks and short tick extensions.
   - The header pairs an orbital icon (a ring of dots with one red dot) with the TETVISION wordmark between two rules with end ticks. TOUR 3636 sits at the other end with its own small two-tone triangle icon. Tiny coordinate text fills the top right corner.

   ![Light Table map: photo base, two-layer grid, lettered axes and side columns](oblivion-gfx/02-map-light-table.jpg)

   ![Header and grid close up: orbital icon beside TETVISION, bracketed intersections, faint minor dots, letters cutting the major lines](oblivion-gfx/03-map-header-grid.jpg)

   - The bottom edge carries a strip of small readouts. A MID/MAX/LOW HEIGHT legend hangs off a vertical ruler on elbowed leaders, each ending in a tiny colored square. SURFACE ELEVATION DATA is a double row of segmented blocks in several tints over a numbered scale. GS/LON/TFC rows are bars of different lengths and brightness, and one short accent segment sits among them. A warning triangle icon sits beside them, along with a small key-cluster glyph centered under the map.

   ![Bottom strip: height legend on leaders, segmented elevation rows, GS/LON/TFC bars and the triangle icon](oblivion-gfx/06-map-bottom-strip.jpg)

2. **Status columns with mini-visualizations.** Narrow columns flank the map. Nearly every row pairs a label with a small drawing:
   - Left column: a large logo with ONLINE and a timer, a portrait with a mirrored voice-feed waveform, TECH Nº 49 with a slider and a 75/62/15 Y/G/R matrix, drone patrols/engaged/downed with three pill-shaped icons in different states, RESOURCE GATHERER with a dot column and a 3D-shaded icon, RADIATION ZONES with a hazard glyph and a tiny level bar, then COMMAND OFF/ON with toggle icons and a bar sparkline.
   - Right column: FEEDS and DATALINKS 3, a MAIN MAP thumbnail drawn as contour lines with red dots, a TET CAM half-dome with flagged markers, a SHIP CAM lens-ring dial with AF/MF and three small mode buttons, and a SKYTOWER rotation schematic with a 90° arc. L/R ROTATION sits between two sets of graded bars at the bottom.
   - Every row has the same frame: a rule above and a rule below, each with end ticks, and a line of micro text under the lower rule. Keys are dim and values bright. Inactive words (DRONE, OFF) drop to a gray, while the active word stays at full brightness.
   - The mini-visualizations differ from each other in kind. The columns include a waveform, a slider, a matrix, contours, a dome, a dial, a schematic and bars, and almost none of them repeat.

   ![Left status column: each row pairs a label with its own small drawing](oblivion-gfx/04-left-status.jpg)

   ![Right FEEDS column: contour thumbnail, dome, lens dial, rotation schematic](oblivion-gfx/05-right-feeds.jpg)

3. **Overlays on the map.** Later states of the map add layers without removing the base:
   - A hatched band follows the stepped outline of the terrain. It is a thick diagonal hatch, translucent enough that the photo shows through.
   - A data window opens over the center with its own header row (UNKNOWN Rx, SIGNAL DATA, a filled DECODE tag, MORSE CODE Zx, X1 177). It holds a plot, a large letter readout (A, then AR), a dot-matrix text line (ANOTHER DAY IN PARADISE) and a footer with LONGITUDE/LATITUDE inputs and EXT rows.
   - The plot is a stack of bands built from irregular, torn spikes. Most of the bands are in a single hue at several brightness levels, from near white to deep. A second hue appears only in a few slivers, and the bands overlap at partial opacity, so the stack reads as having depth. In the close-up the band breaks into blocks of slightly different tints along its length.
   - The dot-matrix line has a cell grid behind each character. The current character is highlighted as a filled cell, and short dashes under each word read as a progress track.

   ![Map with hatch band and signal-data window open](oblivion-gfx/07-signal-window.jpg)

   ![Signal band close up: tinted blocks, a small accent sliver, dot-matrix text with per-cell highlight](oblivion-gfx/08-signal-band.jpg)

4. **Analysis desk: a grid of instrument panels.** A full-screen desk tiles panels such as PRESSURE, TET SYSTEM, DATA STATUS, WIND SYSTEM and VELOCITY VECTOR. Every panel sits under a header rule with a title, a code and a value (K7 226, DXC Nº 49, 49 749).
   - The panels mix many kinds of visualization: a thick segmented ring with a pointer tab, a radial scatter of short arc segments in mixed tints and lengths, a half-disc of concentric bands, a triangle fan, bar fields and empty bracketed boxes.
   - Small paragraphs of micro text with highlighted words fill the gaps, as do rows of tiny dots and short bars. These keep every gap populated at a low brightness.
   - The rules carry end ticks and dot stops. A two-tone progress rule (one hue, then the accent hue) runs under a header.

   ![Analysis desk: panel grid with ring, radial scatter, band half-disc and triangle fan](oblivion-gfx/09-status-desk.jpg)

   ![Status close up: header rules with end ticks, a two-tone rule, micro text blocks, radial arc scatter](oblivion-gfx/10-status-closeup.jpg)

5. **The VELOCITY VECTOR plot.** This plot shows most clearly how a simple chart becomes rich:
   - Nested triangle outlines share the base corners AC and AN. Their apexes step down toward the filled area, and each outline is a little dimmer than the one outside it.
   - The fill is a fan of wedges from one corner. Each wedge has its own opacity, and a gradient runs inside each wedge, so the solid shape reads as layered glass.
   - A handful of small accent-colored dots sit on the outlines, at most two or three per plot.
   - Long parallel hairlines run from the triangle edge to the panel edge and end in small dots. Two short horizontal callouts start as a thick dark bar and continue as a hairline to a value (4 207), which gives the hairline a fat end.
   - A column of micro text runs down the left side, with small values beside it, and a dot grid covers the background. Tiny labels mark the vertices (Ax, AC, AN), and a footer row holds three small square buttons.

   ![VELOCITY VECTOR: nested outlines, graded wedge fan, accent dots, fat-ended callouts, side text feed](oblivion-gfx/11-velocity-vector.jpg)

6. **Repeated modules: the drone console.** The console tiles a single module many times. Each tile holds a line-art drone, a three-digit ID (150 to 199), a small ring gauge and a bar histogram. The large numbers are the loudest element, with tiny labels between them. The structure stays identical while the contents vary a little from tile to tile.

7. **Staged gauge build: the bike HUD.** The montage shows the same gauge in three consecutive states, which reads as a wireframe-to-final sequence.
   - Skeleton: two bright arcs, two empty boxes, two short tick arcs.
   - Structure: concentric rings, an artificial horizon with a center ring, a dot grid, ladders, and scales with boxed numbers.
   - Final: labels (FORCE, HOLD, ARM, RAD), new values and small header marks.

   ![Gauge skeleton](oblivion-gfx/12-gauge-skeleton.jpg)

   ![Gauge structure](oblivion-gfx/13-gauge-filled.jpg)

   ![Gauge final](oblivion-gfx/14-gauge-final.jpg)

8. **Cockpit HUD on a grid.** The bubbleship HUD starts from a fine square grid and a trapezoid frame in hairlines. A few thick strokes mark the corners and the reticle, and waveform strips flank the frame.

   ![Cockpit HUD: hairline trapezoid on a fine grid](oblivion-gfx/01-hud-grid.jpg)

9. **On camera.** Many shots are close-ups with a shallow focus, and a rack focus pulls out a single readout (LATITUDE INPUT -66.481079). Blurred rows of lights in front of and behind the focus plane show that the screens were composited in depth.

## Lessons for VX and AX

Palette is left out on purpose. Colors for the toolkits are our own choice, so the lessons below cover structure, density and luminance only.

- **Give every region a second and third level of detail.** A region in Oblivion reads at three distances: the shape, then the labeled structure, then micro text, ticks and dots. An AX panel should hold up under a 2x zoom crop in the same way, and the critic could check exactly that.
- **Grade the opacity inside a single element.** Grids come in a bright major layer and a faint minor layer. Triangle outlines dim step by step. Wedges in a fan each get their own opacity and a gradient. AX already uses an opacity ladder. These screens apply it within a single mark rather than across marks.
- **Interrupt lines with labels.** The grid letters cut gaps into the major lines. In SVG, axis labels could carry a background-colored knockout or split the line into segments.
- **Give each status row its own small drawing.** The columns pair almost every label with a unique mini-visualization. An AX rail could adopt this as a rule: each key/value row gets a glyph-sized chart of its value, such as a dial, a pill state, a contour, a dome or a sparkline, and these vary in kind.
- **Treat a plot as a layered object.** A rich plot combines nested outlines, a fan or stack with graded fills, a few accent dots, hairline leaders with fat ends, a side text feed, vertex labels and a background dot grid. This list could serve as a checklist for an AX hero plot.
- **Use the accent sparingly, as punctuation.** A second hue shows up in two or three dots, one sliver of a band or one segment of a rule, never as an area. Whatever palette we choose, the accent budget per plot can stay this small.
- **Make the rules into objects.** Rules carry end ticks, dot stops, two-tone progress segments and micro text under them. A single AX rule component with these options would give every header and row frame this finish.
- **Fill the gaps at low brightness.** Micro text paragraphs, dot rows and short bars keep empty space populated without competing with the content. This counts as texture made from data-like marks, and it does not need a pattern fill.
- **Reuse one module and vary the data.** The drone tiles and the two map states (TOUR 3636 and 1642) keep the structure fixed and change the values.
- **Build in stages.** The gauge states (arcs, then rings and grids, then labels) can serve both as a boot sequence for `fui-motion-design` and as screenshot checkpoints for the critic.
