# FUI Visual Critique — AX (not VX) vs Hollywood SOTA

- **Critic:** Muse Ember (`meta/muse-ember`, OpenRouter)
- **Commit:** `6dfec72` — "Reorder palettes: graphite is P1 and the default, cyan P4, teal P5"
- **Date:** 2026-12-09
- **Method:** `tools/fui_capture.mjs` headless Chrome, 1440×900
  - `http://localhost:5299/#overview`, `#spatial`, `#model`, `#plot`, `app.html`
  - Artifacts: `.fui-capture/ax-{overview,spatial,model,plot,app}/{settled,boot-sheet,idle-sheet}.png` + `report.md` (0 console errors, no overflow, 167 SVG / 24 canvas on gallery pages)
- **References compared:** `references/layouts/95D44904-5993-4179-BF56-692E373141C3.jpeg` (Channel Response board), `references/themes/dark/evgeny-rodygin-scene01.jpg` (Rodygin reactor HUD), `references/themes/dark/cockpit.jpg`, `references/themes/dark/oleg-bercea-1.jpg` (Bercea holo-table), and the analysis in `library/themes/dark.md` / brief `library/briefs/ax-analyst.md`.

## Author's intentional choices (not counted as failures)

Two top-level gaps vs Hollywood SOTA are deliberate and were confirmed by the author after this critique:

1. **Palette P1 is graphite/white by design.** The bright white (`#e8eaee` text, `#f2f4f7` s1/accent on `#0b0c0f` void) is preferred over hackneyed neon cyan/lime. The navy/cyan/lime Hollywood look is available as P4. So the "palette drift" item below is a *trade-off to be aware of when comparing to refs*, not a bug — P1 is the default identity, P4 is the ref-closest preset.
2. **No single focal instrument by design.** Overview fills the frame with equally-weighted panels because AX is a functional, real UI toolkit, not a cinematic still. The brief's 55% focal plot (`A1 CHANNEL RESPONSE`) is present, but it does not dominate at 60–80% of frame like Rodygin/Bercea, and there is no large empty void like cockpit. Density is the product.
   - **Addendum (author, 2026-12-09):** negative space is still needed — not as a focal hero, but as *quiet luminance/structural space* so dense panels stay legible. See Fix 3–4: dimmer bare panels, gutters, and one quiet zone per screen (e.g. transparent `A1` background over haze/grid) rather than an empty cockpit-style void.

With those two choices accepted, the remaining gap is depth, texture, and a few functional/visual bugs — listed below.

## Verdict

- **Anti-Web Score: 6/10** vs Hollywood SOTA (7–8/10 as a functional analyst toolkit on its own terms)
- **Overall Status:** `NEEDS REVISION`
- **One-line diagnosis:** AX is a well-built dense analyst instrument whose type system, index grammar, and 3D views are already SOTA-adjacent; against Hollywood refs it reads as a wall of equally-weighted rectangles on flat graphite, with no visible Z-depth, no textured focal surfaces, and a broken Train workbench state.

## 1. Spatial Layout & Visual Hierarchy

**Strengths**

- Five type tiers are present and consistent: T1 hero (`1,284,783` Overview KPIs), T2 panel titles (`A1 CHANNEL RESPONSE`), T3 row values (table Lat/Δ%), T4 keys, T5 ticks (`072…152`). JetBrains Mono tabular numbers do not jitter.
- Index/micro-chrome is genuinely Hollywood: codes `S0/A1/A2/B2/D4/S`, footer `X:0000 Y:0000 · SYS::NOMINAL · CHK 0x3F2A`, two-tone titles, corner ticks, zone-coded tones (orange `A2`, green `G6`).
- Best moments break the rectangle and look most Hollywood: `SPATIAL G1` terrain point-cloud, `G2` wireframe globe, `MODEL M1` skewed transformer stack, `G3` schematic with elbowed leader-line callouts.

**Gaps (beyond the intentional no-focal choice)**

- **Left rail `S0 DATA SEQUENCE` is over-dense.** Dump numerals, strip, 3 rings, sector-map dots, 4 seg bars and hex dump stacked in ~360px is unreadable at thumbnail scale and fights the centre plot. Even without a focal instrument, this rail needs pruning or moving (e.g. hex dump/sector map to Field page).
- **Framing grammar is monotonous.** Every panel is a 4-sided inset-1px rectangle. Acceptable for tables/heatmaps per the brief, but applied to everything it reads as a SaaS grid at a glance. Hollywood uses trapezoids (cockpit glass), ellipses/perspective rings (Rodygin/Bercea), open rails, bracket corners only on active.
- **Train app (`app.html`) is broken at Step 84/3,000.** Loss Trajectory (T1) is ~97% empty black, Rank Timing (T2) / Update Ratio (T4) are squashed to a ~40px sliver at left, Alerts (T6) / Head Entropy (T5) are blank. This is a domain-scale bug, not a style choice, and makes the flagship workbench look dead in a screenshot.

## 2. Surfaces, Textures & Spatial Depth

- **Colour trade-off (intentional, see above).** Refs are navy `#05070b–#101c2c` + cyan + pale lime + one warm amber. Default P1 is neutral graphite/white. P4 (`#060a12/#0b1322`, accent `#4fd6ec`, s2 `#e3ec7a`) is the ref-closest preset. If P1 stays default, expect the "Grafana dark" reading vs refs; consider documenting P4 as the Hollywood preset in the dev panel / README.
- **Flat fills on large surfaces.** Where AX textures, it's excellent: `PLOT P1` diagonal hatch area (~12%), `P2` striped histogram, segmented `ax-seg` bars, dot matrices, heatmaps. But Overview `A1` plot background, `A2` timeline, Model `M3` attention heatmap (mostly dead grey cells), `M4` activation bars (flat white stripes) have no hatch/dot/segment layering or bright value caps. Hollywood always puts pixel-grid, hatch band, or segmented arc inside the focal surface (Rodygin centre ellipse, Bercea hex field).
- **No visible Z-depth.** Haze + masked grid exists on its own compositor layer (good engineering), but in settled frames the void is invisible — no haze glow, graticule, or bloom. Z0 void / Z1 dim field / Z2 glass / Z3 glowing type collapses to panels only. Rodygin's warm haze and Bercea's teal rim are what sell "floating hologram".
- **Glow discipline is correct but costly.** No text glow, glow only on lines/pips — right for 8–11px analyst type. Combined with graphite P1 it removes the last cinematic cue. Hollywood glow is on strokes/glyphs (which AX withholds).

## 3. Motion Choreography & Ambient Life

- **Boot (`ax-overview/boot-sheet.png`):** genuinely staged — t=81ms rails/bands, t=385ms centre plot black hole (band present, data absent), t=599ms lines draw, t≥881ms heatmap/table resolve. Rails → bands → plots L→R as briefed. Flaw: the 385ms black hole in the focal panel reads as a stall, not assembly — no skeleton/hatch/scan sweep fills it.
- **Idle (`idle-sheet.png`):** disciplined but near-dead in stills. Across 3.77s only numerals step (`1,284,783→1,284,184`), log scrolls, tiles flicker. That's the brief's "motion only from live data" (shared 10Hz data clock, <10% GPU) — hit correctly. Vs Hollywood (bloom swell, pulsing core, segmented arc wipe) there is no pulse/sweep/trailing-glow moment except the timeline playhead. Intentional trade; a single ambient moment would help stills without decorative loops.
- **Spatial 3D is the exception:** terrain scan plane, globe orbit, schematic callouts give real ambient life and prove AX can do Hollywood motion in 3D.

## 4. Top 5 Concrete Fixes (revised after intentional choices)

Ordered by visual impact. Items 1–2 from the original critique are dropped/re-scoped per the author's P1 and no-focal decisions.

1. **Fix Train's domain scaling (functional, visually fatal).** In `ax/src/apps/train.ts`, clamp loss/phase axes to observed data (or zoom-to-fit for step < 300) and give T2/T4 a minimum plot height. Empty 2,500-step axis makes the whole workbench look broken.
2. **Texture the dead surfaces.** Use `tools/fui_patterns.py` outputs: diagonal hatch under `A1` lines (like `PLOT P1`), dot-matrix fill in `A2` timeline bands, segmented/hatched bars in Model `M4` with bright caps on max, 10–15% hatch inside `M3` attention cells. Rule: no panel >200px wide without a pattern/gradient/segment layer.
3. **Make Z-depth visible without a focal instrument.** Raise `.ax-screen__haze` accent radial (currently ~8%) and unmask the background grid under the centre column only, so haze/graticule/vignette read as a field behind panels. Keeps full density, adds the Hollywood "floating" cue.
4. **Prune/fold the `S0` left rail.** Drop or move the hex dump + sector map (or collapse to a rule + 2 rings) so the rail's remaining telemetry is legible at 8–11px. Density should be *legible* density.
5. **Add one disciplined ambient moment + boot fill.** (a) 1.2s scan sweep / line-draw with trailing glow on `A1` at boot (fills the 385ms black hole), (b) slow 4s bloom pulse on the *active* panel's corner ticks + status pip only (not text), (c) segmented-arc wipe on KPI tiles when crossing threshold. Visible idle delta, no decorative CSS loops.

## Hard Failure Gates

- Anti-Web <8/10 vs Hollywood SOTA: **triggered** (6/10; 7–8/10 on AX's own functional terms)
- Flat solid fill on major chart/panel: **triggered** (`A1`, `A2`, `M3`, `M4`)
- Background lacks multi-plane Z-depth (visually): **triggered**
- Fewer than 5 type tiers: **pass**
- Boot pops all at once / idle dead: **partial** (boot staged but black hole; idle data-only by design)
- Console/runtime error or overflow: **pass** (0 errors, no overflow on all captures)

## Bottom Line

Keep P1 graphite/white and full-density layout if those are the product — they are coherent, legible choices for a real toolkit. The remaining work is not "make it cinematic" but "make the density legible and deep": fix Train scaling, texture the large surfaces, let haze/grid show through, prune `S0`, and give boot/idle one visible sweep/pulse. Those five would move AX from a good dark dashboard to a distinctive analyst FUI without giving up its functional identity.
