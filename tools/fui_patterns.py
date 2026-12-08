#!/usr/bin/env python3
"""
fui_patterns.py — Deterministic procedural SVG pattern, filter, and surface texture generator.

Gives FUI builds crisp, seamless translucent textures (hatches, dot matrices, hex grids,
isometric meshes, major/minor engineering grids, scanlines, segmented bar masks,
SVG turbulence grain, and procedural contour backdrops) so panels and charts never fall back
to flat solid fills.
"""

from __future__ import annotations

import argparse
import math
import sys
import urllib.parse


def svg_to_data_uri(svg: str) -> str:
    compact = " ".join(line.strip() for line in svg.strip().splitlines())
    return "data:image/svg+xml," + urllib.parse.quote(compact, safe=":/=,()")


def gen_hatch(
    pid: str = "fui-hatch",
    color: str = "#7fe3ff",
    opacity: float = 0.35,
    spacing: float = 8.0,
    angle: float = 45.0,
    stroke: float = 1.0,
    cross: bool = False,
) -> str:
    lines = [
        f'<line x1="0" y1="0" x2="0" y2="{spacing}" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{stroke}"/>'
    ]
    if cross:
        lines.append(
            f'<line x1="0" y1="0" x2="{spacing}" y2="0" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{stroke}"/>'
        )
    inner = "\n    ".join(lines)
    return f"""<pattern id="{pid}" width="{spacing}" height="{spacing}" patternUnits="userSpaceOnUse" patternTransform="rotate({angle})">
    {inner}
  </pattern>"""


def gen_dots(
    pid: str = "fui-dots",
    color: str = "#7fe3ff",
    opacity: float = 0.28,
    spacing: float = 12.0,
    radius: float = 1.0,
    stagger: bool = False,
) -> str:
    if not stagger:
        half = spacing / 2
        return f"""<pattern id="{pid}" width="{spacing}" height="{spacing}" patternUnits="userSpaceOnUse">
    <circle cx="{half:g}" cy="{half:g}" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
  </pattern>"""
    h = spacing * math.sqrt(3)
    return f"""<pattern id="{pid}" width="{spacing:g}" height="{h:.2f}" patternUnits="userSpaceOnUse">
    <circle cx="0" cy="0" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
    <circle cx="{spacing:g}" cy="0" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
    <circle cx="{spacing / 2:g}" cy="{h / 2:.2f}" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
    <circle cx="0" cy="{h:.2f}" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
    <circle cx="{spacing:g}" cy="{h:.2f}" r="{radius:g}" fill="{color}" fill-opacity="{opacity}"/>
  </pattern>"""


def gen_hex(
    pid: str = "fui-hex",
    color: str = "#7fe3ff",
    opacity: float = 0.16,
    size: float = 16.0,
    stroke: float = 0.75,
) -> str:
    # Seamless pointy-top hex tile
    w = size * math.sqrt(3)
    h = size * 3
    w2 = w / 2
    s = size
    path = (
        f"M {w2:.2f} 0 L {w:.2f} {s * 0.5:.2f} L {w:.2f} {s * 1.5:.2f} "
        f"L {w2:.2f} {s * 2:.2f} L 0 {s * 1.5:.2f} L 0 {s * 0.5:.2f} Z "
        f"M {w2:.2f} {s * 2:.2f} L {w2:.2f} {h:.2f} "
        f"M 0 {s * 1.5:.2f} L 0 {h:.2f} M {w:.2f} {s * 1.5:.2f} L {w:.2f} {h:.2f}"
    )
    return f"""<pattern id="{pid}" width="{w:.2f}" height="{h:.2f}" patternUnits="userSpaceOnUse">
    <path d="{path}" fill="none" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{stroke}"/>
  </pattern>"""


def gen_iso(
    pid: str = "fui-iso",
    color: str = "#7fe3ff",
    opacity: float = 0.15,
    size: float = 24.0,
    stroke: float = 0.65,
) -> str:
    # Isometric 60-degree triangular/diamond mesh
    w = size
    h = size * math.sqrt(3)
    d = (
        f"M 0 0 L {w:.2f} {h:.2f} M {w:.2f} 0 L 0 {h:.2f} "
        f"M 0 {h / 2:.2f} L {w:.2f} {h / 2:.2f}"
    )
    return f"""<pattern id="{pid}" width="{w:.2f}" height="{h:.2f}" patternUnits="userSpaceOnUse">
    <path d="{d}" fill="none" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{stroke}"/>
  </pattern>"""


def gen_grid(
    pid: str = "fui-grid",
    color: str = "#7fe3ff",
    minor_opacity: float = 0.08,
    major_opacity: float = 0.22,
    minor: float = 16.0,
    subdivisions: int = 4,
    crosshair: bool = True,
) -> str:
    major = minor * subdivisions
    minor_lines = []
    for i in range(1, subdivisions):
        pos = i * minor
        minor_lines.append(
            f'<path d="M {pos:g} 0 V {major:g} M 0 {pos:g} H {major:g}" stroke="{color}" stroke-opacity="{minor_opacity}" stroke-width="0.5"/>'
        )
    cross = ""
    if crosshair:
        c = 3.5
        cross = (
            f'\n    <path d="M 0 {c} V 0 H {c} M {major - c:g} 0 H {major:g} V {c} '
            f'M 0 {major - c:g} V {major:g} H {c}" fill="none" stroke="{color}" stroke-opacity="{min(1.0, major_opacity * 2):.2f}" stroke-width="1"/>'
        )
    minor_str = "\n    ".join(minor_lines)
    return f"""<pattern id="{pid}" width="{major:g}" height="{major:g}" patternUnits="userSpaceOnUse">
    {minor_str}
    <path d="M {major:g} 0 H 0 V {major:g}" fill="none" stroke="{color}" stroke-opacity="{major_opacity}" stroke-width="0.75"/>{cross}
  </pattern>"""


def gen_scanlines(
    pid: str = "fui-scanlines",
    color: str = "#000000",
    opacity: float = 0.28,
    pitch: float = 4.0,
    thickness: float = 1.5,
) -> str:
    return f"""<pattern id="{pid}" width="4" height="{pitch:g}" patternUnits="userSpaceOnUse">
    <rect x="0" y="0" width="4" height="{thickness:g}" fill="{color}" fill-opacity="{opacity}"/>
  </pattern>"""


def gen_segmented(
    pid: str = "fui-segmented",
    color: str = "#7fe3ff",
    opacity: float = 0.85,
    step: float = 6.0,
    gap: float = 2.0,
    vertical: bool = True,
) -> str:
    bar = max(1.0, step - gap)
    if vertical:
        return f"""<pattern id="{pid}" width="8" height="{step:g}" patternUnits="userSpaceOnUse">
    <rect x="0" y="0" width="8" height="{bar:g}" fill="{color}" fill-opacity="{opacity}"/>
  </pattern>"""
    return f"""<pattern id="{pid}" width="{step:g}" height="8" patternUnits="userSpaceOnUse">
    <rect x="0" y="0" width="{bar:g}" height="8" fill="{color}" fill-opacity="{opacity}"/>
  </pattern>"""


def gen_grain_filter(
    fid: str = "fui-grain",
    base_freq: float = 0.85,
    octaves: int = 2,
    opacity: float = 0.06,
) -> str:
    return f"""<filter id="{fid}">
    <feTurbulence type="fractalNoise" baseFrequency="{base_freq}" numOctaves="{octaves}" stitchTiles="stitch"/>
    <feColorMatrix type="saturate" values="0"/>
    <feComponentTransfer>
      <feFuncA type="linear" slope="{opacity}"/>
    </feComponentTransfer>
  </filter>"""


def gen_contours_svg(
    width: int = 800,
    height: int = 500,
    layers: int = 16,
    color: str = "#7fe3ff",
    seed: int = 7,
) -> str:
    """Procedural topographic wave-contour backdrop SVG (pure deterministic math)."""
    paths = []
    for i in range(layers):
        t = i / max(1, layers - 1)
        base_y = height * (0.14 + 0.74 * t)
        opacity = 0.06 + 0.16 * math.sin(t * math.pi)
        sw = 1.1 if i % 4 == 0 else 0.55
        pts = []
        steps = 48
        for s in range(steps + 1):
            x = (width * s) / steps
            nx = s / steps
            # Layered harmonics for topographic ridge feel
            ridge1 = math.sin(nx * math.pi * 2.4 + seed * 0.7 + t * 2.8) * 34
            ridge2 = math.cos(nx * math.pi * 5.2 - t * 4.1 + seed) * 14
            peak = math.exp(-((nx - (0.35 + 0.25 * t)) ** 2) / 0.03) * (-68 * math.sin(t * math.pi))
            y = base_y + ridge1 + ridge2 + peak
            pts.append(f"{x:.1f},{y:.1f}")
        d = "M " + " L ".join(pts)
        paths.append(
            f'  <path d="{d}" fill="none" stroke="{color}" stroke-opacity="{opacity:.3f}" stroke-width="{sw}"/>'
        )
    body = "\n".join(paths)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" preserveAspectRatio="none">\n{body}\n</svg>'


def wrap_css_pattern(pattern_svg: str, width: str, height: str) -> str:
    # Build standalone tile SVG for CSS background-image
    inner = pattern_svg
    # Extract inner elements between <pattern ...> and </pattern>
    start = inner.find(">") + 1
    end = inner.rfind("</pattern>")
    content = inner[start:end].strip()
    tile_svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}">{content}</svg>'
    return f'url("{svg_to_data_uri(tile_svg)}")'


def gen_bundle(accent: str, secondary: str, mode: str) -> str:
    scan_color = "#000000" if mode == "dark" else "#1a2230"
    scan_op = 0.24 if mode == "dark" else 0.05
    grid_minor = 0.07 if mode == "dark" else 0.09
    grid_major = 0.20 if mode == "dark" else 0.22

    defs = "\n  ".join(
        [
            gen_hatch("fui-hatch", color=accent, opacity=0.32, spacing=8, angle=45),
            gen_hatch("fui-crosshatch", color=secondary, opacity=0.22, spacing=10, angle=45, cross=True),
            gen_dots("fui-dots", color=accent, opacity=0.24, spacing=12, radius=1.0),
            gen_dots("fui-halftone", color=accent, opacity=0.22, spacing=10, radius=1.1, stagger=True),
            gen_hex("fui-hex", color=accent, opacity=0.14, size=16),
            gen_iso("fui-iso", color=secondary, opacity=0.14, size=24),
            gen_grid("fui-grid", color=accent, minor_opacity=grid_minor, major_opacity=grid_major),
            gen_segmented("fui-seg-v", color=accent, opacity=0.88, step=6, gap=2, vertical=True),
            gen_segmented("fui-seg-h", color=accent, opacity=0.88, step=6, gap=2, vertical=False),
            gen_scanlines("fui-scanlines", color=scan_color, opacity=scan_op, pitch=4, thickness=1.5),
            gen_grain_filter("fui-grain", base_freq=0.85, octaves=2, opacity=0.06 if mode == "dark" else 0.04),
        ]
    )

    hatch_tile = svg_to_data_uri(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">'
        f'<path d="M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4" stroke="{accent}" stroke-opacity="0.28" stroke-width="1"/>'
        f"</svg>"
    )
    dot_tile = svg_to_data_uri(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12">'
        f'<circle cx="6" cy="6" r="0.9" fill="{accent}" fill-opacity="0.24"/>'
        f"</svg>"
    )
    grid_tile = svg_to_data_uri(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">'
        f'<path d="M16 0V64 M32 0V64 M48 0V64 M0 16H64 M0 32H64 M0 48H64" stroke="{accent}" stroke-opacity="{grid_minor}" stroke-width="0.5"/>'
        f'<path d="M64 0H0V64" fill="none" stroke="{accent}" stroke-opacity="{grid_major}" stroke-width="0.75"/>'
        f"</svg>"
    )

    return f"""<!-- FUI Procedural Pattern Bundle (mode={mode}, accent={accent}, secondary={secondary}) -->
<!-- 1) Embed this hidden SVG once near <body> start to use fill="url(#fui-...)" in any SVG chart/panel -->
<svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">
  <defs>
  {defs}
  </defs>
</svg>

<!-- 2) Drop-in CSS custom properties for translucent textured surfaces -->
<style>
:root {{
  --fui-tex-hatch: url("{hatch_tile}");
  --fui-tex-dots: url("{dot_tile}");
  --fui-tex-grid: url("{grid_tile}");
  --fui-tex-scanlines: repeating-linear-gradient(
    to bottom,
    rgba(0, 0, 0, {scan_op}) 0px,
    rgba(0, 0, 0, {scan_op}) 1.5px,
    transparent 1.5px,
    transparent 4px
  );
  --fui-clip-chamfer: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
  --fui-clip-notch-tr: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%);
}}
</style>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate procedural SVG/CSS FUI surface textures.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("list", help="List available pattern types.")

    p_b = sub.add_parser("bundle", help="Emit a ready-to-embed SVG <defs> + CSS texture bundle.")
    p_b.add_argument("--accent", default="#7fe3ff", help="Primary accent hex (default: #7fe3ff).")
    p_b.add_argument("--secondary", default="#4de89e", help="Secondary signal hex (default: #4de89e).")
    p_b.add_argument("--mode", default="dark", choices=["dark", "light"], help="Theme polarity (default: dark).")

    p_p = sub.add_parser("pattern", help="Emit a single SVG <pattern> / <filter> / contour SVG.")
    p_p.add_argument(
        "kind",
        choices=["hatch", "crosshatch", "dots", "halftone", "hex", "iso", "grid", "scanlines", "segmented", "grain", "contours"],
    )
    p_p.add_argument("--id", default=None, help="SVG element id.")
    p_p.add_argument("--color", default="#7fe3ff", help="Stroke/fill hex color.")
    p_p.add_argument("--opacity", type=float, default=0.28, help="Base opacity (0..1).")
    p_p.add_argument("--size", type=float, default=12.0, help="Tile spacing/size in px.")
    p_p.add_argument("--angle", type=float, default=45.0, help="Angle in degrees (for hatch).")
    p_p.add_argument("--seed", type=int, default=7, help="Seed (for contours).")

    args = parser.parse_args()

    if args.cmd == "list":
        print(
            "Available patterns:\n"
            "  hatch, crosshatch  — Angled linear hatching for bars, areas, and hazard zones\n"
            "  dots, halftone     — Square or staggered dot matrices for translucent panels\n"
            "  hex                — Seamless hexagonal mesh\n"
            "  iso                — 60-degree isometric triangular/diamond grid\n"
            "  grid               — Major + minor engineering graph grid with corner crosshairs\n"
            "  scanlines          — CRT horizontal scanlines\n"
            "  segmented          — Discrete LED/bar-segment mask for charts and meters\n"
            "  grain              — SVG feTurbulence monochrome film/phosphor noise filter\n"
            "  contours           — Procedural topographic contour SVG backdrop\n"
            "  bundle             — Full <defs> + CSS custom properties starter sheet"
        )
        return

    if args.cmd == "bundle":
        print(gen_bundle(args.accent, args.secondary, args.mode))
        return

    pid = args.id or f"fui-{args.kind}"
    k = args.kind
    if k == "hatch":
        print(gen_hatch(pid, args.color, args.opacity, args.size, args.angle, cross=False))
    elif k == "crosshatch":
        print(gen_hatch(pid, args.color, args.opacity, args.size, args.angle, cross=True))
    elif k == "dots":
        print(gen_dots(pid, args.color, args.opacity, args.size, stagger=False))
    elif k == "halftone":
        print(gen_dots(pid, args.color, args.opacity, args.size, stagger=True))
    elif k == "hex":
        print(gen_hex(pid, args.color, args.opacity, args.size))
    elif k == "iso":
        print(gen_iso(pid, args.color, args.opacity, args.size))
    elif k == "grid":
        print(gen_grid(pid, args.color, args.opacity * 0.35, args.opacity, args.size))
    elif k == "scanlines":
        print(gen_scanlines(pid, args.color, args.opacity, args.size))
    elif k == "segmented":
        print(gen_segmented(pid, args.color, args.opacity, args.size))
    elif k == "grain":
        print(gen_grain_filter(pid, opacity=args.opacity))
    elif k == "contours":
        print(gen_contours_svg(color=args.color, seed=args.seed))


if __name__ == "__main__":
    main()
