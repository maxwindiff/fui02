# Process reference: Ender's Game UI reel by Ash Thorp

![Contact sheet: 36 frames across the video](enders-game-ui/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=d6N8x-AbLMc (local copy `references/process/ASH THORP  - ENDER'S GAME [d6N8x-AbLMc].mp4`). The reel runs 105 s with music and no narration. Ash Thorp, the lead motion graphics designer on Ender's Game (2013), cut it from the film's screen graphics. The closing credits name Jayse Hansen, Ryan Cashman, Navarro Parker, Alasdair Willson and Paul Beaudry, with G-Creative, Digital Domain and Goldtooth. Half the reel shows renders on black: an asteroid analysis, a radial target, a gyroscope, a globe, a red hive sphere, a flight HUD, a column of analysis text and the title. The other half shows the same graphics in the film, on the Battle School rankings wall, on glass cockpit screens and on tilted tactical panels, along with green-screen footage of the gesture control. The video shows no software. Notes about how a screen was made are inferred.

The reel is strongest at annotating objects in 3D space and at typography for values. Most callouts consist of a small bold key, a large thin number and a chain of small marks, and the designers set them in the perspective of the object they label. The reel is also a good study of text reveals. Several frames catch text mid-reveal, and they show the opacity ramp at the reveal front.

## How the screens are built

1. **Annotated objects: the asteroid field.** A photographic asteroid field fills the frame, and the analysis graphics float among the rocks.
   - The target rock carries a translucent faceted shell over the photo. Its facet edges are faint gray. A rim light in a second hue lights only the top edge, and the rim is the only place the second hue appears.
   - Each key/value pair uses two type sizes. In MASS 87.2, DENSITY 2.76 ± 1.5 and AXIAL TILT ≈ 87°, the key is small bold wide caps, and the value is a thin numeral three to four times taller. Digits after the decimal point drop to about half size, so the 2 in 87.2 and the 76 in 2.76 are small. The unit appears below the value in brackets with a superscript exponent, [×10¹⁸ k], at a lower brightness.
   - Dotted leaders run off the rock and end in small square brackets. A dashed arc runs from a filled square to the value 09.9°.
   - Smaller labels pair a bright key with a dim value, as in GRAVIMETRY 04867. MASS has a sub-tag EXATON in a hairline box under it.

   ![Asteroid field with floating callouts, path markers and target tags](enders-game-ui/01-asteroid-field.jpg)

   ![Callouts close up: small bold keys, large thin values with half-size decimals, dotted leaders with bracket ends](enders-game-ui/02-mass-callouts.jpg)

   - A trajectory crosses the frame as a solid hairline paired with a parallel dashed line. Chevrons repeat along it at even spacing, each labeled 170°. The chevrons on the left half point right and those on the right half point left, so they converge on the middle.
   - Spin axes appear as short lines with a dot at each end and an ellipse around the midpoint. Each axis has a different angle, so the same glyph reads as several rotations.
   - Every small rock has a target tag. A tag is a diagonal chain of different primitives: an outline triangle, a filled dot, a ring, a tiny glyph and a boxed plus. A number and a letter label the triangle end (424 D, 362 D, 383 K, 433 T, 120 Y, 298 Y). The marks in the chain differ in size and kind, so the tag reads as a small gradient of marks.
   - A wireframe parallelogram with white blobs inside it cuts through one rock. It reads as a cross-section (inferred).

   ![Paired solid and dashed path with 170° chevrons, spin-axis glyphs and a five-part target tag](enders-game-ui/03-axes-tags.jpg)

2. **Radial target.** A target built from concentric rings fills the center of the frame. The designers gave each ring a different stroke kind and brightness:
   - The outer ring is a band of thick short dashes.
   - Inside it, a faint dot-matrix texture fills the annulus. About ten circled-dot markers are spaced around the annulus.
   - A wide dark-gray band forms a ring of low brightness and large area. A bright hairline ring runs just outside it.
   - A bright ring loops near the core off center. It overlaps the concentric rings without sharing their center.
   - Square corner brackets frame the core, and a center glyph of two bars and a small circle marks the aim point.
   - On the horizontal axis, a pair of chevrons on each side points inward. The outer chevron is filled and the inner one is an outline.
   - Faint radial spokes run to the frame edges, and small plus marks are scattered over the black at very low opacity.
   - A bright diagonal beam crosses the target. Toward the lower left it turns into a chain of 3D blocks.

   The brightness range inside this single gauge is wide. The chevrons and the center glyph are brightest, while the band ring is barely above black.

   ![Radial target core (brightened): dash ring, dot fill, dark band, off-center loop, paired chevrons](enders-game-ui/04-radial-core.jpg)

3. **Gyroscope and type in perspective.** A wireframe gyroscope surrounds a geodesic mesh with a dot at every vertex.
   - The rings differ. One ring is a thick bright arc along its top third only, and the rest of that ring is thin. Other rings carry ticks along one side or are dashed.
   - The labels lie on planes in the gyroscope's perspective and tilt with it: AXIAL TILT ±60°, MASS 12.2, AXIAL TILT 86°, DENSITY 2.76 ± 1.4. A tall bracket frames one DENSITY label. The same two-size type from the asteroid callouts appears here.
   - A long leader runs from a filled square on the gyroscope to a LOCK POINT block. LOCK POINT is bold, and its number 14757 is thin and dim. Seven lines of micro text in ragged lengths follow, and a second column of five lines follows to the right with tighter spacing.
   - A tick rail runs from the gyroscope to the right edge and ends in a small block of bars.

   ![Gyroscope: one bright arc on a thin ring, tick rings, geodesic mesh, labels in the object's plane](enders-game-ui/05-gyro-labels.jpg)

4. **Analysis columns caught mid-reveal.** Three columns of text read left to right as a sequence: SEARCHING CLUSTERS..., then EPICENTER LOCATED, then MOTHERSHIP LOCATED.
   - Each title is set in light caps. The state word LOCATED is set in a filled box of an accent tint. That box and the button caps are the only accent in the frame.
   - Under each title runs a thick rule split into a long bright segment and a short gray segment, which reads as progress. Below it a full-width hairline ends in two dots and a short thick vertical block.
   - A subline follows in a second display face with broken, stencil-like letterforms and wide tracking. It ends in an ellipsis and a text cursor: GROUP DEFENSE CLUSTERS FOUND..., CENTRALIZED FORMATIONS LOCATED... and CENTRALIZED BIO-MECHANICAL STRUCTURE FOUND...
   - Sections hang off a left bracket with a short tick at the top and bottom: CLUSTER ANALYSIS, FLOCKTYPE ANALYSIS, SWARM INTELLIGENCE, EPICENTER ANALYSIS and STRUCTURE ANALYSIS.
   - SWARM INTELLIGENCE lists ten keys, including COLLECTIVE SORTING 2303.39, GROUP DEFENSE 29.39/23.33/29.39, FORMATION HOLDING 98%, FRAGMENTATION 21%, COHESION DISTANCES 200M/500M and GRAVITATIONAL FORCES NU. The last two keys, POTENTIAL FIELDS and MOVEMENT VECTORS, have no values yet.

   ![Analysis columns: three stages of a search, each with a title, a progress rule, a typed subline and bracketed sections](enders-game-ui/06-analysis-columns.jpg)

   ![Heading close up: filled state word, split progress rule over a dotted hairline, stencil subline with cursor, fading trailing letters](enders-game-ui/07-heading-rules.jpg)

   - The frame catches the reveal in progress. Two headings stop mid-word (FLOCKTYPE ANAL, EPICENTER ANAL). In SWARM INTELLIGENCE and STRUCTURE ANALYSIS the last two or three letters are dimmer than the rest, so each character appears to fade up from low opacity (inferred from a single frame).
   - The STRUCTURE ANALYSIS table shows the same reveal front by rows and columns. SERIES 0001 to 0005 are bright, and SERIES 0006 is barely visible. The LENGTH column is dimmer than the SECTIONS column.
   - The table header is inverted. SECTIONS, WINGSPAN, HEIGHT and LENGTH are dark text on filled light blocks, with gaps between the blocks. Values are in feet and inches (51' 1", 16' 1", 61' 5").
   - A leader starts as a short thick bar, continues as a dotted line to an elbow, and climbs to a group of vertical hairlines.
   - The INITIALIZE LOCK-ON button is a hairline box with a small accent box holding a double chevron at each end. A dotted frame surrounds the whole button.
   - Some areas wait for data. The FLOCKTYPE box holds only a diagonal line and the labels 1, 2 and [×10]. EPICENTER ANALYSIS lists PERCEIVED CENTER and TRUE EPICENTER beside an empty bracket frame.

   ![Table close up: inverted header blocks, the newest row near invisible, a fat-ended dotted leader](enders-game-ui/08-table-fade.jpg)

5. **TEAM RANKINGS board.** The Battle School rankings appear on a glass wall in the mess hall, filmed with the set reflected in the glass. Eight rows list the armies SALAMANDER, LEOPARD, DRAGON, RAT, CENTIPEDE, GRIFFIN, CONDOR and ASP. Every row uses the same module:
   - A four-character code runs vertically along the left edge (008B, 871N, 121C, 091A, 313A, 091A, 622E, 921C).
   - A large thin rank numeral follows. Most numerals are bright, but the 7 drops to a dim gray.
   - Next comes an emblem in a ring tinted with the team's color. Ranks 1 to 4 show a logo, and ranks 5 to 8 show only an empty single or double ring.
   - The team name is set in bold caps. Under it, two rows of small circles act as counters, some filled and some empty. Values follow with tiny labels under each value (83, 5, 433.359375).
   - Four corner dots mark each value cell. When a cell has no value, the designers drew an X between its four dots, so filled and empty cells share the same frame.
   - A grid of small dots at fixed spacing runs along each row's edges, and a bright double rule separates the rows.

   ![TEAM RANKINGS on the mess hall glass: eight repeated row modules and a matchup panel](enders-game-ui/09-team-rankings.jpg)

   - Three mini-charts follow in each row, each in a separate column with dashed dividers. The first is a radial plot of spokes that end in dots. The second is a line of two or three segments with a circle. The third is a polar wedge with a graded fill inside an arc. The values change from row to row, and the chart kinds stay the same.
   - A TEAMCOMPARISON block holds five horizontal bars per row. Each bar has a bright segment, a dim track and short gaps, with a label above the bar and an end dot and value at the right.
   - A PLAYER STATS block holds two tracks per row. Each track has a circled marker, a few short bright dashes and scattered dots, like a small timeline.
   - Three large numbers stack at the row's right end, each with a micro label above (100%, 456, 190 in the first row and 77 %, 380, 237 in the second).
   - The right panel opens with GRAFF : A03 between double rules. A large thin timecode 02:23:47:15 comes first, beside two smaller timecodes, 36:44:16:21 START TIME and 01:16:21:04 RUN TIME, and the codes G:A03 and 7:3AB. Matchup rows for DRAGON (72 PTS, 3 ASTS) and RAT (66, 4) use the same dot-cornered cells. A wireframe sphere of the battle room fills the space between them, framed by corner brackets and filled with star points and circled markers.
   - Brightness follows importance. Names and rank numerals are brightest, charts are in the middle, and micro labels are faintest.

   ![Rank rows close up: rotated code, thin numeral, tinted emblem ring, counter circles, dot-cornered value cells, three mini-charts](enders-game-ui/10-rank-rows.jpg)

6. **Flight HUD.** The simulator HUD uses lines of a single weight in a single hue on black, with only a few small filled marks.
   - Above center, a speed scale has dense ticks of alternating height under the labels 20, 30, 40, 50 and 60, which are rotated 90°. Past the pointer the ticks switch to a sparse run of long ticks. The pointer is a rounded bar on a hairline that drops to the value 100.
   - Bracket rules bent into an L frame the pitch values 200, 100 and 200. A vertical scale below the reticle reads 250, 100, 350 and 400.
   - The horizon line ends in a small ring and a plus on the left and in a ring on the right.
   - A curved heading arc runs from NE to SW with ticks of two lengths. Two filled bars and a filled T mark positions on it.
   - A stack of 17 arrow-ended bars at the right edge reads 17/17 (a count of rounds, inferred).
   - Targets are outline squares and diamonds in two sizes. A few carry numbers (39, 34, 86, 93), one is a crosshair circle, and a large half-filled diamond marks the lower right. An outline box holds NAV COM, next to a small four-square glyph.

   ![Flight HUD: dense-to-sparse speed ticks, bracket rules, heading arc, 17/17 bar stack, outline targets](enders-game-ui/11-flight-hud.jpg)

7. **Spheres: the globe and the hive.**
   - On the globe, the photo texture shows only near the rim, as with a fresnel falloff. The center is a cloud of small square points, and a few points in a second hue are scattered through it. Latitude ellipses and tiny white tags lie over the cloud, and a reflection shows beneath the globe.
   - The red sphere is a gray net of hexagonal cells, with a small square at each cell's center. Some cells hold a second, smaller hexagon. Thick gray rings at low opacity and dashed rings lie on the net.
   - Red marks the threat: clusters of spherical blobs with darker cores, small filled triangles and a dotted great-circle line. On this screen the accent covers a large area, because the red marks are the data. The structure stays gray.
   - Tiny white pill tags stand along the rim, each tilted to face out from the sphere. A label <<JRY.SE 39.390 rides a long hairline that tapers to a point at each end.

   ![Hive sphere close up: gray hex net with center squares, red clusters and triangles, a dotted red great circle](enders-game-ui/12-hex-sphere.jpg)

8. **Tilted tactical panels.** In the battle scenes, panels float in space at a tilt.
   - The panel background is a fine grid of dim cells. Small accent triangles at low opacity are scattered over it.
   - Targets are crisp rings over a soft radial glow in the accent tint. The largest disc has spokes that end in small label tags.
   - Along the bottom, two thick bright bars of different lengths lie on a double rail of segmented lines. Three short parallel accent strokes cap the left end of the rail. Below the rail runs a row of boxed "32" cells in dim gray, then a row of small dots.
   - At the left, a row of ring buttons alternates three large rings with seven small ones and puts a dot between each pair. Seven columns of tiny stacked bars hang below the rings.
   - The glass cockpit screens repeat the boxed "32" cells. Since the camera looks through the glass from behind, the numbers read mirrored.

   ![Tactical panel bottom strip: thick bars on a segmented rail, a three-stroke accent cap, boxed 32 cells, a dot row](enders-game-ui/13-tactical-strip.jpg)

9. **Title wordmark.** The designers drew each letter of ENDER'S GAME from chamfered hairline strokes and set a small instrument glyph inside it. The S holds a target ring, the D a diamond, the R overlapping circles, the E a crosshair, the G a triangle and the A crossing diagonals. The glyphs inside the letters change between the frames at 93 s and 96 s. The credits under the title use a wide-tracked monospace in caps, with each name above its role and the names split around a large thin X.

   ![Title wordmark (brightened): hairline letters with an instrument glyph in each](enders-game-ui/14-title-wordmark.jpg)

10. **On camera.** The film shots layer the graphics on glass with the set reflected in them. A vertical wipe at 29 s moves from a live shot to the tablet UI. Green-screen shots show the actor's hand gestures before the graphics went in.

## Lessons for VX and AX

Palette is left out on purpose. The lessons below cover structure, type, luminance and motion.

- **Set values in two sizes.** A small bold key, a large thin integer and decimals at about half size give every readout a clear first read. AX readouts could render the digits after the decimal point smaller and put units in brackets under the value at lower brightness.
- **Build callouts as chains of different marks.** The asteroid tags join a triangle, a dot, a ring and a boxed plus on a diagonal. A VX or AX marker component could take a list of primitives and a code label, so tags vary in kind while sharing a grammar.
- **Pair lines.** A solid hairline beside a parallel dashed line, with repeated chevrons and values along it, turns a plain path into a measured one. AX paths and axes could use this pairing.
- **Give each ring of a gauge a different stroke kind and brightness.** The radial target stacks a dash ring, a dot-filled annulus, a dark wide band, a bright hairline and an off-center loop. An AX radial component could follow the same stack and keep the brightness range wide within one gauge.
- **Reveal text with an opacity front.** The analysis columns show characters fading up at the end of each word, rows appearing in order and the newest row near invisible. `fui-motion-design` could specify the typing reveal as a ramp over the last few characters and rows instead of a hard cursor edge.
- **Keep empty cells in the grid.** The rankings board draws a missing value as an X between the same four corner dots that frame a filled value. AX tables and rails could render nulls as a mark inside the cell frame so the grid stays complete while data loads.
- **Repeat a row module and vary the data.** Every ranking row has the same code, numeral, emblem, counters, three mini-charts, bars, tracks and totals. Lower ranks dim parts of the module. An AX list of entities could follow this, with the chart kinds fixed per column.
- **Make rules carry state.** A thick rule split into a long bright segment and a short gray one, over a hairline that ends in dots and a block, shows progress without a separate bar. A tapered hairline under a long label gives a lighter alternative.
- **Change tick density at the pointer.** The HUD speed scale is dense on one side of the pointer and sparse on the other. VX scales could do the same to show the active range.
- **Keep the accent budget small unless the accent is the data.** On most screens the second hue covers one state word, a button cap, a rim light or a glow. On the hive sphere it covers large areas because the red marks are the subject. An AX critique could check which case applies.
- **Set labels in the object's plane.** Callouts on the gyroscope and the asteroid tilt with the object. VX could project label groups onto the plane of a 3D wireframe instead of drawing them flat on the screen.
