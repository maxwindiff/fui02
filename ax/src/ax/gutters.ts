export interface Box { left: number; top: number; right: number; bottom: number }
/** A mark, with the size of its box when it has one. */
interface P { x: number; y: number; w?: number; h?: number }
type Side = "left" | "right" | "top" | "bottom";
/** A panel edge a leader can cross: the gutter point outside it, the point on the edge, and the way in. */
interface Gate extends P { edge: P; side: Side; inside: number }

export interface Route {
  d: string;
  /** Where the leader ends on the target panel's edge, and where it left the source panel. */
  end: { at: P; side: Side };
  start: { at: P; side: Side };
}

/** How far outside a panel its gutter line runs. */
const OFF = 3;
/** The cost of a bend, and of each px between a mark and the edge its leader crosses, in px of gutter. */
const BEND = 60, INSIDE = 3;
/** A source this close to its panel's edge gets joined to the edge by a stub. */
const STUB = 16;

/**
 * Routes leaders through the gutters between panels, so that no leader crosses a plot or text. A leader leaves the
 * source panel by one edge, follows the gutters with as few bends as it can, and stops on the target panel's edge
 * level with the target. All leaders from a source follow the same shortest-path tree, so they share a trunk and
 * branch off it.
 */
export class Gutters {
  private xs: number[];
  private ys: number[];

  constructor(private boxes: Box[], private w: number, private h: number) {
    this.xs = merge(boxes.flatMap((b) => [b.left - OFF, b.right + OFF]), w);
    this.ys = merge(boxes.flatMap((b) => [b.top - OFF, b.bottom + OFF]), h);
  }

  private free(x: number, y: number) {
    return !this.boxes.some((b) => x > b.left && x < b.right && y > b.top && y < b.bottom);
  }

  private gates(p: P, b: Box): Gate[] {
    // a wide mark, such as a table row, counts from its own edge, so its leader comes in level with it from the side
    const hw = (p.w ?? 0) / 2, hh = (p.h ?? p.w ?? 0) / 2;
    const x = Math.min(Math.max(p.x, b.left + 4), b.right - 4), y = Math.min(Math.max(p.y, b.top + 4), b.bottom - 4);
    const snap = (v: number, on: number[]) => on.reduce((a, c) => (Math.abs(c - v) < Math.abs(a - v) ? c : a), on[0]);
    const l = snap(b.left - OFF, this.xs), r = snap(b.right + OFF, this.xs), t = snap(b.top - OFF, this.ys), d = snap(b.bottom + OFF, this.ys);
    const all: Gate[] = [
      { x: l, y, edge: { x: b.left, y }, side: "left", inside: Math.max(0, x - hw - b.left) },
      { x: r, y, edge: { x: b.right, y }, side: "right", inside: Math.max(0, b.right - x - hw) },
      { x, y: t, edge: { x, y: b.top }, side: "top", inside: Math.max(0, y - hh - b.top) },
      { x, y: d, edge: { x, y: b.bottom }, side: "bottom", inside: Math.max(0, b.bottom - y - hh) },
    ];
    return all.filter((g) => g.x >= 0 && g.x <= this.w && g.y >= 0 && g.y <= this.h && this.free(g.x, g.y));
  }

  /** The routes from `s`, a point in the panel `sb`. The returned function gives the route to a point in another panel. */
  from(s: P, sb: Box): (t: P, tb: Box) => Route | null {
    const exits = this.gates(s, sb);
    const xs = [...new Set([...this.xs, ...exits.map((e) => e.x)])].sort((a, b) => a - b);
    const ys = [...new Set([...this.ys, ...exits.map((e) => e.y)])].sort((a, b) => a - b);
    const nx = xs.length, ny = ys.length;
    // a node is a crossing of two gutter lines reached along x (0) or y (1), so that a turn can cost extra
    const n = nx * ny * 2;
    const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const gateOf = new Map<number, Gate>();
    const node = (i: number, j: number, k: number) => (j * nx + i) * 2 + k;
    const at = (v: number) => ({ x: xs[(v >> 1) % nx], y: ys[Math.floor((v >> 1) / nx)] });
    const open = new Set<number>();
    for (const e of exits) {
      const v = node(xs.indexOf(e.x), ys.indexOf(e.y), e.side === "left" || e.side === "right" ? 0 : 1);
      const c = e.inside * INSIDE;
      if (c >= cost[v]) continue;
      cost[v] = c;
      gateOf.set(v, e);
      open.add(v);
    }
    while (open.size) {
      let v = -1;
      for (const o of open) if (v < 0 || cost[o] < cost[v]) v = o;
      open.delete(v);
      done[v] = 1;
      const k = v & 1, i = (v >> 1) % nx, j = Math.floor((v >> 1) / nx);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= ny || !this.free((xs[i] + xs[a]) / 2, (ys[j] + ys[b]) / 2) || !this.free(xs[a], ys[b])) continue;
        const nk = di ? 0 : 1, u = node(a, b, nk);
        if (done[u]) continue;
        const c = cost[v] + Math.abs(xs[a] - xs[i]) + Math.abs(ys[b] - ys[j]) + (nk === k ? 0 : BEND);
        if (c >= cost[u]) continue;
        cost[u] = c;
        prev[u] = v;
        open.add(u);
      }
    }

    return (t, tb) => {
      let best = Infinity, tail = -1, gate: Gate | null = null;
      for (const g of this.gates(t, tb)) {
        const along = g.side === "left" || g.side === "right" ? 1 : 0;
        const line = along ? ys : xs, v0 = along ? g.y : g.x;
        const fixed = along ? xs.indexOf(g.x) : ys.indexOf(g.y);
        if (fixed < 0) continue;
        let hi = line.findIndex((v) => v >= v0);
        if (hi < 0) hi = line.length;
        for (const m of [hi - 1, hi]) {
          if (m < 0 || m >= line.length) continue;
          const mid = (line[m] + v0) / 2;
          if (!this.free(along ? g.x : mid, along ? mid : g.y)) continue;
          for (const k of [0, 1]) {
            const u = along ? node(fixed, m, k) : node(m, fixed, k);
            const c = cost[u] + Math.abs(line[m] - v0) + (k === along ? 0 : BEND) + g.inside * INSIDE;
            if (c < best) (best = c), (tail = u), (gate = g);
          }
        }
      }
      if (!gate || tail < 0) return null;
      const pts: P[] = [gate.edge, { x: gate.x, y: gate.y }];
      let v = tail, first = tail;
      for (; v >= 0; v = prev[v]) pts.push(at((first = v)));
      const exit = gateOf.get(first)!;
      pts.push(exit.edge);
      if (!s.w && exit.inside <= STUB) pts.push(s);
      pts.reverse();
      return { d: path(pts), start: { at: exit.edge, side: exit.side }, end: { at: gate.edge, side: gate.side } };
    };
  }
}

/** Sorts gutter lines and joins the ones from the two sides of a gutter, which lie a px or two apart. */
function merge(v: number[], max: number) {
  const out: number[] = [];
  for (const x of v.map(Math.round).filter((x) => x >= 0 && x <= max).sort((a, b) => a - b)) if (!out.length || x - out[out.length - 1] > 3) out.push(x);
  return out;
}

function path(pts: P[]) {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    if (a.x === b.x && a.y === b.y) continue;
    if (c && ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) && (b.x - a.x) * (c.x - b.x) >= 0 && (b.y - a.y) * (c.y - b.y) >= 0) continue;
    d += ` L${b.x},${b.y}`;
  }
  return d;
}
