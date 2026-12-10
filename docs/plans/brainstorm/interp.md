# INTERP — motion & richness brainstorm

Tab `#interp`, code `ax/src/apps/interp.ts` (688 lines, 5 canvas classes + DOM prompt strip).
Looked at the live screen (headless Chrome, 1440×900), `library/briefs/ax-analyst.md`,
`ax/src/ax/{core,motion,hub,links,layout,frame,split,card}.ts`, `ax.css`/`linked.css`/`apps.css`,
and sampled frames from every clip in `references/motion/` plus the two Enders stills.

## Ground truth — why it feels static today

Current screen: a fixed `ax-split` grid of 8 `band` panels (I1 Prompt / I2 Logit Lens /
I3 Attention thumbs / I4 Findings+Scatter tabs / I5 Pattern / I6 DLA / I7 Ablation / I8 Induction).
Everything is correct and everything snaps:

- Head switch (click thumb in I3 or cell in I6–I8) → `changed()` invalidates 5 canvases →
  next ticker frame redraws at final values. No interpolation anywhere.
- Prompt switch → `paintToks()` rebuilds DOM, all canvases redraw at new data in one frame,
  analyzer re-runs and findings rows just appear.
- Hover is the only live coupling: `hub.setHover("tok:n")` lights the token chip, the lens
  column and the pattern row instantly. It is binary, not choreographed. No hover card is
  used anywhere in Interp (the shared `showCard()` in `card.ts` exists and is unused here).
- The `AxCanvas` base only redraws when dirty, on the shared ticker capped by the frame-rate
  setting. There is no per-view animation clock, no `layer()` use in Interp, no `ambientLoop`.
- Data that ships but is barely shown: `resid` (13×T residual norms) and `mlp` (top-6 tokens
  per layer) are never drawn; the logit lens shows only top-1 per cell although `lens[l][t]`
  holds top-5 with probabilities; `tok_prob` is only a chip background tint (`--s`).
- Static-data honesty constraint: `interp.json` is precomputed per prompt (5 prompts,
  GPT-2 small, 12×12 heads). Induction/prev-token scores are prompt-independent. So motion
  here must be **reveal, interpolation between precomputed states, and selection choreography** —
  never fake live jitter on the numbers. That is actually a strength to build on: every
  transition can be *true* (cell values really do morph head→head).

Fixed decisions respected throughout: white primary ink (P1 `#f2f4f7` accent/s1), no hero/focal
instrument (no panel gets >~40% permanently; the orbit layout keeps Pattern ≈30–35%), no
background grid, no added glow, no motion applied to 7–8px text beyond opacity. Glow budget
stays on plotted lines/pips only, per `Theme.glow` (0.35 default, off on light palettes).

Common degradation rule used below (implement once, reuse everywhere):

- `prefers-reduced-motion` (`reducedMotion` in `core.ts`): every idea jumps to its final
  frame instantly — same end state, zero travel. This is already the pattern in `morph()`,
  `unfold()`, `ambientLoop()` and `linked.css`.
- Live data off (`store.s.live`, `ax-still` class): **user-triggered** transitions (click
  morphs, hover chains) still run — they are selection feedback, not data feeds. **Auto**
  motion (boot, tours, sweeps, playheads) does not start and freezes mid-state at final values.
- Dialect setting drives durations/easing for free: `snap` = `cubic-bezier(0.16,1,0.3,1)`×1.0,
  `stepped` = `steps(5,end)`×0.85, `glide` = `cubic-bezier(0.22,1,0.36,1)`×1.7
  (`DIALECTS` in `core.ts`, exposed as `--ax-mease`/`--ax-mdur`). All timelines below are
  quoted at `snap`; multiply by `--ax-mdur` in code.

---

## 1. Head morph — interpolate the Pattern matrix, don't snap it

**What the viewer sees.** Click head L5H0 in the thumbnails (today: L9H6's column-0 stripe
vanishes, L5's pattern pops in).

| t | frame |
|---|---|
| 0ms | Click. Old pattern stays fully lit for one frame; header `L9H6 IND 0.49…` flashes inverted (white-on-void, 1 frame) — the "commit" tick. |
| 0–80ms | All cells ease toward dimmed ghost (alpha ×0.35). In I3, a 4-corner lock bracket snaps onto the new thumb: scale 2.8→0.8 rotate 45°→0 (the existing `links-lock` keyframes), with a 1.5px accent stroke. |
| 80–420ms | Each cell's fill alpha lerps `√v_old → √v_new` per cell, cubic-bezier(0.16,1,0.3,1). Cells that exist in both heads cross-fade in place; cells unique to the new head grow from the diagonal outward (row-major stagger, 4ms/cell capped at 120ms). Cell value labels (`0.87`) cross-fade at 300ms, never during travel — text stays readable. |
| 320–460ms | Header readout counts: `IND 0.49→0.12  PREV 0.02→0.91  DLA +1.16→−0.34` via the existing `setNum` digit-tail machinery (conceptually; on canvas, draw old value alpha-fading under new for 2 frames, or move these 4 numbers to DOM). |
| 460ms | Settles. One 120ms white edge-pulse travels the new selection rect in I6/I7/I8 (see #2). Rest: completely still. |

Rapid clicking re-targets from the *current interpolated* matrix, never queues. Double-click
head → existing `Zoom` still works and morphs inside the zoomed panel.

- **Trigger / stop:** click or keyboard in I3/I6/I7/I8, analyzer focus jump, hub selection
  change. Stops at 460ms; interrupted by any new head; Esc/reset lands instantly.
- **Reference:** `references/motion/IMG_4458.GIF` — the blue ring instrument continuously
  morphs radius/segment layout between states without ever cutting; `IMG_4462.GIF` frames
  3–5 — cards fly and re-form around the face rather than swapping.
- **Build:** `PatternView` in `interp.ts`. Keep `prevA`/`nextA` matrices + start timestamp in
  the instance; register one `ticker` callback (already drives `AxCanvas.frame`) that calls
  `invalidate()` while `now < start+460ms` and interpolates `alpha(th.s1, 0.05+√lerp·0.9)` in
  `draw()`. Use `AxCanvas.layer()` to cache the token labels (static during morph) and draw
  only cells per frame. Cost: ≤38×38=1,444 `fillRect`s + ~76 labels/frame ≈ well under 1ms;
  zero cost at rest (dirty-flag model preserved). Reticle: reuse locked geometry from
  `links.ts:leader()` (r=6 corners) instead of inventing new marks.
- **Degrades:** reduced-motion → draw `nextA` immediately. Live off → morph still runs
  (selection feedback). Print palettes: interpolation happens in alpha before the halftone
  wrapper in `core.ts`, so P2/P4 quantize coverage in 10 levels — the morph becomes visibly
  stepped on print, which is correct behaviour for print, free.
- **Size: S** (one class, ~60 lines). The single highest-frequency interaction in the app.

## 2. Selection broadcast — one lock-on ripple across I3/I6/I7/I8 + scatter

**What the viewer sees.** Selecting L9H6 anywhere sends the same "you are here" signal to
every view that shows that head, in sequence, so the eye can follow the head across the screen
instead of re-finding it in each panel.

- 0ms: clicked view takes the accent bracket (scale 2.4→1.0, overshoot 1.12 at 78%, per
  `links-lock`).
- +60ms: I3 thumb bracket closes. +120ms: I6 cell, +180ms: I7, +240ms: I8 — each a 1px white
  square outline that expands 0→6px outward and fades 0.9→0 over 260ms (`snap` ease-out).
  +300ms: scatter point gets a 4px ring pulse (stroke only, no glow).
- Throughout (≈500ms): non-selected panels dim to 0.72 opacity, then restore — classic
  cross-panel focus dimming, but brief enough not to fight the "equal weight" rule.
- End state identical to today (accent stroke on selected, white on lit).

- **Trigger / stop:** any `hub.select([head:…])`. Self-terminating 560ms; new selection
  restarts. If user hovers during the ripple, hover state wins (ripple drawn under hover).
- **Reference:** `references/motion/IMG_4457.GIF` — the red dial's segmented arcs light in
  clockwise sequence around one selection event; also the lock bracket behaviour already in
  `ax/src/ax/linked.css` (`links-lock`, 380ms).
- **Build:** small shared state in `interp.ts` (`ip.selAt = {head, t0}` set where `ip.head`
  is assigned — 3 call sites), each canvas's `draw()` reads `performance.now()-t0` and draws
  its phase. Panel dimming: CSS class on stage toggled for 500ms, or draw-time alpha — CSS is
  cheaper (compositor opacity). Cost: 4 extra strokes per canvas for <0.6s.
- **Degrades:** reduced-motion → static strokes only (today's behaviour). Live off → ripple
  still fires (selection feedback).
- **Size: S.** Pairs with #1 to make selection feel like one physical event with a destination.

## 3. Prompt switch as causal re-acquisition (not a redraw)

Switching IOI → INDUCT today rebuilds everything in one frame (14→38 tokens, all panels jump).
Instead, replay the prompt being *read through the model*:

| t | stage |
|---|---|
| 0–90ms | Segmented chip inverts (existing `ax-hit` 160ms invert flash). I1 token chips wipe out left→right, 12ms/token, `clip-path: inset(0 100% 0 0)` reversed. |
| 90–300ms | New tokens type in left→right in `steps(3,end)` groups, each chip's surprisal underline (`--s` from `tok_prob`) sweeps in under it. `NEXT …` top-5 line and `Δ logit_diff` count up last (tabular mono, digit-tail). |
| 150–550ms | Logit lens columns reveal causally: column *t* appears at 150+*t*·10ms with a 1px white leading edge that travels the column top→bottom (L0→L11, 90ms). Because the model is causal, the reveal *is* the semantics. |
| 250–650ms | Answer-rank path (right rail of I2) traces itself: `setLineDash` offset animates over 400ms, rank squares pop in layer order, turning `ok`-green from the emergence layer. |
| 300–700ms | I3 thumbnails fade up by layer row (30ms/row, top→bottom); Pattern matrix reveals along the causal diagonal band (`q−k < progress`), values unmasked row by row. |
| 650ms | Analyzer re-runs; Findings rows arrive staggered 120ms apart (#9). Screen fully at rest by ~800ms, zero idle motion after. |

INDUCT (38 tokens) stretches the stagger; cap total at 900ms by scaling per-token step.

- **Trigger / stop:** segment change in I1; also runs (shortened, 500ms) when a finding's
  evidence implies a token (focus jump). Any click/interaction cancels to final state.
- **Reference:** `references/motion/enders-game-hud-text.gif` — three clusters
  (SEARCHING CLUSTERS → EPICENTER LOCATED → MOTHERSHIP LOCATED) build strictly left→right,
  header first, rows second, chart last. Same grammar: chips → lens → rank trace → thumbs.
- **Build:** `mountInterp`'s `paintToks()` gets CSS `--i` index per chip (same trick as
  `unfold()` in `layout.ts`, `ax-type` keyframes, 28ms stagger); `LensGrid.draw()` gains a
  `reveal` progress uniform (start time in instance, compared in draw); rank path uses
  `Path2D` + `lineDashOffset` driven by the same clock. Cost: one canvas `clip` per column
  during 400ms; DOM chips are compositor `clip-path` only. Reuse `morph()`? No — this is
  per-view reveal, not layout.
- **Degrades:** reduced-motion → today's instant swap. Live off → auto-reveal does **not**
  run (it's autoplay); prompt still switches instantly with a 1-frame chip flash only.
  Dialect `stepped` naturally quantizes chip typing; `glide` stretches total to ~1.4s — cap
  at 1.2s in code.
- **Size: M.** This is the moment a viewer decides the app is "alive hardware" vs "webpage".

## 4. Logit-lens emergence playhead — scrub the residual stream by layer

The lens currently shows all 12 layers at once; the story ("rank 5,778 → answer at L10") is
static. Add a playhead:

- A `▶ LAYER SWEEP` mini-control in I2's panel head (slot="head"), or drag on the `L0…L11`
  label gutter. Pressing play: a 1px white rule sweeps L0→L11 over 2.4s (200ms/layer,
  `snap` per layer with 40ms dwell). Rows above the playhead are full strength; below, 35%.
- As the playhead passes each layer: that row's top-1 tokens cross-fade (old row dims, new
  row flashes white 1 frame — the "write" moment), the rank-rail dot fills at its x-position,
  and at the emergence layer (`answer_rank` first hits 0) the answer cell gets the lock
  bracket + `ok` fill flip and the rail label ticks `23 → 1` with `setNum` tail ([motion.ts]).
- End of sweep: "ANSWER · Mary · RANK 1 · L10" chip appears in I2 head meta. Pause = playhead
  holds; scrubbing back up re-dims rows (values are all precomputed, so scrubbing is exact).
- Hovering a layer label during idle highlights that single row the same way (the playhead
  *becomes* the hover state — one mechanism, two triggers).

- **Trigger / stop:** play button, gutter drag, keyboard ↑/↓ when I2 focused. Stops at L11,
  on pause, on pointer-leave after drag, or any prompt switch (resets to L-all).
- **Reference:** `references/layouts/95D44904-5993-4179-BF56-692E373141C3.jpeg` — the channel
  board's bottom segmented track with playhead `869` and the `0.98 PEAK` readout is exactly
  this grammar (track + travelling head + peak callout); motion-wise `IMG_4459.GIF`'s arc
  filling to a readable percentage.
- **Build:** `LensGrid` in `interp.ts`: instance state `{sweep: -1|0..1, t0}`, drawn as an
  extra `fillRect` overlay + row alpha multiplier from `this.hover` y or sweep progress.
  Playback driven by `ticker` invalidation (no CSS). Rank rail already in `draw()` — just
  gate squares by progress. Cost: same cell count as today ×1 overlay rect/frame.
- **Degrades:** reduced-motion → playhead steps layer-by-layer with no sweep animation
  (click layer = instant row highlight). Live off → play does nothing; manual gutter hover
  still highlights. `stepped` dialect: sweep quantizes to 12 discrete layer jumps (arguably
  the ideal rendering).
- **Size: S–M.** Turns the densest panel into a narratable instrument; also the natural
  "demo" motion for screenshots (capture mid-sweep).

## 5. Token hover chain — 80ms → 180ms → card, in three linked steps

Today hovers are instant and stroke-only. Hollywood hover is a *chain*: highlight, connect,
read out. `hub` already wires token→lens-column→pattern-row; add choreography and a readout:

| step | t | effect |
|---|---|---|
| 1. Emissive cap | 0–80ms | Hovered token chip (I1) inverts underline to white, lifts 1px (transform only). Lens column header token goes accent; column cells gain +0.12 alpha white wash. Pattern row outline starts drawing. Smooth-position: each view lerps its hover bracket toward the new token over 180ms (`cubic-bezier(0.16,1,0.3,1)`) instead of teleporting — fast mouse sweeps across tokens make brackets *glide* token-to-token. |
| 2. Leader | 80–260ms | Existing `AxLinks` soft leaders trace (already `links-trace`, 300ms) from chip → lens column → pattern row. Add pattern **column** bracket too (today only row), so the attended cell sits at a crosshair intersection. |
| 3. Readout | 200ms | `showCard()` (exists, unused in Interp) at the pattern cell: `TOK · 'gave'`, `ATTN FROM L9H6 0.42`, `LENS @L11 'them' 0.31`, `P(TOK)=0.03` rows. Card enters with `translateY(4px)→0` + opacity 180ms. On a lens**cell** hover instead: card lists top-5 lens tokens with share bars (data already in `lens[l][t]`), answer row in `ok`, foil in `warn`. |

Mouse leaving: reverse in 120ms, card drops via `hideCard()`. Keyboard focus on a token (new
`tabindex` on chips) triggers the identical chain — hover and focus share one code path.

- **Trigger / stop:** pointerenter/move across I1 chips, I2 cells, I5 rows (all already call
  `hub.setHover`); stops on leave. Bracket lerp cancels into the newest target (no queue).
- **Reference:** `references/motion/enders-game-hud-text.gif` lower-third — callout text
  arrives *after* its leader line lands, never before; plus `IMG_4462.GIF` frames 4–6 where
  the floating card tracks its target while content swaps.
- **Build:** lerp state per canvas (`LensGrid`, `PatternView`): store `hoverX` animated in
  `draw()` toward target by `1−exp(−dt/60ms)` using ticker dt, invalidate while moving >0.5px.
  Card: `showCard(this, {...}, clientX, clientY)` from the canvas pointermove handlers (they
  already exist); needs one CSS `@keyframes` for card entry in `linked.css` + reduced-motion
  guard. Cost: 2 lerped strokes + rare DOM card rebuilds (throttle card content updates to
  cell change, not every mousemove — position-only updates are a `style.left/top` write).
- **Degrades:** reduced-motion → instant brackets, card appears without entry animation
  (content still shown). Live off → chain still runs (it's pointer feedback).
- **Size: M** (card wiring is the bulk; the lerp is ~15 lines ×2 classes). This is the
  difference between "responsive" and "instrumented" on the most-touched interaction.

## 6. Attention arcs — trace where the query token looks

Hovering/keyboard-pinning a row in Pattern draws the *flow* that the matrix only implies:

- Pin a query (click row, or hover dwell >250ms): arcs draw from the query token label
  (left gutter) arcing right/down to each key token with v>0.08, ordered by weight descending.
  Each arc traces in 260ms (`dashoffset`, staggered 30ms apart), width `1+√v·1.5px`, white at
  85% for the top-1 key, `s2` grey-blue fading by rank. Endpoint: lock bracket closes (existing
  geometry), value label `0.87` appears beside the arc's landing cell.
- Hold: arcs persist at 45% while pinned; unpinned hover arcs fade 300ms after leave.
- The diagonal self-attention arc (q→q) loops short — reads as "this token attends to itself."
- Causal honesty: arcs only ever bend to keys ≤ query (data is causal); the forbidden triangle
  stays empty, reinforcing the reveal (#3).

- **Trigger / stop:** row click pins (pin persists across head morphs — arcs re-trace to the
  new head's weights over 300ms); hover-dwell shows transient arcs; Esc/unpin clears.
- **Reference:** `references/themes/dark/enders_holo-tablet_mockup_01_jayse_hansen.jpg` —
  thin leader lines from a central wireframe object out to detached callout clusters,
  endpoints ringed; and the `.mov` (`ScreenRecording_02-08-2025 13-09-36_1.mov`, ~8s frame) —
  hexagonal node-link tracing with lit endpoints.
- **Build:** `PatternView.draw()`: quadratic curves from `(left, rowMid)` to cell centres,
  control point offset perpendicular ∝ distance. Manual dash animation: `setLineDash([len])`
  + `lineDashOffset = len·(1−progress)` per arc (no SVG needed; canvas-only class).
  ≤38 arcs, one path each — negligible. Draw arcs on the `layer()` cache's top layer so the
  matrix itself isn't repainted during trace.
- **Degrades:** reduced-motion → arcs appear complete instantly (still drawn — they're
  information, not decoration). Live off → pins still work; no auto re-trace on load.
- **Size: M.** Turns I5 from a heat table into a diagram; the single most "film prop" moment
  available without new data. Watch the 8px-label rule: arc values ≥9px mono or omitted.

## 7. Holo-tablet layout mode — orbit clusters around the work, GRID ⇄ ORBIT toggle

The author's Ender's Game seed, adapted to the fixed decisions (no hero: Pattern stays
~32% and equal-weight; what floats is the *arrangement*, not a hierarchy). A segmented
control in the stage corner (or dev-panel-style toggle in I1 head): `GRID | ORBIT`.

**ORBIT layout** (1440×900 sketch; percentages of stage):

```
┌ I2 LOGIT LENS (rail, 34%×38%, top-left, slight −2° … no: keep axis-aligned, depth via overlap) ┐
│  I1 prompt strip floats top-centre spanning 60%, bare variant, no box                          │
│        ┌─ I5 PATTERN selected head ─┐        I4 FINDINGS cluster (rail) right, 22%             │
│  I3 thumbs (bare) left-mid 18%        │ 32% × 46% centre, corner ticks only │                   │
│        └─────────────────────────────┘   leader lines from anchors to …                        │
│  I6/I7/I8 score grids float bottom strip, overlapping panel corners by 6–10px, rail variant    │
└  faint persistent leader lines: selected head cell ←→ its cells in I3/I6/I7/I8 (hub anchors) ───┘
```

- Panels use existing `variant="rail"|"bare"` (already in `frame.ts`/`ax.css`, unused by apps):
  hairline top rule + 28px accent segment, code+title only, no fill, no 4-sided box. Bodies sit
  on the void with the screen's existing vignette haze behind — depth comes from overlap +
  leader lines, not from a background grid (banned) or glow (banned).
- Persistent faint leaders (12% white) connect the *selected head's* anchor points across
  I3/I5/I6/I7/I8 at all times in ORBIT mode — the constellation literally draws the linkage
  the grid only implies. Opening a finding promotes its leaders to full `AxLinks` strength.
- Switch GRID→ORBIT: `morph(stage, …)` already animates every `ax-panel` between boxes via
  View Transitions (340ms × `--ax-mdur`, `snap`/`glide` ease, outline pulse while travelling).
  Panels fly to orbit slots, contents resize inside the moving frame. Reverse: same morph back.
  This is a *layout animation the framework already owns* — I5's canvas data never re-renders
  mid-flight except the post-change `flushAll()` morph already performs.
- Optional float: in ORBIT, clusters drift ≤3px on a 9s sine (staggered phases) — see #12
  for why this is gated and tiny. Dragging a cluster repositions it (persisted to
  localStorage like `ax-split` sizes); double-click panel = existing Zoom still applies.

- **Trigger / stop:** toggle click; persisted per-app. Stop = toggle back (morph reverses).
  No auto-rotation, no camera moves — the tablet is a *tactical table*, kept axis-aligned so
  7px labels stay horizontal and readable (explicitly rejecting the reference's tilted plane).
- **Reference:** `enders_holo-tablet_mockup_01_jayse_hansen.jpg` (detached clusters + hairline
  leaders on black, orange sparingly for the active node — map orange→AX warm `s4`, used only
  for the selected head's leader endpoints); `enders-game-hud-text.gif` (text clusters with
  rules, no boxes); `IMG_4460.GIF` (wireframe object on a ring plinth, callouts detached).
- **Build:** new `mountInterpOrbit()` assembled from the same 5 element classes + `paintToks`;
  stage becomes `position:relative`, panels `position:absolute` with %-slots stored as data.
  Reuse: `hub.anchor` (already returns viewport points for head/tok/lens in every view),
  `AxLinks` (promote to always-on at low `--lk` in orbit mode), `morph()` for the toggle,
  `Zoom.attach()` (skips `variant` panels — check `layout.ts:panels()` filter, so zoom must
  be re-enabled deliberately for orbit panels or accepted as grid-only). Canvas cost: zero
  extra; one `ResizeObserver` repaint per panel at morph end. SVG leader cost: ≤20 paths,
  rebuilt on `hub` change + data tick (existing `AxLinks` behaviour).
- **Degrades:** reduced-motion → `morph()` already returns `change()` instantly; orbit layout
  still applies, just without travel. Live off → leaders static (they already only redraw on
  hub `change` when idle). Small widths (<900px): orbit slots collapse to 2-column bare grid —
  define the breakpoint in the slot table, don't shrink text.
- **Size: L** (layout + persistence + responsive fallbacks), though the mode toggle alone is
  M. Biggest spatial gap-closer in the list — flagged as author-seeded.

## 8. Quiet boot / re-acquisition on tab entry (revisiting the removed boot, earning its place)

The brief records boot was removed (commit 0139112) because pages "appear at once". Reintroduce
a *short, earning* version scoped to Interp only, justified by the analyzer: the tab switch
*does* real staged work already (findings scan yields per job). Choreograph that existing work
instead of faking a boot:

- 0–200ms: panel bands draw in (I1→I8 order): each head's solid band wipes left→right 40ms
  staggered (`clip-path`), code chips pop. No full-page fade, no scramble on ≤9px text.
- 200–500ms: I1 tokens type in (as #3, faster); I2 rank path traces; I3 thumbs cascade by layer.
- 500–900ms: I5 Pattern diagonal reveal; I6–I8 grids fade by row; Findings rows land staggered
  as each analyzer job completes (ablation job yields 10 steps — its row visibly last).
- 900ms: hard rest. Total idle cost thereafter: zero. Any pointer/key input cuts to final state.
- Capture payoff: `fui_capture.mjs` boot-sheet (80/260/520/880ms…) finally shows progression
  instead of 6 identical frames; idle-sheet stays identical (proving rest discipline).

- **Trigger / stop:** tab switch to `#interp` / data load; stops at 900ms or first input.
- **Reference:** `enders-game-hud-text.gif` (sequential cluster acquisition is the whole clip);
  `IMG_4459.GIF` (SYSTEM ONLINE fill sequence, ~1s to rest).
- **Build:** CSS-only where possible: `unfold()` pattern (per-child `--i` + `ax-type` clip)
  applied to token chips/finding rows; canvas reveals via one shared `bootT0` timestamp each
  `draw()` compares (same uniform pattern as #3/#4 — implement reveals once, reuse).
  `main.ts:open()` mounts synchronously; add the class hook there or in `mountInterp`.
- **Degrades:** reduced-motion → none (instant, as today). Live off → skip boot entirely
  (autoplay rule). Dialect `stepped` → steps the clip wipes, still ≤900ms.
- **Size: M** (mostly reusing #3's reveal uniform). Ranked below daily-use ideas because it
  plays once per visit — but it's the cheapest "not a webpage" signal there is.

## 9. Findings arrival + evidence tour (sequential lock-on, staggered leaders)

Findings already arrive via `Analyzer` jobs and `ax-issues` rows animate in (`ax-issues-in`
700ms). Two upgrades:

1. **Arrival stagger:** rows land 120ms apart in severity order (alert→warn→info), metric
   digit-tails via `setNum` (`motion.ts`) instead of plain text. The status-bar pip in
   `main.ts` (`is-busy` square) already pulses while scanning — tie row arrivals to job
   completion so the list *grows* with the scan, bottom-up.
2. **Evidence tour:** opening a finding today draws all leaders at once (`AxLinks`, 300ms
   trace). Sequence them: leaders trace one per evidence record, 110ms apart, lock brackets
   closing in order; the finding card's `n REFS` count ticks up as each lock lands. After the
   last lock, lines settle to `links-trace`'s rest opacity (0.45·√lk). Re-opening replays only
   if the finding changed; hovering a row previews its first leader only.

- **Trigger / stop:** analyzer completion (arrival); finding open/hover (tour). Stops when
  tour completes; closing finding fades leaders 200ms (reverse stagger).
- **Reference:** `enders-game-hud-text.gif` — "EPICENTER LOCATED" cluster completes, *then*
  its leader extends to the MOTHERSHIP cluster, *then* that cluster populates. Causal chain,
  never simultaneous.
- **Build:** `links.ts` already tracks per-leader `born` for negative-delay lock animation;
  add `+ i*110ms` delay per evidence index in `AxLinks.draw()` (CSS `animation-delay` via
  `--age` — the mechanism exists, it's a one-line offset). Arrival order: `issues.ts` list
  render + `tail()` on metric nodes. Cost: negligible (SVG nodes already rebuilt per draw;
  stagger is pure CSS delay).
- **Degrades:** reduced-motion → `linked.css` already kills links animations; arrivals become
  instant appends. Live off → findings still compute on prompt switch; stagger collapses to
  instant (autoplay rule) but tour on manual open still sequences (user-triggered) — or invert
  this one: tour is presentation, so gate it with reduced-motion only. Either is defensible;
  pick reduced-motion-only for the tour.
- **Size: S.** Highest Hollywood-per-line ratio in the document: the lock-on grammar is built,
  it just fires all at once today.

## 10. Use the shipped-but-hidden data: residual stream + MLP lens (richness without new data)

`resid[l][t]` (residual norm after layer *l* at token *t*) and `mlp[l]` (top-6 logit-lens
tokens of the MLP block per layer) are parsed and never drawn. Two small views / one view:

- **Residual river (new slim strip, replaces dead space in I4's lower half or a tab beside
  Head scores):** 13 stacked rows (embed + L0–L11) × T columns, cell alpha ∝ norm/T-max.
  Motion: on prompt switch, rows ink in top→bottom 60ms/row (same census as #3); hovering a
  token column lifts the whole column (shared with #5's lerp bracket). The norm *swells* at
  layers where heads write — visible as a bright band aligning with DLA in I6.
- **MLP readout (hover layer label in I2):** card shows `MLP L7 → ' the' 0.83· …` top-6 with
  share bars (the `resid`/`mlp` twin of the lens top-5 card in #5). On prompt switch the card
  content would cross-fade per layer during the sweep (#4): as playhead passes layer *l*, a
  one-line strip under I2 reads `L7 MLP→'the' · ATTN→'Mary'` — the two writes per layer,
  ticking like a ticker tape, tabular, no scramble.
- Optionally feed the river into #4: playhead row in I2 and river row brighten together —
  "watch the norm grow as the answer emerges" is a true, checkable claim.

- **Trigger / stop:** prompt switch (ink-in), token hover (column lift), sweep (ticker line).
  All stop at rest; no loop.
- **Reference:** `references/layouts/95D44904-…jpeg` bottom segmented recon tracks — dense
  per-position strips under a main plot, exactly the river's grammar; Ender still for the
  detached ticker-line callouts.
- **Build:** new `ResidRiver extends AxCanvas` (~120 lines, clones `LensGrid.geom()` pattern);
  MLP ticker is DOM text in I2's panel head meta slot, updated from `LensGrid` sweep state via
  `setText` (no-op when unchanged). Fills: `alpha(th.s2, …)` keeping white for answer-adjacent
  signal only. Cost: 13×38 rects worst case.
- **Degrades:** reduced-motion → instant ink-in. Live off → no ink-in animation; hover/sweep
  still functional.
- **Size: M** (river) / **S** (MLP hover card alone — do this one first).

## 11. Head tour — keyboard/`▶` flythrough of the heads that matter

A "play" that visits the ~6 heads findings cite (top induction, top DLA±, critical ablation):
each stop = head morph (#1) + broadcast ripple (#2) + arcs if a query is pinned (#6) + I5
header counts; dwell 1.4s, travel 460ms. Progress shown as `HEAD TOUR 3/6 · L9H6` in I5 head
meta with a thin progress hairline. Keys: `T` start/stop, `←/→` step heads manually (also
plain head-stepping in I3/I5 when focused — currently Interp canvases have no keyboard maps
although `keys()` exists in `core.ts` and other apps use it).

- **Trigger / stop:** `▶` in I5 head or `T`; stops on Esc, any click, pointer movement into
  I3 (user takes the wheel), or completing the circuit (then holds last head, no loop).
- **Reference:** `IMG_4458.GIF` — instrument reconfiguring between named states in sequence
  is precisely a tour; `IMG_4460.GIF` — the city model rotating to present each face in turn.
- **Build:** in `mountInterp`, a stop-list from `interpJobs()` evidence (reuse, don't recompute)
  + `setInterval`-free ticker state machine advancing `ip.head` through existing assignment
  sites (morphs come free from #1). Arrow-key stepping: `keys()` on `ip-pattern`/`ip-thumbs`.
  Cost: identical to #1 per stop; zero between stops.
- **Degrades:** reduced-motion → tour steps discretely per keypress/`▶` click (no auto-advance,
  no morph). Live off → tour does not auto-play; manual stepping still works.
- **Size: S** on top of #1/#2; **M** standalone with keyboard maps.

## 12. One disciplined ambient: causal-frontier sweep in Pattern (the only idle loop)

Everything above rests still — correct for an analysis tool, but film FUI breathes. The single
sanctioned loop, chosen so it *means* something: a faint diagonal frontier (the line k=q)
slowly brightens and a 3%-alpha white wedge sweeps the causal triangle once every 8s in
Pattern, like the model consuming the prompt left→right. Plus the selection-rect breathing
±8% alpha on a 2.4s sine **only while a finding is open** (attention, not decoration).
Nothing else moves at idle. No scanline over text panels, no pulsing grids (print/light
palettes: skip entirely — `ambientLoop` gate + `th.light` check).

- **Trigger / stop:** tab visible + Pattern dirty-idle >8s; sweep 900ms then rest 7.1s.
  Any interaction suppresses the next sweep for 10s. Never in `ax-still`.
- **Reference:** `IMG_4463.GIF` — the eye-ring's tick ring creeps continuously while readouts
  hold still (ambient confined to chrome, data frozen); `.mov` rotating hex-ring ticks.
- **Build:** `ambientLoop(8, fn, 20)` from `core.ts` (already gates `live` + reduced-motion,
  throttles to 20Hz) → `PatternView` instance advances a phase, invalidates only itself.
  Cost: one ≤38² canvas redrawn at 20Hz for 0.9s per 8s (≈11% duty), zero otherwise.
  In `stepped` dialect the wedge quantizes to 6 diagonal bands — arguably better.
- **Degrades:** reduced-motion → `ambientLoop` already no-ops. Live off → no-op. This idea
  *is* the degradation spec.
- **Size: S.** Deliberately last: earn the right to one loop by making everything else rest.

---

## Deliberately not proposed

- Scramble/decode text effects (brief: small text must stay readable for minutes; scramble
  also destroys the tabular honesty of precomputed values). Allowed only on the 11px
  `L9H6` pattern header if at all — and #1's count-up does the job better.
- Background grid / stronger glow / chromatic fringing: tried, hurt 8–11px text (fixed).
  Orbit mode gets depth from overlap + leaders instead.
- 3D tilt of canvases, camera moves, rotating instruments: the Ender tablet's tilted plane
  is rejected for legibility; rings/radials from the Iron Man clips are chrome, not data
  shapes for a 12×12 head grid — heat matrices want to stay square.
- Fake live ticks on interp numbers: the data is static per prompt; jitter would be a lie
  and would break trust in exactly the values (DLA, ablation) the app exists to show.
- A hero Pattern: violates the fixed decision even though references tempt it. Orbit keeps
  Pattern one cluster among equals; Zoom (existing) is the sanctioned way to enlarge one view.

## Top 5 — ranked by Hollywood-gap closure

1. **#1 + #2 Selection morph system (head morph + lock-on broadcast).** The most frequent
   gesture in the app goes from "spreadsheet redraw" to a physical, trackable event with a
   destination in every panel — the exact grammar of the `IMG_4458`/`IMG_4457` clips, built
   from parts AX already owns (`links-lock`, ticker). S size, felt on every click forever.
2. **#7 Holo-tablet ORBIT layout (GRID ⇄ ORBIT via existing `morph()`).** The only idea that
   changes what the screen *is* spatially — detached rail/bare clusters with persistent leader
   lines instead of an 8-box SaaS grid — and it's the author's own seed, grounded in the
   Ender stills. L size, but `morph`+`hub.anchor`+`AxLinks` already exist; nothing else on
   this list closes the "looks like a film set" gap as completely.
3. **#3 + #4 Prompt re-acquisition + lens emergence sweep.** One continuous causal narrative
   (tokens type → lens columns ink → rank traces → answer locks at L10) that turns five
   static panels into a *story about computation*, using the exact sequential-cluster grammar
   of `enders-game-hud-text.gif` and the channel-board track in the layout reference.
   The screenshot/demo payoff is immediate.
4. **#5 + #6 Hover chain with readout card and attention arcs.** Hover is where analysts live;
   today it's a 1px stroke. The 80/180/260ms chain (cap → leader → card) plus pinned-query
   trace arcs (Ender tablet leaders, `.mov` node-link tracing) make exploration feel
   instrumented rather than moused-over, and surface the unused lens top-5 data.
5. **#9 Sequential evidence tour (staggered lock-on leaders).** Smallest build (a delay offset
   in machinery that already exists) with outsized film feel: findings stop dumping lines and
   start *proving* their case head-by-head across the panels, `SEARCHING → LOCATED → LOCATED`
   style. *(Runner-up: #8 quiet boot — biggest first-impression win per hour, but plays once
   per visit, so it ranks below the daily-use five.)*
