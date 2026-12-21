# Process reference: Blade Runner 2049 UI reel

![Contact sheet: 36 frames across the video](bladerunner2049-ui/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=H07HumKRQKE (local copy `references/process/TerritoryStudio - BladeRunner2049 ｜ UI Reel ｜ Territory Studio [H07HumKRQKE].mp4`). The reel runs 94 s with no narration. Territory Studio cut together its screens for Blade Runner 2049 (2017): the LAPD record terminals, the Spinner dashboard, the DNA archive in the records hall, the drone targeting views and a set of flat vector diagrams. Film footage of the same screens is cut in between. The video shows no software, so the notes below describe the screens as built objects. Where a note covers how a screen was made, it is inferred.

The reel works in two registers. Most screens were shot or treated as worn physical displays, with grain, bloom, color fringing and shallow focus. A smaller set is clean white vector work on black. Both registers encode state per cell or per row with small marks, and both keep large areas dark so that a few bright marks carry the hierarchy.

## How the screens are built

1. **LAPD record terminal.** A replicant file fills a CRT-like panel with a bright bezel glow along the bottom and right edges.
   - A strip of ten fingerprint cells runs across the top. Each print is a photo in a separate ruled cell, and the strip continues past the panel edge.
   - The left column is a key/value table: NEXUS8 N6DRV09817 as a header, then Incept Date 21 MAR 2019, Function Combat / Defence Prog, Physical state LEV B, Mental state LEV C, Date arrested 10/23/2053, Arrest number 30184, Charge Homicide, Murder count 11, Known associates Unknown, Offworld status active. Keys are left aligned and values right aligned, and every row has a separate underline. An empty row splits the table into groups.
   - The right column holds a front and side mugshot pair above a block of five dot-matrix paragraphs. In the paragraphs the first word of each line is a little brighter than the rest, so the block reads as text even though no word is legible.

   ![LAPD record: fingerprint strip, key/value table, mugshots, dot-matrix text](bladerunner2049-ui/01-record-screen.jpg)

   - Between the prints and the table, the designers placed a band of staggered cells. The rows are offset like brickwork, and the cells vary in width. Most cells are empty apart from a tiny dot in one corner. A few carry a mark: a single slash, a triple slash, a boxed square, a boxed slash and two small red crosses. The red crosses are the only second hue on the screen, and they cover a few dozen pixels.
   - A boxed M at the left and SN: RVA - 1:2 at the right head the band, and a vertical column of tiny characters runs down the rounded right edge.

   ![Mark band: staggered cells, corner dots, slash and box marks, two red crosses](bladerunner2049-ui/02-record-marks.jpg)

2. **Spinner dashboard: three screens on one frame.** The dashboard has three glass panels side by side, each with a rounded inner frame, a bright bezel and a red/cyan fringe on the outer edge. The panels share one layout and show different data.
   - Every panel has a small boxed icon in each top corner and a short filled tab beside the left one.
   - The left panel holds a stepped chart. A stepped line runs across the top as two traces, offset by a few pixels, which reads as a doubled exposure. Below it, short rectangular blocks step up and down across the plot. Each block has a bright top edge and a fill that fades downward, and many carry a color fringe on one side. Small time labels hang off the line on short leaders. Four tall bracketed frames divide the plot into columns.

   ![Spinner dashboard: three panels share one frame and layout](bladerunner2049-ui/03-spinner-trio.jpg)

   ![Stepped chart: doubled step line, graded blocks, time labels on leaders](bladerunner2049-ui/04-spinner-chart.jpg)

   - Under the chart runs a readout table. Each column has a header pair (TVE 1/2, TVE 2/2), a large value (67, 50, 37, 78), a footer pair (24556 DR) and a four-row block (ENGINE ALT / A-Engine to D-Engine, ENGINE SEC, UEO%, HPT%) with small numbers beside it. In the first two columns the text is printed twice with a horizontal offset, so the values look smeared. The last two columns are clean. A red warning triangle outline closes the row at the right.

   ![Readout row: header pairs, large values, smeared double print in the left columns](bladerunner2049-ui/05-spinner-table.jpg)

   - The right panel shows a point cloud of terrain under a fan of thin lines. The lines bend into a curve near the middle, so the fan forms a soft envelope. A faint hex lattice covers the upper third. A single horizon rule crosses the plot with two small bracket glyphs above it.
   - Tick ladders run down both sides. On the right ladder each tick has a bright body and a short red tip. A few floating bars have a bright core and a colored fringe at each end.
   - The lower corners hold readout pairs: a boxed glyph, a rule, a label (TVE 3/4, TVE 4/4) and a large number (19, 30, 54, 73). A short colored bar floats above each pair at a different length.

   ![Right panel: point-cloud terrain, bending line fan, hex lattice, ladders with red tips](bladerunner2049-ui/06-spinner-right.jpg)

   - In close-up the TVE glyphs are double chevrons inside a square outline. The glyph is brighter than its box, the rule under it is as bright as the glyph, and the TVE label below is dimmer than both. On the left side of the same screen the glyphs and labels drop to about half brightness, which marks them as inactive.

   ![TVE glyphs: bright chevrons in a dimmer box, bright rule, dim label](bladerunner2049-ui/07-tve-glyphs.jpg)

3. **DNA archive.** The records hall screens show base sequences in tall columns.
   - Each line is a run of two-letter pairs joined by hyphens (T-GA-CA-CT-GT-...), about fourteen pairs wide. Only GA, CA, CT and GT appear, so every line has the same texture.
   - Brightness rises down each column. The top lines are dim and thin, and the bottom lines are bright and heavier, which looks like a scan moving downward. Beside the focused column, the neighboring columns are so dense that they turn into a woven texture.
   - The column frame is chamfered. Where the frame steps inward at 45 degrees, a bright tab fills the notch. A small bar and a square mark one row on the left margin, and single dots mark rows on the right.

   ![DNA columns: two-letter pairs, brightness rising down the column, chamfered frame tab](bladerunner2049-ui/08-dna-columns.jpg)

   - The access sequence before it has three stacked fields: ACCESS, OFFICER and REQUEST..., each followed by a row of seven dots. A thin selection box steps down one field at a time. When it reaches REQUEST, the answer DeNA PRINTS appears in a lighter, thinner face than the labels.

   ![Access steps: dot rows under each field, selection box on REQUEST, the typed answer in a lighter face](bladerunner2049-ui/09-access-request.jpg)

4. **Serial number over a photo.** A grainy photo of a bone fills the frame. Two pairs of vertical hairlines and two horizontal hairlines cross it. A filled black triangle points down from the upper line. A black dot marks one crossing, and a black dot and a white dot end the lower line at the right.
   - The text reads MPLE 45-27 (cut off at the left) and SERIAL NUMBER N7FAA52318 in widely tracked dark caps. A small label in a lighter weight runs above the number. Inferred from the frame: the reveal runs as a cursor. A solid black block lies under the first characters, and an outline box is offset from it by a few pixels. The block's edge runs through the 7, so the left half of the 7 is white on black and the right half is black on the photo.

   ![Serial reveal: inverse block with an offset outline, the 7 split across the block edge](bladerunner2049-ui/10-serial-inverse.jpg)

5. **Grid mosaics.** A full-screen grid of cells builds the LAPD logo, and later a face.
   - The cells come in several states: an empty bright outline, a dim filled cell, a red filled cell and a red cross inside a bright outline. The LAPD wordmark is drawn as a double outline inside a dark cleared area, and the cells stop around it.
   - In the face scan the active band has thick bright cell borders and red crosses. Past the band, the same grid continues as thin dim lines, so the scan front is a brightness edge on a single grid. A single bright vertical rail runs through the dim part.

   ![Grid scan: bright active cells with red crosses, the grid continuing dim past the scan front](bladerunner2049-ui/11-grid-scan.jpg)

6. **Trajectory list.** A list panel alternates two kinds of rows.
   - Highlighted rows are filled pill bars in pairs. The left bar is short and the right bar is long, and the text inside is dark on the light fill (TRAJECTORY CALCULATION ERROR, inferred from the blurred text).
   - Plain rows are dim text (TRAJECTORY 0 74.389) with a dot at the right end. Some dots are filled and some are hollow, which gives each row a binary state.
   - A narrow margin at the right carries tiny paired marks and a downward triangle at the bottom. Above the list, several curves converge on a ringed node, and two short bright dashes float on a separate rule.

   ![Trajectory list: paired filled bars with knocked-out text, dim rows with filled or hollow dots](bladerunner2049-ui/12-trajectory-list.jpg)

7. **Flat vector diagrams.** The clean register uses white on black with almost no texture.
   - The reel opens on SYSTEM ONLINE inside about twenty concentric rings of equal stroke. Three small dots mark the innermost ring at roughly 120 degree spacing.
   - The orbit diagram is a large circle with a heavy stroke. Marks on the rim come in three sizes: small solid dots, a ringed node (a solid dot inside a ring) and a larger ring clipped by the frame edge. Thin gray vertical lines cross the circle at uneven spacing. Small triangles ride on two of them like slider thumbs, and a large solid triangle marks the center. A fan of hairlines runs from a rim node to a small triangle of three points labeled ノソテ (nonsense katakana). One rim dot carries a code, DCA-873-21. The rim stroke is several times thicker than the hairlines, and the hairlines are gray, so the circle stays the loudest element.

   ![Orbit diagram: heavy rim with dots in three sizes, gray hairlines with riding triangles, katakana labels](bladerunner2049-ui/13-orbit-diagram.jpg)

   - The warning version adds a thin second ring outside the rim, a fan of lines from the top node to every rim dot, an inscribed triangle and a small ringed target in the middle. Double horizontal rules cross the whole circle. WARNING / ESCORT UNDER ATTACK appears between them, flanked by two filled bars with slanted inner ends that point at the text.
   - Other diagrams in this register include a triangle tunnel made of nested triangles, where the outer triangle breaks into thick segments with gaps and the converging lines end in light flares. An aerial drone view in gray adds a target circle with two ringed nodes on its rim. Leader lines run from the nodes to triangles outside the circle, and the area inside the circle is overlaid with flat gray polygons.

   ![Warning diagram: double ring, line fan to rim dots, slanted bars beside the warning text](bladerunner2049-ui/14-warning.jpg)

8. **Treatment on camera.** Most of the colored screens were shown through a heavy optical layer. The reel keeps a letterbox throughout.
   - Color fringing splits bright edges into a red side and a cyan side. Bezels bloom along one edge.
   - Text is often printed twice with an offset. OFFICER KD6-3.7 / ASSIST ARRIVAL appears as two overlapping copies, bracketed by two short red vertical bars, with a long yellow rule below it whose left end is brighter.
   - Shallow focus blurs everything outside one band of the screen. Grain covers the dark areas, so they carry a faint texture.

## Lessons for VX and AX

Palette is left out on purpose. Colors for the toolkits are decided separately, so the lessons below cover structure, density and luminance only.

- **Encode state with small marks per cell.** The record band uses empty cells, corner dots, slashes, boxes and crosses. The grid mosaics use outline, fill, accent fill and cross. An AX table or matrix could offer a small vocabulary of cell marks (empty, dot, slash, box, cross) in place of a text status column.
- **Grade brightness along a column or a scan.** The DNA columns brighten from top to bottom, and the face grid stays bright inside the scan band and dims past it. AX could apply a brightness ramp to log or sequence columns, so the newest rows are brightest, and could treat a scan front as a brightness edge on a single grid.
- **Dim inactive copies of the same element.** The TVE glyphs on one side drop to half brightness while the same glyphs on the other side stay bright. A rail of repeated readouts could mark the active ones this way without adding a label.
- **Split a mark into a bright body and a short accent tip.** The ladder ticks carry a red tip, and the floating bars carry colored ends. Whatever accent hue we choose, it could cover only the last few pixels of a tick or bar. That keeps the accent area as small as the two red crosses on the record screen.
- **Build rich charts from a few layered rules.** The stepped chart pairs a doubled step line with graded blocks (bright top edge, fading fill) and time labels on leaders. In SVG this means a duplicate path at a small offset and lower opacity, plus a vertical gradient per block.
- **Use inverse video as a cursor.** The serial block passes under the characters and splits the 7 across its edge. A text reveal in AX could move a solid block with an offset outline box and clip the text into two colors at the block edge.
- **Give rows a binary dot.** The trajectory list ends each dim row with a filled or hollow dot and switches some rows to a filled bar with knocked-out text. AX lists could use the same pair of states for selected and flagged rows.
- **Weight the main stroke well above the hairlines.** In the orbit diagram the rim is several times thicker than the gray guide lines, and rim marks come in three sizes. VX diagrams could fix a stroke ratio like this and add a third size of node for the key point.
- **Let a fan of lines replace a filled area.** The Spinner terrain and the warning diagram both use fans of hairlines that bend or converge. A fan gives a sense of volume at very low ink, which suits the dark AX workbench.
- **Add the optical layer last and keep it optional.** Color fringing, doubled text, grain and bloom make these screens look photographed. VX could offer them as a post pass (an RGB offset on bright edges, a ghost copy of text, a grain overlay) so that the structure underneath also holds up without them.
