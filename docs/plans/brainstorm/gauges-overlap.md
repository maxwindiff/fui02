# Brainstorm: circular gauges, additive lines, and overlapping elements

Sources: attached references an amber radial HUD reference (amber radial HUD — concentric arcs, satellite
dials, tick scales, text on arcs, overlapping rules brightening where they cross) and
a white/blue map reference (white/blue map — an opaque radar disc eating into the map panel and
occluding the buttons under it), plus all nine screens captured at 1440×900 on the current
build and the toolkit code in `ax/src/ax/`.

Current state that matters here: `ax-ring` (`dense.ts`) is one SVG circle — track, one arc,
40 ticks, centre number — used only on #demo1, never in a real app. `AxView3D` (`space.ts`)
gives terrain/globe/schematic/network but no reusable ring/disc primitive. Canvas lines
already composite with `"lighter"` for the glow halo (`core.ts` `line()`), but no plot uses
additive overlap as *information*. Orbit layout exists (`layout.ts` `Orbit`, GRID/ORBIT
toggle on Interp and Binary) and panels already may overlap in orbit mode — but nothing uses
that deliberately. Motion constraints re-checked against recent feedback: every motion below
is a short triggered tween on the existing data-morph engine (≤450ms, settles, snaps under
reduced motion); **no rotating bezels at idle, no looping motion, no dimming**. A bezel or
dial moves only when its data moves, and stops dead when paused or live-data is off.

One toolkit prerequisite recurs in section B and is worth naming up front:
**`AxCanvas.blend(draw)`** (core.ts) — runs a pass in the theme's overlap mode: `"lighter"`
on dark palettes (overlaps brighten toward white), `"multiply"` on P2/P4 (overlaps darken
like ink overprint; P2's halftone fill wrapper already assumes this logic for fills). White
stays primary ink; overlap is shown by luminance stacking, never by new hue.

---

## A. Circular gauges, rings and 3D widgets — driven by data the apps already have

### A1. Concentric multi-ring gauge `ax-rings` — Train KPI strip

- **App/panel:** Train, the bare KPI strip above T1 (STEP 79 · TRAIN LOSS · VAL LOSS ·
  THROUGHPUT · STEP TIME 193/207 · ETA · GRAD NORM, each with a sparkline nobody reads at
  that size).
- **Data:** four normalised quantities the strip already computes — run progress
  (step/total), throughput vs observed peak, grad norm vs clip 1.0, step time vs budget
  (193/207ms). Centre: step count or signed loss delta.
- **Viewer sees:** still — four concentric arcs at radii 34/27/20/13px, each with end tick,
  outer ring white, inner rings series greys/cyan/orange only where the KPI already uses
  that tone; centre number 16px mono (the one allowed large number, it's a readout not a
  hero). In motion — on each data tick the arcs sweep to their new values over ~350ms on
  the morph engine and settle; nothing rotates at idle.
- **Toolkit:** new `AxRings` in `dense.ts` (SVG like `AxRing`, generalised: `rings` =
  [{value, max, label, tone}], shared centre readout, per-ring end ticks, `meter()` a11y per
  ring via the panel's aria-label). Reuses `AxRing`'s tick generation.
- **Cost:** M. **Readability risk:** low if diameter ≥84px and centre ≥15px; below that the
  centre number fights the arcs — enforce a min size and fall back to `ax-tile` row.

### A2. Arc scales with needle and limit tick `ax-arc` — Sim joints

- **App/panel:** Sim S2 (Joints Tracking: swing/boom/stick/bucket angle + pressure traces).
- **Data:** the six traces already plotted — three joint angles (deg) and three pressures
  (bar, with 350 bar dashed limit already drawn on the line plot).
- **Viewer sees:** still — three 240° arc gauges in an S1 corner cluster (see C3) or an S2
  header row: each arc spans its joint's travel, ticks every 30°, red limit tick at 350 bar
  on the pressure arc, needle at current value. In motion — needle sweeps ≤300ms when the
  replay tick moves it; replay pause freezes all needles.
- **Toolkit:** new `AxArc` in `dense.ts`: sweep start/length attributes, `ticks` array with
  optional alert tone, needle as a tapered path (not a rotating text), value readout beside
  (static text, updates by `setText`).
- **Cost:** M. **Risk:** arc labels at 8px are fine horizontally at top/bottom of sweep;
  avoid text on the arc path itself (ref 1 does it, we must not — rotated 8px text fails
  the readability rule).

### A3. Radial histogram `ax-radial` — Interp I8 induction scores

- **App/panel:** Interp I8 (Induction Score, currently a sparse 12×12 grid that reads as
  noise) — or I6 direct attribution (signed, fits bipolar radial bars).
- **Data:** 144 head scores (layer × head), signed for I6.
- **Viewer sees:** still — 144 radial bars around a centre, angle = layer·12+head, length =
  |score|, grey-blue for positive, orange only for the negative tail (tone already means
  that in I7); selected head is a white bar at full length with the existing lock bracket.
  In motion — on head select (I3 click), bars morph lengths over 300ms and the white bar
  steps to the new head; the ripple brackets from plan 02 land on a bar that is already
  visually distinct. Hover by angle snaps to nearest bar (existing Chip).
- **Toolkit:** new `AxRadial` canvas plot in `plots.ts` (sibling of `AxBars`): `data` =
  flat values + `cols` for grouping ticks (every 12th bar gets a layer tick outside), signed
  mode draws inward for negatives. Value morphs via the plan-01 tween registry.
- **Cost:** M. **Risk:** 144 bars at small size is exactly the density of I8 today — no
  worse; outer layer ticks at 8px horizontal only (top of wheel), heads read from the
  linked I3 selection, not from wheel labels.

### A4. Heading dial with zone arcs `ax-dial` — Sim swing azimuth

- **App/panel:** Sim S1 corner (see C3 for placement) — the replay already shows
  `SWING >358.7°<` as text and a 3D ellipse ring in the scene.
- **Data:** swing azimuth (0–360°), dig/dump headings per pass (S3 timeline P1–P8 phases).
- **Viewer sees:** still — a 0–360° tick ring (major every 30°), two zone arcs (dig/dump
  headings for the current pass) in the tones S3 already uses for those phases, needle at
  current azimuth. In motion — needle (never the bezel) sweeps with replay; bezel is static
  so the dial is readable at a glance. Pause = frozen needle. This replaces "rotating
  bezel" with the usable version: the scale never moves, the pointer does.
- **Toolkit:** `AxDial` in `dense.ts` on the `AxArc` base (full-circle mode, zone arcs
  attribute). Static bezel = zero idle cost by construction.
- **Cost:** S–M. **Risk:** polar text temptation — numbers only at 0/90/180/270, horizontal.

### A5. Tilted ring/disc primitive in `AxView3D` — Sim turret ring, generalised

- **App/panel:** Sim S1 (the orange swing ellipse is currently hand-drawn scene geometry);
  second user: Demo3-style schematic discs and any app needing a ground-plane ring.
- **Data:** swing heading ring + dig/dump heading markers (S1), bucket tip trail already
  exists via `sceneTrail`.
- **Viewer sees:** still — an elliptical ring in world space tracking the turret, heading
  ticks at 30° intervals projected with the scene. In motion — ring is world-locked; it
  parallaxes correctly when the user drags, and does nothing at idle (spin already gated by
  `live` / `still`).
- **Toolkit:** `ring3d()` helper on `AxView3D` in `space.ts`: centre, radius, tick step,
  zone spans, drawn in the depth-sorted pass. No new element — sim's bespoke ellipse becomes
  a call, and `ax-schematic` bearing rings get the same code.
- **Cost:** S (helpers exist: `pr()` projection, `hud()` labels). **Risk:** ticks projected
  at glancing angles shrink below readability — ticks are marks, not text; labels stay in
  the HUD text layer only.

### A6. Satellite mini-dials — Train T2 rank timing / Perf ranks

- **App/panel:** Train T2 (Rank Timing: four ROC strips 192–194ms, currently near-identical
  grey hatching) and Perf P1's four rank lanes.
- **Data:** per-rank mean step time (192/193/194/194ms) — spread is real but tiny.
- **Viewer sees:** still — four 44px dials in a row, each needle at rank time on a shared
  180–210ms scale with min/max ticks marked; the slowest rank's needle sits visibly further
  round. In motion — needles tick-sweep on data update (300ms), identical to A1.
- **Toolkit:** `AxArc` small mode (A2) with `size` attribute; cluster is plain layout in the
  panel. Honest-scale risk managed by printing the scale ends once above the cluster.
- **Cost:** S once A2 exists. **Risk:** exaggerating a 1% spread — mitigated by the printed
  scale and by tones: all four needles grey-blue, none orange (orange would invent an alert
  the data doesn't support).

### A7. Radial bar chart for categorical sizes — RE functions

- **App/panel:** RE B1 (Functions: `_main 2368B`, `_check_key 3448B`, …) or B6 bookmarks.
- **Data:** function byte sizes / block counts, already in the B1 rows.
- **Viewer sees:** still — a compact wheel in the B1 panel header corner: one bar per
  function, length = size, the VM/check functions in the tones B1 already tags them with.
  In motion — bars morph when a different function is selected in B4/B5 (its bar goes white
  and extends 10% beyond scale — same "selected exceeds scale" honesty as A3's white bar).
- **Toolkit:** `AxRadial` (A3) with labelled mode off (identity comes from B1 list beneath).
- **Cost:** S once A3 exists. **Risk:** low; it's a header ornament with the real numbers
  still in the list.

---

## B. Translucent lines that add up where they meet

All B ideas use the proposed `AxCanvas.blend()` helper: collect strokes at moderate alpha
inside one pass, composite once — overlaps brighten on dark palettes, darken (overprint) on
P2/P4. Lines stay 1–1.25px, alphas 0.35–0.6 per stroke; brightness comes from stacking, not
from glow.

### B1. Additive series in Train T1 — crossings are agreements

- **App/panel:** Train T1 Loss Trajectory (train/val loss, grad norm area, LR — already
  overlapping, currently source-over).
- **Data:** the four live series + forecast hatch region.
- **Viewer sees:** still — where grad-norm area crosses the LR line or val loss crosses
  train loss, the crossing point burns white; single-series stretches stay in tone. In
  motion — as the playhead advances (×40 step/s), bright crossing points are *born* at the
  pen head and persist in the trace; no animation beyond the existing data morph.
- **Toolkit:** `additive` attribute on `AxLine` → strokes+fills drawn inside
  `AxCanvas.blend()`. One-line change in `plots.ts` draw + core helper.
- **Cost:** S. **Risk:** white crossings on the orange grad area could read as markers —
  they are at most 2px; on P2/P4 crossings darken instead, which reads as ink density. Test
  both before shipping default-on; ship as opt-in attribute first.

### B2. Summed attention — Interp I3 "all heads" overlay

- **App/panel:** Interp I3 (144 head matrices; currently each cell is one head's pattern).
- **Data:** attention weights summed over heads per token pair.
- **Viewer sees:** still — token-pair paths that many heads use accumulate to white;
  idiosyncratic heads stay grey. In motion — selecting a subset (findings "induction
  heads") redraws the sum over 250ms morph; the white paths re-route. This is the literal
  amber-reference effect with real semantics: consensus brightens.
- **Toolkit:** additive accumulation in `AxHeat`'s draw when `additive` set (strokes are
  cell rects; composite with `lighter` so 12 heads × 0.15 alpha ≈ white where all agree).
- **Cost:** S–M (draw-side only). **Risk:** summed whites could saturate the whole matrix if
  alpha too high — cap per-head alpha at 0.12 and clamp; the selected head still drawn
  source-over on top at full ink (existing bracket).

### B3. CFG edge convergence — RE B5

- **App/panel:** RE B5 Graph CFG (10 blocks, 13 edges: taken/fall/jump/loop).
- **Data:** edge kinds (colour already means kind) + block in/out degree.
- **Viewer sees:** still — edges drawn additive; where three edges enter BLK 0/BLK 2 the
  junction burns brighter in that edge-kind's ink, making hub blocks findable without
  labels. Loop back-edges crossing fall-through edges brighten at crossings only. In
  motion — on block select, its edges' alpha rises over 200ms and junctions respond.
- **Toolkit:** additive pass in `binary.ts` CFG draw via core helper; no new element.
- **Cost:** S. **Risk:** edge-kind colour is load-bearing (green taken / red fall); additive
  mixes at crossings can muddy kind — crossings are 1px points, acceptable; verify on P2
  where multiply mixes blue/orange muddily — there, draw edges source-over (helper falls
  back to normal on print palette for this view via a `blend="off"` override).

### B4. Synchronisation glow — Perf P1 trace timeline

- **App/panel:** Perf P1 (four rank lanes; all-reduce buckets appear on all ranks at the
  same wall-clock window — "Rank 3 gates every all-reduce" is literally an overlap fact).
- **Data:** per-rank span starts/ends (already plotted as bars).
- **Viewer sees:** still — bars drawn additive per rank lane projection: windows where all
  four ranks are simultaneously in `allreduce:bucket` stack to white, single-rank work
  stays grey. The sync structure of the whole trace reads in one glance — currently you
  have to track four lanes' timelines by eye. In motion — static (trace is fixed data);
  brush selection in the overview strip redraws the stack for the window, 200ms morph.
- **Toolkit:** additive projection strip: new thin strip under P1 (or overlaid on the
  overview track at top, which already exists) computing per-time-bin rank overlap count →
  alpha. Helper in `perf.ts` + core blend.
- **Cost:** M. **Risk:** none to text (no text in strip); legend = one 8px caption
  "4 RANKS IN SYNC" at right. This is the highest information-per-pixel idea in section B.

### B5. Joint coincidence markers — Sim S2 angle × pressure

- **App/panel:** Sim S2 (per joint: white angle trace + orange pressure trace).
- **Data:** both traces already there; stalls are where high pressure meets low angle
  velocity.
- **Viewer sees:** still — the pair drawn additive: where orange pressure rides on the white
  angle stroke it lightens toward white — those exact points are the "STALLS STICK" events
  S4 already flags. In motion — replay playhead crossing a coincidence point flashes it
  once (existing pen-head, 1 frame).
- **Toolkit:** `additive` on the S2 canvas draw (app-level, using core helper).
- **Cost:** S. **Risk:** orange+white additive = pale peach at 1px, distinguishable from
  pure white; on P4 paper it darkens — stall points become dark knots, still findable.

### B6. Leader crossings concentrate — plan-02 links overlay

- **App/panel:** every app (AxLinks overlay, all hubs).
- **Data:** evidence sets of open findings (5 ops in Perf P2 is the extreme case).
- **Viewer sees:** still — leaders drawn additive (SVG `mix-blend-mode: screen` on dark
  palettes): where five leaders fan out of one finding row, their shared origin segment
  burns white; crossings midway flare briefly. In motion — unchanged ripple timing; the
  brightness is a resting-state property, no new motion.
- **Toolkit:** `linked.css` blend mode on `.links__svg` + light-palette override to normal.
  SVG blend is GPU-cheap and one-way (no per-frame cost).
- **Cost:** S. **Risk:** blend over text panels (leaders already cross gutters at 40%
  masked strengths) — screen blend over 8px text could halo it; keep leader opacity as-is,
  blend only changes overlap pixels. Verify P4: screen on paper = invisible links, so
  light palettes must use normal compositing (media/class guard).

### B7. Channel agreement — Demo2 P1 (and Train T1's cousin)

- **App/panel:** #demo2 P1 Channel Response (CH01/02/03 + ghost trend from plan 02).
- **Data:** three normalised series; crossings = moments channels agree in value.
- **Viewer sees:** still — additive strokes: triple-overlap points nearly white, pairwise
  lighter. In motion — hover row's ghost trend (dashed) crosses channels and its crossings
  flare during its 600ms draw-on only.
- **Toolkit:** `additive` on `AxLine` (B1) — gallery proof of B1 before apps adopt it.
- **Cost:** S (rides B1). **Risk:** low; demo-only initially.

### B8. Branch-target convergence — RE B4 disassembly gutter

- **App/panel:** RE B4 (the left gutter already draws branch traces to block starts).
- **Data:** jump target addresses; frequently-targeted addresses accumulate traces.
- **Viewer sees:** still — traces drawn additive by target: block entry addresses with
  4 exits converging burn white at the gutter node; single branches stay grey. In motion —
  none (static listing); selecting a block in B5 raises its traces' alpha for 200ms.
- **Toolkit:** additive pass in `binary.ts` gutter draw.
- **Cost:** S. **Risk:** gutter is 14px wide, no text impact.

---

## C. Elements that overlap or eat into their neighbours

Infrastructure note: `Orbit` layout (`layout.ts`) already positions panels by fractions and
allows overlap; `Zoom` docking overlaps by design. C ideas extend Orbit with a **bleed**
contract: a panel (or inset widget) may extend past its slot by a stated fraction, and the
neighbour it covers gets a **notch** — a `clip-path` cut matching the intruder's shape — so
frames interlock instead of merely stacking. Intruders are opaque (own background at panel
tone), max bleed 25% of the intruder's size, never over neighbour text: bleed targets are
chosen at panel corners/edges where the neighbour has plot area, and `pointer-events` stay
with the top element only (ref 2's occluded buttons are the anti-pattern — we do not bury
controls).

### C1. Radar disc over the map — Interp orbit mode

- **App/panel:** Interp in ORBIT mode: I3 (Attention) panel overlaps I2/I6 corner with a
  circular inset — the selected head's pattern (today's I5) drawn as a disc at I3's
  bottom-right, eating 25% into I6's top-right plot corner.
- **Data:** selected head attention matrix (I5's data), drawn polar (A3 machinery, single
  head) or as a mini heat-disc.
- **Viewer sees:** still — a dark disc with white ring ticks sits astride the I3/I6 border;
  I6's frame hairline is notched where the disc crosses it. In motion — disc follows head
  selection with a 250ms morph (bars rotate/scale to new head); orbit↔grid toggle animates
  via existing `morph()`. In GRID mode the disc docks inside I5 as today.
- **Toolkit:** Orbit slot gains `bleed` + `notch` (layout.ts): footprint = union of panel
  box and bleed shapes; neighbour panels get `clip-path` computed from intruder circles at
  their intersection. Disc widget = `AxRadial` single-series mode.
- **Cost:** L (clip math + orbit interplay is the fiddliest work in this document).
  **Risk:** highest in C — occlusion of I6 cells under the disc is data loss at that corner;
  mitigate by disc ≤150px, corner placement over I6's lowest-value region, and disc carries
  a 1px frame so the occlusion reads as intentional layering (ref 2 exactly).

### C2. Gauge straddling the KPI/T1 seam — Train

- **App/panel:** Train — A1's `ax-rings` positioned centred on the boundary between the KPI
  strip panel and T1's header: top half in the KPI panel, bottom half over T1's top-left
  plot corner... over the plot's empty forecast area (top-right of T1 is empty hatch to
  step 250; top-left has warmup annotations — place at top-right instead).
- **Data:** same four KPIs as A1.
- **Viewer sees:** still — one gauge shared by two panels, like ref 1's bottom-centre gauge
  straddling two bands. The KPI strip's right end and T1's forecast corner are both
  low-information areas, so occlusion cost is near zero. In motion — rings sweep on tick
  (A1), nothing else moves.
- **Toolkit:** `frame.ts` screen-level bleed layer: `AxScreen` gets an absolutely positioned
  `.ax-bleed` slot (positioned by panel-relative coordinates, updated on resize via existing
  ResizeObserver pattern in `Zoom`). Widget pointer-events auto for hover chip; panels
  beneath keep theirs.
- **Cost:** M (bleed layer) + A1. **Risk:** gauge over T1 hatch could be mistaken for plot
  data — give it the panel's solid background and a full hairline ring so it reads as
  chrome, not data. On P2/P4 the solid disc is paper-tone, fine.

### C3. Heading dial in S1's corner, eating into S3 — Sim

- **App/panel:** Sim S1 (Site Replay 3D) bottom-left corner ↔ S3 (Timeline Passes) top edge.
- **Data:** A4's swing dial (azimuth + dig/dump zones).
- **Viewer sees:** still — a 110px dial disc at S1's bottom-left, its lower third crossing
  S3's header band; S3's top hairline notches around it. In motion — needle sweeps with
  replay; disc static otherwise.
- **Toolkit:** C2's bleed layer (dial is a natural bleed widget: circular, opaque, no text
  inside except N/E/S/W-free ticks). No notch math needed if dial sits in S3's header band
  whitespace — verify per layout; fall back to plain overlay disc with frame if notch is
  overkill.
- **Cost:** S–M (rides C2) + A4. **Risk:** S1 corner currently holds the axis gizmo — move
  gizmo to top-left (it's chrome, free to move) or drop dial to bottom-right where terrain
  is empty. Check both corners in capture before committing.

### C4. Hover card crossing panel frames — Perf roofline, Interp heads

- **App/panel:** Perf P4 roofline hover card (today clipped inside P4) and Interp I3 hover
  cards generally.
- **Data:** point details (card.ts already builds these).
- **Viewer sees:** still — card allowed to extend past its canvas panel edge over the
  neighbour's frame/gutter (signalled by the panel hairline visibly passing *behind* the
  card — card is opaque, neighbour dimmed by nothing, just occluded 20px of frame).
  In motion — plan-02 chain unchanged (tick, appear, decode-once).
- **Toolkit:** promote `.ax-card` from panel-local to screen-level positioned layer
  (`card.ts`/`tip.ts`): coordinates from canvas via `getBoundingClientRect`, clamp only to
  viewport. No notch — occlusion of a hairline is free; occlusion of neighbour *text* is
  prevented by the existing card placement (flips at edges) plus a screen-edge clamp.
- **Cost:** S (cards are already fixed/absolute overlays; this is parenting + clamping).
  **Risk:** card covering neighbour data while reading is the classic tooltip annoyance —
  cap bleed at 40% of card width past the panel edge.

### C5. Shared-edge panels with crossing ticks — Perf P2↔P3

- **App/panel:** Perf: P2 Ops Self Time (table) and P3 Insights share a vertical edge.
- **Data:** evidence counts per finding (P3) ↔ op rows (P2). Opening a finding already
  draws leaders P3→P2.
- **Viewer sees:** still — the two panels share one border (no double hairline); at each
  evidence row's height a short tick crosses the shared border, and matched pairs of ticks
  (finding row ↔ op row) are linked by the plan-02 leader *inside* the gutter only.
  In motion — tick appears when its leader lands (ripple-timed, existing machinery).
- **Toolkit:** `frame.ts` panel variant `shared="right"` removes own right border and
  renders border ticks from a `data-ticks` list; CSS grid gap 0 for the pair (app-level
  style, demo-proven patterns exist in `apps.css`).
- **Cost:** S. **Risk:** lowest in C — shares an edge, occludes nothing. Good first C
  experiment before notches.

### C6. Circular overview inset — Perf P1 overview as a dial

- **App/panel:** Perf P1: the overview/brush strip at top becomes a small circular
  "trace clock" inset at P1's top-right corner, overlapping the strip's end.
- **Data:** the same 260ms trace window; brush window as an arc sector.
- **Viewer sees:** still — a disc whose rim ticks are time (0–260ms), sector highlighted =
  brush window, needle = playhead. In motion — brush drag morphs sector (existing tween).
- **Toolkit:** `AxDial` (A4) with sector attribute + C2 bleed slot. Honestly this is a
  novelty: the linear overview is more readable for brushing. **Recommendation: demo-only**
  via #demo2-style gallery to prove the widget; do not displace P1's working brush.
- **Cost:** M. **Risk:** readability of brushing on a circle is poor — keep off real apps
  until proven.

### C7. Block card floating over the listing — RE B5→B4

- **App/panel:** RE: B5's selected-block popup already floats over the CFG canvas; extend
  the pattern: selecting a block in B5 shows its instruction card overlapping B4's
  disassembly at the block's first address.
- **Data:** block instructions (already rendered in B5 popup).
- **Viewer sees:** still — card astride the B4/B5 gutter, left edge over B4's address
  column, right over CFG empty space. In motion — card slides/fades 150ms on selection
  change (plan-02 chain timing), blocks' traces (B8) brighten beneath it.
- **Toolkit:** screen-level card layer (C4) fed by `binary.ts` anchor points (hub anchors
  already return viewport points).
- **Cost:** S–M. **Risk:** card over disassembly text while reading — cap at gutter-straddle
  geometry (address column is numbers the user scans; keep card off it, over B4's right
  comment column instead, which is sparse).

### C8. Satellite dials overlapping one big arc — Train T1 forecast corner

- **App/panel:** Train T1 top-right (empty forecast hatch area, currently wasted).
- **Data:** forecast vs actual divergence at the playhead (`2.814` tag exists), LR schedule
  phase (warmup done / decay pending).
- **Viewer sees:** still — ref 1's signature: two small dials (A6 mini-arcs) overlapping a
  large faint arc drawn across the forecast area showing the LR schedule envelope; dials
  sit *on* the arc line where their phase points fall. In motion — dials are static scale
  furniture; the playhead crossing a dial position flashes it once (pen-head pattern).
- **Toolkit:** `AxLine` annotation layer: envelope arc path + dial widgets positioned by
  the C2 bleed layer at data coordinates (recompute on resize/window change).
- **Cost:** M. **Risk:** furniture over plot area must not be mistaken for data — dials get
  solid panel-tone discs; envelope arc at 22% (T5 opacity tier).

---

## Top 6 across A/B/C, ranked by gap closed per unit of usability risk

1. **A1+C2+B1 — Train multi-ring KPI gauge straddling the KPI/T1 seam, additive T1.**
   The single most ref-1-shaped object missing from AX (concentric rings, satellite
   readings, a gauge that owns a border), built from numbers Train already shows, replacing
   the least-read strip on the screen. Additive crossings in T1 come free once `blend()`
   exists. If ref 1 is the target image, this is the closest honest equivalent.
2. **B4 — Perf additive synchronisation strip.** No new widget, no occlusion, no text risk:
   the all-reduce overlap *is* the finding ("Rank 3 gates every all-reduce") rendered as
   brightness. Highest information gain per line of code in this document; proves
   `blend()` on real data before anywhere harder.
3. **A3 — Interp radial head wheel (I8).** 144 heads is polar data trapped in a Cartesian
   grid that currently reads as noise and duplicates I6/I7's job. The wheel + white
   selected bar + plan-02 brackets is the first Interp view that looks like an instrument
   rather than a spreadsheet, and reuses the ripple timing already shipped.
4. **A2+A4+C3 — Sim joint arcs + heading dial eating S1/S3 corner.** Sim is the most
   "mechanical" app and its data is literally angles in degrees; ref 1's small dials map
   1:1 onto boom/stick/bucket. The corner dial over the S3 header gives Sim its one
   ref-2 moment at trivial occlusion cost.
5. **C5 — Shared-edge Perf P2↔P3 with crossing ticks.** The cheapest C idea and the right
   first proof that deliberate overlap reads as craft rather than accident. If shared edges
   feel good, C1's notch math earns its L cost; if not, C1 should not be built.
6. **B3+B8 — Additive CFG hubs and branch-target convergence (RE).** Both are S-cost
   draw-side changes on canvases that already draw these lines; together they make RE's
   two graph views show *connectivity density* — the thing a reverse engineer actually
   scans for — without touching text or layout.

Deliberately not ranked: C1's full notch-disc (L cost, occlusion risk — re-evaluate after
C5), C6's circular brush (readability, demo-only), A5's generalised 3D ring (already
effectively present in Sim; helper refactor whenever space.ts is next touched), and any
idle-rotating bezel (excluded by the no-looping-feedback rule).

**Suggested build order:** `blend()` helper + B4 (proof) → A1/AxRings + B1 (Train) →
A3/AxRadial (Interp) → A2/AxArc + A4/AxDial + C2 bleed layer (Sim) → C5 shared edge →
B3/B6/B8 polish. Each step keeps P1/P4/P5 dark/light behaviour explicit: luminance stacking
on dark, overprint darkening on paper, source-over fallback on P2 for hue-carrying edges.
