# Process reference: TRON: Ares computer vision reel

![Contact sheet: 16 frames across the video](tron-ares-computer-vision/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=ZCurZKMSwyU (local copy `references/process/Bradley G Munkowitz - TRON： ARES — GMUNK Computer Vision Reel 4K [ZCurZKMSwyU].mp4`). The reel runs 104 s with music and no narration. It collects the computer vision screens that GMUNK and his team made for TRON: Ares (2025). These screens show what the program Ares perceives when it scans people, a city and a storm. GMUNK also led the Oblivion GFX work, so `oblivion-gfx.md` is the closest comparison. The reel shows finished shots only, so any note on how a screen was made is inferred.

The reel is strongest at a single persistent frame that stays put while the content underneath changes, and at rows and plots built from a single hue at several luminance levels. Compared with Oblivion, the designers used far fewer panels and much more bloom, and they let photographic footage carry most of the frame.

## How the screens are built

1. **A persistent frame around every shot.** Almost every shot keeps the same chrome at the edges, whether the center holds a crowd, a face, a hand, a city or a storm.
   - On the right, a countdown chip reads TIME.TO: DE-RESOLUTION over large numerals (27:54 at the start). The prefix TIME.TO: is small and dim, and DE-RESOLUTION is larger and near white. The digits use a dotted colon, and a smaller suffix (-00, -50, -91) changes every frame like hundredths. The chip has a translucent filled ground, a dashed left edge and micro labels in two corners.
   - A tall vertical rule runs down beside the chip. It turns a short elbow at the top and carries a small triangle pointer. A second, fainter ruler with numbered ticks (20, 15, 10, 05) runs parallel to it.
   - Further out, a column of four diamond icons runs between small numbers. Each diamond has a different inner glyph: a star, a four-point burst, a split diamond and an arrow. The top diamond is the brightest.
   - On the left, a narrow dot-matrix column runs most of the frame height. Rotated labels (33, T.28, 0.51, R.43) mark its sections, and short horizontal rules with end ticks divide it.
   - Each person or place gets its own countdown, so the numerals jump between cuts (27:19, 16:48, 20:43, 01:55, 26:47).

   ![Countdown chip, vertical rule with pointer, diamond icon column](tron-ares-computer-vision/02-countdown-frame.jpg)

   ![Right edge in the circle-graph shot: twin rulers, a filled marker with a pointer, diamond glyphs](tron-ares-computer-vision/09-edge-ruler.jpg)

2. **Photo base with a scan grid and a point cloud.** The opening crowd shot shows the layering most clearly.
   - The footage is desaturated to near gray. A fine square grid covers it at low opacity. Some grid cells are subdivided into quarters and others are not, so the grid density varies across the frame.
   - Square points are scattered over the people. They come in two kinds: small dim red squares and slightly larger bright orange squares with a glow. The points cluster on bodies and faces and thin out over the background.
   - The person being scanned is the only part with color. His hair and face carry a red tint, and his body is cut into a coarse red block grid with a few cells filled solid.
   - In the next shots the footage drops out completely. Only the points, the red block silhouettes and the frame remain, which reads as the same scene in its data form.

   ![Crowd scan: gray footage, faint grid, two-tier points, a single tinted subject, the persistent frame](tron-ares-computer-vision/01-crowd-scan.jpg)

3. **Quadtree subdivision as resolution.** A close-up face is drawn as a quadtree of outlined squares. The cells are large over the dark background and subdivide down to tiny cells along the edge of the face, where the image has detail. The lines are pale with a slight red and cyan fringe, as if offset per channel (inferred). The countdown chip glows over the grid and lights the cells behind it. The same subdivision appears in the crowd grid, the pixel mosaics on faces and the dissolving city blocks, so it serves as the reel's main motif.

   ![Quadtree face: cells shrink where the image has detail](tron-ares-computer-vision/03-quadtree-face.jpg)

4. **Dossier tags with leader fans.** Each scanned person gets a tag floating near the head.
   - The name is set in dotted caps (MARCIA.LEE.HADLOW, STUART.V.ROCHE) in near white. Under it the company (HADLOW PHARMACEUTICALS) is set smaller, bolder and dimmer.
   - A small portrait has a bright bar along its left edge. Beside it, seven right-aligned keys end in colons: NETWORTH, AGE, SOCIAL SECURITY, DATE OF BIRTH, PLACE OF BIRTH, CURRENT PROJECT and PASSPORT. Each key row has a tinted band behind it and a tick at its left end. The values are smaller and dimmer.
   - From two points under the tag, thin leaders fan out to separate readouts. Hadlow's leaders end at HYPERTENSION. with a small text block and at a sine strip. Roche's leaders end at a bell curve in a small box, a flat bar, and a value of 90 next to a single pulse glyph. A larger value of 126 leads into a pulse train with a BPM label.
   - The particles near the tags are hollow squares with a dark center. A few filled squares in a paler tone are mixed in.
   - Later, the EVE.KIM. tag uses the same dotted name over a wireframe render of a light cycle. Beside it, a red duplicate of the cycle carries small square selection boxes on its joints and a column of coordinates (SPD 174, ALT 12642).

   ![Dossier tag: dotted name, right-aligned keys on bands, leaders fanning out to readouts](tron-ares-computer-vision/04-dossier-tag.jpg)

5. **Vital-sign rows, each with its own chart.** In the close-up of a woman, a stack of four rows floats to the right of the face: HEART RATE, SKIN CONDUCTANCE, PUPIL DILATION and OXYTOCIN LEVEL.
   - Each title is near white. A long rule extends from the title to the right edge of the row.
   - The value uses three sizes. A small leading 0. comes first, then large digits (82, 4.5, 23, 12), then a small unit in superscript (BPM, µS, %).
   - Each row has a different chart. HEART RATE has five sharp pulses inside a boxed strip. SKIN CONDUCTANCE has a free-floating square wave with no box. PUPIL DILATION has a rising curve over a filled area, with bright tick nodes along the line. OXYTOCIN LEVEL has a row of small repeated peaks and a cursor.
   - Under each chart there is a caption (PARASYMPATHETIC MODULATION, EMPATHETIC ENGAGEMENT, FIXATION .. EMPATHETIC FOCUS, EMOTIONAL BONDING) and a block of four lines of micro text.
   - At the far right, each row ends in a leader and a state word. Two rows say ELEVATED and ENGAGED in spaced bold caps. The two lower rows show only dashes, so those states read as pending.
   - To the left, a vertical scale has mirrored number pairs (27 27, 89 89, 93 93, 54 54) and small ≡ glyphs, along with a crosshair on the rule.
   - Below the rows, a box holds a family of nested bell curves over vertical stripes. Each stripe has a slightly different opacity. Beside the box, an oxytocin molecule is drawn entirely in text glyphs (H₂N, CH₃, NH, S, O) with short bond strokes.
   - A summary strip along the bottom of the frame repeats the four titles at micro size with their first values.

   ![Vitals rows: three-size values, a different chart per row, state words at the end](tron-ares-computer-vision/05-vitals-rows.jpg)

   ![Nested bell curves over graded stripes, and a molecule drawn in glyphs](tron-ares-computer-vision/06-curve-molecule.jpg)

6. **Circle graph with text blocks.** A scan of a leather glove against water drops becomes an abstract graph on black.
   - The graph is a cluster of about twenty circles of different sizes. Their strokes vary: a few are thick and bright, most are thin, and one is dashed. Some circles are doubled as two close concentric rings.
   - Nodes are bullseyes made of a filled dot inside a ring. One node is much brighter and larger than the rest. Straight lines join the nodes, and these lines are thinner and dimmer than the circles.
   - Two-digit labels (14, 06, 04) are placed inside the circles, and an angle readout (35°) hangs off the bottom node on a short horizontal leader.
   - On the left, six text blocks alternate between two header types. Main headers are filled bars with a bright nub on the left (SURFACE RESPONSE | LEATHER, IMPACT PROPERTIES | H₂O). The text in the bar runs past a divider and fades out at the right end. Sub-headers have an index (A1, A2, B1) and a ⊥ glyph, followed by a title (IMPACT READINGS, INTERACTION, DROP DATA SET), each underlined with its own short rule.
   - Each block lists five bulleted readings such as IMPACT FORCE 0.02 N, TANNIN REACTION 13% and CONDUCTIVITY 20 µS/CM. The names are bright and the values are dimmer.
   - Elbowed leaders run from the blocks to the dot-matrix column. Each leader has short thick stubs at both ends.
   - In the following shots the camera tilts and the same graph becomes a 3D object with dotted orbits and bloom. A glitch frame then breaks it into horizontal scanline smears.

   ![Circle graph: rings of mixed weight and dash, bullseye nodes, text blocks on the left](tron-ares-computer-vision/07-circle-graph.jpg)

   ![Text blocks: filled header bars with a nub, indexed sub-headers, dim values, stubbed leaders](tron-ares-computer-vision/08-text-blocks.jpg)

7. **Weather panels.** A storm shot pairs three stacked plots on the left with a text column on the right. The footage of the rain in the center is out of focus.
   - Each plot has a title row with a code at the right end (ATMOSPHERIC PRESSURE DROP :: DETECTED 00A, CYCLONIC ROTATIONAL VELOCITY :: ACCELERATING 00B, COLD FRONT / ISENTROPIC LIFT 00C). A rule under each title ends in a bright dot at both ends.
   - The cyclone plot layers a red radar texture with dashed and dotted rings. The rainbands are short bright capsules along the rings. Thin leaders label the parts (PRIMARY EYEWALL -10, SECONDARY EYEWALL, OUTER RAINBANDS, INNER CORE, 2ND RAINBANDS). A dashed horizontal line marks the center, and a bright hook glyph marks the eye.
   - The front plot draws two arcs of filled triangles. The triangles on the near arc are pale and the ones on the far arc are deeper in tone. A thin contour line wanders under them, and two dashed lines with + marks set limits.
   - Both plots have axis numbers on two sides and a legend row at the bottom. The legend includes a graded strip (FORECAST PROBABILITY 00 to 60, or ANTICYCLONIC to CYCLONIC) made of segments with stepped brightness.
   - The text column on the right has sections (VISIBILITY CONCERNS, GROUND CONDITIONS, COMMS / EQUIPMENT, PERSONNEL SAFETY), each with four rows. The keys are bold, right-aligned to the colon and fairly bright. The values are thinner and lower in luminance, and they read as full sentences (HIGH W/ SOUTHERLY FRONT COLLISION). Some rows have a short dash in the left gutter and some do not.
   - In this list the keys are brighter than the values. Oblivion's status columns used the opposite ladder.

   ![Cyclone plot: radar texture, dashed and dotted rings, labeled parts, graded legend](tron-ares-computer-vision/10-cyclone-plot.jpg)

   ![Key/value list: bright right-aligned keys, dimmer sentence values, gutter dashes on some rows](tron-ares-computer-vision/11-key-value-list.jpg)

8. **City map and tracking tags.** The city is rendered as red extruded blocks.
   - From above, each building is a block filled with a grid of small window dots. Thin circles and straight lines join nodes across the map like a network. Small fan-shaped triangles hang under some nodes like spotlights.
   - CCTV stills are inlaid in the map at their own locations, in gray, and their edges break up into pixels.
   - In the oblique view, vehicle tags read [ ARES 055 MPH ], [ ATHENA 056 MPH ] and [ EVE ]. The name is large, and the speed is stacked as two small lines. Square brackets enclose both. A small vertical capsule node with dashed marks above and below caps the left end of each tag, and a leader runs into it. A line of dim micro text runs above each tag.
   - The second hue in the reel appears here only. The EVE tag and her route are drawn in cyan, along with a wall of light labeled INTERCEPT a few seconds later. Everything else in the reel uses the main hue.

   ![Tracking tags: bracketed name, stacked speed, capsule node with dashed ticks](tron-ares-computer-vision/12-city-tags.jpg)

   ![City map: dotted blocks, network circles, inlaid CCTV stills, countdown chip](tron-ares-computer-vision/14-city-map.jpg)

9. **Escalation of the countdown.** As a countdown nears zero, the designers changed the chip in stages.
   - Early on, the chip reads TIME.TO: DE-RESOLUTION and stays at the right edge.
   - Below about a minute the label changes to DE-RESOLUTION IMMINENT, with IMMINENT in bold. A filled vertical bar appears under the chip.
   - In the final seconds the alert moves to the center of the frame. A wide filled banner reads DE-RESOLUTION IMMINENT in spaced caps, and the last letter is cut off by the banner edge. Under it, the label DE-RESOLUTION IN: heads a box with a dot-screen fill. The large 7 is drawn as an outline only, while the smaller 37 is solid. Bracketed side tabs hold micro codes (C4.073Y, DR4.3Y, GMK, J355.3, C1.SC0).

   ![Final state: banner with clipped text, dot-screen box, outline and filled numerals, side tabs](tron-ares-computer-vision/13-final-countdown.jpg)

10. **Ambient fields and transitions.**
    - One shot is a lattice of hundreds of tiny white labels in rows and columns. Almost all of them are dim. A few are brighter with a small glow, and the lattice recedes in depth.
    - Transitions use the resolution motif. Faces break into colored square mosaics, a red tile field fills the frame, and a glitch frame smears the graph into horizontal bands.

## Lessons for VX and AX

Colors are our own choice, so these lessons cover structure, density and luminance only.

- **Keep one frame and swap the content.** The reel holds its edge chrome constant across very different shots: the countdown chip, the rulers, the diamond column and the dot-matrix column. An AX workbench could treat its edge rails the same way, so that a view change replaces the center and leaves the frame in place.
- **Escalate a single readout through states.** The countdown chip moves from a corner chip to a labeled alert with a bar and then to a centered banner. AX alerts could follow these steps (quiet, flagged, takeover) and reuse the same component in each one.
- **Fan leaders out from an entity to its readouts.** A tag with several thin leaders, each ending at a different small chart or word, ties scattered readings to their source without a panel. This could suit AX annotations on a hero plot.
- **Use subdivision to encode detail.** The quadtree cells shrink where the image has detail. An AX grid or heatmap could subdivide cells by data density, and the result reads as both texture and information.
- **Give every row its own chart and a pending state.** The vitals rows repeat the Oblivion rule of a different mini-visualization per row. They add a state word at the row end, with dashes when no state exists yet.
- **Set values in several sizes.** A small leading 0., large digits and a small superscript unit appear throughout. Countdowns add a dotted colon and a fast-changing small suffix. The final countdown mixes an outline digit with filled digits. VX numerals could take these as options.
- **Choose the key/value ladder per list.** The weather list puts bright keys on faint bands and dims the values, which suits lists that readers scan by key. Oblivion dimmed the keys. AX could support both ladders and choose one per list.
- **Vary weight and dash inside a single graph.** In the circle graph, ring weights and dashes vary, the connecting lines are dimmer than the rings, and one node is much brighter than the others. AX node-link views could take this as a checklist.
- **Let header bars clip their own text.** Filled header bars with a bright nub, text that fades past a divider, and a banner that cuts off its last letter make the bar read as a window onto longer text.
- **Fill readout grounds with texture.** The final countdown box uses a dot screen, and the chips use a translucent fill. A VX readout could use a dot-screen ground at low opacity behind large numerals.
- **Keep the accent to one story.** The second hue appears in a single sequence, on one target, her route and the intercept. Whatever palette we pick, an AX view could reserve its accent for a single tracked entity at a time.
- **Fill empty space with a dim label lattice.** The lattice of tiny labels, with a few lit, gives depth without a pattern fill. It extends the Oblivion lesson about filling gaps at low brightness.
