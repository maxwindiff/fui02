# Process reference: FUI circular element, grid and data window in Illustrator

![Part 01, circular element: 16 frames across the video](illustrator-fui-elements/00-contact-sheet-part1.jpg)

![Part 02, background grid: 16 frames across the video](illustrator-fui-elements/00-contact-sheet-part2.jpg)

![Part 03, data window: 16 frames across the video](illustrator-fui-elements/00-contact-sheet-part3.jpg)

Source: three time-lapses by Evgeny Rodygin, with local copies in `references/process/`:

- Part 01, circular element: https://www.youtube.com/watch?v=z6UP1KQapl8
- Part 02, background grid: https://www.youtube.com/watch?v=QLzh9SHOkQc
- Part 03, data window: https://www.youtube.com/watch?v=3J4aLaOl7WY

They were all recorded in Adobe Illustrator at 1280x720 with music only and no narration (the Part 02 `.vtt` holds only `[Music]` cues). The speed-up is not stated. The font in the Type panel is Blender Pro Medium.
- Part 01 `[z6UP1KQapl8]`, 10:00, "Creating Circular FUI Element".
- Part 02 `[QLzh9SHOkQc]`, 3:45, "Creating FUI Background Grid".
- Part 03 `[3J4aLaOl7WY]`, 3:46, "Creating FUI Data Window".

The three parts build one composite: a ring instrument, a tiled grid behind it, and a small data window with a leader line into the ring. All of it is flat vector work on a near-black green ground (`#141c1b` range) with one teal accent, a red accent and a gray-teal body.

## Build order

### Part 01: circular element

1. **Horizontal strip, not a circle.** Part 01 starts with a single long path on a dark artboard, kinked once at 45 degrees, in thin cyan (roughly 1.25 px stroke, opacity changed between 50% and 100%). Along it the author added short thick cyan segments, gaps, 2-3 thin vertical bars, small red squares and a dim gray-teal rectangle. The ring is drawn flat first.
   - Zoom swung between 66% and 400% while working, and the author nudged items with arrow keys and the alignment bar.

   ![The strip with a kink, thick cyan runs, tick bars and a K2 label](illustrator-fui-elements/01-strip-labels.jpg)

2. **Labels as modules.** Type was set in Blender Pro at 90% opacity: a short code (`K2`, `K7`, `M2D`, `R3`) in a dim rounded box with a red notch on its left edge, plus tiny `STATE: RUN`, `12:017` and `ST-R MODE: DEFAULT` captions. Boxes carry a 1 px red outline while selected, and the text was recolored from the Color panel by hex or RGB sliders. The author copied the same module along the strip with different codes.
3. **Hatch swatch.** A rectangle was filled with a diagonal-stripe pattern from the Swatches panel at about 75% opacity and scaled down to a dim strip. Hatching is the one texture on the strip.

   ![A rectangle filled with the diagonal stripe swatch under the strip](illustrator-fui-elements/02-hatch-swatch.jpg)

4. **Select by type.** Before the next step the author used Select > Object > All Text Objects on the strip, apparently to handle the labels together (what followed is not visible). Alongside this the layers were reduced to a few (Layer 1 locked as the base, Layer 2 and 3 for the strip and the ring).
5. **Strip becomes a pattern brush.** The whole strip was selected, shown in red in the outline view, and dragged into the Brushes panel. The Pattern Brush Options dialog opened with Name `Pattern Brush 01`, Scale Fixed 100%, Spacing 0%, Fit set to Stretch to fit and Colorization None. This is inferred to be the step that bends the strip: the circle follows directly after.

   ![Pattern Brush Options with the strip in red behind it](illustrator-fui-elements/03-pattern-brush.jpg)

6. **Ring from the brush.** A circle path was stroked with the new brush. Several concentric circles, some with different strips, made the outer ring, inner arcs and dotted guides. The result appears in green in outline view, with `M2D`, `K7`, `R` and `02` labels now following the curve. The author then cut away and recolored sections: bright cyan for active arcs, dim teal for filled blocks, thin gray for guides.

   ![Ring in outline view with the strip's labels wrapped around the circle](illustrator-fui-elements/04-ring-wireframe.jpg)

### Part 02: background grid

7. **Corner frame for the grid cell.** Part 02 opens on the finished ring and then zooms into the center, drawing a green-selected square (about 143 px) for one cell. The author built it on a new layer from:
   - Outer path with rounded corners and gaps, drawn as thin lines in two teal values.
   - Corner brackets and small filled triangles in two corners.
   - Short vertical ticks beside the cell and a bold segment on one edge.
   - A centered 3x3 split of hairlines, with a square inset in the middle.
8. **Hatch fill in the cell.** A square with the diagonal hatch swatch was added at 15% opacity inside the cell, so the stripes barely register.
9. **Pattern from the cell.** The cell was selected and Object > Pattern > Make was used. The Pattern Options panel showed Tile Type Grid, Size Tile to Art on, H and V spacing 0 px, Copies 5 x 3 and Dim Copies to 70%. The author adjusted line positions inside the tile while the copies updated live, then pressed Done.

   ![Pattern Options on a grid tile with 5 x 3 copies dimmed to 70%](illustrator-fui-elements/05-pattern-grid.jpg)

10. **Fill a big rectangle and place it.** A large rectangle took the new swatch as its fill, and the circle was set in front of it. The tiles read as a faint plate behind the ring (layers 4 and 5 in the Layers panel).

    ![Ring over the tiled grid with five layers](illustrator-fui-elements/06-grid-behind-ring.jpg)

### Part 03: data window

11. **Data window.** Part 03 begins with filled white shapes on the dark ground, which act as a grayscale draft:
    - A header `DIV: [0-2]` with a small square, a vertical bar and a longer underline, plus a `STS: STABLE` caption above it.
    - A white ring under the header, cut with the Pathfinder panel (Shape Modes and Pathfinders are visible) into segments of three values: white, light gray and the dark ground.
    - Thin arcs and short ticks around the ring, and a center disc.
12. **Recolor and annotate.** The white ring was recolored into teal tones. Bright cyan marked the active segment, a red arc marked a limit, and value labels `-0.75`, `-0.25` and `0.25` were set at right, with the middle one brightest. The author spent time on spacing, mostly dragging labels with a live dX/dY readout.

    ![Data ring in teal with segments, a red arc and value labels](illustrator-fui-elements/07-data-ring.jpg)

13. **Join the parts.** The window was scaled down and placed inside the large ring, with a leader line (angle, then horizontal) running from a small square node to the `DIV` header. A rectangle selection at the end shows the author moving the window as a group to try placements.

    ![Composite: the grid plate, the ring and the small data window with a leader line](illustrator-fui-elements/08-composite.jpg)

## Lessons for VX and AX

- **Draw one strip, then wrap it.** The ring is a linear strip of ticks, labels and run segments bent along a circle. An SVG `textPath` plus `stroke-dasharray` on circles gives the same effect, and a polar transform could generate every concentric track from a single row definition.
- **Reuse modules with different codes.** The `K2 / K7 / M2D / R3` boxes are one component with a short code, a notch and a caption. A small label-module function with a code and state string would cover AX headers and ring callouts.
- **Keep a short material list.** The pictures use a single texture, a diagonal hatch. It shows up at 75% on a strip and at 15% inside a cell, so one SVG `<pattern>` at a few opacities would cover both.
- **Make the background grid a dimmed tile.** The grid is one cell repeated 5 x 3 with copies at 70%, which gives the plate its depth for free. A CSS or SVG pattern tile with a lower opacity on outer tiles imitates it.
- **Draft in grayscale, then color.** The data ring was blocked out in white, light gray and ground, and only then recolored. For AX widgets this suggests settling segment sizes and spacing before adding the accent colors.
- **Layer by role.** The Layers panel grows from 3 to 6 layers across the parts: base, strip, ring, grid, data window. Our screenshot harness can toggle matching layers to critique each on its own.
- **Leader lines tie small readouts to large forms.** The data window links to the ring through a short two-segment line with a square node. The same device would anchor AX callouts to chart elements.
