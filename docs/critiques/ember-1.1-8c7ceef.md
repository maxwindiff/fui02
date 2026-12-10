# AX vs. SOTA Hollywood FUI — Gap Critique

- **Critiquer:** Ember 1.1
- **Commit:** `8c7ceef` (HEAD at capture time; `AX brief: current state and the decisions since the original brief`)
- **Date:** captured 2026-12-09
- **Method:** Fresh headless Chrome captures via `tools/fui_capture.mjs` (1440×900) of `train, perf, interp, sim, demo1–4` plus a hover/click interaction sheet on Demo 2. All captures: 0 console/runtime errors, no scroll overflow. Capture artifacts were in `/tmp/axgap/` (ephemeral; re-run `node tools/fui_capture.mjs http://localhost:5299/#<tab> --out /tmp/axgap/<tab>` to reproduce).
- **Constraints applied (per author, not scored against):** white is the primary ink; no hero/focal instrument. This is a usable UI framework, not a Hollywood set piece.
- **Compared against:** Star Citizen Starmap/Mobiglas, mkVII POV HUD, Ender's Game tablet (Hansen), the channel-response board, light "brain" ref, vector-CRT, Alien poster, terrain and OFA graphics under `references/`.

## Verdict

- **As a Hollywood clone: Anti-Web 5.5/10 — NEEDS REVISION.** Squint at any AX screen and you see a dark SaaS dashboard: uniform rectangular cards, identical header bands, orthogonal grid, grey-on-black.
- **As a usable framework (under the constraints above: white primary, no hero): 8/10 — close to ceiling.** Most of the remaining gap is *not* the constraints. It's unused depth/framing/color-field machinery that costs zero readability.

The refs cheat in ways the author rightly refuses: perspective tilt, physical cockpits, depth-of-field, film grain, 40px display type, hero instruments, boot spectacle, and microtype nobody could read for 8 hours. Several are posters/illustrations (Alien, OFA, vector-CRT), not interfaces. That part of the gap is a category error, not a deficiency. The real gap is narrower and fixable.

## Where AX is actually at/above SOTA

- **Typography system.** Five tiers, tabular JetBrains Mono, dimmer units set a tier down, index chips (T1–T6, I1–I8), dotted KV leaders — the channel-response ref's grammar, executed more consistently than most refs. The Train KPI strip (bare panel, 28px tabular values, sparklines, cyan/orange reserved for VAL LOSS/GRAD NORM) is the best screen in the set.
- **Perf trace timeline and Demo 2 (channel response)** are genuinely dense, multi-series, color-coded instruments — comparable in information design to the refs, better in legibility.
- **Demo 3 spatial views** (point-cloud terrain, dotted globe, exploded assembly with leader-line callouts) and Sim's orange swing ellipse show AX *can* do volumetric scenes; the machinery works.
- **Discipline:** no text glow, hairlines snapped to device pixels, no flat white fills in seg bars. At 8–11px over hours, AX beats every ref on readability.

## The gap, dimension by dimension

**1. Spatial depth — biggest gap.** Refs are *scenes*: instruments float in perspective over a blurred cockpit/world, with elliptical orbit rings, overlapping translucent planes, bright edge highlights, DOF falloff (Starmap, Mobiglas, mkVII, Ender tablet). AX is one flat plane: void `#0b0c0f`, panel `#13151a`, and a haze whose radial pools are effectively invisible in every capture. Even the 3D views are flattened — Demo 3/4 and Sim put a 3D scene inside the same rectangle as a table. There is no foreground/background separation to steal the eye. `ax-links` leader lines are the one true cross-panel spatial device, and they're invisible until a selection exists.

**2. Framing grammar.** Refs break the rectangle: chamfered/clipped corners, arrow tabs, circular dials drawn *around* content, labels outside the box on leader lines, broken contours. AX has three panel forms (band/rail/bare) but the apps use `band` almost everywhere (grep at capture: 2 `rail`, 1 `bare` in all app/demo markup) — every panel is the same dark head + code chip + title + caret. That repetition, not the dark palette, is what reads "web dashboard" in a thumbnail. Demo 1 proves rail/bare look good; the apps never use them.

**3. Color — white is fine, grey-on-grey is not.** Refs use saturated color as *fields*: the channel ref's green strip, Alien's red WARNING slab, Perf-green spans. AX reserves color for 1px strokes and pips, so ~85% of pixels are black/grey/white. Within the white-primary rule the problem is value separation: s1 white vs s2 `#8f9bb0` vs 45% text collapse at 10px — Demo 2's third (grey) series nearly vanishes into its hatch, Demo 4's transformer plates are undifferentiated grey slabs, Interp's grey attention speckle is low-contrast noise. And the one large color field in Train — the orange grad area — renders as muddy brown alpha over black.

**4. Texture discipline.** The diagonal hatch is AX's signature fill, but it's misapplied at scale: in Train's Loss Trajectory the hatched *forecast emptiness* (⅔ of the hero plot well) is louder than the white data line it surrounds; in Demo 2 every series gets the same hatch, muddling separation. Meanwhile Interp's heat matrices (Direct Attribution, Ablation Sweep) and Demo 2's Site Load are flat solid cells — exactly what the original brief forbids — and the panel "glass" gradient is indistinguishable from solid fill in captures.

**5. Density contrast (the no-hero problem's real cost).** No focal panel is defensible, but equal weight ≠ equal *emptiness*. Train's Rank Timing and Update Ratio are tiny marks marooned in huge panels; Alerts is one row in a tall box. Demo 1's bottom ~40% is empty void — the component gallery doesn't fill the viewport, which undermines the framework pitch. Refs never waste a plane this way; even their sparse areas (mkVII's black centre) are *negative space in a scene*, not empty cards.

**6. In-plot typography.** Panel-level type is strong; in-plot labels are the weak point — precisely where refs cheat with leader lines in 3D space. AX collides or clips: Demo 3 globe ("RELAY04-01" overprints), Sim's STICK/BUCKET callouts, Perf's clipped `gloo:barr…` span text at ~6px. Hollywood gets away with illegible microtext because the audience reads mood; AX can't — but it also doesn't need labels *inside* dense marks.

**7. Motion.** Boot sheet: no staged assembly (by design — panels appear, data streams in). That's honest, but it means first paint has zero choreography. Idle sheet (Train): counters tick, playhead advances — alive as data, near-identical as pictures. Sim/Perf playback has real life; Demo 3's globe/terrain are frozen. Worst: the Demo 2 interaction sheet — hover and click frames are visually identical; whatever row feedback exists is below perception threshold, and the linked-view lock-on (AX's most distinctive motion) never appears in a settled frame.

## Top 5 fixes, in impact order (all constraint-compatible)

1. **Spend the framing grammar already built.** Default secondary panels to `rail`, KPI/readout strips to `bare`, reserve `band` for primary containers; add chamfered active corners and outside-edge tick extensions. This alone moves the thumbnail from "dashboard" to "instrument" without touching layout or hierarchy.
2. **Activate depth that doesn't touch text.** Raise default lift so plot wells recess visibly and active panels get the specular top edge; put a faint dot-grid *inside plot wells only* (refs use this everywhere; behind text it hurts, inside wells it reads as instrument surface). Give spatial canvases a shared elliptical ground-ring/vignette backdrop (Sim's orange ellipse, generalized via `ax-field`).
3. **Color fields, still white-first.** Large-area tone washes only for *state*: selected panel head, active series area fill, a full-width status strip. Fix s1/s2 separation with a bigger value step or dash/weight encoding for the grey series; replace Train's brown grad fill with hatch/screen (texture instead of alpha mud).
4. **Hatch discipline.** Hatch = empty/forecast/unfilled only, never under live multi-series data. Convert Interp matrices and Demo 4 plates to luminance + border/segment encoding (the histogram in Demo 2 already does this well — copy it).
5. **Make linked-view motion the settled-state signature.** Ship Demo 2/Interp with a record pre-selected so `ax-links` traces are visible in screenshots; strengthen row hover to an unmistakable left-edge + linked highlight. Add collision-avoided, leader-line callouts for spatial views (min ~8.5px, outside the marks), and slow idle rotation/scan sweeps *only* inside spatial components — data-driven life elsewhere stays as-is.

**Bottom line:** the distance to Hollywood is mostly things that should never be imported (perspective, DOF, hero, boot theatre). The distance to *instrument-grade* is five mechanical upgrades — framing variety, plot-well depth, state color fields, hatch discipline, visible link motion — none of which costs a pixel of readability or violates the white/no-hero decisions.
