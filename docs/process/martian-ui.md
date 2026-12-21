# Process reference: The Martian UI reel

![Contact sheet: 16 frames across the video](martian-ui/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=AnGCcL2TVd8 (local copy `references/process/TerritoryStudio - The Martian ｜ UI Reel  ｜ Territory Studio [AnGCcL2TVd8].mp4`). The reel runs 120 s with music and no narration. Territory Studio made it from their finished screens for The Martian (2015). It covers the NASA mission control consoles, the MAV cockpit, the panels aboard the Hermes, Watney's hab computer and the suit and airlock displays, and it cuts in a few film shots of actors at the screens. Each location has a separate color scheme and type system. The video shows no software, so the notes below describe the screens as built objects. Where a note covers how a screen was made, it is inferred.

The reel is strongest at small, repeatable instrument parts. The designers built a handful of compact marks, such as a range bar under a value, three-state dots, sliders and lit or dimmed table rows, and then used them across dozens of panels. Almost every value on screen carries one of these marks under it or beside it. The reel is also a good reference for plots that borrow the look of textbook figures: orbits in mixed dash patterns, formulas typed out as labels, and captions that read like a figure legend.

## How the screens are built

1. **NASA launch console: a photo feed inside instrument chrome.** A console from mission control pairs a live launch video with a wireframe of the payload and a countdown.
   - The video carries a separate overlay. Four column heads run across its top edge (CAMERA L-CM 01, LENGTH LIVE FEED, SECTION START LIVE FEED, MODE LIVE FEED), and each head is a tiny filled tag over a line of dim text. A ruler labeled 0.0 to 1.0 runs down the inside of the left edge, with faint ticks over the picture.
   - A darkened band covers the bottom of the feed. On it, radio rows read R-CM 01 / L-CM 01, COMMS -- / COMMS 01, LOCK DEPT. / COMMS 02, ENG CAM 1 / ENG CAM 2 and TEMP ‹A› / TEMP ‹B›. The active row in each pair has a filled accent dot and accent text, and the inactive row has a hollow ring and gray text.
   - The wireframe payload is a dense white line render with three callout tags (HP.22, HP.64, HP.55). Each tag is a small translucent slab on a hairline leader. The leaders run past the object to a ruler at the panel edge, where a pair of values (3.4 / 2.01, 0.3 / 4.90, 3.6 / 7.73) closes each one.
   - A column of readouts (22 .DRM, 27.3 1, 17.2 BT, 16 MPH, 1.3 M and so on) runs behind the wireframe. The object covers the right half of each line, so the text reads as a layer behind the object. A ruler beside the column has short ticks, a longer tick every fifth step, and a soft blurred bar at the top.
   - The header row is mirrored around the timer 00:03:17: 46° ROTATION, a CLOSE ○ / OPEN ● pair and a diagonal hatch strip on each side. The countdown box pairs the NASA logo with -00:03:01 and puts HOUR, MINUTE and SECOND under the digit groups.

   ![Launch console: video feed with an overlay, wireframe with leader tags, countdown](martian-ui/01-launch-console.jpg)

   ![Readout column partly hidden behind the wireframe, ruler with longer fifth ticks](martian-ui/02-wire-over-text.jpg)

2. **Spectral peak plots.** Another NASA panel holds three plots side by side, with controls above and beside them.
   - Each plot has a rotated 0 to 4000 axis and an x axis of 656, 770, 775, 780. The data are narrow, sharp peaks with a single letter over each apex (H, F, L, then O, T, L, then K, T, O).
   - Two series share each plot. Most peaks are thin cyan strokes. A few are red and drawn as a double stroke, so the red peaks read slightly heavier.
   - The middle plot adds analysis marks. A dashed white arc runs from the O peak through the T peak toward L, and the T apex is boxed by four corner brackets around a translucent square. A formula (I = Fμt = ΩFdt = ΩmV) and a dim bracketed note ([02 - COUNT.] TT DEPLOY [07 - COUNT.] TT UNSAFE) fill the empty upper left of the plot.
   - A row of tab buttons runs under each plot (STT, BURN, RAD, RAD). BURN is the only filled tab. The same tab row appears on the liftoff map in section 4.
   - Above the plots, SENSORS rows pair a label (AIR-H, AIR-F, AIR-L, AIR-A) with three dots on a hairline leader. The dots have three states. A dim gray filled dot is off. A ring around a bright core is on. A red hollow ring marks a fault, and the AIR-L row shows all three dots in red.
   - PT - 2.3 PA, PL - 1.8 PA and PV - 0.4 PA are filled slabs. SUB . B and SUB . C appear beside them as accent text on an unfilled cell, and a diagonal hatch strip separates the two column groups.
   - The left column holds LENGTH 2/4 and DEPTH 3/6 with a red slider dot, a SIN | COS toggle with the SIN half filled, CONTROL in a red outlined box and an ON | OFF toggle. A row of short vertical bars between them brightens from left to right.

   ![Peak plots: two series, letter labels, dashed fit through a bracketed apex, tab row under each plot](martian-ui/03-spectra-plots.jpg)

   ![Sensor dots in three states: dim filled, ring with core, red fault ring](martian-ui/04-sensor-dots.jpg)

3. **Transfer orbit diagram.** A NASA screen draws the MAV ascent to the Hermes as a textbook figure.
   - A faint cyan square grid fills the background. The planet's limb is a thick solid white arc, and a solid white outer arc frames the top.
   - Each orbit has a different dash pattern. Hermes's orbit is a long cyan dash, the lower orbit a short white dash, and the MAV ascent a red dash that rises from a red open circle on the limb.
   - The craft labels are black boxes with a thin light border and a short cyan bar on the left edge (HERMES Ve 2766, M.A.V. Ve 1476). A square inside a square marks the Hermes, and a white dot inside a red ring marks the MAV.
   - A radial scale (50 to 160) curves along the arc. Each tick is a short stroke pointing at the planet's center, and each label is rotated to follow the curve.
   - Code and formula text serve as labels: PAYLOAD : m_Payload, FUEL : m, ACCELERATION : m_Burnrate * m_FuelVelocity / m + m_Payload, EXHAUST MOMENTUM: m_BurnRate * m_FuelVelocity, and E_M/m = -3.53 eβ J. A caption in figure style runs at the lower right: FIGURE 22 THREE-IMPULSE TRANSFER FROM MARS PARKING ORBIT TO L2 ... PERILUNE IS 111.12 KM. The designers probably took the caption format from a printed orbital mechanics text (inferred).
   - Event notes follow the orbits at two brightness levels. TCM-4 (ARRIVAL -18 MIN.) ESTIMATED 214 METERS is cyan, and TCM-6 (ARRIVAL -31 MIN.) is dimmer and partly out of focus.

   ![Transfer orbit: mixed dash patterns, tagged craft, radial scale, code variables as labels](martian-ui/05-transfer-orbit.jpg)

4. **Liftoff trajectory map.** A launch track over the US east coast stacks several layers on a dark field.
   - The base is a coastline in thin white, with state borders as faint dashed lines and small city labels (NEW YORK, WASHINGTON, NORFOLK, MYRTLE BEACH, SAVANNAH, JACKSONVILLE, ORLANDO, MIAMI).
   - The ground track is a dark red line with white dots spaced evenly along it.
   - About fourteen tilted ellipses nest along the track. They share one hue, and their brightness varies. The middle few are the brightest, and the outer ones fade.
   - An event log runs diagonally beside the track in gray: STS - 128, LAST 3 ENGINE PRE-NCPO TAL ZARAGOZA, LAST 2 ENGINE PRE-MECO & NEGATIVE STRESS, ROLL TO HEADS UP and so on.
   - A translucent block at the top left lists TIME (CLCG), LATITUDE (DEG), LONGITUDE (DEG), ALTITUDE MSL (FT), SPEED (MI/HR) and DOWNRANGE (MI) against a column of values. A KM ruler from 10 to 60 runs down the right edge with ticks of several lengths.
   - The footer reads LAT 33.257 / LON -73 ALT 6835.35 KM (DIST 13212.140 KM), EARTH INERTIAL AXES and TIME STEP : 31.00 SEC, and the STT / BURN / RAD tab row closes it.

   ![Liftoff track: map base, dotted track, nested ellipses graded in brightness, diagonal event log](martian-ui/06-liftoff-ellipses.jpg)

5. **Hermes telemetry: a heavy frame around hairline content.** The Hermes panels divide the screen with thick, bright borders. Everything inside the cells is drawn in hairlines and small type, so the frame is the only heavy stroke on screen.
   - Titles such as HERMES TELEMETRY, ORBITAL WINDOW and SM THERMAL DISPLAY are large and bold, and each is set right on the border. A tiny FEED label often hangs above a title (FEED AIRLOCK DATA, FEED TARGET ORBITS).
   - ACTIVE PROVES lists SOL REL. and SOL NOM. with filled dots and five SOL --- rows with hollow rings. DEST. PRESSURES lists CO, HCN and HCL at 0 % and ends with STABLE and two small dots.
   - ELEVATIONS is a list with two signed number columns (+52 +44 ELEV OB, +72 +63 LIB) and a few rows where the numbers are missing (MFUS 1, MFUS 2).
   - Each of the two ECAM PDL blocks has a LVL bar of about forty short segments. The segments are bright up to a marker and dim after it, and the bar ends in MAX.
   - The selected row S OPGS 56 is boxed in an accent outline, and the rows N LAD and T SAPP under it are plain. TC 3.5 is set in a light gray slab and TM 6.0 in a darker one, so the two values differ by slab brightness.
   - DETAILED LEVELS lists ten channels (DAN, THERM., CTR, CCTR, L.SND, R.SND, CH. TOP, WIND, HUM.). Each is a gray hairline with a dot at each end. On a few rows a second dot marks a value, and past that dot the track turns accent and slightly thicker.
   - A footer row holds 05RTE-3 in a filled accent tag, 234.5, 90/APAM, PSHA in a light slab and 4K60 80 L in dim type.

   ![Hermes telemetry: heavy cell borders, hairline content, two ECAM blocks and a row of pressure tiles](martian-ui/07-hermes-telemetry.jpg)

   ![ECAM rows: segmented LVL bar, boxed selected row, slabs at two brightness levels, sliders that change weight past the value](martian-ui/08-ecam-rows.jpg)

   - A row of six pressure tiles runs under the ECAM block (CABIN 8.1 PSI, BRIDGE 6.5, AIRLOCK 1 21.6, AIRLOCK 2 27.4, AIRLOCK 3 21.9, FM HOLD 8.3 μ). Each tile stacks a small accent label, a large white value with a small accent unit, a range bar and a RATIO label with two small dots.
   - The range bar is a thick white segment with a short tick at its center, between two thin dim gray segments with gaps on both sides. The white segment is long under 8.1 and short under 21.6, so its width carries a second value.
   - The same tile appears in other sets with a different palette: the planet tiles of ORBITAL WINDOW (MARS 1.67 LY, EARTH 1.01, SATURN 2.22), the HELMET STATUS sensors (VAL. SENSOR 35 %, O2 TRUNK 56 %) and the CONTACT display.

   ![Pressure tiles: label, value, range bar with a center tick, RATIO and two dots](martian-ui/09-pressure-tiles.jpg)

6. **MAV cockpit: dense flight instruments.** The MAV screens pack attitude balls, tapes, dials and a projected curve into a single panel.
   - Each attitude ball is a sphere split at the horizon, light gray above and darker gray below, with a red reticle at the center. An arc scale from 80 to 120 floats above each ball, with a dim band under the numbers and a red mark at the low end.
   - The vertical tapes read 20, 10, 00, 00, 00. The current value appears in accent type inside a light gray window. A translucent accent band with separate ticks runs beside the tape and marks a range, and a red triangle points at the tape from outside. The repeated 00 values are probably placeholder data (inferred).
   - The MAV wireframe stands inside a tilted ellipse ring at the center, with a red MAV tag on a leader and a countdown -00:12:65 in a bright boxed window under it.
   - A PROJECTED curve is a single white line over a field of faint vertical hairlines. It starts from a red dot at the left.
   - A horizontal tape at the bottom reads 80 | 90 | 97 | 100 | 110, and 97 is boxed in an accent window. Small dials from 0 to 4 have a red arc and a single accent tick at the far end.
   - The buttons come in two weights. TELEMETRY, FLIGHT, VELOCITY and ANGLE are filled red slabs with wide letter spacing. The side columns (LCDR, NO GO, DISP, HOOK, GO) are outlined boxes, and a few of them are filled.
   - The readout column from the launch console (22 .DRM, 27.3 1, 17.2 BT TR, 16 MPH TR ...) appears again beside the ring.

   ![MAV cockpit: attitude balls, tapes, wireframe in a ring, projected curve, two button weights](martian-ui/10-mav-cockpit.jpg)

   ![Tape: value window, translucent range band with ticks, red pointer outside](martian-ui/11-tape.jpg)

7. **Watney's hab computer: a separate type system.** The hab screens drop the uppercase engineering style. The designers gave them a quieter system built from a few typographic parts.
   - Each screen has a section word rotated 90° in light gray (growth, systems, wind, formula, sample, crew log). A dimmer subtitle runs beside it (potato crops predictions, general readouts, outdoor hab readings), and a short thick bar ends the pair.
   - A very large, thin, lowercase display word gives the reading (low, n2, h4, c6, N2H4, soil). Under it a white slab tag with dark type names it (soil level rooting, hydrazine reactions, monohydrate).
   - A tiny gray lowercase header names each panel (visual representation, estimated calculation, date information, 4D wind power processed). A stack of fine horizontal hairlines fills the band above the header.
   - The area charts overlap two smooth areas. The back area is darker and lower in opacity, and the front area is lighter. Only the front area has a white stroke, and that stroke ends in a hollow circle. A row of thirteen gray dots runs under the chart in place of an x axis. Above one peak, a "top" label floats over a small dot-matrix triangle and a single dot.
   - Number columns stay gray (100.984.928, 102.984.029), and the short codes beside them (RS, XD, MR) are the only accent text in the block.

   ![Hab charts: thin display word, slab tag, two overlapping areas with a single stroke and a dot row](martian-ui/12-hab-charts.jpg)

   - The systems table works like a drum. The code column shows the current entry c6 in accent, with d2 above and b4 below in gray, and the cell edges cut off both neighbors. The m column counts up (0.09592, 0.10256, 0.10877 ...) with a short dash after each value. The current value 0.14476 is accent, and a faint band runs across the full row behind it. A blurred vertical streak in the middle column suggests the table scrolls (inferred).
   - The wind panel draws a sphere from dots. The dots grow and brighten toward the lower right, so the sphere reads as lit from that side. A ring of radial ticks surrounds it, and the tick length carries data: the ticks are short at the top and left and longest at the right. A dashed accent circle runs outside the ticks and breaks for the labels 89° and -1°.
   - Beside the sphere, angle 181° is set in a white slab. A second drum (210, 220, 230, 240, 250) shows 230 in accent and the other values in gray, with a thick vertical rule beside it.
   - The growth panel shows a root render as a particle cloud in a grainy box. A tick ruler runs above and below the box, and each ruler has a dashed line along it. The caption Potato crop 2.8 x is boxed in a thin outline. The ingredient list right-aligns accent names (maize meal, wheat bran, molasses meal) against gray numbers.

   ![Wind panel: dot sphere graded by size, tick ring with tick length as data, broken dashed circle, value drum](martian-ui/13-wind-sphere.jpg)

8. **Tables that dim rows.** Several Hermes tables mark state by brightness alone.
   - The VALUES : APP 1, APP 2 and APP 3 blocks each list the rows AA to AF with a value, a code (XP - 01, FT - 02, PL - 03) and an index (1A to 1G). In APP 2 the rows AB, AC and AE are lit, and the other rows drop to roughly a third of their brightness. In the dimmed rows the code column almost disappears. Each block lights a different set of rows.
   - Under each block, a boxed two-letter code (RS, FH, MR, GS) pairs with a small three-line feed note (H - FED. 05, 022.100.309 HT.3, v.2.0).
   - The SYSTEMS UPDATE RECEIVED waveform beside them has two layers, a bright outer envelope over a darker inner band, on a 0.5 to -0.1 axis. The CREW DATA TRANSFER video is grayscale with heavy horizontal scanlines.

   ![App values: lit rows and dimmed rows, a boxed code and a feed note](martian-ui/14-app-table.jpg)

9. **Shared text blocks and parts across the film.** The designers reused text and components between locations, even where the two screens appear far apart in the film.
   - The readout column 22 .DRM / 27.3 1 / 17.2 BT / 16 MPH / 1.3 M / 14.70 / 3 DMR / 4 WEST / 13.74 / 8.9 appears on the NASA launch console, in the MAV cockpit and as REL. TELEMETRY on the Hermes (25 .drm, 27.0 1, 15.8 BT TR ...), with small changes to the values and the case.
   - ATV - HERMES / M_FA_1 / A_1_1 / SU READYAUTO / DS and AZM / ELV / KURS / FMHOLD appear on both the UAS docking screen and BRIDGE CAMERA. APPROACH / PCE DUPL / ACTIVE 2 appears in the MAV cockpit and on BRIDGE CAMERA.
   - The 80 to 120 arc scale over an attitude ball appears in the MAV cockpit, on the Hermes UAS panel and on COMM 01 INPUTS. The timestamp G 034 / 22 : 22 : 208375 appears on both the THRUSTERS PANEL and COMM screens.
   - The label set PMP BDY / RSVR / ACCUM / HX IN on the SOL 54 terrain map comes back on SM THERMAL DISPLAY as CIRC PMP / PMP BDY / RSVR / ACCUM / HX IN / OUT.

## Lessons for VX and AX

Palette is left out on purpose. Colors for the toolkits are our choice, so the lessons below cover structure, density and luminance only.

- **Put a small mark under every value.** The pressure tiles stack label, value, unit, a range bar and a status pair of dots. An AX readout component could take this exact stack. The range bar is a thick segment centered on a tick between two thin dim segments, and its width carries a second number such as a tolerance or a spread.
- **Use three-state dots for channel status.** A dim filled dot means off, a ring with a bright core means on, and a hollow ring in the alarm hue means fault. Three of these on a hairline leader to a label make a status row that stays legible at a glance. VX could draw the same states with stroke and fill alone.
- **Change the stroke past the value.** The DETAILED LEVELS sliders keep a gray hairline up to the value dot and switch to a thicker, brighter stroke after it. The LVL bar does the same with segments. An AX slider or meter could use one path split at the value, with two stroke widths and two opacities.
- **Mark state with row brightness.** The APP tables light three rows and drop the rest to about a third, and the dimmed codes almost vanish. AX tables could show selection, filters and missing data this way without background fills.
- **Show the current item in a drum.** The hab tables show the selected entry in accent, with gray neighbors clipped by the cell edges and a faint band across the row. This works as an AX picker or as a scrolling readout, and the clipped neighbors imply motion even in a still frame.
- **Draw plots as figures.** The orbit and peak plots use mixed dash patterns to tell series apart, a bracketed marker on a chosen point, a dashed fit through it, a typed formula and a caption in figure style. An AX hero plot could carry the same annotation layer: a figure number, a one-line caption, and code or formula text as low-brightness labels.
- **Let tick lengths and dot sizes carry data.** The wind ring varies tick length around the circle, and the dot sphere varies dot size and brightness across its face. Both are cheap in SVG or canvas, and both give a radial chart a second level of detail without extra labels.
- **Grade brightness across a family of strokes.** The liftoff ellipses share a hue and fade from a bright middle to dim outer rings. The same rule could apply to AX contour sets, orbit families or confidence bands.
- **Keep heavy strokes on the frame only.** The Hermes grid uses thick bright borders and puts only hairlines inside the cells. The titles are set right on the border. An AX layout could reserve its single heavy stroke weight for the outer cell grid.
- **Give feeds a separate overlay.** The launch video has column heads along its top, an inside ruler and a darkened bottom band with radio rows. Any AX image or video panel could take the same three layers. A wireframe that partly covers a text column also gives a cheap depth cue.
- **Use accent as a selection marker.** In the hab screens the accent goes to the current drum entry, one table value, the short codes and the slab tags. Everything else stays gray. Whatever hues we pick, the accent budget in a hab-style panel stays at a few words and a single stroke.
- **Reuse text blocks with varied values.** The designers copied readout columns, label sets and timestamps across the NASA, MAV and Hermes screens and changed a few digits each time. AX mock data could come from a small library of such blocks with jittered numbers, which keeps the vocabulary consistent across panels.
