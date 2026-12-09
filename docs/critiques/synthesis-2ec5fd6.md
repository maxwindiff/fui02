# Synthesis: Three Critiques of AX @ 6dfec72

Sources: `ember-1.0-6dfec72.md`, `ember-1.1-6dfec72.md`, `../critique/neon-6dfec72.md`
All three audited the same commit, independently, at 1440×900 with boot/idle sheets.

**Author constraints applied (2026-12-09, superseding parts of the critiques):**
- White-primary palette, no hero/focal panel — intentional, not flaws.
- **No background grid lines, no increased glow — tried, hurts readability.**
  This vetoes Ember-1.0 Fix 3 (unmask bg grid / raise haze), Ember-1.1 Fix 1's
  background dot-grid, and Neon's "selective bloom" upgrade. Depth ideas below
  use tone and framing only.

**Staleness note:** all three baseline `6dfec72`. Sim was reworked afterwards
(`ac57580`, `2ec5fd6` — joint-angle labels only), so Sim-specific defects and
Ember-1.1's "Sim stuck LOADING" are likely stale. Re-capture Sim before acting
on any Sim item.

## Consensus (all three, independently)

| # | Finding | Scores |
|---|---------|--------|
| 1 | **Monotonous framing is the biggest "web dashboard" tell.** Every panel: 4-sided 1px box + 4 identical corner ticks + flat header band + solid white code badge. `variant="rail"`/`"bare"` exist but are unused in composed screens. Adjacent ticks create tick-cross noise in the 10px gutters (Neon). | 1.0 §1, 1.1 §3, Neon §1 |
| 2 | **White luminance is spent on chrome, not data.** Solid `#f2f4f7` on every panel badge, every `ax-seg`/matrix fill, every active toggle/button. Squint test: brightest things are ID tags and toggles, not metrics/anomalies. Reserve 100% white for data (active readout, peak cells, playhead needle); chrome lives at 20–60%. | 1.0 §2 (as trade-off), 1.1 §2, Neon §2 |
| 3 | **Flat surfaces, no visible Z-depth.** One glass gradient on one void everywhere. Wells (plots/3D) don't recess; headers don't lift. (Mechanism disputed — see below.) | All three |
| 4 | **Dead/empty chart surfaces + Train domain bug.** Train at step ~84/3000 is ~90% empty black (all three; 1.0/1.1 call it visually fatal). `A1`, `M3`, `M4`, terrain void are flat/empty. Hatch exists but is opt-in (`hatch` attr) and rare. | All three |
| 5 | **Boot staged but flawed; idle split opinion.** Boot: whole-panel wipe (Neon) with a ~385ms black hole in the focal panel. Idle: data-only ticks/logs — near-dead in stills (1.0, 1.1) vs. already strong with live data (Neon). | All three |
| 6 | **Type system strong, header rhythm weak.** Five tiers exist and tabular mono works, but two-tone `title`+`sub` renders at equal weight/brightness (`.ax-panel__title b` is 600 = parent 600 — Neon, one-line fix). No oversized anchor numeral in use. | 1.0 §1, 1.1 §7, Neon §5 |
| 7 | **3D/Spatial/Model are the standout** (terrain, globe, transformer stack, schematic leaders) — closest to Hollywood; remaining gap is edge instrumentation and callout collisions. | All three |
| 8 | **Specific collisions/clips** (Neon §Defects, unchallenged): KPI footer truncation (`THR 1.00 · 14 F…`), Dev-panel KPI collision, `T4` badge overlapping `LN_F` label, `P4` axis unit vs max tick, `I2` tokens hard-clipping mid-word + rank line crossing its numeral, `B4` comments colliding with line numbers, `M5` `SHARE` column clipped, `M2` sentence-case mixing. | Neon |

Overall: 6/10 (Ember-1.0), 6.5/10 (Ember-1.1), Neon unnumbered but same
diagnosis; 7–8.5/10 as a functional toolkit on its own terms.

## Disagreements, resolved by the readability veto

- **How to get depth?** 1.0: raise haze + unmask bg grid under centre column.
  1.1: dot/coordinate grid behind panels + lift tokens. Neon: darker void +
  recessed wells with calibration grids + selective bloom.
  → **Vetoed:** background grids, haze-raising, added bloom.
  → **Kept from all three:** tonal planes (darker void → panel glass → darker
  well interior → lighter header wash), 1px top specular on lifted panels,
  dimmer *bare* secondary panels. Depth by luminance steps, zero extra lines
  behind text, zero extra glow.
- **Idle life?** 1.0 wants a bloom pulse on active ticks; 1.1 wants an ambient
  sweep; Neon wants only 250–400ms decay tails on updates.
  → **Kept (Neon's version):** data-tied decay tails only. No decorative loops,
  no pulse. Violates nothing, visible in stills as "recently changed" cells.
- **Negative space?** 1.0 addendum: one quiet zone (transparent `A1`, dimmer
  bare panels, wider gutters). 1.1: texture the voids instead.
  → **Combined:** quiet via *luminance* (A1 well = void tone, recessed; rail
  panels bare/dim) + texture *inside data areas only*. Not an empty void, not
  a gridded one.

## Synthesised idea roadmap

Ordered by (impact ÷ effort), all within constraints. No hero, no bg grid, no
new glow. Text glow stays off; `--ax-glow` unchanged.

### Phase 0 — Defect sweep + one-line type fix (hours)
1. Neon defect list above: truncations, collisions, clips, case taxonomy.
2. Two-tone titles: primary `700` white / secondary `400` at ~55% slate
   (Neon §5). Biggest rhythm-per-line-of-CSS in all three critiques.
3. Train domain: zoom-to-fit axes until step resolves (or step < ~300), minimum
   plot heights for `T2/T4`. Visual fatal in all three critiques.

### Phase 1 — Luminance budget (the unanimous #1 lever)
4. Introduce fill steps `--ax-fill-1/2/3` (≈25% / 45% / 70% tone) distinct from
   text tones. Rule: **100% white only for** — active readout value, playhead
   needle, selected row, top 2–5% peak cells. Everything else graded.
5. Code badge: solid white → muted band/outlined by default; solid white only
   when its panel is `active`. One solid badge per screen, not per panel.
6. `ax-seg` / `ax-matrix` / `ax-heat`: value→fill-step ramp, hairline gaps kept;
   peak cell gets full white *or* white outline (not both). Fixes `P2`/`M4`
   loudness and `P1` white-vs-grey series confusion.
7. Active controls: solid white fill → 2px luminous edge bar + 12–16% tint wash
   (`color-mix` on accent) + square pip + white label (Neon §5). Active state
   still unmissable, stops competing with data.

### Phase 2 — Tiered framing kit (kills the grid-of-boxes look)
8. Actually use the variants, with a composition rule:
   - `boxed` — primary panels only: full ticks, header band.
   - `rail` — secondary: top rule + header, no side/bottom ticks.
   - `bare` — supporting: header rule only, dimmer glass (the "quiet" panels).
   - `well` (new) — plot/3D interiors: no header band, interior one step darker
     than panel (recessed), optional inner top shadow only.
9. Shared-mullion mode (`ax-grid[shared]`): neighbouring panels share one 1px
   divider instead of two boxes + gutter; `+` registration mark at junctions
   replaces the doubled corner ticks. Directly removes Neon's tick-cross noise.
10. Header silhouette: stepped/notched trailing end (`clip-path` 6px step) +
    micro-hatch on the right-hand meta plate. Breaks the flat rectangle from
    *inside* the panel — no layout change needed.
11. Stronger `active` as the focal mechanism (not a hero): active panel lifts
    one tone step + solid badge + top specular. Consumers compose focus;
    toolkit doesn't impose it.

### Phase 3 — Texture inside data, layered boot, decay tails
12. Pattern rule (Ember-1.0): no chart panel >~200px without a hatch/dot/segment
    layer *inside the plot area*. Make `hatch` default-on for area plots at
    low-alpha tone (08) instead of opt-in; bars get striation + bright cap on
    max bar only. Texture never goes behind panels/text (veto-safe).
13. Timelines: ruler ticks on track edges (data-aligned, inside panel) +
    selection-range wash at tone 08 + existing playhead needle. No glow added.
14. Boot by layer (Neon §6), keeping the current ~900ms wipe timing:
    rules/corners → header bands → well axes/ticks → stroke-draw lines →
    scramble numbers. Fills the 385ms black hole with axis furniture instead
    of emptiness. (Axis ticks are inside the well — not background grid.)
15. Decay tails: on live cell/row/log update, flash fill at tone 70 → settle
    to value tone over ~300ms (class toggle, no loop). This is the *only*
    added "ambient" motion — data-tied, stills-visible, glow-free.
16. Crosshair linkage: timeline playhead x projects a 1px tone-70 line into
    time-sharing plots. One needle, many panels, zero bloom.

### Phase 4 — Callouts as a primitive + app palette discipline
17. Generalise the hand-rolled `G3`/terrain leaders into `ax-callout`:
    45° elbow leader, hollow reticle at anchor, label on `--ax-void` 72% scrim
    (scrim *helps* readability over wireframes — the anti-glow move), stacked
    offset slots to prevent collisions. Apply to Spatial peak, Sim joints.
18. Edge instrumentation for 3D wells: azimuth/degree ticks on the *inside
    margin* of globe/terrain wells; bracket axis rails. Frames the viewport
    optically without touching the background.
19. Perf trace slices: replace pastel Perfetto hues with AX tone sequence +
    per-slice pattern (hatch/dot/segment variants) — colour from pattern, not
    foreign hue (Ember-1.1's Interp complaint, same medicine).
20. Interp heat scales: remap blue/brown/green to white→s2→s3 sequential
    (positive) and white→s4 diverging (negative); full white/green reserved
    for the answer/peak. One scale definition in the app, reused by I2/I6/I7.
21. Train forecast: region beyond observed steps filled with tone-08 hatch
    labelled as forecast — fills the empty domain honestly (pattern = future).
22. Optional `ax-stat[size=xl]` used for exactly one KPI per strip + vertical
    meta variant for rail panels. Opt-in anchors, defaults unchanged.

### Explicitly not doing (per veto / consensus)
- Background dot/coordinate grids, unmasked haze, graticule behind panels.
- Raised `--ax-glow`, bloom on traces/pips, pulsing ambient loops.
- Perspective tilt, DOF, fake bezels, hero panel, cyan re-theme.

## Suggested sequencing

Phase 0 (defects + titles + Train zoom) → Phase 1 (luminance tokens, badge,
seg/matrix ramps, active controls) → Phase 2 (variants in real compositions +
shared mullion) → Phase 3 (pattern defaults, layered boot, decay tails) →
Phase 4 (callout primitive, app palettes). Re-capture Overview/Plot/Train
after Phases 1–2; squint test (brightest = data, not chrome) is the gate.
