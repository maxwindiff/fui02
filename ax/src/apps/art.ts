import { theme, type ArtPainter, type Finding, type Theme } from "../ax";

const clamp = (u: number) => (u < 0 ? 0 : u > 1 ? 1 : u);
/** Progress of the part of a play from `a` to `b`. */
export const seg = (k: number, a: number, b: number) => clamp((k - a) / (b - a));
export const out3 = (u: number) => 1 - (1 - u) ** 3;

/**
 * Wraps a painter so that it draws in fixed units: `gw` by 22 for the glyph on a finding's row and 150 by 54 for the
 * diagram of an opened finding, scaled to the box it gets. An app with a glyph other than 96 wide sets `--art-w` on
 * its `ax-issues` to match. While the row opens or closes, the units and every mark
 * move between the two forms with the open amount `o`. The glyph also writes the finding's location, such as its
 * trucks, since the row has no text column for it.
 */
export function painter(fn: (g: CanvasRenderingContext2D, o: number, k: number, th: Theme, f: Finding) => void, gw = 96): ArtPainter {
  return (g, w, h, k, f, o) => {
    const th = theme();
    g.save();
    g.scale(w / lerp(gw, 150, o), h / lerp(22, 54, o));
    g.lineWidth = 1;
    try {
      fn(g, o, k, th, f);
    } finally {
      g.restore();
    }
  };
}

export const lerp = (a: number, b: number, o: number) => a + (b - a) * o;
/** Strength of the marks only the glyph draws, which fade over the first third of a morph. */
export const glyphOnly = (o: number) => clamp(1 - 3 * o);
/** Strength of the marks only the diagram draws, which fade in over the last third of a morph. */
export const artOnly = (o: number) => clamp(3 * o - 2);

/** Runs `draw` at strength `a`, and skips it at 0. */
export function faded(g: CanvasRenderingContext2D, a: number, draw: () => void) {
  if (a <= 0) return;
  g.save();
  g.globalAlpha *= a;
  try {
    draw();
  } finally {
    g.restore();
  }
}

/** Writes a glyph's location label at the size of the row's text. Labels show at once, while the marks play. */
export const where = (g: CanvasRenderingContext2D, th: Theme, s: string, x: number, y: number, c: string) => txt(g, th, s.toUpperCase(), x, y, c, 8);

export function txt(g: CanvasRenderingContext2D, th: Theme, s: string, x: number, y: number, c: string, px = 7.5, align: CanvasTextAlign = "left", weight = 500) {
  g.font = `${weight} ${px}px ${th.mono}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = c;
  g.fillText(s, x, y);
}

export function stroke(g: CanvasRenderingContext2D, c: string, w: number, pts: number[]) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]);
  g.stroke();
}
