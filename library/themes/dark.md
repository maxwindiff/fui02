# FUI Reference Analysis: dark

Tiles refer to the overview sheet: [1] control wall, [2] Tron-like glow render, [3] world-map tracking board, [4] curved war-room wall, [5] cockpit holo-panels, [6] holo-tablet, [7] Rodygin reactor HUD, [8] Bercea holo-table. Motion clips: IMG_4457 (red suit-diagnostics ring), the amber particle clip, IMG_4942 (see library/motion/IMG_4942.md).

## 1. Essence & Visual Archetype
- Cinematic night-ops instrumentation: near-black void with cool cyan-blue linework, and one warm accent (amber [2][8], orange city lights [3], red alerts [3][5][7]) per scene.
- Light comes from thin strokes and small glowing glyphs, never from filled panels. Everything reads as projected onto or floating above a dark surface ([5], [6], [8]).
- Non-web cues: perspective-tilted and elliptical instruments ([7], [8]), text that sits at small scale around one large focal object, and panels that are translucent trapezoids or have no edge at all.

## 2. Spatial Layout & Composition
- Focal instrument plus peripheral telemetry: a large radial or map element takes 60-80% of the frame ([3] map, [7] concentric rings, [8] disc, IMG_4457 ring) and data clusters sit in the corners or on rails.
- [3] is the closest analogue to a data application: a header strip on top, a full-bleed map in the middle, a 6-up card strip on the bottom with a database readout on each end. Margins are about 0.3% of the width, so panels almost touch the frame.
- [5] spreads three trapezoid glass panels along the lower third and leaves the upper two thirds empty except for a small centered flight HUD. The empty field makes the 9-11px type look intentional.
- Framing grammar: a 1px hairline rail on one edge, bracket corners around the active card ([3] bottom strip, orange-edged active face), a thick colored title bar with inverted text ([3] RST TRACKING DATABASE, a lime bar). Nothing is a rounded box with a drop shadow.
- Density contrast: [7] and IMG_4457 pack ticks, bars, and numbers into arc segments, and large areas of the same frame stay at 0-3% luminance.

## 3. Typography & Information Hierarchy
- Tier 1 (hero numeral): [7] "68.2%" at about 2.5% of frame height, white on a blue panel, with a small caps label above it. IMG_4457 stacks four percentages (76 / 14 / 23 / 45) in a squared display face.
- Tier 2 (title): [7] "R2/PWR STATUS" at about 3% of frame height, two weights in one line (white "R2/PWR", cyan "STATUS"), over a 1px cyan underline with a small triangle at the right.
- Tier 3 (row label and value): [5] "CF-007 BULLDOG 26% H56" at about 1.6% of frame height. Condensed or semi-condensed grotesque, uppercase, white-cyan for the name and value, red for the status code.
- Tier 4 (micro labels): [3] card headers and table rows at about 0.8-1% of frame height (roughly 9px on a 1080p frame), uppercase, widely tracked.
- Tier 5 (ticks and axis numerals): [7] chart axes (0.2 / 0.4 / 30 / 40 / 50 / 60) and [3] edge gutter numbers (000, 058, 144 ...) at about 0.7% of frame height, 40-50% opacity.
- Index syntax: IDs in a mono-like face right-aligned on the card header ([3] "RST ID 016378"), slash pairs ([7] "R2/PWR", "GSR/A2", "SET GROUND /0.025"), nav tabs along the bottom with the active one brighter ([5] OVR WEAP PWR SHLD DIAG CMD CONF CARG STAT).

## 4. Color, Luminance & Material System
- Void / canvas: `#05070b` to `#0b0e14`. The overview sheet background sits at about `#0a0b10`.
- Deep surface: `#0d1520` to `#101c2c` for panel fills. Panel fill is barely lifted above the void and needs the hairline to read.
- Hairlines and rails: cyan `#2f7fa8` at 50-70% alpha, with brighter segments at `#4fd0ee`. Quiet rules: `#1d2f40`.
- Primary ink: white-cyan `#cfeaf5` for names and values. Secondary ink: `#6fa6bd`. Disabled and tick ink: `#34505f`.
- Blue field (tile [4] wall and [7] chart panel): `#1f4f9a` to `#2a6fd0`, with white linework on it.
- Warm signal: amber `#ffb000` / `#f59a0a` ([2], [8], the amber clip). Orange alert badge `#f28a1e` with dark text ([7] "UPD").
- Critical: red `#e0343c` for codes and status ([5] H56 H67 H84, [3] BLOODSHOT badge). Positive/live: lime `#a6e22e` ([3] ACTIVE, DALTON / TIBBS).
- Material: cool glow bloom on cyan strokes, fine hatch bands inside ring segments ([7]), a pixel-grid fill in the central ellipse ([7]), subtle chromatic fringing (red/cyan offset) on small orange glyphs ([7] "GSR/A2"). Glass panels in [5] have a brighter bottom edge and a faint vertical gradient, with a ghosted duplicate of the text beneath each row.
- Depth stack: Z0 black void with a haze (warm in [7], cool in [5]); Z1 a large map, disc or ring in dim cyan; Z2 glass panels and charts; Z3 white micro-type and glowing pips.

## 5. Micro-Chrome & Recurring Motifs
- Short white tick dashes on the rings ([7]), square pips and tiny squares around a target ([7], IMG_4942), dotted 2x3 pip matrices, stacked hatch rectangles.
- Elbowed leader lines linking a label to its object ([5] diagonal slashes at the panel corners, [3] arc paths with node dots).
- Colored status pips next to rows: [3] bottom-strip S/G/D columns with small green and amber bars, [5] flame and circle icons with a count.
- Coordinate and ID stamps in the margins: [3] gutter numerals on both sides and tiny nav text in each corner.
- Small play/collapse glyphs in the header corners ([7] "-", triangle, "01/03" pager).

## 6. Motion & Ambient Life (Observed or Implied)
- Amber clip: glowing points and chevron glyphs flash in at 0.3-0.7s, a bloom swells, and an arc of segmented bars wipes in by 1.7s and then holds steady. After the boot, only a small core pulses.
- IMG_4457: a ring HUD with slow numeric tick-up (the knots readout moves 232, 238, 242, 246, 249 across 5s). The arc bar graphs flicker in the red band. Layout does not move.
- IMG_4942: panels branch out through orthogonal leader lines at about 500ms, then settle (see its own brief).
- Implied for data views: numbers increment in steps, segment bars light up in order, and a thin chart line draws in with a trailing glow.

## 7. Actionable Recipe for Novel Generation
1. Make the void almost black and define panels only with a hairline plus a fill that is 3-5% lighter than the canvas. Do not use card shadows or rounded corners.
2. Reserve one warm accent per screen and one red for critical values. Everything else stays in the cyan family at 3-4 opacity steps.
3. Put one large focal instrument or map in the frame and let the tables hug the edges, as in [3] and [5]. Leave at least one third of the frame empty.
4. Use a title bar with inverted text or a two-tone title ([3], [7]) in place of a heading with a border.
5. Finish each element with a tick, pip or code stamp (`RST ID 016378`, `01/03`) so every block carries an index.

## 8. Density & Small-Type Notes
Type size and weight
- On a 1080p frame, [3] runs its row text at about 9-10px and its header text at 8-9px. [5] runs the main list at 17-18px, which suits a projected cockpit, and its tabs at 9px. A data app at 8-11px matches [3].
- All small text is uppercase and regular or medium weight. Bold appears only in Tier 2 titles and in the value of a row ([3] ACTIVE, 392MS in the readout). Thin weights are avoided because they disappear on a dark ground.
- Letter-spacing grows as size drops: about +0.08em at 9-10px ([3] headers), +0.12em or more on nav tabs and gutter labels ([5] bottom tabs), and 0 to +0.02em at 17px ([5] rows).
- Faces are condensed or semi-condensed grotesques and squared techno faces ([7], IMG_4457). Mono appears for IDs and timecodes ([3] "00:40:23 / 10:05:00").

Contrast and opacity steps (four levels)
1. 100%: values and active items, `#e6f6fb` ([3] ACTIVE and the selected face, [7] 68.2%).
2. 70%: row names and labels, `#8fc4d6` ([5] ship names, [3] "SATELLITE RESPONSE").
3. 40-45%: tick numerals, gutter numbers, inactive tabs, `#4a6b7a` ([3] edge numerals, [5] inactive tabs OVR / WEAP).
4. 20-25%: ghost rules, grid and the faint duplicated text, `#1f3342` ([3] map graticule, [5] shadow rows).
- Status colors keep full saturation at small sizes. Red codes in [5] (H56, H67) are the same size as the white value beside them and remain readable because they are the only red on the row.

Rows, tables and lists
- No zebra stripes and no full-width row borders. Rows are separated by line spacing of about 1.5-1.8x the cap height ([5] list, [3] DATABASE block), with an occasional 1px hairline under a header ([7], [3]).
- Groups are separated by empty space or a column gap of 2-3 characters. Inside a group, a thin colored bar or pip column marks state ([3] S / G / D columns with 3 rows of 2px bars).
- Column alignment: names left, values right, the status code in a third, fixed column ([5] "26%  H56"). Header labels sit above at 50% opacity. Pair rows are placed two-up in a grid ([5] two columns of ship rows).
- Selection is shown by an orange or cyan edge on the card, a brighter ID, and a brighter face ([3] last card), not by a background fill.

Numbers and units
- Numerals are tabular and uppercase-compatible. Units are set small and adjacent without a space ([5] "26%", "2500m", "300i"; [3] "392MS", "0.5MS"). Where units are separate, they use 60-70% opacity and the number stays at full ink.
- Padded IDs (`016378`, `000196`) are right-aligned in the card header. Signed values use an explicit minus ([7] "-273.8", "-157.3") with a small up/down triangle for step.
- Hero numbers pair with a tiny caps label above ([7] "TOTAL LOAD" over "68.2%"). The label is about 35% of the number size.
- Times use `HH:MM:SS / HH:MM:SS` with the second part dimmer ([3]).

Charts at small scale
- Line series are 1-1.5px strokes in cyan-white `#bfe9f7` on a blue panel `#16355f` ([7] chart), with no markers. Falling and alert endpoints get a red label and a square handle (about 6px, white fill).
- Area fills are absent, or a diagonal hatch at 10-15% opacity. A faint horizontal band under the line serves as the baseline.
- Gridlines: 1px, 15-25% opacity, only on the major axis ([3] map graticule, with every fifth line brighter). Ticks are 3-4px dashes and the labels sit 6px from the axis at tier-5 size, 40-50% opacity, in 3-4 characters.
- Mini charts in [5] (EM 266 / IR 513 / CS 513) use three side-by-side 1-1.5px traces, each in one color (green, orange, blue) with a 2px baseline rule and a two-part label below (name then value). Each chart is about 100px wide.
- Segmented bars (IMG_4457, [7] ring bars, the amber clip arc) use 2-3px segments with a 1px gap. Bars are the preferred form for 0-100% values at small size, with red for the critical range.
- Maps and scatter fields ([3]) carry labels as small dark chips with white text (about 9px, uppercase) offset from a 3px dot by a short leader.
