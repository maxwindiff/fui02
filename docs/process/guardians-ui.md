# Process reference: Guardians of the Galaxy UI reel

![Contact sheet: 36 frames across the video](guardians-ui/00-contact-sheet.jpg)

Source: https://www.youtube.com/watch?v=b0ve2nHEVWw (local copy `references/process/TerritoryStudio - Guardians Of The Galaxy ｜ UI Reel ｜ Territory Studio [b0ve2nHEVWw].mp4`). The reel runs 122 s at 720p with no narration. Territory Studio cut it from the screens they designed for Guardians of the Galaxy (2014), with short film clips between them. The screens fall into a few families: the Nova Corps lineup overlay, the Kyln prison control desk (headed SC 43), a tower schematic set in an alien script, the orange spacecraft and cassette screens, magenta symmetric panels, and cyan Nova Corps analysis screens. The scene names are inferred from the film. The reel shows no software, so the notes below describe finished screens. Where a note covers how a screen was made, it is inferred.

The reel is strongest at its kit of small instrument modules. The designers tiled cells, chips, knobs, faders and status rows into dense desks, and they reused the same modules across screens. It is also a good study of centerpiece rings, which the designers built from many concentric bands with a different texture and brightness in each band.

## How the screens are built

1. **The SC 43 desk as a tiled cell grid.** The prison control desk is a grid of six identical CELL modules beside a status column and a core ring. The frame around them is as busy as the modules:
   - The header pairs a small diamond outline with SC 43. SC is white and 43 is yellow. A line of micro text (*** CODE TRANS. ACCEPTED) runs under it beside two dim progress bars.
   - An index row of five values (34.0012 to 34.0016) runs along the top. Each value has a small square bullet. Most bullets are white, and one or two take an accent tint. The designers repeated this exact row under the network plot, under the waveform and along the bottom of the ring screen, so it works as a recurring ruler.
   - Both edges carry a vertical tick ruler with tiny numbers beside it (0345, 0391, 0225 and so on), drawn at very low brightness.
   - A footer string (ON, GET, //43, *21, GET, //W, SO, 24, CLUE, OFF) repeats twice across the bottom rule, along with +03233, SC ON, 35 and +03523.
   - The top right corner holds a four-pointed star logo in a bracketed box captioned SCI 430422.

   ![SC 43 desk: six CELL modules, a status column, the core ring and a mirrored SYSTEM plot](guardians-ui/01-sc43-cells.jpg)

2. **The CELL module.** Each cell repeats the same parts, and the data varies a little from cell to cell:
   - The title mixes two weights. CELL is set in a thin, light face, and the number (02) is set bold and bright. Beside it a filled square precedes GRIDLINE OPTIMAL, and the two words take two different tints at the same size. One cell reads NO GRID.
   - A dot-matrix square (an irregular pattern of filled cells) is drawn inside a double frame. On the selected cell, CELL 02, the outer frame turns bright. The other cells keep a dim outer frame, so this frame is the only difference between a selected and an unselected cell.
   - To the right are two columns of five chips (X1 ON 34%, X2 ON 47%, X3 ON 86% and so on). The chips share a size and font, but their fills come in about four levels: a near-black fill, a dim brown, a bright tint and a full highlight. In each column one or two chips are bright, and the rest stay dim.
   - Under the chips runs a code block in a monospaced face (002002, CELL 02 CIM DATA 00 FALSE, <VAR22> ...355677789 BCN MISTRAL--, TRUE VALUE. CELL COMP. <>).
   - A rule with a dot at each end closes the block. Under it a row of four boxed fields (API.34 02 ONLINE, VAL FALSE, SCREEN '03, 9) works as a footer, and a strip of diagonal hatching runs below that.
   - A vertical tick ruler runs between neighboring cells, so the gutters also carry marks.

   ![CELL 02: two-weight title, double-framed matrix, chips at four fill levels, code block, field row, hatch strip](guardians-ui/02-cell-module.jpg)

3. **The status column.** Eleven rows run down beside the core ring. Each row has a number in a dim box (01 to 11), a short leader line, and an outlined pill with a letter-spaced word. Nine pills read ACTIVATED, and rows 09 and 11 read NOT ACTIVE. On those two rows the designers changed only the tint of the number and the pill. The box, the leader and the spacing stay the same as on the other rows. Thin dark separators run between the rows.

   ![Status column: rows 09 and 11 switch tint and keep the row structure](guardians-ui/03-status-list.jpg)

4. **The core ring and the SYSTEM plot.**
   - The core ring has at least four layers. The outermost is a fuzzy halo of particles. Inside it runs a dense ring of short radial ticks, then a band of thin concentric lines in a second tint, then an inner ring. A single solid arc segment of about 70 degrees is the brightest mark in the module.
   - Behind the ring, vertical streaks of different lengths and brightness fall like rain. A dim translucent box lies behind the ring and darkens the streaks inside it, which separates the ring from them.
   - SCI 430422 is printed under the ring, with SCI in white and the digits in a tint. A small blue level bar and PROCESS 14243 fill the lower left corner.
   - The SYSTEM plot below is mirror-symmetric. Square markers step inward row by row from each edge and form a V. Short bars in the center column are each drawn as three stacked hairlines. Their tint differs between the left half and the right half. Scale numbers (12, 36, 34, 35) appear at both edges, and they alternate between a large bright number and a tiny dim one. A dot grid and micro labels under each row fill the rest.

   ![Core ring: particle halo, tick ring, line band, one bright arc, over falling streaks and a dim backing box](guardians-ui/04-core-ring.jpg)

   ![SYSTEM plot: mirrored markers forming a V, triple-hairline bars, big and small scale numbers](guardians-ui/05-system-mirror.jpg)

5. **The SC 43 console: knobs, faders and a network plot.** A second state of the same desk swaps the cells for controls:
   - Knobs are grouped under filled header blocks (DAT., ASP <01> LEFT, ASP <01> RIGHT, ENC. <02> CENTRAL, FED. <03> LEFT, BALANCE, ACT. <04> UPPER). Each knob is a ring outline with a short pointer tick inside in a contrasting tint, and a ring of dim ticks around the outside. The pointer angle differs from knob to knob. Where a group has an empty slot, the designers filled it with three tiny rows of 34.00%. Vertical hairlines with dot terminals divide the groups.
   - In the ACT. groups at the right end, the knob rings are broken arcs. They read as a disabled or partial state (inferred).
   - The faders are vertical tick ladders with translucent caps. Each cap has a brighter border and a center line. The scale numbers beside them alternate between large (12, 36) and small (96, 50). A large readout (2.7) is set in a dark inset box with corner brackets. The buttons are outlined squares with a dim filled square inside, and the action bars (TRACK WRITE, DATA, EXT., CUE.) are filled blocks with letter-spaced text.
   - Seventeen numbered channel slots (1 to 17) run along the bottom. Each slot is a boxed button over a CON label and micro values.
   - The network plot has five nodes. Each node is a ring with a small star inside it, and hairline edges connect the nodes. A single filled square without a ring marks a sixth point near the middle. A dashed partial circle and a dashed crosshair grid lie behind them at low brightness. Two blocks of code text are placed inside the plot area, and vertical tick ladders frame it on both sides.

   ![Knob groups under filled headers, with micro readouts in the empty slots](guardians-ui/06-knobs.jpg)

   ![Network plot: ringed nodes, one bare square node, dashed grid and arc, text blocks inside the frame](guardians-ui/07-network.jpg)

6. **The centerpiece ring.** On the next SC 43 screen a large ring fills the center. The designers built it from many bands, and each band uses a different technique:
   - an outer thin full circle at low brightness, with a small ring handle on its left edge that rides a horizontal line
   - a band of small dim rectangles that reads as a segmented track
   - a dense band of thin concentric lines that covers about two thirds of the circle and gets brightest at the lower right
   - a ring of radial dashes in a second tint
   - a jagged, noisy band near the bottom that reads as a circular waveform
   - inner rings with solid arc segments of different lengths in two tints, around a small center ring

   A straight vertical seam runs through the top of the ring. The texture on the left of the seam is boxy, and on the right it is made of dots. The designers probably composed the ring from separate halves or passes (inferred).

   ![Centerpiece ring: each band uses a different mark, with a visible seam at the top](guardians-ui/08-ring-layers.jpg)

   - Callouts connect the ring to side panels. Each callout label (aS.7 HISTORICAL_TRANS., aS.8 core //FAIL TEST 2, aS.9 ANALYSIS DATA TRN.) is underlined, and the underline continues into the leader line that runs to the ring. The label's underline and the leader form a single stroke.
   - The HISTORICAL_TRANS. panel holds a waveform built from dense vertical hairlines. Their lengths follow an envelope that pinches in the middle. A dark shadow band runs under the lower half. Two lines of mixed-case micro text (heat VALUATED TO MINOR -35660) appear above it, and the 34.00xx index row runs below.
   - The 02 ACTIVATED panel pairs a small level bar and 14.235 with a column of long digit strings and a thumbnail labeled BALANCE. The thumbnail is a fan of bright lines pinched to a point.

   ![Callouts: the label underline turns into the leader, an enveloped hairline waveform, a BALANCE fan thumbnail](guardians-ui/09-waveform-callout.jpg)

7. **The orange spacecraft and cassette screens.** These screens use a warmer scheme with the same grammar of rules, index rows and modules:
   - The cassette deck screen centers on a 3D cassette with two exploded reel stacks above it. Each stack has a ring of dots, a cage of vertical slats and two flat ring outlines.
   - VU-01 and VU-02 mirror each other in the top corners. Each meter is a half-dial on a fine grid with scale numbers along the arc (20, 10, 7, 5, 0, 3, 5). The numbers vary in size and tint along the arc. The arc itself fades from gray into the accent tint toward one end, and a dashed needle crosses it.
   - The header strip runs between double rules. Small capsules rest on the rules at irregular intervals, and the index values (0.2371, 07556, 02, TR __ 23 0.3 UTUE, 02341, DGF, EFT, 45745U48, 03R) are spaced between them. S-8.45 is the largest text. In the code blocks beside it, small filled chips highlight single words inside the text.
   - A bottom strip is divided into bays by vertical rules, with a small ring rivet at each junction. The bays hold a line chart on a grid, two reel gauges joined by an arrow, a dot field with a tiny histogram, and an equalizer with four knobs and six sliders over a +35 to 0 scale and a 12 to 500 frequency axis. Rotated labels (0101, 03R) run up the outer edges.

   ![Cassette deck: mirrored VU meters, exploded reel stacks, capsule header strip, bays below](guardians-ui/10-tape-deck.jpg)

   - On the playlist screen (TRK - 9904 to TRK - 9907), a column of seven circular icon buttons runs down the right side. Each button is a ring with a glyph inside, and a short white arc covers part of each rim. The white arc is at a different position on each button. Behind the column runs an arc band of dense radial hairlines. The index string from the header repeats along the right edge, rotated 90 degrees.
   - The spacecraft schematic screen has blocks labeled 002 and 003. The numerals are large outlines at low brightness, and each zero has a dot in its center. Beside each numeral is a small framed ring with capsule handles at the midpoints of its edges, then a stack of nine bars in mixed lengths and tints. A horizontal bead line of capsules and dots in several sizes and brightnesses runs between the two blocks.
   - Along the top of a third screen in this family runs a row of twelve slots. Filled slots hold a ring icon, and the designers drew each empty slot as a square with a single diagonal slash. Each slot has a two-line number pair beside it (001/002, 8455/002).

   ![Icon column: rings with white arcs at different positions, over a hairline arc band](guardians-ui/11-icon-column.jpg)

   ![002/003 blocks: outline numerals, framed rings with edge capsules, tinted bar stacks, a bead line](guardians-ui/12-number-blocks.jpg)

8. **Shared chrome across schemes.** The designers reused the same parts across screens that look unrelated:
   - The index string 0.2371 07556 02 TR __ 23 0.3 UTUE 02341 DGF appears on the orange cassette screen, on the cyan teardrop screen and on the cyan orbit screen. Only the tint changes.
   - The ring knobs with a contrasting pointer tick from the SC 43 console reappear in the side columns of the green sphere screen.
   - The tower schematic screens replace every Latin word with an alien script, and they keep the same layout grammar: titles over rules, boxed charts with row labels, rows of micro text and small hexagonal icons. The glyph text comes in the same three brightness levels as the Latin text on other screens.

9. **The cyan analysis screens.**
   - Three teardrops fill a triptych. The designers built each one from hundreds of overlapping translucent strokes. The strokes add up where they cross, so the outline is brightest and the interior stays darker (inferred additive blending). A small ring with a vertical line marks each center. A five-digit ID (00359, 03662, 03556) is printed in the top right corner of each frame.
   - The labels in the columns between the teardrops are rotated 90 degrees. Each entry is a short code with a value (SIG +<77.360>). Some entries are set on a filled tab and others stand bare, which gives the columns a vertical rhythm of bright and dim blocks.
   - Horizontal glitch lines cut across the whole screen at irregular heights. Each line shifts a thin slice of the image sideways.
   - On the orbit screen, a field of tiny squares covers the background. The squares vary in brightness by area, and some columns switch to hollow circles. Satellite rings are strung on a diagonal line with beads along it. Each satellite throws a fan of hairlines ending in small dots.
   - Labels such as TP37 carry a tiny superscript value (0.26) above the main text and a ring icon to the left.

   ![Teardrop: hundreds of translucent strokes, rotated side labels on filled and bare tabs](guardians-ui/13-teardrop.jpg)

10. **The lineup overlay.** The first shots composite UI over the lineup footage. The overlay lies between the wall and the glowing height bars, and the bars pass in front of the UI.
    - FINGERPRINT is the brightest label. An elbowed leader runs from a dot on its left, under the word and out to a dot at the right.
    - SYSTEM MATCH is wide-tracked text in a second tint. A pill reading 02 ACTIVATED appears beside a scanned hand.
    - A small bracketed box holds a scatter of a few bright dots. A tiny table of colored cells fills another box below.
    - The name card on the left uses three tiers: NAME in micro text, DRAX large, then SUBJECT: DRAX and a block of attribute rows (ALIAS, SPECIES, LENGTH: 203 MICROBULES, WEIGHT: 3892 GRETS).
    - A ruler with triangle markers and translucent strips runs along the bottom of the frame and reads as a timeline.

    ![Lineup: overlay between the wall and the height bars, an elbowed leader under FINGERPRINT](guardians-ui/14-lineup.jpg)

11. **On camera.** Several shots show the same graphics on practical monitors on set. CELL 05 and CELL 06 appear in a shallow-focus close-up, and the Drax bio appears on a tilted screen. When the camera blurs the fine micro text, it still reads as texture, and the large titles and bright chips stay readable.

## Lessons for VX and AX

Palette is left out on purpose. Colors for the toolkits are a separate decision, so the lessons below cover structure, density and luminance only.

- **Build a small module kit and tile it.** The CELL module, the status row, the knob group and the fader block each repeat many times with small changes in their data. An AX desk could be built the same way: a few rich modules with fixed structure, tiled into a grid, with the values varied per tile.
- **Mark selection and exceptions with the smallest change.** CELL 02 gains an outer frame. The NOT ACTIVE rows change the tint of two marks and keep everything else. AX could treat a state change as a single added frame or a single tint swap and keep the module structure fixed.
- **Set fills in a few discrete levels.** The chips use about four fill levels at a single size and font, and only one or two per column are bright. A chip component in AX could take a level from 0 to 3 as its only styling input.
- **Split a label into two weights or tints.** CELL is thin and 02 is bold. SC is white and 43 is tinted. GRIDLINE and OPTIMAL take two tints. This gives a label internal contrast at a single size.
- **Build a hero ring from bands of different kinds.** The centerpiece ring stacks a hairline circle, a segmented track, a dense line band, a dash ring, a noisy waveform band and solid arcs. The bands differ in mark type, coverage and brightness. An AX hero ring could use this list as a checklist and map each band to a different data series.
- **Put a dim backing box behind a bright plot.** The core ring is drawn over a translucent dark box that suppresses the streaks behind it. The background stays busy, and the plot still separates from it.
- **Fill empty slots and gutters with data-like marks.** Micro percent rows fill the empty knob slots. Tick rulers fill the gutters between cells, and code text blocks fill the open areas of plots. All of these marks stay at low brightness.
- **Alternate big and small numbers on scales.** The fader and SYSTEM scales alternate a large bright number with a tiny dim one. VX and AX axes could do the same, so a scale reads at two distances.
- **Draw the leader as the label's underline.** The callouts on the ring screen use a single stroke for the underline and the leader. In SVG this is a single path that starts under the text and bends toward the target.
- **Recycle index strings as chrome.** The 34.00xx row and the 0.2371 07556 string repeat across screens, along edges and rotated on side rules. A small set of fixed index strings in the toolkits would give every frame edge this texture cheaply and consistently.
- **Vary a repeated mark by a single parameter.** The icon buttons share a ring and differ only in the position of a white arc. The knobs share a ring and differ only in pointer angle. When a row varies a single parameter, it gains some life and still reads as uniform.
- **Use translucent strokes in bulk for organic plots.** The teardrops are hundreds of low-opacity strokes. On canvas with additive blending, AX could draw distributions or trajectories this way, so that density shows as brightness.
- **Draw empty slots with a placeholder glyph.** The slashed square marks an empty slot in a row of icons. AX rows with missing data could use a fixed placeholder glyph in the same way.
