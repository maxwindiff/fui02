# AX vs Hollywood FUI — motion & richness gap analysis and toolkit proposals

*Method: every file in `references/motion/` was frame-sampled (8–12 frames per clip, ffmpeg);
the other reference folders (`themes/{dark,light,colorful,translucent,retro,vector-crt}`,
`layouts/`, `elements/terrain/`) were montaged and inspected; all nine AX screens
(`#train #perf #interp #re #sim #demo1–4`) were captured at 1440×900 with
`tools/fui_capture.mjs` (boot-sheet, settled, idle-sheet, plus one interaction-sheet hovering an
`ax-issues` row on Train); the motion-relevant code in `ax/src/ax/{core,motion,frame,layout}.ts`
and its callers was read. No files in the repo were changed.*

Fixed decisions respected throughout: white is the primary ink (proposals spend white/grey-blue,
never a new hue), no hero/focal instrument (choreography is distributed across panels), no
background grid and **no extra glow** — every mechanism below works at the current 0.35 line glow
and with 8–11px text, using opacity, clip, dash-offset and transform rather than shadow/blur.
Everything the brief currently rules out that I bring back earns its place by being *event-driven
and self-terminating*, not decorative looping.

---

## 1. What the references actually do (motion inventory)

| File | What happens, frame by frame |
|---|---|
| `references/motion/1*tTpPmSAkAbZf2JXNkKCf0A.gif` (3.0s, orange radial) | Faint wire rings → tick segments light **sequentially clockwise**, a thick segmented arc fills from its leading head, core blooms, a thin orbit line traces itself. Every element arrives by *lighting*, nothing pops. |
| `references/motion/enders-game-hud-text.gif` (2.9s) | Three text blocks assemble **left→right in sequence**: headline rules draw, the verdict word (`LOCATED`) inverts to red, sub-rows populate top-down, elbow leaders draw to a callout, a small table wipes in at bottom-right. At ~60% the middle block briefly re-writes itself (status text passes through intermediate words) before settling. Nothing on screen moves at once. |
| `references/motion/IMG_4456.GIF` (4.4s, Iron Man helmet, red) | Concentric rings counter-rotate; a wireframe figure rotates and shrinks; panels **fly past the camera with motion streaks**, different layers at different speeds (parallax); a card at bottom-right spins in and sharpens. Focus lands only at the end. |
| `references/motion/IMG_4457.GIF` (6.3s, suit diagnostics) | Near-still: corner counters increment (231→246), one wedge's orange ticks fill **one segment at a time**, a bottom arc sweeps very slowly. This is the "idle" register — visible life at <5% of pixels. |
| `references/motion/IMG_4458.GIF` (3.1s, blue helmet) | State change as **collapse + reassembly**: the whole ring assembly spins, blooms, shrinks away to a distant disc (≈1.2s), then new modules unfold outward from the core — top arc segments slide in, side panels rotate/slide to rest, bottom ticks light in a row. A cut is replaced by a journey. |
| `references/motion/IMG_4459.GIF` (1.75s, `ONLINE`) | Badge text appears last, after its tick wedge finishes filling; a final frame **flickers the badge off** (hologram instability as texture, 1 frame). |
| `references/motion/IMG_4460.GIF` (2.3s, Cantina city hologram) | Camera orbits a wireframe city; buildings **extrude upward sequentially**, red markers light along a roofline in a travelling chain, the top disc counter-rotates. Data arrival = geometry growing. |
| `references/motion/IMG_4462.GIF` (4.8s, Tony Stark face) | A small gauge at right **grows and rotates as attention moves**; text streaks fly horizontally past with blur; the left profile card slides in and sharpens. Layers move at three different rates. |
| `references/motion/IMG_4463.GIF` (4.4s, Stark face) | An **eye reticle**: segments appear around the eye, expand, rotate into lock (the exact ancestor of your `links-lock`); below, a hex cluster assembles node-by-node; text blocks streak in from the right and decelerate to rest. |
| `references/motion/ScreenRecording_02-08-2025 13-09-36_1.mov` (14.3s, orange portrait gauges) | Two stacked radial instruments: outer pentagon rotates slowly, vertex nodes pulse **in sequence**, a thick arc fills clockwise in steps behind a bright leading head, small satellite dials sweep, columns of ticks blink on/off asymmetrically. Continuous counter-rotation at multiple speeds is the whole texture. |
| `references/themes/colorful/IMG_5284.MOV` (16.4s, Evangelion) | Camera pans across a physical surface while projected overlays **scroll and slide over it**; a diagonal translucent panel wipes across revealing wireframe; dense text columns scroll upward continuously. Motion is largely *camera + scrolling fields*. |
| `references/themes/dark/IMG_4942.MOV` (4.7s, Ender's battle) | A point-swarm **flies toward the camera**; colour propagates as a front (green→orange) and the found cluster gets an outline drawn around it; corner HUD boxes populate after the fact. New data enters as a flight, not a redraw. |
| `references/themes/vector-crt/3b2af…gif`, `ece7a0…gif` (~1s each) | Almost frozen wireframe globes; the only life is **frantic corner counters** changing every frame and a slow ring rotation. Even "static" CRT references churn numerals at the periphery. |

Static folders add three richness facts the motion clips confirm: **(a)** strokes are rarely
solid — tick rings, segmented arcs, dashed orbits, hatched fills (`IMG_4459`, ScreenRecording,
`themes/vector-crt/*`); **(b)** type is set in *layers hovering at different depths* with leaders
(`themes/translucent/*`, `themes/dark/enders_holo-tablet…`); **(c)** terrain/space views are
point-clouds with a travelling scan line (`elements/terrain/*` — AX's `ax-terrain` already has
this DNA).

## 2. What AX has today (fair credit)

- **Shared clocks** (`core.ts`): rAF `Ticker` with fps cap, 10Hz `onData`, `every()`,
  `ambientLoop()`. `DIALECTS` (snap/stepped/glide) already parameterise duration+easing via
  `--ax-mdur/--ax-mease`.
- **Update tails** (`motion.ts`): changed-value flash that decays in steps on the data clock
  (`data-age`), per-digit spans in `setNum`, segment-fill sequencing in meters. This is genuinely
  good and cheap.
- **Linked-view lock-on** (`links.ts` + `linked.css`): leader traces (300ms), corner brackets
  scale/rotate in with overshoot, opacity falls with line count. Closest thing AX has to
  `IMG_4463`'s reticle.
- **Layout morph** (`layout.ts`): view-transition FLIP for fold/zoom/dev-drawer, `unfold()`
  clip-wipe used for dev sections and issue facts.
- **Tab bar glide** (`frame.ts` `AxTabs.place`), button hit-flash (`ax-hit`), log row bg-fade,
  3D auto-spin (`space.ts`, 0.1 rad/s) and `ax-field`'s 6s route phase are the only idle loops.
  Alert blink/pulse exists but **defaults to off** (`alert:"off"` in `DEFAULTS`).

## 3. What the references have that AX lacks *entirely*

Verified against boot/idle/interaction captures of all nine screens:

1. **Entrance/assembly choreography.** Boot-sheet on Train: frame at 83ms is blank void, at
   401ms the page is *complete*. Every canvas paints its final frame in one step; panels appear
   at once. References never do this — structure first, then data (§1, Ender's/4458).
   (`main.ts:open()` does `stage.replaceChildren()` then mounts; the `boot?()` hook in
   `core.ts:581` has **zero callers**.)
2. **State/tab transitions.** Tab switch = "LOADING" text → instant cut to a finished screen.
   No exit, no travel, no shared motion between screens. `IMG_4458`'s collapse-and-reassemble
   is the reference grammar; AX's `morph()` exists but is only wired to fold/zoom/dev-drawer,
   never to screen changes, and `ax.css` explicitly disables root view-transition animation.
3. **Animated data ingress in canvas.** `AxLine.push()` shifts arrays and redraws — the line
   *teleports* one sample. `set data`, heat cells, bar heights, scatter points, table sorts all
   snap. Only `ax-ring`/`ax-tile` CSS transitions interpolate. References: arcs fill behind a
   head, buildings grow, swarms fly in. This is the single largest gap — it fires on every tick.
4. **Selection propagation over time.** Captured Train interaction: hovering an issue row lights
   evidence in *every* view in the same frame (binary `isLit`), leader draws, done. No wave,
   no stagger by distance, no dimming of the unrelated, no pulse travelling the leader after it
   traces. The hub emits one microtask and all views jump together.
5. **Text appearance.** Titles, values and rows pop. `setNum` tails only *changes* to existing
   numbers; there is no decode/scramble on arrival, no count-up, no staggered row typing except
   `unfold()` in two places. Ender's clip is basically a masterclass in text arriving.
6. **Idle life with live-data off (and mostly with it on).** Static demo components, Perf and RE
   are photographs. No breathing pips (alert motion ships off), no scan sweep, no counter-churn
   at the periphery, no travelling heads on strokes. References idle at low amplitude
   continuously (4457, ScreenRecording, both vector-crt GIFs) — per-pixel cheap, per-frame
   noticeable.
7. **Depth, parallax, camera.** AX is one flat plane: panels sit in a CSS grid, 3D views snap
   yaw/zoom to the pointer with no inertia (`space.ts` sets yaw directly on drag). References
   consistently layer ≥3 depths moving at different rates, with focus/sharpen on arrival
   (4456, 4462, IMG_5284).
8. **Texture *in* strokes and fills while they change.** AX strokes are solid and uniform;
   hatch is static. Reference strokes are segmented/dashed and *light travels along them* —
   tick rings fill clockwise, routes dash-flow, arcs have a leading head. AX does this only for
   segmented bars, not for lines, rings, heat strips or routes (except `ax-field`'s phase).
9. **Chained micro-interactions.** Hover is an instant background swap (most `:hover` rules have
   no `transition` at all); chips/cards/tips toggle `display`/`opacity` with no entrance.
   References chain: target brightens → leader extends → readout decodes → pip flashes.
   AX has the pieces (links, chips, hit-flash) but they don't form a chain.
10. **Row population physics.** Log prepends snap (only a bg fade), table sort/filter reorders
    instantly, split-divider drags resize canvases with a hard redraw. No FLIP, no slide, no
    stagger — the two most-watched surfaces in a data tool.

---

## 4. Proposals — toolkit-level mechanisms (build once in `ax/src/ax/`, inherit everywhere)

Conventions for all: durations multiply by `DIALECTS[dialect]` (already in `core.ts`); every
mechanism checks `reducedMotion.matches` and `store.s.live` first and collapses to today's
behaviour; all animate `transform/opacity/clip-path/stroke-dashoffset` or bounded canvas redraws
that **end** — nothing here adds a permanent per-frame cost except #7's single sweep element.

### P1. Canvas data-morph engine — `tween` in `core.ts` (`AxCanvas`), consumed by `plots.ts`

- **Viewer sees:** on a live tick, the line doesn't teleport: the whole series slides left by one
  sample-width over ~180ms while the new head grows in (sub-sample scroll). On a data *replace*
  (new dataset, window change, sort of bars), values interpolate old→new over 350–550ms
  `cubic-bezier(0.16,1,0.3,1)`; bar heights rise, heat cells cross-fade, scatter points glide to
  new positions along straight paths. Axis ticks re-label at the end, not mid-flight.
- **Trigger/stop:** any `data` setter / `push()` / `setWindow()` when `live` is on. Self-
  terminating: the tween deregisters; a new tick retargets from the *current interpolated*
  position (no queue lag). Tab-hidden or `!visible` canvases snap (existing IntersectionObserver).
- **Reference:** `references/motion/1*tTpPmSAkAbZf2JXNkKCf0A.gif` (arc fills behind head),
  `IMG_4460.GIF` (buildings extrude), ScreenRecording (stepped arc fill).
- **Build:** `AxCanvas.tween(key, durMs, onFrame, ease?)` registers on the shared `ticker`,
  marks `dirty` each frame until done — the existing dirty-flag machinery already supports this,
  it just never gets a reason to redraw twice. JS mirrors of the three dialect easings live next
  to `DIALECTS`. Plots opt in at their setters (AxLine scroll-phase; AxBars/AxHeat interpolate
  arrays; AxScatter per-point lerp). **Cost:** ~10–30 redundant redraws per change, only for
  views actually changing; at 60fps cap that's real but bounded — and it *replaces* nothing, it
  only spends frames that are currently idle. Mitigate: cap concurrent tweens per screen.
- **Degrade:** reduced-motion or `live:false` → today's snap. Print palettes unaffected
  (interpolation happens on values, halftone on fill).
- **Size: L** (core M, per-plot adapters S each; AxLine scroll is the highest-value slice).

### P2. Staged assembly on mount — `assemble()` in `layout.ts`, driven from `frame.ts` (`AxScreen`/`AxPanel`)

- **Viewer sees (timeline, total ≈1.4s):** 0–250ms panel hairlines/bands draw (scaleX on the
  head rule, `steps(5)` in stepped dialect); 150–600ms bodies wipe open `clip-path:inset(0 100%
  0 0)→0` staggered 60ms per panel in reading order; 350–900ms titles decode (P5) and hero
  numbers count up; 600–1400ms canvas contents trace in via P1 with a `reveal` fraction
  (line draws left→right behind a clip). No panel ever fades the whole screen at once.
- **Trigger/stop:** first `connectedCallback` of an `ax-screen` and each app mount in
  `main.ts:open()`. A `data-seen` flag per screen prevents replay on re-attach/resize; tab
  *revisit* gets the shorter P3 treatment instead.
- **Reference:** `enders-game-hud-text.gif` (block-by-block assembly), `IMG_4458.GIF`
  (reassembly outward from core).
- **Build:** CSS keyframes on `.ax-panel` gated by `.ax-assembling` on the screen, `--i` custom
  property per panel (the `unfold()` pattern, generalised); canvas `reveal` is one extra
  parameter threaded through `draw()` via `AxCanvas.revealAt` timestamp. **Cost:** compositor
  only for DOM; canvas cost = P1's bounded redraws. Zero permanent cost.
- **Degrade:** reduced-motion → instant (today's behaviour); `live:false` → instant final frame
  (a frozen tool must not perform on load — and headless captures/screenshots stay honest).
- **Size: M.**

### P3. Screen/tab transition — extend `morph()` in `layout.ts` + root animations in `ax.css`

- **Viewer sees:** on tab click, outgoing panels fade and drop 4px over 120ms linear while the
  incoming screen's root snapshot scales `1.008→1` and assembles (P2 at 2× speed, ~500ms,
  panels staggered). The tab bar's existing glide (300ms) bridges the two — bar arrives as
  panels settle.
- **Trigger/stop:** `AxTabs.select()` / `main.ts:open()`. Ends with transition cleanup already
  in `morph()`.
- **Reference:** `IMG_4458.GIF` (collapse→reassemble), `IMG_4456.GIF` (fly-past, tamed to a
  4px drift — no blur, no speed lines).
- **Build:** `layout.ts` gains `screenSwap(scope, change)`; remove the `animation:none` on
  `::view-transition-old/new(root)` in `ax.css:696` *only* while a swap class is present;
  per-panel `animation-delay` by index added to the generated view-transition CSS (stagger is
  currently impossible in `morph()`). **Cost:** one snapshot pair per tab switch; browser-
  composited.
- **Degrade:** reduced-motion → today's `morph()` early-return cut. `live:false` → short
  crossfade only (no assembly).
- **Size: M** (S once P2 exists).

### P4. Selection ripple + cross-panel dimming — `hub.ts` timestamp, `motion.ts` phase, `links.ts` travelling pulse

- **Viewer sees:** hover/open a finding → (1) source row inverts (instant, as now); (2) a pulse
  dot travels each leader from source to target, targets locking **in sequence 40–70ms apart**
  ordered by distance from source (near locks first) — the bracket overshoot already exists, now
  it lands like a wave instead of a chord; (3) lit records in canvas views ramp emphasis over
  ~250ms instead of snapping; (4) every *other* panel dims to 0.72 opacity over 200ms, restoring
  on clear. On unhover the wave reverses in 150ms.
- **Trigger/stop:** `hub.setHover/open/select`. Stops when hover clears or a new selection
  supersedes (retarget from current phase). Keyboard selection (arrow keys in `ax-issues`)
  gets the same wave — it's hub-driven, not pointer-driven.
- **Reference:** `IMG_4463.GIF` (reticle segments rotate into lock in sequence),
  `themes/dark/IMG_4942.MOV` (colour front propagates, then outline draws).
- **Build:** `hub` stamps `change` with `performance.now()` and per-record *order index*;
  `AxCanvas.isLitSoft(id)` returns 0→1 ramp read from ticker time — views multiply alpha by it
  inside existing `line()/label()` calls (additive, per-view opt-in of one helper swap).
  Dimming is one class on `ax-screen` (`.is-linked .ax-panel {opacity:.72}` with transition;
  panels containing lit anchors exempt via `:has()` — already used in `Zoom.panels()` style).
  Travelling dot: second `stroke-dashoffset` pass on `.links__path` with `--age` delay per
  target (the `born` map in `links.ts` already tracks per-leader age — reuse it).
  **Cost:** canvas redraws for ~300ms after each selection change; CSS opacity otherwise.
- **Degrade:** reduced-motion → binary lit/unlit today, no dimming. `live:false` → wave still
  allowed (selection is a user action, not data) but compressed to 120ms; no dimming.
- **Size: M–L** (hub+links M; per-view `isLitSoft` adoption is the long tail).

### P5. Text decode & count-up — `decodeText()` / `countTo()` in `motion.ts`, used by `frame.ts` panels and `type.ts`

- **Viewer sees:** a panel title on mount/tab-change resolves left→right over 240–400ms in
  `steps(6)` — glyphs scramble through `█▓▒░`-adjacent ASCII then lock, width held by tabular
  mono metrics so neighbours never jitter. A hero number that jumps >5% counts `old→new` over
  400ms with the existing `fmt()/pad()` formatting; small ticks keep today's digit-tail.
- **Trigger/stop:** mount (with P2), finding open (headline metric), tab title change. Settles
  and deregisters; final string is written to `textContent` immediately with scrambled spans
  `aria-hidden`, so screen readers and find-in-page see the truth from frame one.
- **Reference:** `enders-game-hud-text.gif` (status re-writes itself mid-sequence; verdict word
  inverts last), `IMG_4459.GIF` (badge text lands after its wedge fills).
- **Build:** pure DOM, rAF-throttled to ~20Hz via existing ticker (steps don't need 60fps);
  `countTo` shares P1's tween registry. New glyphs drawn in **text ink at 45%** — no glow, no
  chromatic fringe; the locking glyph lands at 100% white. **Cost:** negligible.
- **Degrade:** reduced-motion or `updates:"off"` → plain `setText`. `live:false` → decode on
  mount only if P2 runs (it doesn't) ⇒ plain text.
- **Size: S–M.**

### P6. Travelling heads & dash-flow on strokes — `flow()` helper in `core.ts` (`AxCanvas.line`), `dense.ts` rings

- **Viewer sees:** every live line gets a short **white head segment** (~6px) sitting on its
  newest point (generalising `heads` beyond AxLine's static square pen-point) that flashes
  white→tone over 200ms per tick; routes (`ax-field`, timeline tracks) dash-flow toward their
  target continuously-but-slowly; ring arcs (`ax-ring`) fill **segment-by-segment clockwise**
  when the value rises, from a white leading tick. Static strokes stay solid — texture appears
  only while data moves.
- **Trigger/stop:** data tick (`onData`) for heads; `ambientLoop` at 15Hz only for views with a
  `flow` attribute (the `ax-field` precedent). Pauses with the view.
- **Reference:** ScreenRecording `.mov` (arc leading head, sequential vertex pulses),
  `1*tTpPmSAkAbZf2JXNkKCf0A.gif` (tick ring lighting clockwise), `IMG_4457.GIF` (wedge fills
  one tick at a time).
- **Build:** canvas: one extra short stroke per path with `setLineDash([headLen, hugeGap])` +
  offset from tick phase — no shadowBlur, head is `th.text` (white) at 1.4px, so it survives
  glow=0 and print palettes (print: head in text ink, identical geometry). Rings: SVG arc split
  into N segment paths in `dense.ts`, lit with the existing `ax-seg-in` sequencing keyframes.
  **Cost:** one stroke per line per redraw; flow views redraw at 15Hz (already the Field rate).
- **Degrade:** reduced-motion → static head dot (today's `heads` behaviour). `live:false` →
  heads/flow frozen off, exactly like `every()` today.
- **Size: S–M.**

### P7. Idle heartbeat layer — generalise `motion.ts` alert system into `watchIdle()`

- **Viewer sees (only when nothing else is happening):** status pips breathe on an asymmetric
  stepped duty cycle (on 1.1s / dip 120ms, sine optional); a single 1px scan hairline at ~8%
  white sweeps **the active screen's plot wells** left→right every 6s, edge to edge, never over
  text-dense panels; peripheral counters (FPS, clock, `ax-dump` hex) tick at native rates.
  Amplitudes are deliberately at the edge of notice — the 4457 register.
- **Trigger/stop:** `live:true` and no hover/selection in progress (heartbeat yields to P4);
  stops dead when `live:false` (`.ax-still` already exists) or reduced-motion.
- **Reference:** `IMG_4457.GIF`, `IMG_4459.GIF` (1-frame flicker as texture), both
  `themes/vector-crt/*.gif` (corner numeral churn), ScreenRecording (asymmetric node pulses).
- **Build:** pip breathing = CSS animation on `.is-idle` pips (transform/opacity, compositor),
  replacing today's rAF-toggled `.is-blink` for the non-alert case — keep `syncAlert` for
  alerts. Sweep = **one** absolutely-positioned div per `ax-screen` (transform-only keyframes,
  6s, `steps(60)`), clipped to plot wells via `overflow:hidden` on `.ax-panel__body` only when
  idle class present. **Cost:** ~zero GPU (compositor transform); the sweep must not force
  canvas redraws — it lives above canvas as DOM. Default: `idle:"subtle"` as a new Settings
  choice next to `alert`, so the dev panel can kill it.
- **Degrade:** reduced-motion / `live:false` / `idle:"off"` → fully still screen (today).
- **Size: S.**

### P8. FLIP row & layout population — `flipChildren()` in `layout.ts`, wired into `table.ts`, `log.ts`, split drag

- **Viewer sees:** log rows push existing rows *down* smoothly (18px, 180ms) as the new row
  wipes in with its left edge drawing downward; table sort animates rows gliding to their new
  order (FLIP transform, 220ms, stagger 12ms top-to-bottom); filter hides rows with a 120ms
  collapse instead of a vanishing act. Split-divider drags keep direct resize (correct) but on
  release canvases trace-in (P1 `reveal`) rather than popping.
- **Trigger/stop:** `push()`/sort/filter/drag-end. FLIP measures rects before/after the DOM
  change and inverts with a transform — the same snapshot idea as `morph()` without view
  transitions (works in Firefox, works mid-list).
- **Reference:** `enders-game-hud-text.gif` (table populates last, row-by-row),
  `IMG_4462.GIF` (panels slide and sharpen into place).
- **Build:** generic `flipChildren(container, change)` in `layout.ts` (~40 lines: snapshot
  `[data-flip]` rects, run change, delta→transform→rAF release with dialect ease). `log.ts`
  already creates `.is-new` rows — give them `data-flip` + the slide keyframes. Table sort is
  the one caller that must also handle the header indicator. **Cost:** one layout read per
  mutation (already paid by sort re-render); transform-only thereafter.
- **Degrade:** reduced-motion → instant reorder (today). `live:false` → FLIP still runs for
  *user* actions (sort click) at 120ms; log pushes don't occur when not live anyway.
- **Size: M.**

### P9. Hover chain completion — CSS transitions + `Chip`/`tip` entrances in `ax.css`, `plots.ts`, `tip.ts`

- **Viewer sees:** hover a bar/cell/row → target brightens over 80ms (background/outline
  transition), crosshair hairline grows from the axis junction over 120ms, chip slides 4px and
  fades in over 140ms with its rows staggering 20ms, numbers inside arrive with digit-tails
  (existing). Click: the existing `ax-hit` invert gains a 1px bracket pinch. Tooltip gets the
  same 120ms fade+rise instead of instant `opacity:1`.
- **Trigger/stop:** pointerenter/leave; transitions are interruptible by definition.
- **Reference:** `IMG_4463.GIF` (appear→expand→lock reticle chain), `IMG_4462.GIF` (card
  slides/sharpens).
- **Build:** mostly missing `transition:` declarations on `:hover` rules (buttons, rows, tabs,
  matrix cells, gutter) using `--ax-mease/--ax-mdur` — the dialect variables already exist for
  exactly this. `Chip.show()` in `plots.ts` switches from display-toggle to opacity/transform
  classes. **Cost:** compositor transitions; the known Chrome caveat (transitions composite per
  vsync) is acceptable at hover scale — it is *not* a loop.
- **Degrade:** reduced-motion media query already nukes transitions globally in `ax.css` — add
  the new selectors to that block. `live:false` unaffected (hover is interaction, not data).
- **Size: S.**

### P10. 3D camera inertia & depth planes — `space.ts` step loop, `frame.ts` screen parallax

- **Viewer sees:** drag a 3D view and release — yaw/pitch/zoom **coast** with friction
  (~400ms decay) instead of stopping dead; wheel zoom eases to target over 180ms. On the flat
  screens, pointer position parallaxes panel layers by ≤3px (head bands 1px, bodies 2px, bg
  haze 3px opposite) — subliminal, never over text rows. No motion blur anywhere (cost +
  readability); the ghosting refs get is replaced by P6 trails that already exist (`sceneTrail`).
- **Trigger/stop:** drag/wheel end; parallax only while pointer moves, settles to rest. Stops
  when pointer leaves the screen.
- **Reference:** `IMG_4460.GIF` (orbital camera with momentum), `IMG_4456.GIF` (multi-rate
  layers), `themes/translucent/*` (stacked planes).
- **Build:** `space.ts` `connected()` ticker already integrates `this.t`; add velocity state +
  exponential decay there, and lerp `zoom` toward `zoomTarget` (wheel handler sets target).
  Parallax: one pointermove listener on `AxScreen` writing `--ax-px/--ax-py` custom properties,
  consumed by `transform: translate(calc(var(--ax-px)*1px),…)` on three layer classes — custom
  properties don't trigger layout. **Cost:** 3D adds ≤30 invalidations after release (bounded);
  parallax is compositor transforms on ≤3 elements.
- **Degrade:** reduced-motion → direct control (today) + no parallax. `live:false` → inertia
  still fires on user drag (it's manipulation feedback), spin already gated by `live`.
- **Size: M.**

### P11 (small, piggyback). Panel `variant` variety in motion — `frame.ts`

The brief notes apps use `band` almost everywhere while `rail`/`bare` exist. P2's assembly is
where variants earn their keep: `rail` panels draw their accent segment growing from the code
outward; `bare` panels' corner ticks slide in from their corners. Same keyframes, different
transform-origin per variant — zero extra machinery, and it makes the three forms *feel*
different, which is currently true only in stills. **Size: S.** Reference:
`references/layouts/95D44904-…jpeg` (channel-response board's mixed framing).

---

## 5. Top 5, ranked by Hollywood-gap closure

1. **P1 — Canvas data-morph engine.** The references' most constant property is that *data
   arrives as motion*; AX's most constant property is that data arrives as a photograph swap.
   P1 fires on every tick of every live view in all five apps, closes the widest perceptual gap,
   and is the substrate P2/P6/P8 build on. If only one thing ships, ship AxLine scroll + AxBars
   interpolation.
2. **P2+P3 — Staged assembly boot and tab transition.** The first 1.4 seconds of any Hollywood
   shot are pure assembly choreography (Ender's, 4458); AX currently shows a blank void then a
   finished page, and cuts between apps. Together these make AX *feel* like the references the
   moment anyone opens or switches tabs — the demo-moment that sells the toolkit — while
   remaining fully self-terminating and capture-friendly.
3. **P4 — Selection ripple with dimming and travelling pulses.** AX's linked views are its most
   original feature and its closest brush with `IMG_4463`'s reticle; today the propagation is
   instantaneous and binary, which undersells it. Turning it into a timed wave (near locks
   first, far panels dim, pulse travels the leader) converts a correctness feature into the
   signature interaction — and it costs nothing at rest.
4. **P5 — Text decode and count-up.** Ender's HUD clip is the proof that text *arrival* is half
   the Hollywood feel, and AX's screens are mostly text. Decode-on-mount plus count-on-jump
   (with the existing digit-tail for small ticks) upgrades every panel title and hero number in
   the toolkit from pop-in to instrument behaviour, at S–M cost and zero readability risk.
5. **P7+P6 — Idle heartbeat and travelling stroke heads.** The references are never still, even
   "off" (4457, vector-crt counters); AX with live-data off is a poster, and with it on, stills
   between ticks. A single compositor sweep + breathing pips + white leading heads on moving
   strokes gives every screen a pulse at ≈zero GPU cost, respects the no-extra-glow rule (white
   ink, dashed geometry), and dies instantly under reduced-motion or `live:false`. P8 (FLIP
   rows) is a close sixth and should follow immediately after.

*Suggested dev-panel additions (one "Motion" group, matching the existing dialect/live/alert
controls): `assemble` (off/on), `data morph` (off/on), `ripple` (off/on), `idle` (off/subtle) —
all defaulting on, all collapsing to today's behaviour under reduced-motion, and all inert when
live-data is off except user-driven P8/P9/P10 feedback.*
