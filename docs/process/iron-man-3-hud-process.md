# Process reference: Iron Man 3 HUD + GFX process reel

![Contact sheet: 36 frames across the video](iron-man-3-hud-process/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=44Og7jmmVxQ (local copy `references/process/Giles Thomas - Iron Man 3 (2013) - Cantina Creative's HUD + GFX Process Ree [44Og7jmmVxQ].mp4`). The reel runs 153 s at 720p with music and no narration. Cantina Creative made the helmet HUDs and suit graphics for Iron Man 3 (2013), and the reel walks through them one segment at a time. A small spaced caps slug in the top left names each segment: MK42_SUIT BOOT UP, MK42_ARM HOLOGRAM, MK42_HELMET SCAN, STARK_EXTERNAL HUD, MK42_FLIGHT POWER, MK42_DIAGNOSTIC GFX, MK42_HELICOPTER HOLOGRAM, MK33_GINSU HUD ANIMATION, MK40_SHOTGUN HUD DESIGN and MK40_SHOTGUN HUD ANIMATION. Inside a segment the reel usually steps from a sketch or a 3D viewport, through isolated elements on black, to the composite over Tony's face, and then to the film shot.

The reel is strongest at showing build order. It shows software (Cinema 4D, Illustrator, After Effects), proxy geometry, versions side by side, a flat layout before and after it was bent onto curved glass, and the comp tab hierarchy of a finished HUD. The flat Ginsu board is the best close-up of panel detail in the reel. Where a note describes how something was made beyond what the screen shows, it is marked as inferred.

## How the screens are built

1. **Suit boot up: from proxy boxes to a lit wireframe.** The MK42 segment (0:03 to 0:21) shows the most complete sequence of build stages, in this order:
   - A cloud of small white flecks drifts in front of the face mask, and a wireframe bust assembles out of it (0:03 to 0:05).
   - Proxy boxes come next, drawn as white outline cuboids over a dark gray viewport with a perspective floor grid. Several hundred boxes pack tightly into a standing figure, while loose boxes trail off to one side in a flight path (0:06 to 0:08). The density of overlapping box edges makes the torso read as a solid white mass, and the stray boxes read only as outlines.
   - The 3D scene follows (0:08). Inferred from the Cloner and HyperNURBS icons, the software is Cinema 4D. A previs window shows a rough comp of the face behind a yellow placeholder suit and a fan of blue particle streaks. The outliner lists the hierarchy as ctrl_radar_global, radar_conform, radar_fenceTicks, SUIT, two Cloners and three lights. Under them, every armor plate is its own object (l_handplate12_hi_geo, l_finger4b_hi_geo, r_torso_chest005_hi, Chest_Fly). Because each plate is separate, the team could fly every plate in on its own path.
   - Exploded plates hang in space around a partly built suit (0:11).
   - The versions appear side by side as v1., v2. and v3., plus an unlabeled fourth (0:13 to 0:16). Each suit is a white wireframe standing on a thin ellipse ring. v1 and v2 are complete. v3 is missing its torso, so only the legs and two hands remain, and the fourth is breaking up into flecks above its boots. The ellipse under the fourth suit is brighter and thicker than the others.
   - The final element is a teal wireframe on black with a soft edge glow (0:18 to 0:19), and the film shot puts it on a ring platform at the right of the face (0:21).

   ![Proxy boxes pack into a figure, with loose boxes trailing off](iron-man-3-hud-process/01-suit-proxy-boxes.jpg)

   ![Assembly versions v1 to v3 and a fourth, each on its own ellipse ring](iron-man-3-hud-process/02-suit-versions.jpg)

2. **Stereo, visible in the previews.** In MK42_ARM HOLOGRAM (0:23 to 0:27), every line has a red fringe on one side and a cyan fringe on the other. The arm plates fall into a wireframe cube and later lock into a hand. Inferred from the fringes, the preview is an anaglyph of the left and right eyes. The After Effects tabs later in the reel confirm a stereo pipeline, with StereoPreview_Controls at the root and _L suffixes on the comps. Each element had to work at a depth as well as at a screen position.

   ![Arm plates in a wireframe cube, with red and cyan stereo fringes on every line](iron-man-3-hud-process/03-arm-stereo.jpg)

3. **Two line weights inside a single wireframe.** The MK42_DIAGNOSTIC GFX renders (1:13 to 1:17) show the hand, the forearm, the chest and the leg as wireframes, and each one carries a clear line hierarchy:
   - Silhouette edges and panel seams are thick and bright, with a soft glow along them.
   - The interior quad mesh is thin and dim, so it reads as texture on each plate.
   - Small white dots mark the joints and knuckles. Some of them carry a hairline leader that runs off the edge of the frame.
   - On the chest, a torn hole in a plate exposes a honeycomb of round cells. Ragged bright edges outline the hole.
   - A warm accent appears only on damaged plates: a forearm plate and a calf plate. It covers a few percent of the frame.

4. **External HUD: sketch, then a radial layout.** The STARK_EXTERNAL HUD segment opens on a pen sketch of the helmet (0:35). The handwritten notes say to vary the line weights thick and thin, to use line work as an overlay, to have the eyepiece and HUD elements, to let readouts pop to the side and display text, and that lines could animate up, across and down. After the sketch the reel shows:
   - A dense gray wireframe of the faceplate in a viewport (0:39), then the same faceplate rendered in blue glass (0:40).
   - A radial layout (0:43). A round dial at the center is divided into four labeled sectors (Weapons, Bio, Suit, Neuro), with a pointer and a small yellow dot at the hub. Glass panels fan out around it as wedge segments of a ring. Each panel has a beveled rim with a lighter edge.
   - The upper left wedge holds a dotted ladder plot drawn like a helix, with nodes on every rung and a few red nodes. Beside it, a curved band carries a filled waveform, then columns of rotated numerals (63, 180, 130, with the last two in red). A tick rule runs along the outer arc.
   - The lower wedge is labeled Neural Sensors. It holds a node-link graph with about 40 nodes. Its links come in several tints and brightnesses, and two nodes carry a soft red radial halo with no hard edge.
   - The next state strips the dial down to hairlines (0:44). Stepped arc segments surround the center at three radii, and translucent wedge fills between them come in three or four opacities. Long radial ticks with small rotated numerals (1, 2, 3) and a plus and minus control complete it.

   ![Sketch notes: vary line weights, line work overlay, readouts pop to the side](iron-man-3-hud-process/04-sketch-notes.jpg)

   ![Radial layout: center dial with four sectors, glass wedges with a helix plot and a node graph](iron-man-3-hud-process/05-external-radial.jpg)

5. **Flight power: an Illustrator artboard, then the readout.** MK42_FLIGHT POWER (1:06 to 1:09) first shows the artboard. Inferred from the selection colors, it is Illustrator with each part on its own layer. The ladder cells are plain gray outlines. A target bracket is selected in red, a slider track in yellow and a second track in blue with X marks at its anchor points. The design stage is plain outlines, and the finish comes later. In the finished element:
   - A ladder of 20 outlined cells runs down the frame. A red hairline runs the full length of its left edge, and the bottom six cells fill solid red with a soft gradient into the next cell up.
   - A target bracket frames one cell. It has corner brackets, an X of diagonal hairlines to the center and a small gold chip at the center. Short dashes extend from its corners past the ladder edge.
   - Two narrow tracks beside the ladder hold sliders as gray bars at different brightnesses, with a few short white blocks at the ends.
   - The value plate is a dark notched slab. It has two tab cutouts on its left edge, a stub tab below it, and a lighter strip with three small dashes at its right end. Micro labels JH 392 99 and JL / 864 99 mark its upper left and lower right corners. A slanted hairline links the plate to the top of the ladder, and a thick white bar runs along the top of that leader, so the leader has a fat end.
   - When power drops, the bracket and the plate slide down the ladder together and the leader stretches. The value changes from 85% in light gray to 28% and then 25% in red.
   - A SYSTEM FAILURE plate floats to the left. It is a beveled dark slab with a red hairline under the text and a row of micro text along its lower edge.

   ![Illustrator artboard: outline cells, with the bracket and tracks selected in layer colors](iron-man-3-hud-process/06-flight-artboard.jpg)

   ![Readout close up: bracketed cell, notched value plate, corner micro labels, fat-ended leader](iron-man-3-hud-process/07-flight-readout.jpg)

6. **Ginsu board: flat panels with filler text.** MK33_GINSU HUD ANIMATION (1:45 to 1:58) shows the Silver Centurion HUD as a flat board in white line and red on black before it goes into the helmet. The board holds four panels, and each panel frame is a single outline with notched steps and a raised tab on one edge. Inside the panels:
   - The chart panel has a header with a Utility scan tag and a row of three tabs (Utility, Plant, Analysis). Utility has a white box around it as the active tab, and two small circles close the row at the far right. A red polyline with about 20 node dots crosses five hairline gridlines. A solid red status dot marks the upper left corner, and the axis labels (1000K, 5000, 0) are italic and underlined.
   - Under the chart, a values row holds five cells (00:.5_000:158, 1.529, 3.5_5, 66.75%, 46.27%). Every bold value has a line of micro text above it and another below.
   - The micro text is scraped HTML. It reads wiki/Ultimate_Iron_Man" title="Ultimate Iron Man"> and width:2px;border-left-sty. Even the button labels on the bar panel are CSS fragments (width, :2px;border, -left-, sty).
   - The person panel stacks LOCATED in red over PEPPER POTTS in heavy white condensed type, both mirrored. The photo carries horizontal scanlines. Below the name there is a red DNA_Strain tag, a block of HTML text and a ring gauge made from a red arc, a white arc and a small inner arc. A row of five pips has two filled in red, and a box reads Discoverable Data Set: 06.01_10.
   - The bar panel pairs a big mirrored 22 under Extremis Test Unit with 16 gray bars. Each bar ends in a short white cap block, so the bar tops are the brightest part of the plot. To the left of the bars, loose vertical hairlines of different lengths carry tiny numerals, and they read as a sparse second plot behind the first.
   - The crane panel shows a white line drawing of a dockside crane with a red highlight on its left end, next to a dimmer engineering drawing with dimension lines and callout circles.

   ![Ginsu board: chart, person, crane and bar panels in notched outline frames](iron-man-3-hud-process/08-ginsu-board.jpg)

   ![Chart panel close up: tabs, red polyline, HTML micro text over each value](iron-man-3-hud-process/09-ginsu-chart.jpg)

   ![Bar panel close up: bars with white caps and sparse hairlines with tiny numerals](iron-man-3-hud-process/10-ginsu-bars.jpg)

   - The suit view (1:45 to 1:46) has two columns of 14 cells. In the left column the cells grade from near black at the top to a deep red at the bottom. In the right column the bottom six cells are bright red and the cells above them fade out step by step. A double rail connector passes through both columns into a callout box that holds three red tabs, a hollow circle and a filled circle. From the filled circle, a hairline runs to the suit.
   - Beside the columns, blocks of monospace text are flipped upside down. They are text from a Windows crash screen: Restart and set the recovery options in the system control panel, of the /CRASHDEBUG system start option, CPUID: GenuineIntel 5.2.c irql:1f SYSVI, and lists of .SYS driver names with hex addresses.

   ![Graded cell columns, a double rail connector and flipped crash dump text](iron-man-3-hud-process/11-ginsu-ramp-bars.jpg)

7. **Bending the flat board onto curved glass.** The same Ginsu panels then go onto a glass cartridge curved like the letter C (1:50 to 1:53):
   - In the gray viewport the cartridge is a stack of curved slabs with dense horizontal edge loops and a toothed inner rim. A light, drawn as a star icon, hangs in front of each slab.
   - In the render each flat panel is mapped onto its own slab. The rim is a tick-marked ring with small red marks, and specular streaks run along the curved glass edges.
   - In the film comp (1:57 to 1:58) the cartridge floats at the left of the face, and red and white lens glints mark the edges of the glass. Inferred from the mirrored PEPPER POTTS and SYSTEM FAILURE text, the camera looks at the HUD from the front, so the team drew any text meant for Tony mirrored.

   ![Flat panels mapped onto a curved glass cartridge with a tick-marked rim](iron-man-3-hud-process/12-ginsu-curved.jpg)

8. **Shotgun HUD: from a flat triangle to Z planes.** The MK40 segments (2:01 to 2:11) show the clearest design-to-animation sequence, in this order:
   - A pen sketch appears next to three renders of the suit and a few loose glyphs (2:01).
   - The flat design begins as a triangle core (2:02). A thick gray triangle frame holds a white fill. Circuit traces leave it on all sides, run in parallel groups with 45 degree bends and end in ring terminals. At the two lower corners the frame carries blocks of three light stripes over dark hatched chips. Under the base there is a double slash mark and a line of micro text (_SHOTGUN_SUIT_...).
   - The next pass adds dark notched slabs on both sides, with four slash stripes at their corners, and I.M. SHOT_GUN in the triangle (2:03).
   - The eyepiece is a separate design inside a large hairline hexagon (2:04). In the center, four thick white quarter arcs with cut ends surround a crosshair that leaves a gap at its center. A thin circle runs just outside them. A ring of short ticks follows, drawn in gray at a lower brightness than the arcs. Double chevrons (a thick one and a thin one) point in from the left and right. Heavy white strokes appear only on a few corners and on two diagonal slabs. Pairs of short dashes and small four-point crosses fill the empty area. The labels SHOT-GUN and _EYEPIECE are set in the same face as the segment slug.
   - In animation the eyepiece gains a blue glow along its outer polylines, and gray slabs with a slight 3D bevel slide along the diagonals (2:05). A side view with an axis gizmo (2:06) shows that the tick ring, the frame pieces and the quarter arcs are separate flat layers spaced out in Z, and that a camera moves between them.
   - The After Effects frame (2:09) shows the composite with the triangle in teal over a translucent suit render, plus two glass panels with a node graph and a scatter plot (EXTREMIS: ALDRICH KILLIAN CURRENT STATUS). The comp tabs read StereoPreview_Controls, Comp_Bld_L, Glow_Grphcs_Bld_L, Prndrs_Grphcs_Bld_L, Main_Grphcs_Bld, Main_Diagnostic and IRONMAN_SHOTGUN_Diag_L. The lower tabs add vSHOTGUN_eyepiece_v008, Eye_Bracket, DOTS copy, data_tab, CONNECTORS_ALTIMETER and Glow_Plate_Bld_L. Inferred from the names, the glow passes and the plates were built as their own comps and layered on top of the main graphics, and the connectors and dots were reusable comps.
   - An EJECT alert flickers in with one letter missing (2:10). Red chevrons close in on the word, thin white chevrons repeat them further out, and two concentric rings with gaps at the top and bottom frame it.

   ![Eyepiece: white quarter arcs, a dimmer tick ring, double chevrons, sparse heavy strokes](iron-man-3-hud-process/13-shotgun-eyepiece.jpg)

   ![After Effects comp: triangle core in perspective, glass side panels, the comp tab hierarchy](iron-man-3-hud-process/14-shotgun-comp.jpg)

9. **On camera.** In every film comp the HUD wraps around the face in depth. Panels at the edges of frame blur out of focus, the circuit traces converge in perspective toward the triangle, and the glass edges catch streaks of light. The flat designs carry very little glow, while the comps carry a lot. Inferred from that difference, the glow and the lens effects were added at the comp stage.

## Lessons for VX and AX

Palette is left out on purpose. Colors for the toolkits are our own choice, so the lessons below cover structure, build order and luminance only.

- **Build in visible passes.** The reel stepped through a sketch, proxy boxes, outlined parts, versions side by side, a finished element and the composite. An AX boot sequence could follow the same order: bounding boxes first, then outlines, then fills and text, then glow. The critic could capture a screenshot at each pass.
- **Give a wireframe two line weights.** Bright, thick silhouette edges over a dim, thin interior mesh let a dense mesh read at a glance. A VX vector model or an AX schematic could draw its outline and its inner structure as separate strokes at separate opacities.
- **Grade a cell ladder.** The Ginsu columns ramp the cell brightness step by step, and the flight ladder blends its top filled cell into the empty one above it. AX bar and level meters could grade the cells next to the value.
- **Cap the bars.** A short bright block on the end of each gray bar draws the eye to the values and leaves the bar bodies quiet. A sparse set of hairlines behind the bars adds a second plot at a lower brightness.
- **Fill the gaps with real-looking text.** The designers filled micro text slots with scraped HTML, CSS and crash dump text, and they flipped some blocks upside down. Text with this mix of punctuation and code reads as data. AX filler could draw from real source text in the repo.
- **Attach a readout to its source.** The flight power plate rides along the ladder with its bracket, and a slanted leader with a fat white end ties the plate to the ladder. An AX value tag could follow its mark when the value changes.
- **Use notched slabs and corner micro labels.** Dark plates with tab cutouts, stub tabs and two-character codes in opposite corners (JH 392 99, JL / 864 99) give a big number a frame without a full border.
- **Keep heavy strokes rare.** The eyepiece is almost all hairlines and gray ticks, and only the quarter arcs, a few corners and two slabs are heavy white. A rule for AX could limit full weight strokes to a few per component.
- **Lay out radially when a control has a center.** The external HUD hangs wedge panels around a sector dial, and each wedge holds its own plot. A radial AX layout could give each sector a different kind of plot, as the Oblivion status columns did.
- **Separate layers in depth.** The eyepiece and the Ginsu cartridge are flat layers spaced in Z or bent onto curved glass, with glow and lens effects as separate passes. An AX scene could keep its layers as separate planes with a small parallax and render its glow as its own layer.
- **Keep the accent to a few marks.** A warm hue appears only on damaged plates, two node halos and a few cells of a ladder. Whatever palette we choose, the accent budget per component can stay this small.
