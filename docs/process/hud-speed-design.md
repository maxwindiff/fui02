# Process reference: HUD speed design in Illustrator and Cinema 4D

Source: https://www.youtube.com/watch?v=UoyFG3AcPB0 by Michael Tierney (local copy `references/process/Michael Tierney - Ui Hud (Speed Design) [UoyFG3AcPB0].mp4`). It runs 173 s, is sped up by an unstated factor, and has no narration. Title cards name four stages: Initial Ideas, Vector Design, Design Development and 3D Composition. The tools are a pen and a squared Moleskine, Illustrator, Cinema 4D (the menu bar shows Octane) and a render viewer. The file name inside Illustrator is `Work Alongside Ash Thorp`.

## Build order

1. **Sketch a vocabulary of icons.** The author drew on squared paper with a fine pen. Each mark was small, a few grid squares wide, and drawn one after another into a growing cluster.
   - The marks were dot matrices, hatch blocks, nested squares, corner brackets, ticked rulers, small triangles and arrows, circles with a center dot, and polylines with node circles.
   - Nothing was laid out as a screen. The page is a parts catalog.

   ![Dot matrix, hatch block and bracket icons sketched on squared paper](hud-speed-design/01-sketch.jpg)

2. **Redraw the parts as strokes.** In Illustrator the author placed a grey photo of the page in a corner as a reference and rebuilt each mark beside it.
   - The shapes were plain strokes with no fill, at 2 to 3 pt with round caps, on a visible light grid.
   - Repeated structure was built once and duplicated, for example a 5 by 4 dot grid, or nested squares scaled inward.
   - Hatching and vertical bar groups were copies of one line at a fixed step.
   - The result was a sheet of about 40 separate icons.

   ![The icon library redrawn as strokes, with the sketch placed as a grey reference](hud-speed-design/02-icon-library.jpg)

3. **Compose a layout.** The author moved to a 16:9 artboard with three layers named `guide`, `text` and `shapes`.
   - Icons were copied out of the library and scattered in clusters, with a ruler strip down the left edge and a thin frame line.
   - A white bar with wide-tracked monospace caps (`LOREM IPSUM DOLOR SIT AMET`) became the focal point. Small paragraphs of dummy text and dotted lines hang off the icons around it.
   - Dot fields and hatch blocks were stretched into larger patches to fill empty regions.
   - Later passes added many more icons until the board was dense, then the author inverted it to white strokes on black.
   - Near the end of this stage the author also tested a red fill, probably a color check for the 3D stage (inferred).

   ![The artboard with icon clusters, a ruler strip and the white title bar](hud-speed-design/03-layout.jpg)

4. **Turn the paths into geometry.** The Illustrator file was imported into Cinema 4D as splines. The object tree shows a repeated pattern of `Sweep` with a `Rectangle` profile (width 0.8 cm), a `Fracture` with a `Random` effector, a `Cloner` and a `Camera`.
   - The Sweep gave every stroke thickness.
   - The Fracture with Random split the swept shapes into pieces, which produced the broken, glitching clusters visible in the viewport.
   - The title text was built with `MoText` and a `Cube` as the bar behind it.

   ![Object tree with Fracture, Sweep and Cloner above the imported Illustrator layer](hud-speed-design/04-c4d-hierarchy.jpg)

5. **Color-code in the viewport.** Selected parts showed red in the front view, next to the MoText line and a dot field. A material list with black, white and red entries is visible, so the author mixed those three.

   ![Front view with red selected parts, the MoText bar and a Cube object](hud-speed-design/05-c4d-text-red.jpg)

6. **Render a still and check it.** A first test render showed the layout in pink and white lines on a dotted black grid. A later render added a grey haze and glow over the same layout.

   ![Render viewer at 1920 by 1080 with the layout as white lines on a dot grid](hud-speed-design/06-render.jpg)

7. **Animate the camera.** The final clip is a camera move across the same board. It starts on a flat view with the title bar centered and ends in a tilted view where the bar runs diagonally. It has strong motion blur at the start. A song credit was added at the top right. The video does not show how the keys were set (inferred from the finished clip).

   ![Final frame with the title bar tilted over the dense icon field](hud-speed-design/07-final.jpg)

## Lessons for VX and AX

- **Start from a parts catalog.** The author drew a library of small marks before any layout. A VX or AX toolkit can do the same with a sheet of SVG symbols, rendered alone and checked for consistency of stroke weight, before any screen uses them.
- **Keep one stroke vocabulary.** Every icon uses the same hairline-to-medium stroke, round caps and a small grid unit. That single rule makes 40 unrelated shapes read as one set.
- **Make density with copies.** Dot matrices, hatches and bar groups are one element repeated at a fixed step. In SVG these are `<pattern>` fills or `<use>` rows, so large dense fields cost little.
- **Pick one focal element.** A single white title bar among hundreds of thin icons anchors the whole composition. AX panels can reserve one filled, high-contrast element per view and keep everything else as line work.
- **Turn flat art into depth afterward.** Sweep, Fracture and Cloner turned the 2D board into a 3D piece, and the layout never changed. A web version could keep the SVG board as the source and add depth with CSS 3D transforms, a camera tween and a per-icon jitter, so the layout stays editable.
- **Break shapes on purpose.** The Fracture with a Random effector produces the glitchy, partially missing look. VX could get the same effect by masking random segments of strokes, driven by a seeded random so the pattern is stable between frames.
- **Avoid depending on 3D for the look.** The finished piece is mostly one flat board with a camera move, so most of its richness comes from stage 3, the composition. The same weight of effort in a web toolkit belongs in the layout generator.
