# #re (Binary) — Motion & Richness Brainstorm

Scope: `ax/src/apps/binary.ts` (`Listing` #B4, `CfgView` #B5, `HexView` tab in #B6, DOM lists #B1–B3, Source #B7), on the
shared AX machinery (`AxCanvas` dirty-only redraw on the shared `ticker`, `onData` 10 Hz clock, `ambientLoop`,
`hub` + `ax-links`, `DIALECTS` snap/stepped/glide, `store.s.live`, `reducedMotion`).

## Where #re is today (from headless capture, 1600×1000)

- **Boot sheet = idle sheet.** At t=80 ms the screen is absent, at t=280 ms it is fully present, and frames at
  0 s / +0.7 s / +1.4 s / +3.5 s idle are pixel-identical. There is no boot (removed in 0139112) and no ambient
  life (brief: "motion only from live data", but RE has no live data feed, so RE has *no motion at all at rest*).
- The only animation in the app is `CfgView.centerOn(animate)`: a 420 ms quartic pan when selection arrives
  from another view. Everything else teleports: `layoutFn` rebuilds the CFG instantly on function change,
  `Listing.scrollToSel` jumps, Source scrolls by arithmetic, Hex recomputes its window per draw.
- CFG edges are static solid elbows (taken=ok, fall=alert, jump=s1, back=warn). Findings arrive silently:
  `Analyzer.tick` drains all six `binJobs()` within a few 6 ms ticks, so B6 fills in <1 s with only the
  issues list's 700 ms `is-new` row flash to acknowledge it.
- Source (#B7) is plain 70%-white text with a line-number gutter — no syntax tiers, no addresses, no hit
  counts — despite 345 of 345 instructions carrying `l` (51 distinct source lines actually mapped).
- Layout is a rigid `ax-split` tiling of seven band panels. `rail`/`bare` variants exist but are unused here.

## Guardrails (how ruled-out motion earns its way back, without breaking the fixed decisions)

1. **Motion lives on lines, edges, pips and chrome — never on glyphs.** No glow, no shadow on 8–11 px text
   (fixed decision, still honoured). All new animation animates alpha, dash offset, stroke, transform, or pan.
2. **No hero.** The Ender idea (§11) makes the CFG the *work object* the clusters annotate, not a focal
   instrument; panels keep equal weight, clusters are annotations, not a centrepiece. No background grid,
   no stronger glow anywhere.
3. **Every loop is bounded and gated by machinery that already exists.** `ambientLoop` already refuses to run
   when `!store.s.live || reducedMotion.matches`; one-shot animations use the existing `glide` token +
   rAF-invalidate pattern from `centerOn`. All durations multiply by `DIALECTS[store.s.dialect].dur`
   (snap ×1, stepped ×0.85 quantised to steps(5), glide ×1.7) exactly as `centerOn` does today.
4. **White stays primary ink.** New colour is spent only where it already is: edge-kind colours, severity
   tones, and the s1–s4 series ladder for token classes. Nothing new is rainbow.

Sizes: **S** ≤ ~½ day, **M** ~1–2 days, **L** ~3+ days including capture verification.

---

## 1. CFG ignition — blocks flash in along the dependency order (seed 1a)

- **Viewer sees:** Function opens (or tab first mounts): entry block snaps at full strength; each successor
  layer ignites in BFS order from entry — the edge into it *traces* (drawn forward 140 ms), then the block
  flashes once (fill 0.25 → 0.06 accent, border 1.5 px → 1 px over 220 ms) and its instruction rows fade
  0.3 → 1.0 left-to-right in 8 px steps. Back-edge (loop) blocks get one extra warn-coloured border blink.
  Total wave ≈ 90 ms × layer depth + 240 ms settle; `_main` (10 blocks, ~6 layers) ≈ 780 ms, `_run_vm`
  (20 blocks) ≈ 1.1 s capped at 900 ms by compressing stagger. Easing: `1-(1-u)^4` per node (matches
  `centerOn`); stepped dialect quantises u to 5 steps.
- **Trigger/stop:** `layoutFn` runs (function change via `bin.fn`, first mount). Also a *reverse* mini-wave
  on selection move: ancestors/descendants of the newly selected block flash once at 50% ripple alpha,
  unrelated blocks dim to 0.55 for 300 ms — the eye learns "where am I in the flow" without a pan.
  Stops by itself; the rAF loop dies when every node's u = 1. Re-trigger mid-wave restarts cleanly (token).
- **Reference:** `references/motion/enders-game-hud-text.gif` (2.88 s, 96 f @33 fps): three text clusters
  assemble left→right, titles first, tables populating last — same "structure, then edges, then content"
  beats. Secondary: `references/motion/IMG_4457.GIF` radial instruments assembling ring-by-ring.
- **Build:** `CfgView` only. `layoutFn` already computes `layer[]` and stores `back` edges; record
  `born = new Map<blockId, number>` (performance.now() + layer×90 ms) and an elapsed-start timestamp.
  In `draw()`, per node compute u from elapsed; edges need segment-length parametrisation — the elbow
  paths are axis-aligned polylines, so partial-draw is trivial (walk segments). Cost: <1 s of redraws,
  ≤20 blocks × ≤8 text rows ≈ well under 1 ms/frame at 60 fps, then zero (loop self-cancels).
  **Reduced motion:** wave collapses to final state in one draw (follow `centerOn`'s guard). **Live off:**
  still plays — it is interaction-triggered, not ambient (consistent with today's `centerOn`).

## 2. Textured edges with forward flow (seed 1b)

- **Viewer sees:** Static texture first: taken edges get a short-dash texture (`4 3`), fall edges long-dash
  (`8 4`), jump edges dotted (`1.5 3`), back edges warn with a chevron notch at the elbow — edge *kind*
  readable by texture alone, not colour alone. Motion second, and only where it earns it: edges incident
  to the selected block, back edges, and the currently hovered/inspected path carry a moving dash phase
  (`lineDashOffset` decreasing ≈ 12 px/s) so the eye reads direction of travel. A subtle brightness
  pulse (alpha 0.7→0.9, 2.4 s sine) rides only the loop back-edges of the selected function.
- **Trigger/stop:** Flow starts on selection/hover/inspect and stops 600 ms after the last hub change;
  back-edge breathing runs while the panel is visible and live. Nothing moves on a cold idle screen
  except, optionally, the single loop edge-set (see §12 budget).
- **Reference:** `references/motion/1*tTpPmSAkAbZf2JXNkKCf0A.gif` (3.04 s) — amber traces propagating
  along circuit paths; `references/motion/enders-game-hud-text.gif` — leader lines drawing toward targets.
- **Build:** Canvas `setLineDash`/`lineDashOffset` in `CfgView.draw` — the cheapest possible canvas
  animation (no new geometry). Persistent phase via `ambientLoop(2.4, p => { this.flowPhase = p; this.invalidate(); }, 20)`
  registered in `setup()`; 20 Hz redraw of ~20 blocks is a fraction of a ms. **Reduced motion / live off:**
  `ambientLoop` already no-ops in both cases → dashes freeze at a static texture (still more informative
  than today's solid lines). Stepped dialect: quantise phase to 5 steps/tick for a ratcheting flow.
  Cost at rest with live on: one 20 Hz invalidate of a single small canvas — negligible, and it is the
  *only* perpetual redraw this brainstorm adds to #re (§12 discusses capping it).

## 3. Selection always travels, never teleports

- **Viewer sees:** Today `centerOn` glides the CFG but the other three views jump-cut. Unify: (a) Listing —
  `scrollToSel` animates `top` over 320 ms quartic, rows translating under existing `pos` map so branch-gutter
  elbows stretch/compress during travel; (b) Source — the DOM scroll arms a 320 ms rAF lerp of `scrollTop`
  (same curve), and the destination line flashes accent→rest in 4 steps on the data clock (`tail()`),
  replacing today's instant class swap; (c) Hex — window `top` interpolates rows over 300 ms instead of
  snapping (today `scrollRows()` recomputes per draw); during travel, a 2 px white cursor bar sweeps the
  target byte column once. (d) Keyboard j/k stepping leaves a 3-row fading ghost trail in the Listing
  (previous rows at 0.5/0.3/0.15 alpha for 450 ms) so fast stepping remains legible as a path, not a strobe.
- **Trigger/stop:** Every `select()` / hub `focus` / Enter-jump. Any pointer/wheel input cancels mid-glide
  (existing `glide++` token pattern in `CfgView`). Ghost trail decays via timestamps, no loop.
- **Reference:** `references/themes/dark/cockpit.jpg` — linked readouts sweeping to a new target;
  `references/motion/IMG_4456.GIF` (4.37 s) — reticles gliding between suit systems rather than cutting.
- **Build:** `Listing.top` becomes a float with a `glideTop` target (rAF + invalidate loop, same token
  idiom); Source needs a small helper in `mountBinary`'s `re-sel` handler (rAF lerp, ~20 lines);
  `HexView` stores `animateTop`. All ≤320 ms one-shots. **Reduced motion:** instant jumps (existing
  `centerOn` precedent). **Live off:** glides still play (interaction motion); ghost trail is timestamped
  alpha, so it works with live off too — it must not depend on the data clock.

## 4. Source panel becomes an annotated instrument (seed 2)

- **Viewer sees:** #B7 rebuilt as a four-column register: `line№ | addr-range | code | annotations`.
  Syntax tiers in the existing white-first ladder: keywords (`if/return/static/for/switch/case`) white 100%
  + semibold tag; types (`uint32_t`, `size_t`, `struct vm`) s1; string/char literals s3 (as refs already
  are in Listing); numbers s4 at 85%; identifiers/plain code 70% white; comments (none in this file, but
  format-ready) 35%. Gutter column shows, per mapped line, the first instruction address (`0500…`) at 40%
  and a 3-segment hit bar (∝ insns mapping to that line, max 12) — the hottest line in `_main` visibly
  bars higher. Annotation column carries hub marks (`EXIT 64`, `OP PUSH`, `LEN 19`, `×36`) as right-aligned
  severity tags in-flow (today these live only in Listing/CFG). Unmapped lines (headers, blanks) stay quiet.
  On selection: target line flashes (accent 16% → 0 over 400 ms in steps), and its annotation tag inverts
  for one frame — a 100 ms confirmation blink.
- **Trigger/stop:** Static paint once; motion only on `re-sel` (flash) and hub change (tag/class sync —
  `sync()` already does exactly this every change, extend it). Hover already lights lines.
- **Reference:** `references/motion/enders-game-hud-text.gif` — dense tabular readouts with red/white
  severity accents and leader-tagged rows; `references/layouts/95D44904-…jpeg` — tiered numeric density.
- **Build:** DOM (not canvas): tokenise once in `mountBinary` with a small regex lexer for C subsets
  (keywords/types/literals/numbers/preprocessor) — the bundled 111-line source is fixed, cost is one pass
  at load, paint is plain spans. CSS in `apps.css` `.re-src__l` grid gains `24px 44px 1fr auto` columns;
  hit-bar = 3 inline segment spans via `ax-seg`-style CSS. **No per-frame cost.** **Reduced motion:** all
  colour/static tiers remain; only the flash is dropped (gate with the existing `tail()` updates-off
  behaviour + a `prefers-reduced-motion` CSS rule). **Live off:** fully static and complete — this panel
  is the richest *static* win in the set.

## 5. Disassembly listing: tokenised operands + annotation rail + live branch gutter

- **Viewer sees:** Operand column splits into typed tokens: registers white 90%, immediates s4,
  `[x29, #-0x14]` stack refs s1 (as `cls` already does per-mnemonic, now per-token within `ins.o`),
  symbol/string refs s2/s3 (already). The byte column (`ins.b`) gains a 1 px luminance under-bar per byte
  (printable=bright, zero=dim — data already decoded in HexView) so dense runs read as texture while
  scrolling. Right side: today's `noteTag` collides with the `:line` label at `w-34`; give annotations a
  fixed rail at `w-92` and the line number `w-6`, so `OP XOR`, `EXIT 64`, `…:102` never overlap. The
  left branch gutter (6 lanes, `x=32-lane*5`) traces newly-visible edges: when a branch row enters the
  viewport or becomes selected, its elbow draws over 160 ms (`steps(4)` in stepped dialect) instead of
  appearing complete — during fast scroll this reads as the gutter "knitting", at rest it is still.
  Selected row gets corner ticks that pinch in (170 ms, overshoot 6→4 px) like the links lock-on.
- **Trigger/stop:** Tokenisation is static per draw (no cost beyond fillStyle switches). Gutter trace is
  per-row one-shot keyed by address + timestamp map; pinch on every selection change, 170 ms.
- **Reference:** `references/motion/IMG_4458.GIF` / `IMG_4459.GIF` — segmented arcs ratcheting into place;
  `references/themes/dark/enders_holo-tablet…jpg` — dense micro-annotations hugging a central object.
- **Build:** `Listing.draw` — split `ins.o` on a token regex (`[wx]\d+`, `#0x…`, `_[a-z]+`, quoted) and
  draw segments with measured x offsets (Listing already hardcodes column x positions; measureText per
  token × ~30 rows × 60 fps only during glides ≈ fine). **Reduced motion:** static tokens, no trace/pinch
  (final state drawn directly). **Live off:** identical static richness; traces are interaction one-shots.

## 6. Hex view becomes a memory instrument

- **Viewer sees:** Above the byte grid, a section ribbon: segments proportional to section sizes
  (`__text` 1380 B dominated by `__cstring` 172 B etc. from `d.sections`), current section inverted white,
  centred under the selection to ~40% width. The selected instruction's 4 bytes get corner brackets that
  close over 200 ms after the §3 sweep; a hovered string's span draws bracket arms + a one-time 8 px
  leader stub toward the ASCII column. Byte classes keep today's palette (zero dim, printable s3, other s1)
  but gained meaning: bytes cited by a finding (`hub.inspect.evidence`) carry a 1 px severity underline
  that flashes once on inspect open. Row addresses already exist; add a right-edge column-position ruler
  (0–F ticks every 4 rows at 22% white) — the only "grid" added, and it is engraving, not a background grid.
- **Trigger/stop:** Selection/inspect/hover drive the one-shots; ribbon is static. Stop = animation end.
- **Reference:** `references/layouts/95D44904-…jpeg` — segmented proportional strips with inverted active
  segment; `references/motion/enders-game-hud-text.gif` — tables anchored under headers with rules.
- **Build:** `HexView.draw` additions; ribbon is ~15 rects, crosshair is 2 rects. Timestamp map for
  flashes (same pattern as §5). **Reduced:** static brackets/underlines. **Live off:** static.

## 7. Analyzer arrival choreography — findings *land*, marks *stamp in*

- **Viewer sees:** On mount, the six jobs complete over ~1.5–2.5 s instead of <1 s of silence. Each
  completion: (1) B6 row inserts with a stepped decode (title scrambles 240 ms, `steps(6)` — reuse
  `unfold`'s idiom), metric counts up in tabular mono; (2) a travelling pip runs down the evidence chain —
  for `vm:_run_vm` that means Listing row stamps `BYTECODE`/`FETCH`/`OP …`/`DISPATCH` in evidence order,
  110 ms apart, each tag flashing severity colour 120 ms then settling to rest alpha; (3) the footer
  status pip blinks twice (existing `.is-busy` square). When the user later *opens* a finding, the same
  stamp-in replays just for that finding's evidence — the screen teaches why each tag exists.
- **Trigger/stop:** `hub` "finding" event (fired by `Analyzer` via `hub.addFinding`) + `hub.open`. Stamp
  sequence is a timestamp queue in each canvas's draw (Listing/CFG already render `noteTag` from
  `hub.mark`); stops when queue drains. Clicking any row skips the wave to final state.
- **Reference:** `references/motion/enders-game-hud-text.gif` — results ("EPICENTER LOCATED", "MOTHERSHIP
  LOCATED") arriving as staged blocks with severity words inverted; rows populating beneath.
- **Build:** `binary.ts` needs a thin `stamps: Map<id, bornAt>` fed from a hub "finding" listener
  registered in `mountBinary` (and replayed from `hub.open`); `Listing.draw`/`CfgView.draw` already
  consult `hub.mark(id)` — multiply tag alpha by the stamp curve. Row decode: CSS class on fresh rows
  (`ax-issues` already adds `.is-new` for 700 ms — extend that CSS rather than new JS). Slow the analyzer
  honestly: `Analyzer.tick` budget is 6 ms/tick on the 10 Hz clock; staggering completion is a
  `setTimeout`-free queue delay in `binJobs` yields — simpler: delay *announcement* (`hub.addFinding`)
  via a small queue in `mountBinary`. Cost: zero at rest. **Reduced:** findings appear complete, stamps
  at rest alpha. **Live off:** analyzer still runs on `onData` (ticker continues; `every` gates feeds,
  `Analyzer` uses raw `onData`) — arrivals still land, minus the pip blink if gated by `ax-still` CSS.

## 8. Bounded re-entry boot for #re only (reinstates a *scoped* boot)

- **Viewer sees:** Entering `#re` by tab/hash (not every invalidate): 0–200 ms panel header bands wipe
  left→right (clip-path 60 ms stagger per panel, B1→B7); 150–500 ms CFG ignites per §1 while Listing rows
  cascade-settle (alpha 0.4→1, 40 ms/row-step, ≤10 rows visible so ≤400 ms); 400–800 ms Source lines
  decode top-of-function first with the §4 tiers fading in by line group; 600–1100 ms analyzer stamps (§7)
  begin. Total ≤1.1 s × dialect. Any key/click/wheel skips to final state instantly. Repeat visits within
  the session replay only the CFG wave (300 ms), not the full assembly — familiarity beats theatre.
- **Trigger/stop:** `mountBinary` + a `re-enter` flag on hashchange to `#re` (mount already re-runs per tab
  open in `main.ts`). Skip-on-input handler registered once, removed at end.
- **Reference:** `references/motion/enders-game-hud-text.gif` — the full 2.88 s staged text assembly
  (compressed here to 1.1 s and made skippable); `references/motion/IMG_4460.GIF` (2.33 s) — disc assembly.
- **Build:** Mostly CSS animations keyed off a `.re-boot` class toggled on the stage in `mountBinary`,
  with `--ax-mease`/`--ax-mdur` (existing vars) + `unfold` for the Source groups; CFG/Listing hooks are
  §1/§5 timestamps. CSS animations on transform/opacity/clip-path only. **Reduced motion:** class never
  applied (`reducedMotion.matches` guard, as in `layout.ts:unfold`). **Live off:** boot still plays
  (it is navigation motion, like `morph` view-transitions, which do not check live).
- **Why it earns its place:** the brief struck boot because whole-page boots tax every visit. A
  tab-entry-only, ≤1.1 s, skippable assembly is the difference between "a web page with tabs" and
  "an instrument powering up" — it is the single most Hollywood-recognisable beat, bought at bounded cost.

## 9. The VM performs: a dispatch trace for `_run_vm`

- **Viewer sees:** Select `_run_vm` (or hover its B1 row): the dispatch block (the `cmp w8, #0x…` cascade)
  gains a rotating opcode cursor. Every 650 ms the next element of `PROGRAM[]` (parsed from Source lines
  ~35–37: `OP_PUSH 0x9e OP_XOR OP_ROL 5 OP_SBOX … OP_HALT`) lights up as a chip in a new slim strip at the
  CFG foot (`▸ OP_PUSH 9e ▸ OP_XOR ▸ OP_ROL 05 …`), the matching `cmp` row flashes in Listing, the
  corresponding `case OP_…` line in Source inverts, and a 2 px pulse travels the back-edge into the
  dispatch block. The strip wraps at `OP_HALT` with a 400 ms hold, then loops. It is labelled honestly:
  `PROGRAM TRACE — STATIC` in the strip meta, so it never pretends to be execution.
- **Trigger/stop:** Only while `_run_vm` is the selected function, panel visible, and live on. Selecting
  away, pinning another finding, or a pause glyph in the strip stops it within one tick. Hovering a chip
  pauses the loop on that opcode and lights its block (§1 flash).
- **Reference:** `references/motion/IMG_4456.GIF` — Iron Man suit diagnostics cycling subsystems with
  highlighted components; `references/themes/dark/cockpit.jpg` — sparklines under a hull schematic.
- **Build:** `CfgView` + a DOM strip in `mountBinary` (B5 footer slot). Drive from `every(0.65)` (already
  gates on live) or `ambientLoop` phase-quantised; each step is one `hub.setHover('ins:…')`-free local
  highlight (draw-time check against a `traceAddr` field — do **not** move real selection). Pulse along
  the back-edge reuses §2 dash phase on that one edge. Cost: one small canvas redraw per step (1.5 Hz)
  + class toggles. **Reduced motion:** strip shows all chips statically, current opcode statically
  inverted, no cycling. **Live off:** `every` no-ops → static strip, first opcode inverted.

## 10. Hover/inspect chain everywhere: reticles + a pulse that travels the leader lines

- **Viewer sees:** Today hover lights fills; links overlay traces+locks. Add the chain's missing beat:
  (1) 80 ms target brightens (fill already); (2) corner reticles close on the same record in *every* view
  showing it (Listing row corners, CFG block corners, Source line corners, Hex byte — 8 px legs, 170 ms
  overshoot 1.12→1.0 scale on the bracket span, existing `links-lock` curve reused); (3) a single 3 px
  white pip *travels* along each `ax-links` leader from source to target (900 ms, linear, arriving as the
  lock-on fires — today the lock fires at +220 ms while the line traces 300 ms; synchronise pip arrival
  to the lock). Panel footers show a live cursor readout while hovering: `X:412.8 Y:088.1 INS:1000005xx`
  at 45% (the Ender tablet's coordinate stamps), updating per pointermove throttled to the data clock.
- **Trigger/stop:** `hub.setHover` / `hub.open` / pointermove. Pip is one-shot per leader (age already
  tracked in `AxLinks.born`). Reticles hold while hovered/inspected, retract 120 ms on leave.
- **Reference:** `references/themes/dark/enders_holo-tablet…jpg` — thin leader lines from a central wire
  object to floating labels with target ticks; `references/motion/enders-game-hud-text.gif` — leader
  lines extending rightward to hit annotations.
- **Build:** Reticles: canvas strokes in `Listing`/`CfgView`/`HexView` draw (timestamps like §5) + CSS
  corners on `.re-src__l.is-lit`. Travelling pip: `ax-links` SVG — add `<circle>` with
  `animateMotion` along the leader path, or cheaper: CSS `offset-path: path('…')` on an HTML dot updated
  when the overlay rebuilds; SVG `animateMotion` is self-contained per rebuild and dies with the node.
  Coordinate readout: one `ax-code`-style span per canvas head, updated in existing pointermove handlers
  (throttle via `onData`). **Reduced:** `linked.css` already kills links animations under
  `prefers-reduced-motion` — extend that rule to reticles/pip; final states identical. **Live off:**
  links overlay redraws on hub change regardless (its `onData` only *re*-draws when active), pip plays
  once per hover even with live off — acceptable, it is interaction feedback.

## 11. Ender layout: floating clusters around the CFG object (seed 3) — two tiers

- **Viewer sees (tier A, inside today's grid):** B5 ("Graph · CFG") loses its box: `variant="rail"`
  (top hairline + short accent, open sides — already implemented, unused). Around the CFG canvas, three
  annotation clusters float on transparent scrims, anchored by leader lines to blocks: top-left —
  selected block's callees (`bl _check_key →`, `bl _puts`) with xref counts; top-right — exit codes
  (`EXIT 64/65/66/67`) stacked as they appear in `_main`; bottom-left — the selected function's finding
  tags (`VM · 7 OPS`, `CANARY`). On selection change, clusters slide 12 px and re-anchor: leader retraces
  250 ms (existing `links-trace`), cluster content decodes in 180 ms steps. The other six panels keep
  their bands — the CFG reads as an object on a table, everything else as instrument rails around it.
- **Viewer sees (tier B, full):** `mountBinary`'s splits give way to an absolute stage: CFG canvas centred
  occupying ~48% width on an open plane (no panel chrome at all), Listing as a left marginalia column
  (rail variant, no box), Source as right marginalia, B1–B3 compressed into a bottom rail of three
  bare clusters, B6 as a floating card bottom-centre. Clusters from tier A orbit the CFG at fixed
  stations. On tab entry (§8) clusters drift in from the stage edges (translate 24 px → 0, 500 ms,
  quartic, 60 ms stagger) as leaders draw — the Ender tablet beat, at AX discipline.
- **Trigger/stop:** Mount/entry for the drift-in; selection/hover for re-anchoring (tier A clusters follow
  `bin.fn`/`bin.ins`). Nothing loops. Below ~1150 px stage width tier B collapses to today's split grid
  (CSS container rule on the stage; the DOM fallback already exists as tier A markup).
- **Reference:** `references/themes/dark/enders_holo-tablet_mockup_01_jayse_hansen.jpg` — central wire
  object, annotation clusters at the periphery joined by hairlines, tabular micro-text, huge negative
  space; `references/motion/enders-game-hud-text.gif` — clusters resolving left→right with leaders;
  `references/themes/dark/cockpit.jpg` — ship schematic with leader-line callouts (reads as object +
  annotations, our tier B in one frame).
- **Build:** Tier A: `variant="rail"` on B5 in `mountBinary`; clusters are absolutely-positioned DOM
  chips inside B5's body wrapping `re-cfg`, positioned from `CfgView` node screen coords (expose a
  `screenPos(blockId)` using existing `tx/ty` + `getBoundingClientRect`, mirroring `hub.anchor`).
  Leaders: reuse `AxLinks` by registering chip anchors via `hub.anchor` (chips are just more anchor
  sources) — no new line code. CFG pan/zoom must reposition chips: listen to the same invalidate that
  redraws CFG and update chip transforms (transform-only, compositor-cheap). Tier B: replace the
  `ax-split` nesting in `mountBinary` with a positioned stage + media/container fallback to the current
  splits (keep both markups, toggle by CSS class — `Zoom`/`morph` already handle panel travel; entering
  tier B via `morph()` gives the drift for free). Cost: chips repositioned per CFG redraw during
  pan/zoom only; static at rest. **Reduced:** no drift/slide (transform transitions removed), leaders
  appear complete. **Live off:** fully static usable layout — motion here is entry/selection only.
  Size: tier A **M**, tier B **L**.

## 12. Call-graph constellation in the left rail + a disciplined idle heartbeat

- **Viewer sees:** Above B1 (or as B1's new head strip, 46 px tall): a micro call-graph of all 7 functions
  — nodes at fixed stations, edges from `d.xrefs` (28) — drawn once, grey at 35%. The selected/called/
  calling neighbourhood lights white when `bin.fn` changes (120 ms fade steps); finding-bearing functions
  (`_run_vm` VM, `_fnv1a` FNV-1A) carry their severity pip. Clicking a node selects the function (existing
  `select(f.start)`); hovering a node hovers its B1 row. This gives the rail a spatial map it lacks today
  (a flat list), without touching the main layout.
- **Heartbeat (the budget for all ambient motion in #re):** exactly three things may move at idle, all on
  non-text surfaces, all gated by `ambientLoop` (live && !reduced): (a) §2's back-edge flow/breathing
  (2.4 s sine, alpha ±0.15, 10 Hz data-clock quantised — reuse `onData`, not 30 Hz, so idle #re costs one
  small canvas redraw per 100 ms tick, and zero when live is off); (b) the footer analyzer pip's existing
  busy blink; (c) nothing else. The top clock already ticks globally. Deliberately *no* scan sweeps, no
  breathing panels, no grid — the capture proved text legibility is the constraint, and a frozen-but-lit
  instrument with one flowing loop edge reads as "powered", not dead.
- **Reference:** `references/motion/IMG_4459.GIF` — compact radial subsystem map with a highlighted node;
  `references/themes/dark/enders_holo-tablet…jpg` — peripheral instrument clusters around the object.
- **Build:** Small canvas view (new `re-callgraph` ~80 lines, same `AxCanvas` pattern) or an SVG in
  `mountBinary`; layout by layered positions from xrefs (topological sort, 7 nodes — trivial). Redraws
  only on hub change. Heartbeat (a) rides §2's phase; quantising to the 10 Hz data clock means stepped
  dialect gets it for free. **Reduced/live off:** constellation fully static (it never needed motion);
  breathing stops, dashes freeze textured.

---

## Cross-cutting notes

- **Cost model:** `AxCanvas` redraws only when dirty. Every idea above either (i) is a bounded rAF loop
  that invalidates until done (§1, §3, §5 traces, §10 reticles), (ii) hangs off `ambientLoop`/`every`/
  `onData` which already gate on live+reduced (§2, §9, §12), or (iii) is CSS/DOM paint-on-change (§4, §6
  ribbon, §7 rows, §11 chips). Worst case simultaneously: CFG wave (≤1 s) + edge flow (20 Hz) +
  VM trace (1.5 Hz) — still one small canvas at partial rate; the Listing is the only text-heavy canvas
  and it never loops.
- **Dialects come free:** durations already multiply by `DIALECTS.dur`; stepped mode quantising u to
  `steps(5)` in JS (`Math.floor(u*5)/5`) gives the Vector-CRT ratchet the CSS side already has.
- **Verification:** each idea is visible in `tools/fui_capture.mjs` terms — §1/§8 in `boot-sheet.png`
  (frames at 80/260/520/880 ms), §2/§12 in `idle-sheet.png` (must differ subtly between +0 s and +3 s,
  only on loop-edge dashes), §9 in `idle-sheet` with `_run_vm` preselected. Capture with `--interact`
  on a B1 row for §3/§10.

## Top 5 — ranked by Hollywood-gap closure

1. **§1 + §2 — CFG ignition wave with textured, flowing edges.** The CFG is the screen's most "object-like"
   surface and today it is the most static — solid hairlines, instant layout. Dependency-ordered ignition
   plus direction-readable edge flow is the exact visual language of the Ender GIF and the circuit-trace
   clip, costs almost nothing (dash offset + alpha on ≤66 edges), stops on its own, and degrades to a
   strictly more informative static texture. Highest motion payoff per line of code. (**S–M**)
2. **§11 — Ender floating clusters around the CFG (tier A first).** The largest *spatial* gap: seven
   identical band boxes is the most "web dashboard" thing about #re and the easiest to name against the
   Hansen tablet. Tier A (rail-variant CFG + anchored clusters reusing `ax-links`) closes most of it
   without touching the usable split skeleton; tier B is the full statement if tier A earns it. (**M**, tier B **L**)
3. **§8 + §7 — Scoped entry boot with analyzer arrival choreography.** Fixes the frozen-poster problem the
   capture exposes (boot sheet ≡ idle sheet ≡ settled). A ≤1.1 s skippable tab-entry assembly plus
   findings that visibly *land and stamp their evidence* reintroduces the two beats every reference clip
   shares — staged assembly and results arriving — while keeping the brief's "no whole-page boot" rule
   intact in spirit. (**M**)
4. **§9 — The VM dispatch trace.** No other app in AX has a domain object that can *perform* like this:
   `PROGRAM[]` stepping through opcode chips, `cmp` rows, and `case` lines in synchrony is unique,
   honest (labelled static), and turns the hardest-to-read function into the most legible. Pure Hollywood
   richness that is also genuinely useful. (**M**)
5. **§4 + §5 — Annotated Source and tokenised Listing.** The daily-driver richness floor: syntax tiers,
   per-line addresses and hit bars, typed operands, and a non-colliding annotation rail. Least flashy,
   but it is what makes #re feel *instrumented* rather than *rendered* at every glance, it costs zero
   per-frame budget, and §4 works identically with live off and reduced motion. (**M** combined)

*Runner-up:* §3 (selection always travels) — small, unglamorous, and probably the first thing to build in
practice because §1/§7/§10 all reuse its glide/timestamp plumbing.
