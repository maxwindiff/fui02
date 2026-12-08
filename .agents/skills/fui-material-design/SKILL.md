---
name: fui-material-design
description: Craft translucent layered surfaces, procedural SVG/CSS textures (hatches, dot matrices, hex/iso grids, scanlines, noise grain, segmented fills), disciplined color/luminance budgets, and multi-plane atmospheric background depth. Use when styling FUI panels, charts, data visualizations, strokes, and backgrounds.
---

# FUI Material Design

Flat solid colors kill FUI realism immediately. Whether dark emissive (`dark`, `vector-crt`), tactile hardware (`retro`), or clinical frosted (`light`), every surface must feel like **light interacting with layered glass, phosphor, etched acrylic, or matte anodized substrate**.

## 1. Use `tools/fui_patterns.py` for Seamless Procedural Textures

Do not hand-approximate tiled SVG geometry when exact seamless patterns are one command away:

```bash
# List available pattern generators
python3 tools/fui_patterns.py list

# Emit a complete drop-in SVG <defs> + CSS custom-property bundle for your theme colors
python3 tools/fui_patterns.py bundle --accent "#7fe3ff" --secondary "#4de89e" --mode dark

# Generate individual SVG <pattern>, <filter>, or procedural topographic contour SVGs
python3 tools/fui_patterns.py pattern hatch --color "#ff8811" --opacity 0.35 --size 8 --angle 45
python3 tools/fui_patterns.py pattern hex --color "#7fe3ff" --opacity 0.14 --size 16
python3 tools/fui_patterns.py pattern contours --color "#7fe3ff" --seed 12
```

## 2. Never Use Plain Solid Fills on Panels or Data Viz

### Panels & Containers
Layer **at least 3 visual strata** on translucent panels:
1. **Directional Translucent Base:** `linear-gradient(180deg, rgba(..., 0.12), rgba(..., 0.03))` + `backdrop-filter: blur(8px)` (for glass/tactical) or faint frosted tint (for light themes).
2. **Internal Micro-Texture:** Subtle dot matrix (`--fui-tex-dots`), fine graph grid (`--fui-tex-grid`), hex/iso mesh, or SVG `feTurbulence` grain at `3%–12%` opacity so the panel interior has tactile depth without hurting legibility.
3. **Luminance-Graded Edge Lighting:** Avoid uniform 1px borders on all four sides. Use a bright top/corner edge (`0.65` opacity), fading side borders (`linear-gradient` border or pseudo-element hairlines), and crisp corner ticks or chamfered clips (`clip-path`).

### Charts, Bars, Gauges & Area Plots (Zero Flat Solid Rectangles!)
Replace every solid chart bar or area fill with a textured FUI construction:
- **Hatched / Crosshatched Bars:** Fill SVG `<rect>` or area `<path>` with `url(#fui-hatch)` over a faint `8%–15%` base gradient + a crisp `1.5px–2px` bright top cap line (with optional glow) showing the exact value edge.
- **Segmented LED / Tick Bars:** Use `url(#fui-seg-v)` / `url(#fui-seg-h)` or discrete stacked micro-blocks with a subtle active-segment glow and dim unlit background track showing full scale capacity.
- **Gradient + Grid Area Charts:** Combine a vertical translucent linear gradient (`rgba(accent, 0.28)` → `0.0`) with an overlaid clipped dot-matrix or vertical-tick pattern, crisp vector stroke on the curve, and glowing circular/diamond vertices at key inflection points.
- **Ghost Tracks & Reference Grids:** Always render the *empty capacity structure* behind active data (dim dashed baselines, subtle minor/major reference grids, min/max envelope lines) so data reads as a physical measurement.

## 3. Build a 4-Plane Background Depth Stack

Never leave `body` as a single solid hex color (`#000` or `#0a0e17` or `#f4f6f8`). Construct depth from back to front:
1. **Plane 0 — Volumetric Field:** Off-center radial gradient(s) creating a subtle ambient focal pool behind the centerpiece + soft edge vignette (dark themes) or warm/cool architectural wash (light themes).
2. **Plane 1 — Deep Spatial Geometry:** Faint perspective floor grid, concentric radar range rings, or procedural topographic contours (`tools/fui_patterns.py pattern contours`) at `6%–14%` opacity.
3. **Plane 2 — Micro-Atmosphere:** Subtle dot/graph coordinate grid + faint monochrome film/paper grain (`feTurbulence` at `3%–6%` opacity) + optional ultra-subtle scanlines (for CRT/tactical themes).
4. **Plane 3 — Foreground Optical Polish:** Edge ruler ticks, corner registration marks, and selective specular/bloom accents on active focal points only.

## 4. Strict Color & Luminance Budget

Great FUI feels disciplined, never like a rainbow RGB gaming keyboard:
- **80–85% Ground / Void / Neutral Structure:** Near-black obsidian/phosphor-void (dark) or cool alabaster/silver-slate (light).
- **10–14% Primary Structural Signal:** One dominant ink/phosphor hue (e.g., icy cyan, phosphor lime, amber, or deep graphite-blue on light) used across a 4-step opacity ladder (`0.12`, `0.30`, `0.65`, `1.0`).
- **3–5% Secondary Signal:** One complementary analytical hue for dual-channel comparisons.
- **1–2% Critical Accent:** Reserved strictly for warnings, peak anomalies, target locks, or active cursor state.

## 5. Stroke & Glow Discipline

- **Vary stroke weights purposefully:** `0.5px` for sub-grids, `1px` for primary framing/axes, `1.5px–2px` for active data curves and corner brackets.
- **Keep bloom surgical:** Apply soft emissive glow (`drop-shadow` or SVG `feGaussianBlur` + `feMerge`) ONLY to active curves, lock-on reticles, peak nodes, and primary hero signals—never muddy every piece of body text with heavy `text-shadow`.
- **Light-mode tactile depth:** For light FUI (`references/themes/light`), swap emissive glow for crisp matte `0.5px` technical ink, translucent white frosted acrylic layers, subtle dark wireframe depth, and warm/cool micro-paper grain.
