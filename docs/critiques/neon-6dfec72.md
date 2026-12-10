# AX FUI Toolkit — Visual Design Critique (`6dfec72`)

Visual audit of the AX analyst toolkit (`ax/index.html` gallery + `ax/app.html` workbench apps: Train, Perf, Interp, Binary, Sim) rendered in headless Chrome at 1440×900 (2× DPR, plus boot and idle contact sheets), compared against the Hollywood UI references in `references/` — specifically the flat/analyst-compatible benchmarks (`references/layouts/95D44904-5993-4179-BF56-692E373141C3.jpeg`, `references/themes/dark/1*PStlIwJQLZXh-a4VN3CSNQ.webp` [*Oblivion*], `references/themes/dark/IMG_4453.JPG` [*Bloodshot*], `references/themes/dark/evgeny-rodygin-scene01.jpg`, `references/themes/dark/cockpit.jpg`, `references/themes/light/TR_ASHTHORP_VFX_14.jpg`, `references/themes/light/IMG_4470.JPG`, and `references/layouts/IMG_3178.jpeg`).

**Intended constraints respected:**
- White primary ink/accent (usable UI framework, not cyan-washed sci-fi monochrome).
- Multi-panel analyst workbench architecture without a single hero/focal centerpiece.
- High readability and disciplined GPU/compositing cost.

---

## Baseline Verdict

AX is already far ahead of typical "dark-mode web app with glow" FUI attempts. Its strongest screens — **Sim** (`S1` excavator wireframe + `S2/S3`), **Spatial** (`G1` terrain + `G3` assembly), **Model** (`M1` transformer stack), and **Interp** (`I3` all-heads grid) — genuinely feel like technical instruments. Keeping white as the primary ink and avoiding a single giant centerpiece aligns well with real film/editorial UIs (`95D44904`, *Total Recall*, *Bloodshot* lower console).

The gap between AX and SOTA Hollywood UI in `references/` is **not** color or layout ambition — it is **framing variety, luminance budgeting, surface/optical depth, graphic craft in plots/matrices, and layered motion**. Every gap below can be closed without sacrificing usability.

---

## 1. Monolithic Panel Framing (The Biggest "Web Dashboard" Tell)

* **Current state:** Across `Overview`, `Plot`, `Spatial`, `Model`, `Perf`, `Interp`, `Binary`, and `Sim`, virtually every panel uses the exact same container recipe: a 4-sided 1px hairline box + 4 identical 7px corner L-ticks + a flat 15px `--ax-band` header with a solid white square code badge (`A1`, `P1`, `I2`, `B4`). Although `ax-panel` defines `variant="rail"` and `variant="bare"`, they are rarely used in composed screens.
  * The 1px-outset corner ticks sit across narrow 10px gutters, creating repetitive `┘ └` / `┐ ┌` crosses at every grid junction (especially visible on `Plot`, `Interp`, `Binary`, and `Sim`).
* **Gap vs. SOTA Hollywood UI (`95D44904`, *Oblivion*, *Bloodshot*, `IMG_4470`):**
  * **Tiered framing:** Primary bays get heavier architectural headers; secondary/supporting panels sit on open top-rule rails, bracketed edges, or shared hairline dividers with no 4-sided box.
  * **Shared structural datums:** Adjacent regions share a single continuous 1px structural mullion with subtle `+` registration crosshairs at junctions instead of two independent boxed cards separated by a gutter.
  * **Header silhouette detail:** Hollywood FUI headers break the flat rectangle via stepped/notched endings, trailing micro-hatch fills, hairline undercuts, or right-aligned metadata plates (`95D44904`'s `CHANNEL RESPONSE`, `evgeny-rodygin`'s `R2/PWR STATUS ◢ //`, `IMG_4470`'s notched side tabs).

## 2. White Luminance Is Spent on Chrome Instead of Data

* **Current state:** A white-primary palette works best when pure white is rationed. In AX, 100% `#f2f4f7` is spent heavily on structural chrome:
  * Every panel index badge (`I1`–`I8`, `B1`–`B7`, `P1`–`P4`, `S0`, `A1`, `B2`, `D4`, `S`) is a solid bright white square.
  * Every `ax-seg` bar (`CPU`, `MEMORY`, `QUEUE`, table `LOAD`), `SHARDS`, and `AX-MATRIX` cell renders solid opaque white blocks.
  * Every active control (`RUN QUERY`, `P95`, `ON`, `BARLOW`, `JETBRAINS`, `DENSE`, `60` in the Dev panel) is a solid white rectangle.
  * **Squint test** on `Overview`, `Interp`, `Binary`, or `Dev`: the brightest elements on the screen are panel ID tags, toggle buttons, and segmented progress blocks — not the metrics, anomalies, or focal traces.
* **Gap vs. SOTA Hollywood UI (`95D44904`, `TR_ASHTHORP_VFX_14`, *Bloodshot*):**
  * Pure white (95–100% luminance) is reserved for active readouts, focal curves, playhead needles, and selected items.
  * Structural chrome (panel index tags, borders, inactive tracks, meter fills) stays in a controlled 20%–60% cool-silver/slate band, so pure white sparkles cleanly where data demands attention.

## 3. Flat Digital Surfaces vs. Calibrated Optical Depth

* **Current state:** Every panel interior shares the same translucent charcoal gradient (`--ax-panel` `#13151a` at 60%→33%) over a very similar void (`#0b0c0f`). Empty regions inside `Train` (`T1`, `T6`), `Interp` (`I4`), `Perf` (`P3`), and `Sim` (`S4`) read as flat matte-gray rectangles, and the full screen sits on a single 2D plane.
* **Gap vs. SOTA Hollywood UI (even flat 2D screens like `95D44904`, *Oblivion*, *Bloodshot*):**
  * **Clear tonal separation across 3–4 Z-planes:**
    1. *Chassis/void*: Deeper obsidian (`#050608`) with faint calibrated coordinate marks / micro-crosshairs (`+`) in open space.
    2. *Recessed instrument wells*: Plots, timelines, and 3D viewports sit noticeably darker and recessed, with fine **double-tier calibration grids** (major + faint minor subdivisions), subtle inner edge vignette, and micro-tick rulers along the plot margins (compare `95D44904`'s `NORMALIZED COIL RESPONSE` grid/ruler density vs. AX's `A1 CHANNEL RESPONSE`).
    3. *Elevated header / active bands*: Subtle `1px` top-rim specular edge (`rgb(255 255 255 / 0.10–0.14)`) and translucent luminance wash separate headers from panel wells.
  * **Selective optical energy:** Keeping text glow-free is the right usability decision, but `--ax-glow: 0.35` is barely visible even on data traces. Adding subtle optical bloom strictly to high-energy signals — active playhead beam, hot anomaly points, selected trace curve, 3D scan plane (`G1`), and live flow pulses — creates an emissive-display feel without hurting legibility.

## 4. "Canvas Primitive" Data Viz vs. Precision Technical Graphics

* **Blocky solid matrices & meters (`ax-seg`, `ax-matrix`, `ax-heat`):** In `Overview` (`SHARDS`, `SECTOR MAP`, `LOAD MATRIX`) and `Control` (`AX-MATRIX`), opaque high-contrast white/orange/red tiles look slightly blocky/8-bit. In `95D44904` (`RECON WEIGHT`), *Oblivion*, and *Bloodshot*, dense matrices use restrained tonal ramps (low-to-mid opacity steps, crisp hairline gaps/rulers, and only the top 2–5% peaks reaching full luminance).
* **Line plots (`A1`, `P1`, `P4`, `S2`):** AX's hatched area fill (`P1`, `G4`) and right-edge tags are strong FUI touches, but `A1` uses piecewise-linear jagged polylines over a sparse grid with no soft vertical wash or integrated axis ruler. Compare to `95D44904`: smooth curves, fine major/minor grid, and a calibrated multi-channel density strip fused directly into the bottom axis.
* **Timeline tracks (`A2`, `F3`, `P1`):**
  * On `Perf` (`P1 TRACE TIMELINE`), the pastel slice colors (muted sage, dusty violet, khaki, dull rose) look like generic Perfetto defaults and break AX's cohesive obsidian/white/steel/amber palette.
  * On `A2` and `F3`, adding fine calibrated ruler ticks along track edges and a crisp luminous playhead beam with a subtle translucent highlight across the active selection range (like the highlighted `069` lane in `95D44904`) would significantly sharpen them.
* **3D / Spatial viewports (`G1`, `G2`, `G3`, `M1`, `S1`):** Already AX's standout strength. Remaining gap vs. *Ender's Game* / *Star Citizen* / *Oblivion*:
  * **Edge instrumentation:** `G2 ORBITAL NETWORK` and `M1 TRANSFORMER STACK` sit in blank rectangles. Subtle outer azimuth/degree ticks, crosshair registration marks, or bracketed axis rails anchor them optically.
  * **Callout geometry & occlusion:** In `S1` (`Sim`), floating labels collide with each other and the bucket wireframe. SOTA FUI uses 45° elbowed leader lines, tiny hollow target reticles (`◎`), dark scrim backing behind floating text, and clearer front-vs-back line-weight attenuation.

## 5. Flat Control Chrome & Weak Typographic Contrast Inside Headers

* **Controls (`Control` tab & `Dev` panel):** `ax-button`, `ax-toggle`, `ax-segment`, `ax-slider`, and `ax-search` read as a sharp dark-mode developer utility rather than a precision instrument.
  * Replacing solid-white active fills with a luminous 2px edge accent + 12–16% tinted surface + crisp white label + tiny square pip/notch, and adding calibrated micro-tick scales + subtle hatched active fills to `ax-slider`, improves both FUI craft and visual hierarchy.
* **Header typography (`ax.css`):**
  * `ax-panel` supports two-tone `title` + `sub`, yet `.ax-panel__title b { font-weight: 600; }` matches the parent `600` weight and brightness, so every panel header (`DATA SEQUENCE ANALYSIS`, `TEMPORAL EVENT SEQUENCING`, `DISASSEMBLY LINEAR`) reads as one uniform white string. Introducing real weight/luminance contrast between primary and secondary terms (e.g., `700` crisp white vs. `400` 55% slate, plus optional `/` separator or tiny tier-5 micro-kicker like `evgeny-rodygin`'s `R2/PWR STATUS`) immediately adds typographic rhythm.

## 6. Boot Choreography & Micro-Persistence in Motion

* **Boot (`boot-sheet.png`):** Currently panels wipe in as whole pre-populated blocks (`ax-wipe` staggered per panel), while KPIs scramble cleanly. SOTA Hollywood UI assembles **by structural layer across the full viewport** in the same ~700ms window: (1) calibration grid & corner reticles snap in, (2) structural hairlines & axis spines draw/extend, (3) header bands lock, (4) curves stroke-draw & numbers settle from scramble.
* **Idle (`idle-sheet.png`):** Ambient life is already strong and genuinely live (advancing timeline, jitter-free tabular counters, live matrices and logs). Adding brief **optical persistence** (250–400ms luminance decay tail when a matrix cell fires, a table cell flashes, or a log line arrives) makes updates feel like optical instrument pulses rather than discrete 1-frame snaps.

---

## Specific Visual Defects Spotted in Screenshots

1. **`Overview` KPI strip (`index.html`):** `ANOMALY RATE` footer truncates (`THR 1.00 · 14 F...`) even at 1440px; opening the Dev panel causes `1,284,449` and `38.4 ms` to collide and clips `QUALITY G`.
2. **`Train` (`app.html`):** In `T4 UPDATE RATIO`, the white `SLOW` badge overlaps the `LN_F` row label (`LN[SLOW]`).
3. **`Perf` (`app.html`):** In `P4 ROOFLINE MEASURED`, the X-axis unit collides with the max tick (`FLOP/BY1000`); in `P1`, the rightmost timestamp (`26`) and `gloo:barr:` clip against the right edge.
4. **`Interp` (`app.html`):** In `I2 LOGIT LENS`, token strings hard-clip mid-word (`Hancoc`, `togeth`, `husban`, `accompan`), and the green `ANSWER RANK` polyline draws directly across the `2` numeral.
5. **`Binary` (`app.html`):** In `B4 DISASSEMBLY LINEAR`, long inline string comments collide directly into the right-aligned `:91` / `:97` source line numbers.
6. **`Sim` (`app.html`):** In `S1 SITE REPLAY`, the 3D callout annotations (`STICK`, `BOOM`, `BUCKET`, `000.9 TIP`, `ROCK LENS / STALLS STICK`) overlap one another and the bucket wireframe.
7. **`Model` (`index.html`):** In `M5 PARAMETER BUDGET`, the rightmost `SHARE` column clips off-panel (`SHAR`); in `M2 CONFIG`, values mix sentence case (`GPT-2 small`, `LayerNorm`, `Learned abs`) into an otherwise strict uppercase taxonomy.

---

## Highest-Leverage Upgrade Order

1. **Rebalance the white luminance budget:** Tone down `.ax-panel__code` (outlined or muted-band badge instead of solid `#f2f4f7`), replace solid-white active controls with luminous edge-bar + tinted wash, and soften `ax-seg` / `ax-matrix` luminance ramps so pure white belongs to data.
2. **Introduce framing variety:** Use `variant="rail"` / `variant="bare"` for secondary panels, replace redundant adjacent corner ticks with shared hairline dividers + junction `+` marks, and sharpen header geometry (true two-tone `title`/`sub` contrast + 1px top specular highlight).
3. **Deepen Z-plane separation:** Push `--ax-void` darker, recess plot/3D wells with double-tier calibration grids and edge rulers, and add subtle selective bloom on playheads, scan planes, and focal traces.
4. **Upgrade chart & callout craft:** Smoother curve rendering + soft area wash on line plots, cohesive palette on `Perf` trace slices, and elbowed reticles with dark scrims + collision spacing on 3D callouts (`Sim`, `Spatial`).
5. **Layer boot assembly & add decay tails:** Boot by visual layer (reticles/rules → headers → stroke-draw/scramble) and add brief opacity-decay persistence on live cell/row updates.
