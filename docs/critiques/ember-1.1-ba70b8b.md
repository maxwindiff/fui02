# AX Visual Critique — ba70b8b

Model: Muse Ember 1.1 (`meta/muse-ember-1.1:free`) · Commit: `ba70b8b`
("performance: print fills only when printing, cached layers, cheaper train and table updates")

## Method and constraints honoured

Rendered frames captured myself with `tools/fui_capture.mjs` at 1440×900 from
`http://localhost:5299/` for `#train #perf #interp #re #sim #demo1 #demo2 #demo3 #demo4`
(settled + boot-sheet + idle-sheet each; all nine reports: 0 console/runtime errors, no
viewport overflow). I viewed the settled frames for all nine tabs, boot sheets for Train,
Perf and Sim, and idle sheets for Train, Sim, Interp and Demo3. Reference renders viewed
include `references/layouts/95D44904-…jpeg` (channel-response board), `IMG_3178.jpeg`
(OFA Systems), `references/themes/dark/cockpit.jpg`, `enders_holo-tablet_mockup_01_…`,
`IMG_4453.JPG`, `references/themes/translucent/mkVII_POV_HUD_GFXonly_…`, a Stack Overflow
white-ink telemetry render in `references/themes/light/` and the vector-CRT green/orange
board. Briefs read: `library/briefs/ax-analyst.md`, `library/themes/dark.md`.

Earlier critiques in `docs/critiques` / `docs/critique` were **not** read before forming
this view. No source files were changed.

Author constraints are treated as hard: **white is the primary ink; no hero/focal panel;
no background grid lines; no additional glow** (both tried, both hurt readability). Every
fix below works inside those limits. Where the Hollywood references achieve an effect with
a focal instrument, background graticule or bloom, I suggest the analyst-brief equivalent
(luminance stepping, edge light, real data in empty area) instead of recommending the
rejected technique.

## Verdict

- **Anti-Web Score (vs Hollywood SOTA): 6.5/10.** Against its own analyst brief
  (dense, small, readable, data-driven motion): roughly **8/10**.
- **Overall Status: `NEEDS REVISION`**
- **One-line diagnosis:** the *data texture* is already Hollywood-grade — segmented bars,
  dot matrices, a real trace timeline, wireframe machines — but the *composition* is
  spreadsheet-grade: equal rectangles, equal header bands, and large panels whose area is
  set by the grid rather than by the data inside them.

Would removing glow/dark-mode reveal a normal web dashboard? On Perf, RE, Sim and Demo2/3,
no — those read as instruments. On Train's lower row, Demo1's tail and Demo4's right rail,
closer to yes: rows of grey-banded boxes on black, awaiting content.

### What already beats or matches the references (keep)

- **Perf P1 trace timeline** is the strongest screen: a full-width overview strip, four
  rank lanes with forward/backward/all-reduce segments in restrained colour, and the
  "Rank 3 gates every all-reduce +48.5ms" insight earned visually by the late lane. The
  channel-response reference achieves its effect with one straight strip; Perf does it
  with real data. Demo2 P1 is an honest, recognisable homage to that board.
- **Interp I1 prompt tokens**: orange token chips with per-token percentages and the
  "NEXT Mary 44.6% · them 21.2% · John 6.0%" line underneath — this is the single most
  legible piece of micro-typography in the toolkit, and it needs no glow.
- **RE (Binary) B4 disassembly**: address / bytes / mnemonic columns at 22% grey with
  string annotations in cyan; density comparable to the channel board's segmented strips.
- **Sim S2 joints tracking**: eight stacked white/orange-paired traces with dashed
  pressure limits — exactly the "strokes in pairs" discipline of the vector-CRT brief.
- **Demo1 AX-MATRIX**, the type-tier specimen, and the segmented AX-SEG bars prove the
  toolkit *can* fill a frame with procedural texture at 1px gaps. The workbench tabs
  mostly don't use that lesson on themselves.
- **White-ink discipline genuinely works**: no text glow anywhere, small type stays
  readable for minutes, colour is spent on data. This is correct for an analyst tool and
  I do not recommend trading it for cinema.

---

## Ranked findings (by visual impact)

### 1. Panels sized by the grid, not by their data — the dead-area problem

This is the largest gap to every reference viewed. In the channel-response board and the
Star Citizen cockpit, every zone's area is proportional to its content; empty field is
deliberate and framed by the instrument. In AX, area is fixed by the 12-column/equal-band
topology, so sparse panels become mostly void:

- **Train T1 Loss Trajectory**: data occupies roughly the left third; the right two-thirds
  is forecast area filled with diagonal hatch. It reads as "unfinished plot", not as
  forecast, and the hatch (see #3) is the loudest texture on the screen while carrying no data.
- **Train T4 Update Ratio**: bars for ~14 layers are compressed into a ~40px column at the
  left because one outlier (`LN_F SLOW`) sets the 0–2500 axis. Eighty percent of the panel
  is empty black.
- **Train T2 Rank Timing** fills only its left quarter; **T6 Alerts (1 alert)** is one row
  in a panel roughly 400×230px.
- **Demo1** ends at about 62% of viewport height; the bottom ~38% is pure void. It looks
  like a page that failed to load, not a gallery.
- **Demo4 M2 Config** rail: content ends at ~60% of the panel height (which matches the
  tall M1 stack), leaving a long empty column. **Sim S4** and **Interp I4 Findings (6 rows)**
  have the same half-empty tail.
- **Interp I5–I8** and **PERF's GLOO lanes**: heatmaps sit small in the top-left of their
  panels; between Perf's rank lanes are wide empty bands where the GLOO rows float.

**Fixes (no hero, no filler art — reallocate or rescale real data):**

- Train T1: auto-fit the x-domain so the playhead sits at 65–75% of width (zoom window),
  *or* draw the forecast as 2–3 dashed extrapolation lines at 45% white ink with a narrow
  uncertainty band. Remove the full-panel hatch either way. A forecast that shows no
  forecast lines is the worst of both worlds.
- T4: log-scale or broken axis (break after 100, mark `LN_F` off-scale with a `≫` tick and
  its value in the label). Bars should span the panel; the outlier is already called out in
  text ("SLOW"), so it doesn't need to own the axis.
- T2: stretch timing bars to panel width (they are currently a fixed narrow plot area).
- Merge T6 into a one-line strip: alerts as a full-width single row under T1
  (`◆ LN_F nearly frozen 21.8×  THROUGHPUT …`) instead of a tall panel. Freed height goes
  to T2/T3.
- Demo1: make the gallery a true full-viewport composition — `height: calc(100vh - header - footer)`
  on the grid container and let rows stretch (`grid-auto-rows: 1fr` within each section
  band), so component groups grow breathing room instead of trailing void. Alternatively
  add the missing bottom section row. Trailing pure-black 300px+ is never acceptable.
- Demo4 M2: move the "HEADS" strip and a per-layer activation mini-strip into the dead
  lower half, or split M2 into two stacked rails and give the height to M1/M3. Same
  prescription for Interp I4: add a 12-head score strip (segmented bar per head, white ramp)
  under the six findings — data that already exists in I3/I6.
- Sim S4: add the per-truck payload segmented bars under the issues list (data shown in S3
  as a time series; per-truck is the missing cross-section).

### 2. Every panel is the same closed rectangle with the same band — the grid reads as SaaS tiles

The ax-analyst brief promised three frame forms — `band`, `rail` (top hairline + short
accent segment, open sides), `bare` (corner ticks only) — and relaxed square elements
*provided* boxes don't read as cards. In the captures, almost every panel on every tab is a
closed 4-sided box with an identical grey header band and the same expand/collapse glyphs
at top-right. Demo1's top row demonstrates rail/active/bare; the workbench tabs then use
almost none of it. The result: Perf bottom = three equal boxes; Interp bottom = four equal
boxes; Demo2 = six equal boxes. Uniformity of frame pushes all hierarchy onto the data,
which is fine for one screen, monotonous across nine.

References break the rectangle grammar without a hero: the cockpit reference uses
trapezoid glass planes and open HUD space in the centre; the Ender tablet's hologram
crosses its bezel; the channel board uses full-width strips and diagonal rules. AX can get
the same relief inside its constraints:

- **One `band` per screen maximum** (the primary plot/table: Train T1, Perf P1, Interp I2,
  RE B4, Sim S1, Demo2 T1/P1). All other panels become `rail`: no side/bottom borders, a
  1px top hairline at ~18% white with a 24px full-white accent segment at its left end,
  title sitting on that line in 70% ink. Data-dense panels that need no frame at all
  (RE B4 disassembly, Perf trace lanes) become `bare` corner ticks only — their content
  *is* the rectangle.
- Remove the ⛶/▾ pair from every panel header. It appears ~40 times per screen and is pure
  dashboard chrome; nothing in the references repeats an icon that carries no state. Keep it
  only where the panel is actually collapsible/expandable in the interaction.
- Vary row heights by content (#1 does most of this). Two adjacent `rail` panels of unequal
  height with open sides stop reading as tiles immediately.

### 3. Large-area diagonal hatch creates moiré and fights the data

Train T1's forecast field, Demo2 P1's area under the channel lines, and Demo3 G4's scan
profile area all use a ~45° diagonal hatch over thousands of square pixels. At 1440×900
the pitch beats against the plot gridlines and the screenshot scaling, producing a visible
interference shimmer — the one place AX *does* hurt readability with texture, ironically
the thing the author already learned about background grids. The references use hatch the
opposite way: small, bounded, purposeful (hazard bars on the vector-CRT board, the thin
segmented strip under the channel plot, hatch *inside* ring segments in dark tile [7]).

- Remove area hatch from full plot backgrounds entirely (the brief already says area fill
  is off by default). If a fill is wanted under a line, use a horizontal stipple: dots
  `r=0.7` on a 5px grid at 8% white, or horizontal rules every 3px at 6% — both read as
  material, neither moirés against vertical/horizontal gridlines.
- Keep diagonal hatch only where it is small and semantic: forecast *band* (Train, after
  #1), extreme cells in heatmaps (#6), hazard-style dividers in Demo1-style components.

### 4. Colour mass contradicts "white is the primary ink" on four screens

White ink is supposed to dominate, but saturated *area* wins over white *lines* every time:

- **Demo3 G1 terrain** is a large green mass with an orange peak — the brightest, most
  saturated object in the whole toolkit, in a panel that is supposed to be a survey, not a
  focal point. The `references/elements/terrain/` renders earn colour by elevation ramp
  too, but they are single-instrument images; inside a nine-panel screen the green hijacks
  the eye.
- **Interp I7 Ablation Sweep** is a wall of flat brown/orange blocks; **I2 Logit Lens** ends
  in two solid green "Mary" cells that look like leaked spreadsheet conditional formatting
  (and break the brief's own "selected row gets an accent edge, not a fill" rule).
- **Train KPI strip**: `VAL LOSS 5.346` in cyan and `GRAD NORM 0.60` in orange, while the
  other five hero numbers are white. Two arbitrarily coloured numbers become a de-facto
  focal point — the thing the constraints forbid — by accident rather than design.
- **Demo2 T1** Δ% column: alternating green/red ▲▼ on nearly every row turns the table edge
  into a traffic light; the status colour stops meaning "alert" when it's on row 3.

**Fixes (spend colour on lines and extremes, white on mass):**

- Terrain: remap elevation to a white ramp — 45% ink low → 70% mid → 100% at the peak —
  with colour reserved for the top decile (>0.85 orange/red cap, which the peak already
  has) and optionally a faint cyan below 0.15. Keep the white scan line; it already works.
- Heatmaps (I6/I7/I8, Demo2 P5): grey/white ramp for the bulk, warm colour only in the
  extreme deciles both tails, 1px void gap between cells (Demo1 AX-MATRIX depth — it
  already looks right). I2's green answer cells: white fill, green *text* + 2px green left
  edge, per the table rule.
- KPI strips: all numbers white; colour lives in the sparkline under each KPI and in a 6px
  pip beside the label. Same for Demo2 Δ%: colour only |Δ| beyond a threshold (e.g. >5%),
  arrows stay in 70% ink otherwise.

### 5. Label collisions and clipped data text — the polish gap

Several screens lose information to overlap rather than to resolution:

- **Interp I2**: token columns clip words — `togeth`, `Hancoc`, `husband Smith` squeezed —
  so the actual interpretability content is partially unreadable. Fix: give token columns
  `minmax(30px,1fr)`, drop token font to 9px, and take the width from the answer-rank
  sparkline gutter. If a token still doesn't fit, abbreviate with a trailing `·` only as a
  last resort — clipping mid-word is the worst option.
- **RE B5 Graph CFG**: block text truncates (`add "error: license exp"`, `ldr x8, [x29, #x…`),
  edges cross over boxes, and `EXIT 64/65/66/67` chips sit on top of the lines they label.
  Fix: render edges *under* nodes (SVG z-order), route with elbows not diagonals where
  possible, offset EXIT chips 4px off the edge with a void-coloured halo
  (`paint-order: stroke; stroke: var(--void); stroke-width: 3px`), and widen blocks by
  shortening to 3 instruction lines (full text is already in B4 — cross-highlight instead
  of duplicating).
- **RE B1/B7**: `[KEY CHECK]`/`[VM]` tags collide with function names; B7 line 87 renders
  operators (`≠`, `⊕`-like glyphs) as corrupted-looking marks in the mono font — verify
  glyph coverage in JetBrains Mono for the operator set used, or substitute ASCII forms.
- **Perf P2**: the `[HOT]` tag after `aten::mm` / `aten::gelu` eats/truncates the op name.
  Give the tag its own fixed 30px column; names then ellipsize honestly.
- **Sim S1 callouts**: `STICK / BUCKET / BOOM` labels and the red `STALLS STICK` chip cluster
  over the arm and terrain dots. Stagger labels on 14px vertical steps with elbow leaders
  (the Ender/Star-Citizen references all use elbowed leaders ending in a short horizontal
  label shelf), and draw a solid void chip behind callout text in canvas so dots don't show
  through glyphs.
- **Demo3 G2/G6**: `NODE B-12`, `RELAY D-41`, `SITE C-03` labels overlap globe/site dots and
  orbit arcs; orbit line passes through the Relay label text. Same halo treatment, plus
  reserve a label gutter: clamp the globe radius to ~78% of panel height so annotations
  live outside the disc, as in the orbital reference (`enders_holo-tablet`).
- **Demo2 P1**: right-edge value labels (`0.72 / 0.58 / 0.37`) kiss the panel border.
  Pad plots 26–30px on the right inside the canvas — cheap and universal.

### 6. Flat solid fills where segmentation is the toolkit's own signature

Per the skill's hard gate, large flat fills without texture are a failure — and AX knows
better, because its best components (AX-SEG, AX-MATRIX, Perf trace, Sim joints) are all
segmented. Remaining offenders: Interp I6–I8 heat cells (large flat squares, no axis
labels legible at this size, so colour blocks explain nothing), Demo2 P5 Site Load (big flat
grey rectangles), Demo4 M1 transformer slabs (flat grey dominoes — no per-layer labelling,
so the stack reads as falling cards), Demo4 M4 activation bars (fine horizontal striping
reads as a ladder/screen-door at this size).

- Heat cells: 1px void gaps + 1px top highlight `rgba(255,255,255,.07)` + hatch overlay
  (45°, 3px pitch, 15% ink) on max/min cells only. Add axis ticks at tier-5 size on I6–I8 —
  currently the panels are texture without a scale.
- Transformer slabs: draw each slab's internal attn/mlp proportion as segmented blocks
  (Demo4 M2 already has ATTN SHARE 33 / MLP SHARE 67 as data) and stamp `L00…L11` on the
  residual line only — the line exists and is lovely; hang the labels from it instead of
  repeating them under every slab.
- M4 bars: replace 1px striping with 3px segments + 1px gap (the brief's own segmented-bar
  spec), value only in the top segment's ink step.
- P5 Site Load: subdivide each cell 2×2 with the value as luminance steps, or shrink cells
  to the AX-MATRIX pitch and let the pattern carry it.

### 7. Depth: AX is one plane deep — fixable with luminance, not grid or glow

The dark brief's depth stack (Z0 void → Z1 dim field → Z2 panels → Z3 type) collapses in
AX captures to two values: void and panel, separated by a hairline. Demo3/Sim 3D objects
float on the same flat black as a log panel, so terrain, globe and excavator have no
atmosphere to sit *in* — the references seat their objects with a bezel (Ender tablet),
glass-plane speculars (Star Citizen cockpit: brighter bottom edge, faint vertical gradient)
or photographic paper shadow (light references). None of those require a background grid
or bloom:

- Panel fill: `linear-gradient(180deg, rgba(255,255,255,.028), rgba(255,255,255,0) 45%)`
  over the panel colour, plus a 1px top edge at 10% white and bottom edge at 35% black.
  This is luminance stepping, not shadow/glow, and survives the readability constraint.
- Step panel luminance by role: plot/table panels one step up, log/alert/findings panels
  half a step down. Right now Train alerts and loss trajectory are the same value, so the
  eye can't tell container from content until it reads the title.
- 3D panels (Sim S1, Demo3 G1/G2/G3, Demo4 M1): add a panel-local radial vignette —
  darken corners by ~8% inside the panel only — to seat the object. This is not a
  background grid; it's the photographic falloff every reference render has.
- Use spacing as depth: `rail` panels (#2) with no fill at all will naturally fall behind
  `band` panels. Depth by omission is the cheapest plane AX isn't using.

### 8. Typography: five tiers exist in Demo1's specimen, ~3.5 on the workbench

Demo1's TYPE TIERS block is genuinely well-specified (T1 32px tabular mono → T5 8px at 56%).
On the workbench tabs, though, every panel title is the same size/weight/ink on the same
band, row text and micro-labels differ by only ~15% luminance, and — with hero forbidden —
there is no sanctioned entry point. The references solve this without a hero: the channel
board separates `CHANNEL RESPONSE` (title) from `NORMALIZED COIL RESPONSE` (subtitle) from
`0.98 PEAK` (value) by weight and position; dark tile [3] titles are two-tone.

- Differentiate panel titles by frame (#2): `band` panel title 100% ink + inverted index
  chip; `rail` panel title 70%; `bare` panel title 45%. Three title strengths, zero size
  changes, no hero needed.
- Two-tone titles where the brief already hints it ("band: index code, two-tone title"):
  e.g. Train `T1 LOSS` white + `TRAJECTORY` at 45% — currently the whole string is one ink.
- The Demo1 tier annotations (right-aligned 8px notes) are at ~35% ink and illegible at
  100% zoom; bump specimen annotations to the 70% step. It's a specimen label, not data.
- KPI sparkline labels (Train `STEP TIME` spark, Perf roofline axis numerals) fall below
  the 45% floor at 8px. Floor tier-5 at 45% *relative* was the brief; several ticks render
  nearer 30%. Audit against the four opacity steps and clamp.

### 9. Boot choreography is absent; mount is a pop-in

The brief promises `rails → bands → stepped text decode → plots drawing left to right`.
Captures show: Perf at t=262ms is already fully populated; Sim at t=84ms is fully formed
except S4 Issues fading in around t=350ms; Train's apparent "drawing" is the training
replay at ×40, indistinguishable from boot. So on static tabs there is no staged assembly
at all — everything pops at first paint, then (Train/Sim) data motion begins.

This is also the easiest high-impact fix, and it can be done perf-safe in the spirit of
the ba70b8b commit (cached layers, no redraws):

- Stagger panel *chrome* only: wrapper `opacity` keyframes with `animation-delay:
  calc(var(--i) * 60ms)`, order = rails/bands first, titles second, canvas fade last;
  `will-change` removed on animationend. No canvas redraws, no layout thrash.
- Primary plot sweep via `clip-path: inset(0 100% 0 0 → 0)` over ~600ms on the canvas
  element (compositor-only), once.
- Respect `prefers-reduced-motion`: all of the above collapses to instant.
- Keep Train's ×40 replay as *data* motion (it is excellent idle behaviour — see below),
  but don't let it masquerade as boot: panels should land before the playhead starts.

### 10. Motion when live is exemplary; selection linkage is invisible

Credit where due: Train idle advances the playhead, redraws loss/grad lines, and ticks
every KPI (STEP 87→224 across the idle sheet) — disciplined, data-only ambient life,
exactly per brief. Sim's arm cycles through swing/stick/boom poses with joints tracking in
sync. Demo3's scan-profile line genuinely morphs. Interp/RE/Perf idle sheets are static,
which is *correct* for static data — do not add decorative loops to satisfy a rubric.

The gap is interaction legibility: in Interp, the selected-head square in I3 sits around
apparently empty cells, and its link to I5 (`L9H6` in 8px type) and I2 is invisible in
still frames. Fix by convention, not animation: the selected element gets the same
100%-white 1px outline in *every* linked panel simultaneously (I3 cell, I5 header chip,
I2 row edge), and unselected siblings dim to 45%. This is the brief's "accent edge on one
side" applied cross-panel — no glow, no transition needed beyond a 120ms opacity step.

---

## Per-screen notes

| Tab | Strongest | Weakest | First fix |
|---|---|---|---|
| Train | KPI strip + live replay; Phase Split bars | T1 forecast hatch void; T4 axis; T6 empty panel | #1 (domain fit + log axis), #3 |
| Perf | P1 trace timeline — best screen in toolkit | P2 `[HOT]` collisions; GLOO lane voids; roofline unexplained orange cluster | #5 tags, #1 lane compression |
| Interp | I1 prompt tokens; I4 findings copy | I2 clipped tokens; I7 flat brown wall; I3 selection illegible | #5 columns, #4/#6 ramps |
| RE | B4 disassembly density; B2/B3 rails | B5 CFG overlaps/clipping; B6 half-empty; B7 glyphs | #5 CFG routing + halo |
| Sim | S2 joints; S3 passes timeline | S1 callout cluster; machine small vs orange swing ellipse; S4 tail void | #5 leaders, #1 S4, thin the ellipse |
| Demo1 | AX-MATRIX; type specimen; AX-SEG | bottom 38% void; frame forms inconsistent below top row | #1 fill viewport, #2 |
| Demo2 | P1 channel response homage; T1 density | hatch moiré; Δ% traffic light; P4 label crush | #3, #4 threshold colour |
| Demo3 | G3 assembly leaders; G2 globe linework | green terrain mass; label/gutter collisions; G4 hatch | #4 ramp, #5 halo/gutter |
| Demo4 | residual line; M3 attention diagonal | M1 flat dominoes; M2 dead lower half; M4 ladder bars | #6 slabs, #1 M2 |

## Hard-gate audit (skill rubric, adapted to the analyst brief)

| Gate | Result |
|---|---|
| Anti-Web ≥ 8/10 | **Fail vs Hollywood (6.5)**, pass vs analyst brief (~8). Do not chase the Hollywood number by violating the no-hero/no-grid/no-glow constraints — #1/#2/#7 close most of the gap legitimately. |
| Flat solid fills | **Fail** on I6–I8, P5, M1 slabs (#6). |
| Multi-plane depth | **Fail** — effectively 2 planes (#7). |
| ≥5 typographic tiers | **Borderline** — 5 in Demo1 specimen, ~3.5 distinguishable on workbench tabs (#8). |
| Staged boot / living idle | **Boot fail** (#9); **idle pass** where data is live, correctly static elsewhere. |
| Console errors / overflow | **Pass** — 0 errors, no overflow, all nine tabs. |

## Bottom line

AX's problem is not texture, type or motion — all three are at or near reference quality
in the best panels. The problem is that the frame grammar (equal boxes, equal bands, grid-
sized panels) was never finished, so half the screen area is either empty or repeating the
same grey rectangle. Finish the `rail`/`bare` forms, size panels to their data, kill the
full-panel hatch, and spend colour only on lines and extremes. None of that needs a hero,
a background grid, or one lumen more glow — and it would put Perf-tier quality on Train,
Interp and the demos, where it currently only appears in flashes.
