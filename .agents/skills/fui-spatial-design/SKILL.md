---
name: fui-spatial-design
description: Design non-conventional, bounded futuristic UI layouts, viewport topologies, Z-depth plane stacks, and framing grammars. Use before building any FUI screen or component architecture to avoid falling into normal webpage or SaaS dashboard layouts.
---

# FUI Spatial Design

Conventional web design assumes vertical scrolling, rectangular cards, uniform padding, and a top-navbar + sidebar + 3-column grid skeleton. Futuristic UI (FUI) is a **bounded, spatially instrumented viewport**.

Always define the spatial architecture **before** writing component markup.

## 1. Choose a Non-Web Macro Topology

Pick (or combine) one of these instrument topologies locked to `100vw × 100vh` (`overflow: hidden` unless an intentional scrolling telemetry log exists inside a bounded strip):

1. **Focal Centerpiece + Peripheral Telemetry Rails**
   - 50–65% of the viewport is a dominant visual instrument (3D/wireframe terrain, radial radar, schematic, node graph, volumetric map, live spectral analyzer).
   - Flanking left/right/bottom margins hold narrow, high-density telemetry strips, gauges, and mode rails that frame—not crowd—the centerpiece.
2. **Asymmetric Tactical Split (Golden / 68-32 / Cantilevered)**
   - One large spatial canvas offset from center, balanced by a tight cluster of staggered sub-instruments and floating leader-line callouts bridging into the main canvas.
3. **Concentric / Radial HUD**
   - Primary scale rings, arc meters, and reticle brackets radiate around a central axis; linear data anchors tangentially along the perimeter edges.
4. **Dual-Plane Diegetic Console**
   - Upper wide transparent HUD horizon (slim tape scales, attitude/vector ticks, status beacons) paired with a denser lower operational bay (2–3 asymmetric instrument wells).
5. **Orthographic / Isometric Stage**
   - A tilted coordinate plane (`perspective` + subtle `rotateX` or projected Canvas/SVG axonometric grid) sits in the middle plane while crisp 2D screen-locked HUD annotations float above it.

## 2. Replace Boxes with FUI Framing Grammar

**Hard rule:** Do not default to 4-sided bordered rectangles with `border-radius: 6px–12px` and uniform `padding: 16px`.

Instead, use structural framing devices:
- **Open Corner Brackets:** Four crisp `L`-shaped corner reticles (`8px–14px` legs) marking a zone with no connecting side walls.
- **Top/Bottom Rails:** A `1px–2px` accented header hairline + micro-index notch on top, faint bottom rule, and completely open left/right sides.
- **Chamfered / Notched Polygons:** `clip-path: polygon(...)` with 45° cut corners (`10px–16px`) or recessed header tabs.
- **Hairline Axis Extensions:** Structural divider lines that bleed past a panel boundary into the viewport coordinate grid, terminating in `+` registration crosshairs or tick marks.
- **Spatial Callout Clusters:** Floating data readouts anchored to specific coordinates on the centerpiece via elbowed (90°/45°) SVG leader lines with terminal target dots/rings.

## 3. Engineer Density Contrast (Never Uniform Density)

SaaS dashboards have uniform medium density everywhere. Real FUI creates **dramatic visual tension**:
- Pack **ultra-dense instrumentation** into narrow strips (tick rulers, 8-column hex/status pips, micro-sparklines, coordinate matrices, stacked key-value rails).
- Place that directly next to **generous quiet negative space** around the focal centerpiece so the eye immediately locks onto the primary signal.
- Vary element scale dramatically (a 56px focal readout or 600px radar beside 9px coordinate ticks).

## 4. Define the 4-Plane Z-Axis Stack

Every screen must explicitly separate depth into 4 layers (`z-index` + parallax/opacity hierarchy):
- **Z0 — Deep Field:** Atmospheric void/canvas gradient, subtle vignette, distant wireframe/topographic terrain or faint perspective plane.
- **Z1 — Coordinate Grid & Atmosphere:** Engineering grid, range rings, slow scan sweep, fine grain/scanlines.
- **Z2 — Operational Instruments:** Focal centerpiece + translucent peripheral data zones and charts.
- **Z3 — Screen-Locked HUD Chrome:** Floating reticles, elbowed callout labels, viewport edge rulers/tick marks, corner system stamps, and active lock-on overlays.

## 5. Spatial Self-Check Before Coding

Before writing HTML/CSS, sketch an ASCII viewport map (zones + rough % areas + Z-planes) and verify:
- [ ] Does removing glow/dark-mode still look unmistakably like an instrument rather than a Tailwind admin panel?
- [ ] Is there one unmistakable focal centerpiece occupying ≥40% of the viewport?
- [ ] Are fewer than 30% of containers plain 4-sided boxes?
- [ ] Are there explicit edge-to-edge coordinate/framing cues (rulers, crosshairs, brackets, leader lines)?
