# AX vs. Hollywood FUI — Visual Critique

- **Critic:** Ember 1.1 (pi)
- **Method:** Fresh headless-Chrome captures via `tools/fui_capture.mjs` at 1440×900
  against the live Vite dev server — gallery Overview, Plot, Field, Spatial, Model,
  plus workbench Train, Interp, Sim. Settled, boot-sheet, and idle-sheet frames
  reviewed visually. Gallery captures: 0 console/runtime errors, no overflow.
- **Baseline:** git `6dfec72` (short SHA in filename). Captures were of the working
  tree as served at critique time.
- **Constraints honoured:** primary-white palette and the absence of a hero/focal
  instrument are intentional (usable framework, not a film prop). Everything below
  is scored *within* those constraints. Prior critiques were not read.

## Verdict

- **As a usable framework: strong. As a composed screen vs. the reference stills in
  `references/`: `NEEDS REVISION`.**
- **Anti-Web score: ~6.5/10 overall**, but it splits sharply: Spatial/Field ≈ 8.5,
  Model ≈ 7.5, Overview/Plot ≈ 6, Train-app-at-early-step ≈ 5. Remove the glow and
  AX is a *very* disciplined dense dashboard — which is partly the point. The gap
  to the refs is not hue or hero. It's **depth, materiality, and framing grammar**.

## Where AX already matches or beats the refs

- **Typography system is real.** Five tiers (8px T5 → 32px T1, `ax/src/ax/ax.css`),
  tabular JetBrains Mono so live counters don't jitter, code-chips (`S0/A1/G1…`) as
  an index grammar. The refs fake this; AX actually typesets it.
- **Boot choreography works.** Boot sheet: black at 81ms → left column ~348ms →
  top row ~559ms → complete ~880ms. Staged clip-path wipe per panel (`ax-wipe`),
  scramble titles, finite, respects `prefers-reduced-motion`. Better than most
  film props.
- **Spatial/Field/Model get close to Hollywood.** Terrain point-cloud with heat
  peak + leader label, dotted globe with orbit arcs, transformer slabs in
  perspective (`M1`), Field's dotted world map with route arcs and callouts
  (`F1`), schematic with long leader lines (`G3`). These have focal *data objects*
  even without a hero panel.
- **Color discipline in the toolkit proper.** `--ax-s1 #f2f4f7` white, `s2`
  grey-blue, `s3` cyan, `s4` orange, semantic ok/warn/alert used sparingly
  (`ax/src/ax/ax.css`). No rainbow chrome. Correct call for a framework.

## The gaps, in impact order

### 1. No Z-depth — everything is coplanar (biggest gap)

Refs sell depth physically: cockpit planes receding in perspective with dark
bezels between, Ender's tablet floating over a glossy table with reflection,
Total Recall's interface wrapping a curved cylinder, Star Trek's wall behind
silhouetted consoles in foreground. Even the white refs (Alien '79 keys,
brain-scan sheets) get depth from *physical* layering — worn keycaps,
overlapping paper, grain.

AX: `ax-screen__bg` is only a haze div (`ax/src/ax/frame.ts`, two radial
gradients in `ax.css`) — nearly invisible in captures, and the 12-col grid fills
100% of the viewport edge-to-edge, so there's no "background" left to see. Every
panel is the same 2-stop glass gradient, same 1px inset rule, same corner ticks,
separated by a 10px gap. At thumbnail scale Overview reads as a spreadsheet, not
a cockpit. Inside Spatial it's inverted: the terrain canvas is ~60% empty black
void with only a faint compass arc — dead space, not atmosphere.

### 2. White is ungraded — luminance hierarchy inverts in charts

Keeping white-primary is fine; the refs' white systems (cream keys, white-field
scans, OFA's charcoal+orange print) all grade their whites. AX has the tokens
(`--ax-t70/t45/t22/t08`) but large-area data fills use 100% tone: Latency bars
(`P2`), Activation Norm (`M4`), seg cells, heat `data-s="2"` cells are flat
full-white. So the *loudest* luminance areas are background data, competing with
the actual numbers. Meanwhile white series vs. `s2` grey series in Plot `P1` are
nearly indistinguishable at 1px, while cyan/orange pop disproportionately.
Hollywood equivalents have a hot core → midtone → shadow ramp plus bloom; AX
white is one flat step.

### 3. Framing grammar never breaks

Every panel is a 4-sided rectangle, header band on top, aligned to the grid.
Refs constantly break the rectangle: elements bleed off-frame, rotate vertical,
overlap planes, leader lines cross panel boundaries, labels float unboxed in the
void (Ender's "MASS 02.3", cockpit reticles with no container at all). AX *has*
the seeds — `G3` schematic callouts, terrain peak label, scatter cluster labels
in `P3`, `ax-panel[active]`'s 2px left bar — but they're trapped inside panels
and the active treatment is too weak to notice in any capture. No hero needed;
what's missing is an *opt-in* grammar for breakout.

### 4. Surfaces too clean/flat

Texture exists but is opt-in and rare: hatch under first series only with the
`hatch` attribute (`ax/src/ax/plots.ts`), striated bars, dot matrices. Most
chart panels are stroke-on-transparent; heat cells are flat greys. Refs have
grain, scanlines, phosphor fringe (vector-CRT), scratches/dirt on physical keys,
paper tooth. AX's cleanliness is defensible for legibility — but there's no
procedural middle ground (a faint dot/iso grid or noise in panel bodies) between
"flat black" and "busy."

### 5. Motion: boot good, idle invisible at screen scale

Idle sheet over ~3.8s: KPI numbers tick (1,285,258 → 1,285,347), logs rotate —
but lines/strips/meters look static at thumbnail scale. Refs (incl. the GIFs in
`references/themes/`) imply continuous sweeps, travelling pulses, rotating
wireframes. AX idle life is *data refresh*, not *instrument life*. Fine for a
tool, but there's no ambient sweep/playhead glow tying panels together.
Exception: Train app replay progression is genuinely alive.

### 6. Two composition failures in the apps

- **Train at step 81/3000:** the main plot is ~90% empty grid. Honest, but
  visually broken — a cropped domain or hatched forecast region would fill it
  without faking data.
- **Interp leaks foreign palettes:** logit-lens blue cells, green rank line,
  brown ablation heat (`I2/I6/I7`) — large saturated areas outside the
  white/s2/s3/s4 system. The toolkit is disciplined; the app data-viz isn't.
- **Sim didn't render at all** in capture: stuck on `LOADING`, 1 console error
  (`TypeError … reading 'map'`, in `sim.ts`). Not a styling issue, but a
  framework-trust issue — worth fixing before judging that screen.

### 7. Typography: complete but monotonous at screen scale

All labels sit at 8.5–11px uppercase; scale contrast comes almost entirely from
code-chip color. Refs mix oversized display numerals (OFA "X7-OFA", "PASS /
1.50" in the Channel Response still) with microtype, plus rotated/hand
annotation. AX's T1 tier exists but Overview KPIs render at `size="m"`, so
nothing anchors the eye. Again: an opt-in `xl` stat + vertical meta would close
this without touching defaults.

## What *not* to copy from Hollywood

Perspective tilt, DOF blur, illegible micro-labels, glow everywhere, fake
bezels. Those are 2-second cinema tricks; they'd destroy the 8-hour usability
that is AX's actual edge — real linked data, sortable tables, 8px text that's
still crisp. The refs are also mostly dark-cyan; AX's white-on-black discipline
is *more* distinctive than cloning them.

## Top 5 framework-compatible fixes (no hero, no re-theme)

1. **Give `.ax-screen__bg` a real job:** faint dot/coordinate grid + vignette in
   the layer *behind* panels, and 2–3 elevation steps for panels (glass alpha +
   top-edge highlight + soft outset shadow) via a `--ax-lift` token. Depth
   without perspective.
2. **Grade large-area white:** separate `--ax-fill` steps (e.g. 55–70% tone, or
   hatch/striation default) for bars/heat/seg fills; reserve 100% white for
   text, active states, one code chip per panel. Fixes `P2/M4` loudness and
   `P1` series confusion simultaneously.
3. **Opt-in breakout variants:** `ax-panel[bleed]` clipped corner, vertical rail
   label, outset leader-callout anchored to a point (generalize what `G3` /
   terrain already hand-roll), stronger `active`. Consumers compose focal
   points; the toolkit doesn't impose one.
4. **Texture the voids:** default faint graticule/range-rings in scene canvases,
   dot-grid behind scatter/field, hatch-or-forecast fill for empty plot domain.
   Kills Spatial's dead black and Train's empty grid.
5. **One ambient motion primitive:** a low-alpha travelling sweep/playhead glow
   usable by strip/timeline/screen, so idle frames read as alive at thumbnail
   scale — keeping everything else finite and `prefers-reduced-motion`-safe.

## Bottom line

AX is already a better *tool* than anything in the references and a worse
*image*. With white retained and no hero forced, the remaining distance to
"SOTA Hollywood" is almost entirely depth + luminance grading + one
broken-frame grammar — all addable as optional toolkit features rather than
screen compositions.
