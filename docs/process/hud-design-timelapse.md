# Process reference: HUD design in Illustrator

Source: https://www.youtube.com/watch?v=Tw6bm0H7Zww by Zach Woolfork (local copy `references/process/Zach Woolfork - Design With Me ⧸⧸ FUI HUD Design Lofi ⧸⧸ 3-hours Timelapse S [Tw6bm0H7Zww].mp4`). It runs 9:33 and covers about 3 hours of work at roughly 20x. The tool is Adobe Illustrator 2022, with a webcam inset of the author at the bottom left. The captions only carry "[Music]", so everything below comes from the frames. The video ends before any color or animation is added.

## Build order

The author drew black 1 pt strokes on a white artboard over a fine grid, with no fills. The work is vector line art only, in two layouts of the same HUD.

1. **Setup.** The author opened an older document of his own, `UI Assets_7-6-22.ai`, and a new `HUD_DESIGN_001.ai` beside it. The layers started as `Back`, which holds locked rectangles, guides and two linked reference images, plus empty `Layer 1` and `Layer 3`. Later they were renamed `HUD`, `ASSETS` and `Back`, so the loose parts live on `ASSETS` and the composition on `HUD`.
   - The first minutes went to browsing: a file dialog, a sheet of small reticle icons, a Spotify playlist for music, and a sheet of earlier work with dials, rings and panels.
2. **Center reticle.** On red crosshair guides the author drew a square, rotated a copy 45 degrees to make a diamond, added a circle with a crosshair inside it and long thin axis lines through the center. Short ticks at the diagonals came last.

   ![The reticle built on centered guides, with the layer list and linked references](hud-design-timelapse/01-reticle-guides.jpg)

3. **Side brackets.** Pen-tool paths made a tall bracket on each side, with angled caps at top and bottom. A second, shorter vertical line sits just inside the right bracket. The pieces were drawn at 100% zoom on the grid and mirrored to the other side.

   ![Reticle and the first bracket pair at 100% zoom](hud-design-timelapse/02-reticle-brackets.jpg)

4. **Small marks.** A chevron run (`>>>>`) was drawn and parked off to the side of the artboard, along with the reticle icon. These are loose parts on the pasteboard, to be placed later.
5. **Pause for research.** For about 40 s of the video the author held the layout and looked at other work. He browsed a portfolio page for the film "Tau" and a showreel, then opened a file with a tier plan labeled "TIER 2" and sheets of HUD layouts. He sketched on paper in a notebook between steps, and the webcam shows the pen moving there.
6. **Asset library.** The author opened a file of past work and its Libraries panel (`Nexus Event`, `MDG Palette` and others). It holds rows of stroke patterns: tick rulers, lattices, barcodes, dashed bars and hatching. He copied from this sheet instead of redrawing.

   ![A sheet of reusable stroke patterns beside the Libraries panel](hud-design-timelapse/03-asset-library.jpg)

7. **Second layout.** A new artboard started from an empty diamond. The author turned on Rulers and Guides from the View menu, drew the diamond with an inner circle, and added short horizontal rules to the left and right of it. Square brackets and a small square-in-square endpoint followed. The selection color was green while he edited.

   ![The second layout begins with a diamond on guides](hud-design-timelapse/04-second-hud-start.jpg)

8. **Frame lines.** Long diagonals ran from the corners toward the center, with short horizontal stubs above and below and two long vertical rules at the sides. The lines stop short of the center, so the middle stays empty around the diamond.

   ![Center cluster with corner diagonals and side rules](hud-design-timelapse/05-second-hud-lines.jpg)

9. **Arcs.** Large circles were drawn so that only their left and right edges show. The artboard crops them, which gives long thin arcs behind the cluster. Their stroke is lighter than the rest. Strokes dropped to 0.25 pt and 25% opacity for these.

   ![Large arcs crossing the artboard behind the cluster](hud-design-timelapse/06-arcs.jpg)

10. **Variants.** The layers became `HUD1` and `HUD2a`, and the author duplicated the artboard into several versions. These compare the first layout (reticle and brackets) with copies of the second layout side by side. At the end some strokes were tinted green and orange to test color.

    ![Artboards for HUD1 and HUD2a side by side](hud-design-timelapse/07-variants.jpg)

## Lessons for VX and AX

- **Start from one centered anchor.** Both layouts grew out from a single reticle or diamond on crosshair guides, and every later part was placed against those guides. An SVG hero in AX can do the same with a single origin and a few named offsets.
- **Draw in monochrome first.** Everything was 1 pt black on white with no fills, so weight and spacing decided the look. Color came at the very end and only as tints on a few strokes. A VX or AX layout is easier to judge when the first screenshot uses one hue and one stroke width.
- **Use stroke weight and opacity as depth.** The arcs were 0.25 pt at 25% opacity, while the cluster stayed at 1 pt. A background tier of hairlines gives depth without any texture, and it is cheap in SVG.
- **Leave the center empty.** Diagonals, rules and stubs all stop short of the middle. A HUD for a data view needs the same gap, so the main chart or reticle keeps its room.
- **Keep a library of parts.** The author reused ruler ticks, lattices and barcodes from earlier work. A shared set of SVG pattern defs in the toolkits would work the same way, so new screens start with parts and not blank paths.
- **Mirror and duplicate.** Brackets, stubs and diagonals were drawn once and mirrored. In code, one `<use>` with `scale(-1,1)` does this and keeps both sides in sync when a part changes.
- **Compare variants side by side.** The author kept several artboards of the same HUD in view. The screenshot harness can render a layout and its variants into one contact sheet for the same reason.
- **Research is part of the loop.** About a tenth of the session went to references and paper sketches. This matches the repo's habit of writing briefs before building.
