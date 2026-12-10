# AX Visual Critique — Muse Ember — commit a68aa96

# AX Visual Critique — vs. `references/` Hollywood FUI

**Method:** Fresh headless-Chrome captures at 1600×950 of all 9 views (`#train #perf #interp #re #sim #demo1–4`, P1 default), plus P2-print (`#train #sim`), P4 (`#demo1`), Interp ORBIT mode, and boot/idle sheets (Train, Sim). Zero console errors, no overflow. Captures in `/tmp/axcrit/`. I did not read `docs/critiques/`.

**Adjusted verdict** (your constraints applied: white-primary and no hero instrument are *intended*, so I don't score them as defects):
- **As Hollywood spectacle: 5.5/10** — it is a dashboard grammar, not a diegetic instrument.
- **As a usable FUI framework: 8/10** — dense, legible, tabulate-stable, and in places (Sim, Binary CFG, Demo 3) genuinely SOTA-adjacent.
- One-line diagnosis: AX wins on *data truth* and loses on *spatial fiction* — the references fake a physical device in a 3D world; AX is honest rectangles on a flat void, and only escapes that in Orbit/Sim/Binary.

## Where AX already beats the references

- **Legibility under density.** Ender's tablet and Star Citizen starmap use illegible micro-prose (lorem ipsum in Star Citizen!) and glow-washed 8px text. AX Perf (trace timeline, ops table), Binary (4-column disassembly), and Interp (logit lens) remain readable at 1600px. Five type tiers are visibly distinct in Demo 1's specimen, tabular figures don't jitter, and the status footer (run/model/shape/`SEL —`) is better diegetic chrome than most refs' fake headers.
- **Motion discipline.** Boot sheets show real staged assembly (81ms haze-only → frames trace → headers wipe → canvases draw-on, ~700ms), and idle sheets show values/playheads advancing on the 10Hz data clock with digit tails — not the refs' everything-pulses-forever. The 24px heartbeat dash is nearly invisible in stills, which is correct for a framework.
- **P2 print mode is your most SOTA-adjacent surface.** Ultramarine on paper grain, halftone forecast screen in Train, multiply ink, hard outline rules — this legitimately matches the light/blueprint refs (Alien-style ink diagrams) better than P1 matches the dark refs. Sim-in-P2 reads as a proper engineering blueprint.
- **Spatial escapes already exist in-toolkit:** Binary's CFG (floating blocks, dashed taken/fall leaders), Interp Orbit (rail panels floating in negative space with corner ticks), Demo 3's terrain/globe/assembly with leader-line callouts (P-05 ANTENNA MAST etc.), Sim's labelled scene (`STALLS STICK` callout, swing ring). These prove the canvas layer can do Hollywood spatial annotation — the *panel* layer mostly doesn't.

## The gap, dimension by dimension

**1. Spatial grammar (biggest gap).** Default Grid on every app = identical 1px square-cornered boxes tiling edge-to-edge with uniform gutters — Grafana/Retool with better typography. Remove the dark theme and nothing reads as non-web. References: Ender's is a *bezel + tilted perspective screen*, Star Citizen is a *tilted glass plane over a cockpit photo*, the light refs use *concentric radial dials and overlapping translucent sheets at different Z*, the OFA layout poster breaks the page with oversized type and asymmetric columns. AX has one framing (band panel) at one weight everywhere; `rail`/`bare` variants exist but apps barely use them (only Train KPIs are bare). Orbit (Interp screenshot) closes half this gap — floating panels, real negative space — but it's a hidden toggle, and Orbit exposes the opposite flaw: plot panels keep natural size and sit as small square islands in large voids (Interp I6–I8 bottom row).

**2. Depth = 1.5 planes.** `ax-screen` haze is a vignette + two radial pools (accent at 8%) over void `#0b0c0f` → panel `#13151a`: in screenshots the background is flat black, and the lifted-depth specular (`inset 0 1px white @ lift×0.14`) is imperceptible. Panels are `glass 0.6` over *nothing*, so translucency refracts nothing — no cockpit, no planet, no overlapping sheet beneath. Hollywood depth comes from layering over a world; AX layers over a color. Gutters are dead black; there's no drop shadow, no background texture plane (dot grid, faint coordinate ticks) to separate panel from ground.

**3. Panel chrome sameness / surfaces.** Every panel head is the same flat `#1f232b` band + tinted code chip. No chamfer, notch, bevel, or hardware cue anywhere in Grid mode (Star Citizen's buttons have bevel + clipped corners; Ender's tablet has physical dials). Data fills are mostly fine — segmented bars, hatched elevation bars (Demo 3), and the Train forecast hatch are genuinely good — but flat heat cells (Interp I6/I7 brown/grey squares) and flat Perf timeline bars carry the whole surface budget, and they're untextured at panel scale.

**4. White usage, not white choice.** In P1, `--ax-text #e8eaee`, `--ax-accent #f2f4f7`, and `--ax-s1 #f2f4f7` are the same luminance, so "accent" doesn't accent: text, series 1, selection, and hairlines all compete at full white. Refs spend their dominant hue on *one* thing (Ender's orange hologram, Star Citizen's green route) and demote everything else. In Train the white loss line is the loudest mark on screen while blue/orange carry the actual anomalies in tiny strokes. White-primary works if pure s1 is rationed to foreground/selection and the default series drop to `s2`/`t45`.

**5. Ink coverage / dead panel area.** Uniform density is the usable choice, but several panels are mostly empty in a way that reads unfinished rather than calm: Train T1's hatched *forecast* region is ~55% of the hero plot with no data; T2 Rank Timing bars occupy the left fifth; T4 Update Ratio's 0–2500 axis renders ~200px of bars. Interp I4 Findings is half black void. Hollywood alternates dense micro-clusters with *deliberate* negative space around a focal object; AX's emptiness is accidental (fixed panel, small data).

**6. Light palettes.** P4 (Demo 1) washes out: panel `#fcf6ee` on void `#f0ebe5` — panels nearly vanish, segment greys lose state separation. The light refs separate white surfaces with *soft neumorphic shadows* and one saturated orange ring. P2 is stronger but Sim's pink lidar dots and depth-faded geometry go pastel-thin on white, and Head Entropy's matrix collapses to uniform pink. (Your own contrast table already flags P2/P4 `t45`/orange < 3:1 — visible in these captures.)

**7. Annotation layer.** Refs annotate *in space*: leaders following orbits, rotated labels, callouts attached to 3D parts. AX annotates *in headers* (title left, meta right). Cross-panel leaders exist (`ax-links`) but only fire on selection; at rest there's no spatial storytelling between panels, and Findings rows show no glyphs until hover. The toolkit can do this (Sim labels, Demo 3 assembly) — it's just not applied to the 2D apps.

## Per-app notes

| App | Closest to SOTA | Biggest miss |
|---|---|---|
| Train | Top stat strip, halftone forecast | Oversized empty T1; T2/T4 underfilled |
| Perf | Trace timeline density is excellent | Flat bars; right-edge labels clip (`gloo:barri…`) |
| Interp | Logit lens + attention matrix textures | Grid = cramped bottom row; Orbit = floating islands |
| Binary | CFG graph + disassembly columns | B1/B2/B3 left rail is plain stacked boxes |
| Sim | The 3D replay scene itself | Right/bottom panels revert to boxes; P2 lidar too faint |
| Demos | Demo 3 (terrain/globe/assembly) | Demo 1 bottom third is empty black |

## Top 5 fixes (framework-compatible, no hero, white kept)

1. **Differentiate panel roles in Grid.** Make Findings/alerts `rail`, KPIs `bare`, one `active` clipped-corner panel per app. Cheap (`variant` exists), breaks the uniform-box monotony without losing density.
2. **Give the background a plane.** Faint dot-matrix/coordinate tick field at `t08` in the haze + real panel drop shadows in gutters. One CSS layer; instantly separates "instrument rack" from "web page on black."
3. **Fix ink coverage where panel ≫ data.** Scale Train T4 bars / T2 traces to panel width, or shrink those panels; in Orbit, scale plot canvases to slot instead of natural size. Emptiness should be a choice, not a default.
4. **Ration pure white.** Default series lines to `s2`, reserve `s1` for selected/foreground only; keep orange/blue for anomaly. Preserves white-primary identity, restores hierarchy.
5. **Promote Orbit + persistent annotation.** Surface Orbit as the demo default for Interp/Binary, keep faint persistent leaders in Orbit even without selection, and put finding glyphs (already painted on hover) at rest at low alpha. This is your closest path to the refs' spatial fiction without sacrificing usability.

**Bottom line:** AX doesn't need glow, a hero, or a color change — it needs *one* more spatial idea at the panel layer (role-differentiated framing + a textured background plane + scaled-to-slot plots). The canvas layer already operates at reference level; the frame around it is what's still a web dashboard.
