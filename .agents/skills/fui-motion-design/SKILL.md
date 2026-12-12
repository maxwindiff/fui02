---
name: fui-motion-design
description: Choreograph dynamic futuristic UI motion across 4 layers (staged boot/assembly sequences, mechanical and fluid state transitions, chained micro-interactions, and low-amplitude ambient life with pulses, sweeps, telemetry ticks, scramble reveals, and SVG stroke tracing). Use whenever adding animation, interactivity, or live-instrument feel to an FUI.
---

# FUI Motion Design

A static FUI looks like a poster or a dark-mode webpage. Real movie/console FUI feels **energized, calibrated, and continuously instrumented**.

Every screen must explicitly implement **four distinct temporal layers**.

## 1. Choose a Cohesive Motion Dialect

Do not use generic `transition: all 0.2s ease` everywhere. Pick a dialect matching the theme:
- **Precision Tactical / Orbital:** Snappy exponential settle `cubic-bezier(0.16, 1, 0.3, 1)` (`180ms–360ms`), crisp 1-frame highlight snaps, zero bouncy rubberiness.
- **Mechanical / Vector CRT:** Quantized `steps(4, end)` or `steps(6, end)` reveals, brief 40ms phosphor double-flash on mount (`opacity: 0 → 1 → 0.35 → 1`), crisp stroke tracing.
- **Fluid Holographic / Clinical Light:** Silky long deceleration `cubic-bezier(0.22, 1, 0.36, 1)` (`350ms–650ms`), subtle parallax drift, smooth radial ripple propagation.

## 2. The 4 Mandatory Temporal Layers

### Layer 1 — Staged Boot / Assembly Sequence (`0ms → 1800ms`)
Never fade the whole viewport in at once. Choreograph mount in staggered structural waves:
1. **`0ms–250ms` (Plane 0/1):** Background field & coordinate grid expand/settle (`opacity` + subtle `scale(1.015 → 1)`).
2. **`150ms–600ms` (Structural Chrome):** Hairline frames, corner brackets, and leader lines **draw themselves** via SVG `stroke-dasharray` / `stroke-dashoffset` or `scaleX` / `scaleY` from anchor corners.
3. **`350ms–900ms` (Panels & Masks):** Translucent panel interiors wipe open with `clip-path: inset(0 100% 0 0)` → `inset(0 0 0 0)` (staggered `50ms–90ms` per zone).
4. **`550ms–1200ms` (Typography Decode):** Zone titles and primary numbers reveal with a short **character-scramble decode** (`200ms–400ms`, tabular width preserved) or rapid numeric count-up to nominal values.
5. **`800ms–1700ms` (Data Population):** Bars rise smoothly/stepped, waveforms trace left-to-right, radial arcs sweep to target angles, and centerpiece settles into its ambient loop.

### Layer 2 — State & Focus Transitions
Switching modes, tabs, or selecting a target should feel physical and connected:
- **Reticle Lock-On:** An SVG targeting bracket slides/snaps onto the newly selected node or panel, briefly overshooting scale (`1.12 → 1.0`) before locking.
- **Cross-Panel Dimming:** Focusing a specific zone subtly dims unrelated peripheral panels (`opacity: 0.55–0.7`) to spike visual hierarchy.
- **Data Morphing:** Smoothly interpolate bar heights, radar sweeps, and waveform curves rather than abruptly snapping DOM replacements.

### Layer 3 — Chained Micro-Interactions
Hovering or clicking an interactive control should trigger a **2–3 step visual feedback chain** (not just a border color change):
- Hovering a chart bar / node / mode tab:
  1. Target highlight + subtle emissive cap brighten (`80ms`).
  2. Elbowed leader line extends (`stroke-dashoffset`, `180ms`) or cursor crosshair tracks smoothly to that coordinate.
  3. Linked detail readout updates with a quick micro-scramble / tabular tick and subtle status pip flash.
- Clicking a control: brief `100ms` inverted-color confirmation flash + tactile micro-shift (`translateY(1px)` or bracket pinch).

### Layer 4 — Low-Amplitude Ambient Life (Continuous Idle Heartbeat)
Even untouched for 5 seconds, the screen must visibly breathe like live telemetry—**disciplined and subtle**, never chaotic:
- **Luminance Breathing:** Key status nodes, concentric radar rings, or focal core glow gently pulse (`2.4s–4.5s` sine loop, `opacity` or `filter` modulation).
- **Periodic Scan Sweep:** A faint translucent scanline or radial sweep glides across the centerpiece or background grid every `4s–7s`.
- **Live Telemetry Heartbeat:**
  - High-precision UTC/mission clock or frame counter ticking (`tabular-nums`).
  - Subtle realistic sensor jitter on 1–2 live sparklines, oscilloscopes, or secondary decimals (`±0.02` every `250ms–600ms`).
  - Slow continuous rotation or gentle drift on 3D wireframes, contour waves, or outer degree ticks (`0.5°–4°/s`).
- **Micro-Status Pips:** Occasional stepped blinking on 1–2 diagnostic LEDs/bits (asymmetric duty cycle like `steps(1)` so it feels like real bus traffic, not synced Christmas lights).

## 3. Performance & Cleanliness Rules

- Animate GPU-friendly properties (`transform`, `opacity`, `clip-path`, `stroke-dashoffset`, Canvas/WebGL uniforms). Avoid animating `width`, `height`, `top`, `left`, or triggering layout reflow on every frame.
- Always pair live numeric updates with `font-variant-numeric: tabular-nums` and fixed min-widths so ticking values never jitter adjacent chrome.
- Respect `prefers-reduced-motion`: provide a clean fallback that disables ambient sweeps/scrambles while preserving crisp state clarity (while keeping default animation active for normal viewing and visual capture).
- Use `requestAnimationFrame` cleanly (throttled for stepped telemetry ticks) so idle captures in `tools/fui_capture.mjs` visibly show smooth, purposeful progression across `boot-sheet.png` and `idle-sheet.png`.
- Keep full-screen overlays (leader lines, reticles, scan layers above the whole page) cheap to repaint, since anything animating inside them repaints the whole layer at the display's pixel density:
  - Never put `mix-blend-mode` on an overlay or its children. The browser then composites the entire page under it on every frame. Blend marks inside a canvas (`globalCompositeOperation = "lighter"`) instead.
  - Never give each SVG element its own full-screen `mask` or `filter`. Each one costs a full-screen pass per frame. Put one mask on a group that holds all the masked elements.
  - Hide the overlay while panels move through a view transition or layout morph, and replay its entry animation once they land. Two full-screen animations at once drop frames even when each runs smoothly alone.
- Check smoothness in a real browser at a device pixel ratio of 2 (see Step 1b of `fui-visual-critic`). Headless Chrome renders without the GPU compositing path, so it hides most of these costs.
