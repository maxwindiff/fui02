# Sim (#sim) — motion & richness brainstorm

Scouted live at 1440×900 (`tools/fui_capture.mjs http://localhost:5299/#sim`) and in code
(`ax/src/apps/sim.ts`, `ax/src/ax/issues.ts`, `hub.ts`, `links.ts`, `linked.css`, `core.ts`, `space.ts`, `motion.ts`).

## Where Sim is now (the gap in one paragraph)

The machine already moves — replay steps at ≤30 Hz, joints and timeline playheads track the frame — but
**everything interpretive is still**: the 6 findings are 18 px text rows; opening one teleports the playhead
(`mountSim`'s `hub` "focus" handler seeks a pass instantly); joint traces and timeline tracks are frozen
cached layers with a bare hairline playhead; the 3D scene's evidence marks (hard-ground disc, swing ring)
sit at constant alpha whether or not they are being talked about. Hollywood FUI does the opposite: a claim
*arrives* (text decodes, a reticle snaps, a leader traces), the relevant instrument *performs* the claim
(a dial sweeps to the offending angle, a waveform re-inks over the bad window), and only then does ambient
life resume. Nearly every idea below reuses machinery AX already has — hub lock-on in `links.ts`,
`unfold()` in `layout.ts`, dialects in `core.ts`, `setNum`/`tail` in `motion.ts`, cached canvas layers in
`AxCanvas` — and adds the missing *choreography* between finding, scene, timeline and joints.

Fixed decisions respected throughout: white stays the primary ink, no hero panel, no background grid, no
glow on text/lines beyond the current `glow` setting for plotted lines. All new motion is on 1 px lines,
pips, brackets and diagram strokes — never on the 8–11 px text itself. Durations below assume the `snap`
dialect (`cubic-bezier(0.16,1,0.3,1)`, `DIALECTS` in `core.ts`); `stepped` quantizes them, `glide` stretches
×1.7 via `--ax-mdur`.

---

## A. Richness — findings that show their evidence

### 1. Per-finding live diagram (`ax-finding-art`) inside the expanded issue row

**What the viewer sees.** Clicking a finding (`#sim` → S4 Issues → e.g. "Hard ground adds 2.1 s per pass")
expands the row; under the facts a ~150×54 px diagram slot wipes in and *draws itself*, timed to the claim:

| Finding | Diagram | Draw-in |
|---|---|---|
| `rock` (hard digging) | Top-down ellipse of the dig face: dashed rock disc (from `D().rock`), dig points per pass, red stall ticks at relief events, 8× hardness label | Disc dashes trace 0–300 ms; stall ticks pop in pass order, 60 ms apart, stepped |
| `spot` (truck spotted wide) | Polar wedge: turret dot centre, `psi_dig` ray, median-truck ray (grey dashed), actual `psi_truck` ray; amber arc fills median→actual | Rays draw 0–200 ms, arc sweeps 200–550 ms (`snap`), "+19°" counts in the arc |
| `wait` (late truck) | Exchange bar: `OUT ──┤ gap (59 s, hatched) ├── SPOTTED`, median-exchange tick; small truck box glyph at left | Gap hatch wipes left→right 0–500 ms; truck glyph slides into the spotted tick 350–600 ms |
| `payload` | Side-profile truck body (like `heap()` silhouette), 10 per-truck fill ticks under a rated line at 41 t | Ticks drop in column by column 0–400 ms stepped; the off-target one inverts for 120 ms then settles |
| `spill` | Bucket side profile heaped above the lip, spill dots arcing to a ground tick-row | Heaped mound draws 0–250 ms; 13 spill dots fall along the arc in 3 staggered groups of ~120 ms |
| `rate` (info) | Cycle-time tick strip (one tick per pass, all trucks) | Ticks cascade 0–300 ms, median tick brightens last |

Frame-by-frame (spot, the exemplar): `t=0` row expands (`unfold` already steps facts in); `t=80 ms` wedge
outline clips in left→right; `t=200 ms` two rays solid; `t=250–550 ms` amber arc sweeps from median ray to
truck ray while the scene's ring does the same (idea 8); `t=550 ms` arc holds at 45% alpha, "+19°" appears
in `setNum` tail mode. Then still.

**Trigger / stop.** Pin (click) draws it once and holds the final state. While pinned *and* replay is
playing, the diagram is playhead-live: the pass/event nearest `F().t` is bold, others dim (redraw at the
existing 10 Hz data clock, one tiny canvas). Unpin/Escape freezes art at final state in DOM (row collapses
anyway). Hover (unpinned) shows a *ghost* thumbnail only after 180 ms dwell, drawn instantly (no sweep) —
see idea 10.

**Reference.** `references/themes/dark/cockpit.jpg` — ship wireframes floating over instrument planes with
mini waveform cards and leader callouts attached to a list/grid of entities; and
`references/motion/enders-game-hud-text.gif` (0–2.9 s): "SEARCHING CLUSTERS…" types in, results settle,
leader lines extend to the exact numbers. The Ender clip is the exact grammar: claim text first, diagram
annotation second, both tiny and white/red on black.

**Build.** `hub.ts`: add `art?: string` to `Finding` (a key, e.g. the job id — `simJobs()` already has
`id`s). `issues.ts`: `AxIssues` gains a registered painter map (`artPainters: Map<string,(cv,f)=>void>`)
set by `mountSim`; when pinned, `paint()` appends a 150×54 `<canvas class="ax-issues__art">`. Painters live
in `sim.ts` beside `simJobs()` — they have all data (`E().passes`, `D().rock`, `dumps`). Canvas 2D,
DPR-aware via existing helpers. Cost: one painter runs on open (~200 line segments, <0.2 ms) plus, while
pinned+playing, one redraw per data tick of that single small canvas — negligible; no layout thrash if the
slot has fixed height so the row doesn't jump after draw-in. **Degradation:** reduced motion or live-off →
final-state art drawn immediately, no sweep, no playhead bolding. **Size: M** (six small painters, but each
is 20–40 lines of canvas primitives reusing pass/event data).

### 2. Collapsed-row micro-glyphs (the diagram at 18 px)

**What the viewer sees.** Even collapsed, each row gains a 26×14 px glyph between metric and where-text:
a mini wedge for `spot`, a disc+tick for `rock`, a gap bar for `wait`, a fill bar for `payload`, three fall
dots for `spill`. On hover the glyph *performs once*: wedge arc re-sweeps (300 ms), gap bar hatch marches
one step, spill dots fall and rest. This turns the issues list from a text table into a scannable icon
column — the single cheapest "richness" win.

**Trigger / stop.** Hover (CSS/canvas redraw on `pointerenter`, stops on `pointerleave` mid-sweep — CSS
animation on stroke-dashoffset is naturally interruptible). Keyboard pin via arrows draws the final glyph
state. **Reference.** `references/motion/IMG_4459.GIF` (1.75 s) — the "SYSTEM ONLINE" wedge card: a small
diagrammatic glyph carries the whole status, and its arc segment completes with a snap. Also the entity
chips in `references/themes/dark/cockpit.jpg` (name + % + H-value, glyph-led).

**Build.** Same painter map as idea 1, parameterised by size — or simpler: painters take `(g,w,h,progress)`
and the collapsed glyph calls them at progress animated by CSS-driven canvas redraw only during the 300 ms
hover window (ticker-gated). Alternatively pure inline SVG paths in `issues.ts` with `stroke-dasharray`
animation in `linked.css` — GPU-cheap, no JS per frame. Cost ~0. **Degradation:** static final glyph under
reduced motion. **Size: S** if SVG paths per kind live in `sim.ts` and are handed to `AxIssues` via the
`art` key; **M** if canvas painters must serve both sizes.

### 3. Metric scramble-decode on open and on arrival

**What the viewer sees.** When a finding is pinned, its headline metric (`+2.1 s`, `59 s`, `956 t/h`) and the
fact values decode over 240 ms: glyphs cycle through digits/letters in 40 ms steps, resolving right-to-left
(tabular mono, fixed width — no jitter), landing white→severity colour on the last step. A *new* finding
arriving from the analyzer gets the same decode once (replacing today's plain 700 ms background flash,
though the flash can stay under it).

**Trigger / stop.** Pin, keyboard arrow pin, and first paint of a fresh row. Runs once, 240 ms, never loops.
Re-pin while decoding restarts from current frame (cheap). **Reference.**
`references/motion/enders-game-hud-text.gif` — "SEARCHING CLUSTER…" → "EPICENTER LOCATED" character-by-character
resolution is literally this move; also the brief's own originally-planned "stepped text decode" that was cut
with the boot sequence — worth bringing back *locally*, on data, not on page load.

**Build.** `issues.ts` `paint()`: when a row becomes pinned/fresh, run `setNum`-style decode (extend
`motion.ts` with `scramble(node, finalStr, 240ms)` writing via `setText` on a 40 ms `every()` — but
user-triggered, so use the ticker directly and gate on `reducedMotion`/`store.s.live`). Cost: string writes
only. **Degradation:** instant final text (current behaviour). **Size: S.**

---

## B. The finding-open choreography (the biggest Hollywood gap)

### 4. Lock-on replay: camera flight + playhead flight + evidence bracket, sequenced

**What the viewer sees.** Pin "ADT-05 spotted 19° wide":

- `0–120 ms` — row pins (existing 10% sev fill + left bar), `unfold` steps facts; leader lines start tracing
  from the row (existing `links.ts` trace, 300 ms) toward scene/timeline/joints anchors.
- `120–720 ms` — S1 camera eases (`glide` 600 ms) so the evidence centres: yaw rotates to face `psi_truck`,
  dist dollies 4.5→3.6, pitch 0.50→0.42. The hard-ground/disc or truck anchor gets the existing 4-corner
  bracket, which *closes* (`links-lock`: scale 2.8→0.8→1.12→1) exactly as the camera settles.
- `250–900 ms` — playhead flies in S2/S3 from current time to `pass.t0 − 1 s` (ease-out `snap`, with the
  ghost echoes of idea 6), pauses 150 ms (a single 1-frame white tick — the bracket "click").
- `900 ms → pass end` — replay plays *that pass only* at 1× (not sim speed 4×): excavator digs, swings,
  dumps; timeline pass block brackets itself; joints playhead rides inside the evidence window. At pass end
  it holds the dump frame 400 ms, then releases: camera stays (user may have grabbed it — any pointerdown
  cancels the flight instantly), playback stays paused on the evidence frame. Unpin returns nothing —
  state is simply "you are looking at the evidence".

Replay of `rock` pass instead: camera centres the rock disc, plays the pass where stick pressure pins at
350 bar, relief ticks flash in S3 events lane as they occur.

**Trigger / stop.** Pin (click or arrow keys). Stops: Esc/unpin (flight cancels, playhead stays where it
is), pointer drag on scene (camera flight cancels, replay continues), scrub on S3 (replay cancels),
tab switch away (all flights cancel — tokens checked per frame). Re-pin a different finding mid-flight:
retarget from current camera/playhead values (no snap home first).

**Reference.** `references/motion/IMG_4458.GIF` (3.1 s) and `IMG_4459.GIF` — reticle dial rotates, segments
complete in sequence, "ONLINE" card resolves last: one object *locks*, in stages. `IMG_4462.GIF`/`IMG_4463.GIF`
(4.4–4.8 s, helmet HUD): cards slide/fade in *peripheral* positions around a centre that never becomes a
hero — exactly our "no focal panel" constraint satisfied by moving the *camera*, not by adding a hero.
Existing `links-lock` keyframes are already the bracket grammar; this idea just gives it a stage.

**Build.** `sim.ts` `mountSim`: replace the instant `hub` "focus" seek with a small flight scheduler —
one object `{camFrom,camTo,t0,dur, playFrom,playTo}` advanced in `SimScene.step()` (already on the shared
ticker, already invalidates). `SimScene` exposes `flyTo(yaw,pitch,dist)`; per-frame cost during flight is
the normal scene redraw (12k lidar pts binned — the dominant cost, unchanged) for ≤900 ms. Playhead flight
moves `sim.pos` fractionally (terrain monotonicity is safe *forward*; flights to an earlier pass must call
`seek()` which resets `terr.ci` — `terrainNow()` already handles backward seeks). Replay-one-pass: set
`sim.playing=true` with a stop-at frame checked in `step()`. No new ticker. **Degradation:** reduced motion
→ cut to final camera + seek, still paused at evidence frame (the *information* lands, the travel doesn't).
Live-data off → no flight, no auto-replay (seek paused); link lines + brackets still appear instantly.
**Size: M.**

### 5. Evidence-window ink in Joints and Timeline (trace-on, hatch-between)

**What the viewer sees.** With a finding pinned, S2/S3 stop being wallpaper:

- **Joints:** the pass window (evidence passes only, usually 1–7 of ~8) gets a top tick-rule; inside it,
  each joint's `q` trace *re-inks* left→right over 700 ms (clip reveal, `steps(24)` quantized for the
  stepped dialect, smooth for snap) in white at full alpha while the rest of the trace drops to 35%.
  The `cmd`–`q` gap inside the window fills with the existing diagonal hatch (payload row uses fills;
  joints get `hatch` per `store.s.hatch`) — tracking error becomes a visible *area*, not two lines.
  Limit-line crossings in-window flash alert once as the reveal passes them.
- **Timeline:** evidence pass blocks get the corner bracket sweep (idea 6's closing bracket, 300 ms);
  the bucket-fill row inside the window brightens; relief/spill event diamonds scale 1→1.4→1 as if stamped.

**Trigger / stop.** Pin (draw-in), unpin (fade back over 200 ms `snap`). Hover does a lighter version:
window rule appears at 40% alpha instantly, ink stays. **Reference.**
`references/layouts/95D44904-5993-4179-BF56-692E373141C3.jpeg` — the highlighted recon-weight strip with the
869 marker: one row of a dense grid is *selected by light* while neighbours stay readable. Plus
`references/motion/ScreenRecording_02-08-2025 13-09-36_1.mov` (orange dials clip): arcs/strokes in these
clips always *draw toward* their value rather than appearing — trace-on is that grammar applied to plots.

**Build.** `SimJoints.traces()` and `SimTime.tracks()` currently render into cached layers keyed by
`ep:hubRev`. Add a `reveal` parameter to the layer key (quantized to 1/24 steps during the 700 ms, then
final) — but cheaper: pre-render the window traces to an offscreen canvas once, then per frame only
`clip`+`drawImage` the exposed prefix and stroke the gap hatch. Path2D prefix stroke is also fine: 4 joints
× ~1,470 frames = ~6k points per redraw, sub-ms, and only for 700 ms. Hatch: reuse the halftone/hatch
pattern already applied via `halftone()` in `core.ts` fill paths. **Degradation:** reduced motion → window
highlight + hatch shown statically (this is arguably *more* informative than the animation; keep it).
Live-off → highlight static, no re-ink. **Size: M** (both canvases need an "evidence window" concept —
derive from `hub.inspect.evidence` pass ids, which `simJobs` already emits).

### 6. Playhead flight with ghost echoes + bracket close (scrub/seek feel)

**What the viewer sees.** Any playhead jump (pass click, timeline scrub release, truck-table select, idea 4's
flight) currently teleports the hairline. Instead: the hairline travels with ease-out over
`min(600 ms, distance-proportional)` leaving 3 ghost hairs at −60/−120/−180 ms at 30/18/8% alpha (like a
phosphor afterglow on a CRT trace — but only the 1 px playhead, never text). On arrival, the time label
ticks through intermediate times in 50 ms steps (tabular mono) and lands; in S3 the landed pass block's
bracket closes (four corners, 220 ms, existing `bracket()` geometry in `SimScene`). Scrubbing by drag keeps
1:1 tracking (no ghosts while pointer is down — ghosts only on release/settle).

**Trigger / stop.** Programmatic seeks and scrub-release. User grabs timeline → cancel flight, follow
pointer. **Reference.** `references/motion/IMG_4456.GIF` (4.4 s, Iron Man diagnostics in red): rotating
ring segments leave trails and *stamp* to final positions; the afterglow+stamp pair is the move.
`references/themes/vector-crt/3b2af72381c9d8a...gif`-family CRT phosphor behaviour (same references folder).

**Build.** `SimTime.draw`/`SimJoints.draw` already draw the playhead per frame above cached layers — add
`flight` state `{from,to,t0,dur}` in the `sim` module object, advanced either by these draws (they re-
invalidate during flight via a ticker hook in `mountSim`) or by `SimScene.step` which already ticks.
Ghosts: 3 extra `hair()` calls. Cost ~0. Terrain: flight forward through cuts is fine; backward flight
must `seek()` (resets terrain cursor) *before* starting so `terrainNow()` replays cuts forward — never
run the excavator backwards through the heightfield. **Degradation:** reduced motion → teleport (current).
Live-off → teleport; ghosts are cosmetic trail, skip. **Size: S.**

---

## C. 3D scene motion (richness without glow/grid)

### 7. Event punctuation in-scene: relief flash, spill dribble, dump stream

**What the viewer sees**, synced to replay frames (these already exist as data — `Ev`, `Dump`, phases):

- **Relief (`relief` event / `bar ≥ 350`):** the offending hydraulic cylinder (boom/stick/bucket — knowable
  from `ev.joint`) pulses alert for 300 ms stepped (on 100 ms, off 60 ms, on 100 ms) — bars/hydraulics are
  plotted lines, allowed the current glow budget; the turret label does *not* flash. A 6 px bracket at the
  joint pin closes once.
- **Spill (`spill` event, `phase=swing`):** 12–20 deterministic dots leave the bucket lip on a parabola to
  the ground beside the truck, staggered over 0.8 s of *sim* time, landing as small ground ticks that join
  the heap. No physics engine — positions are a function of `(pass, i)` only, so scrubbing is stable.
- **Dump (`dump` event):** a short stream (dots along tip→bed arc, count ∝ `dm.v`) during the dump phase;
  the truck heap mound's existing 1.2 s growth (`heap()` `vol` ramp) gains a tiny stepped settle:
  overshoot scale-z 1.05→1.0 in 3 steps over 300 ms. Payload readout ticks up per dump via existing tail.

**Trigger / stop.** Replay crossing the event (track last-event-index per truck; on seek, reset silently —
no punctuation for jumps you didn't play through). Pausing mid-event freezes dots (they're frame-pure).
**Reference.** `references/motion/IMG_4456.GIF` — the red diagnostics figure lights *the failing subsystem*
while the rest stays dim: selective part-highlight, not global alarm. `references/themes/dark/cockpit.jpg`
lower-right: mini waveform cards under a wireframe ship = subsystem state attached to the part that owns it.

**Build.** All in `SimScene.draw`: `hyd()` already tags layer `"hyd"` — thread a per-cylinder highlight
through `emit` (add optional `hot` alpha multiplier for edges of that cylinder only, drawn after the main
pass). Spill/dump dots: project tip and bed points already computed (`F().tip`, `world("truck",…)`) —
O(20) projections. Mound settle: multiply existing `h*1.15` by a stepped factor of `(fr.t−dm.t)`.
Cost: negligible vs 12k-dot lidar. **Degradation:** live-off → replay frozen anyway (dots hold at frame
state). Reduced motion → relief gets static alert colour + pin bracket (no pulse), spill/dump dots drawn
at final landed positions only. **Size: M** (relief S, spill S, dump stream S — three small effects, one
system).

### 8. Swing-ring evidence arc (in-scene "19° too wide", drawn on the ring that already exists)

**What the viewer sees.** The heading ring already marks dig/truck headings each pass. When the `spot`
finding is pinned (or the excavator is mid-swing with it pinned), an amber arc band fills along the ring
from the median-truck heading to the actual truck heading — sweeping 500 ms on pin, then riding the live
swing marker as a comet tail (last 15° of turret travel brightens, older fades — the ring already draws
4 past markers; extend to a fading arc). The truck body gets the existing `TIP`-style bracket labelled
`ADT-05 +19°`. All 1 px strokes on the ring band; numerals unchanged.

**Trigger / stop.** Pin (sweep once), then while pinned it follows `fr.q[0]`. Unpin → arc fades 200 ms.
**Reference.** `references/motion/ScreenRecording_02-08-2025 13-09-36_1.mov` — the lower dial's orange arc
band sweeps to a value and *holds*, with node pips landing on the sweep end; and IMG_4463's polar dials.
This is the Sim-native version of that dial: AX already built the ring, it just never *says* anything with it.

**Build.** `SimScene.ring()`: one extra `arc` path + fill between two headings (the band path already
constructed), gated on `hub.inspect?.id==="spot"` (or evidence contains `truck:<ep>`). Camera: none.
Cost: O(120) ring points already iterated — free. **Degradation:** reduced motion → arc shown statically
when pinned. **Size: S.**

### 9. Lidar cut-wavefront: terrain remembers being cut, in the direction of work

**What the viewer sees.** Today recent cuts (<30 s old) render as warn dots at constant alpha. Richer: when
a cut lands during replay, its cells flash white (frame 0), warn (next 10 Hz ticks stepped 100→60%),
then join the heat ramp by age — a visible *pulse travelling through the point cloud* from the dig point
outward (cells within 1 m flash 80 ms later than the cut cell). When the bucket swings to dump, a faint
scan wedge follows the bucket tip across the cloud (dots inside the wedge brighten ×1.3) — the lidar
"looking" at what it's about to drop on. Scrubbing backwards: the wavefront does *not* reverse (terrain
rebuilds from `startOf(ep)`, then cuts re-apply forward as the playhead returns — the flash replays only
if you play forward through it).

**Trigger / stop.** Live replay only; nothing loops at pause (last flash decays via stepped alpha to rest
within ~0.5 s then the scene is still — `age` is sim-time, so pause freezes the gradient, correct).
**Reference.** `references/elements/terrain/` (8 lidar/point-cloud frames) for the dotted-heightfield
grammar, and the .mov clip's travelling node glows on the lower polygon: pulses that propagate node-to-node
rather than global flashes.

**Build.** `lidar()` already bins dots by height×fade and has a `hot` bin keyed on `fr.t − age < 30`.
Change `hot` alpha to a stepped function of age (4 steps, like `data-age` tails) and add a radial delay:
store per-cell flash start = cut time + dist(from cut cell)/speed — costs one extra additive term in the
existing 12,000-iteration loop (no second pass, no new Path2D bins — reuse `hot` buckets by step).
Wedge brighten: compare cell angle to `fr.q[0]` inside the same loop, only when `phase` is dig/dump.
Cost: +~10% on the dominant loop; acceptable at 30 Hz, and the loop is skipped entirely when the canvas
is offscreen (`IntersectionObserver`). **Degradation:** reduced motion → current constant-alpha hot dots
(no travelling pulse; wedge off). Live-off → frozen cloud (current). Respect `sceneCuts` toggle.
**Size: S–M.**

### 10. Hover chain across all four panels (one gesture, three confirmations)

**What the viewer sees.** Hover a finding row: (1) 0–80 ms the row glyph performs (idea 2) and sev-tinted
background snaps; (2) 80–380 ms leader lines trace to scene ring/disc, timeline pass bracket, joints row
(existing `links.ts`, `hub.open` on hover already drives this — it just needs the *staggered* timing);
(3) 180 ms+ the issue micro-art ghost appears (idea 1) *and* the scene evidence bracket closes. Leave:
all retreat in reverse order over 200 ms. The chain makes hover feel like interrogating the data, which is
the core AX promise, currently only 1 of 3 steps exists.

**Trigger / stop.** `pointerenter/leave` on issue rows; keyboard focus shows final states instantly.
**Reference.** `references/motion/IMG_4462.GIF`/`IMG_4463.GIF`: HUD cards arrive in peripheral layers in
sequence around an unmoving centre — sequential peripheral confirmation is the Hollywood tell.

**Build.** `issues.ts` events already call `hub.open/close`; add per-step CSS delays in `linked.css`
(`--age` negative-delay trick already used by `links.ts` for rebuilt leaders — extend delays per target
kind). Ghost art: reuse idea 1 painters at final progress, shown via `:hover` opacity transition in CSS
only (no JS). Cost ~0. **Degradation:** reduced motion → all steps instant/final. **Size: S** (mostly CSS
delay choreography once ideas 1–2 exist).

---

## D. Timeline & joints — bringing back motion the brief ruled out, carefully

### 11. Pen-head + tail on the live traces (and a "now" wedge in Timeline rows)

**What the viewer sees.** Add a 2.5 px pen dot at the playhead on each live trace (joints `q` row, timeline
bucket/payload/bar rows) with a 3-step decay tail behind it (bright→40%→15% over the last ~1 s of sim
time) — the eye can *watch* pressure spike as the stick trace is drawn, instead of inferring from a static
hairline. In the bucket row, the area-fill brightens only behind the pen (already-filled = past). This is
the brief's ruled-out "ambient life", but it is *data* life: it exists only while replay plays, freezes on
pause, and draws nothing decorative. There is deliberately **no idle breathing** when paused (see idea 12
for what little idle motion is defensible).

**Trigger / stop.** `sim.playing && store.s.live`. Pause → pen + tail freeze in place (still drawn, honest).
Off when `heads` setting is off (the setting already exists for plot pen-heads in `plots.ts` — reuse it).
**Reference.** `references/themes/dark/cockpit.jpg` lower-right mini waveform cards (EM/IR/CS traces with
live pens); brief's `plots.ts` live-heads precedent in AX itself.

**Build.** `SimJoints.draw`/`SimTime.draw` per-frame playhead pass (already drawn above cached layers):
dot + short polyline tail from `frames[f−10..f]` (10 points × 8 rows). Cost trivial; cached layers
untouched. Tail must not redraw when paused-and-static (invalidate only on frame change — already the
pattern). **Degradation:** reduced motion → pen dot without tail (position is data, not decoration).
Live-off → no pen movement (replay frozen upstream). **Size: S.**

### 12. Tab-return assembly (a 700 ms micro-boot, only on entering #sim)

**What the viewer sees.** First entry to #sim (and re-entry after visiting another tab): panels assemble in
data order — S1 lidar dots fade in by distance bins (near→far, 0–350 ms, stepped), ring strokes draw
(150–450 ms); S2 traces wipe left→right via clip (250–550 ms); S3 tracks wipe (350–600 ms); S4 issue rows
stagger in 40 ms apart with glyph flash (400–700 ms); transport label counts time 0→current (300 ms).
Interaction (click/drag/keys) at any point snaps everything to final instantly. No title scramble, no grid,
no glow — this is the brief's original boot grammar shrunk to a *return* ritual, and it earns its place
because it teaches the eye the panel reading order on a screen this dense.

**Trigger / stop.** Tab switch to #sim (hashchange / app mount), once per entry; skipped entirely on
subsequent in-tab invalidations. **Reference.** `references/motion/enders-game-hud-text.gif` (text/data
populating in staged columns) and the .mov clip's dials assembling from scattered nodes into rings
(0–4 s there; ours compressed to 0.7 s and never repeating).

**Build.** CSS only where possible: `clip-path: inset(0 100% 0 0)→inset(0 0 0 0)` transitions on the canvas
hosts with per-panel delays, class added on mount and removed on `animationend`/timeout in `mountSim`;
lidar near→far fade needs a one-off alpha ramp in `lidar()` gated by a `bootT` from the same clock (the
bins already exist — multiply `ha` by a stepped function of bin index and `bootT`). Cost: compositor
clip-path (GPU) + normal redraws. **Degradation:** reduced motion → everything instant (the current
look); live-off → instant final (assembly is motion *from* data arriving, and there's none). **Size: M.**
Honest risk: the author deliberately removed boot (`0139112`). This proposal is scoped to *tab return*,
is skippable, and never blocks reading — but it is the idea most likely to be rejected on philosophy, hence
its rank below despite high visual payoff.

### 13. Truck-exchange ghost (the late truck, performed in 3D)

**What the viewer sees.** During the WAIT phase (ADT-07, 59 s), a translucent ghost truck outline parallaxes
in from the haul-road edge toward the spot, easing to a stop *short* of the ring's truck mark, then fading
as the real truck arrives and solidifies. In S3 the WAIT block's hatch marches (dash offset steps every
200 ms — mechanical, not smooth) while waiting, and stops dead at arrival. Pinned `wait` finding: camera
(idea 4) is already there; the ghost run is the evidence.

**Trigger / stop.** Replay `phase==="wait"` with a late truck (`E().late`); loops per exchange, stops at
`tram`/dig. If user scrubs into mid-wait, ghost appears at its frame-correct position (position is a pure
function of `fr.t − phaseStart`, like spill dots). **Reference.** `references/themes/dark/cockpit.jpg`
left + right edges: wireframe craft hovering over planes at screen edges, present but not focal — a
peripheral arrival, exactly this ghost.

**Build.** `SimScene.draw`: draw truck parts second time with `world()` offset interpolated along approach
vector (`fr.truck` already encodes approach position — the ghost is just the *destination* outline at
alpha ramp while `fr.truck` is still travelling; need destination from `E().spot/yaw`, both present).
Extra cost: one extra `emit` of truck parts (~30 faces) only during wait. S3 hatch march: `setLineDash`
offset stepped by data tick in the per-frame pass (not the cached layer). **Degradation:** reduced motion →
no ghost, hatch static. Live-off → frozen at frame state. **Size: S.**

---

## Cross-cutting notes

- **One motion gate everywhere.** All of the above should key off a single helper in `core.ts` territory:
  `motionOn = store.s.live && !reducedMotion.matches` (plus AX's existing `ax-still` class), with
  duration scaled by `DIALECTS[store.s.dialect]`. User-triggered *state* (finding opened, evidence
  bracket) always lands instantly even when motion is off — only the travel is removed. This matches
  `ambientLoop`/`every` gating already in the codebase and keeps the dev panel's Live toggle honest.
- **Cost centre is the scene redraw**, not these effects: `lidar()` iterates 12,000 cells and bins into
  Path2Ds, and frames-sort faces every redraw at ≤30 Hz while playing. Every scene idea above was chosen
  to piggyback on projections/bins already computed (tip, ring points, hyd endpoints, hot bin) — budget
  <5% added per frame. The flight/reveal ideas run ≤900 ms then stop; nothing new loops while paused.
- **`sim.playing` ≠ `store.s.live`:** live-off already freezes `SimScene.step()` upstream. New autoplay
  (idea 4's pass replay) must check both, or the dev panel Live toggle becomes a lie.
- **Terrain monotonicity:** `terrainNow()` only moves forward through `cuts` (backward seek resets).
  All playhead flights must respect this: forward flights can interpolate `sim.pos`; backward flights
  must `seek()` first, then optionally play forward. Never interpolate terrain backwards.

---

## Top 5 — ranked by Hollywood-gap closure

1. **#4 Lock-on replay** (camera flight → bracket close → playhead flight → one-pass replay). This is *the*
   Hollywood move — targeting, then performance — and AX currently teleports. With `links.ts` brackets
   already built, this is mostly sequencing. M.
2. **#1 + #2 Finding diagrams** (expanded art + collapsed glyphs). Turns the issues list from a table into
   an instrument readout; the Ender/cockpit reference grammar applies almost verbatim, and the data for
   every diagram already exists in `simJobs()`'s inputs. M (art) / S (glyphs).
3. **#5 Evidence-window ink in Joints/Timeline.** Makes the two trace panels *answer* a finding instead of
   sitting beside it; hatch-between-cmd-and-q is a genuinely new information channel, not decoration. M.
4. **#7 Event punctuation** (relief/spill/dump in-scene). The excavator currently moves but never *reacts*;
   subsystem-selective flashes and frame-pure spill arcs give the 3D scene cause-and-effect. M.
5. **#6 Playhead flight + ghosts** (cheapest, most felt). Every seek in the app becomes physical for ~30
   lines of code in the existing per-frame playhead pass. S — do this first as the proof of the dialect.

Honourable mention: **#9 cut-wavefront** — the highest richness-per-line in the scene (a stepped alpha in
an existing bin), ranked below only because its effect is subtle at 30 Hz lidar redraws.
