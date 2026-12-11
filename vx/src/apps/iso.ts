/*
 * Orthographic projection and wireframe solids for the apps' isometric scenes. World units are metres: x runs east, z
 * south and y up. Each solid comes back as a fill outline for occlusion, the edges facing the camera and the edges
 * hidden behind the solid, so a scene drawn back to front can hide or ghost what lies behind.
 */

export type V3 = [number, number, number];
export type P2 = [number, number];

export class Iso {
  yaw = Math.PI / 4;
  pitch = 0.6;
  scale = 10;
  ox = 0;
  oy = 0;
  cx = 0;
  cz = 0;

  /** Unit vector from the scene toward the camera. */
  get eye(): V3 {
    const cb = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cb, Math.sin(this.pitch), Math.cos(this.yaw) * cb];
  }

  p(x: number, y: number, z: number): P2 {
    const a = this.yaw, b = this.pitch;
    const dx = x - this.cx, dz = z - this.cz;
    const xr = dx * Math.cos(a) - dz * Math.sin(a);
    const zr = dx * Math.sin(a) + dz * Math.cos(a);
    return [this.ox + xr * this.scale, this.oy + (zr * Math.sin(b) - y * Math.cos(b)) * this.scale];
  }

  v(q: V3): P2 {
    return this.p(q[0], q[1], q[2]);
  }

  /** Larger is nearer the camera. */
  depth(x: number, y: number, z: number) {
    const a = this.yaw, b = this.pitch;
    const zr = (x - this.cx) * Math.sin(a) + (z - this.cz) * Math.cos(a);
    return zr * Math.cos(b) + y * Math.sin(b);
  }

  /** Scales and centres the scene so the box from `lo` to `hi` fits `w` by `h` px with `pad` px to spare. */
  fit(lo: V3, hi: V3, w: number, h: number, pad = 20) {
    this.cx = (lo[0] + hi[0]) / 2;
    this.cz = (lo[2] + hi[2]) / 2;
    this.scale = 1;
    this.ox = this.oy = 0;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const [px, py] = this.p(x, y, z);
      x0 = Math.min(x0, px), x1 = Math.max(x1, px), y0 = Math.min(y0, py), y1 = Math.max(y1, py);
    }
    this.scale = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
    this.ox = w / 2 - ((x0 + x1) / 2) * this.scale;
    this.oy = h / 2 - ((y0 + y1) / 2) * this.scale;
  }
}

export interface Solid {
  fill: Path2D;
  front: Path2D;
  back: Path2D;
  /** Screen box of the solid, for hit tests and reticles. */
  box: [number, number, number, number];
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function solid(pts: P2[]): Solid {
  const h = hull(pts);
  const fill = new Path2D();
  h.forEach(([x, y], i) => (i ? fill.lineTo(x, y) : fill.moveTo(x, y)));
  fill.closePath();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of h) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
  return { fill, front: new Path2D(), back: new Path2D(), box: [x0, y0, x1, y1] };
}

const line = (p: Path2D, a: P2, b: P2) => {
  p.moveTo(a[0], a[1]);
  p.lineTo(b[0], b[1]);
};

/** An axis-aligned box from (x, y, z) spanning w east, h up and d south, with `ribs` extra lines across its top. */
export function box(c: Iso, x: number, y: number, z: number, w: number, h: number, d: number, ribs = 0): Solid {
  const V: V3[] = [];
  for (const dy of [0, h]) for (const dz of [0, d]) for (const dx of [0, w]) V.push([x + dx, y + dy, z + dz]);
  const P = V.map((q) => c.v(q));
  const s = solid(P);
  const e = c.eye;
  // faces as corner indices with outward normals
  const F: [number[], V3][] = [
    [[0, 1, 3, 2], [0, -1, 0]],
    [[4, 5, 7, 6], [0, 1, 0]],
    [[0, 1, 5, 4], [0, 0, -1]],
    [[2, 3, 7, 6], [0, 0, 1]],
    [[0, 2, 6, 4], [-1, 0, 0]],
    [[1, 3, 7, 5], [1, 0, 0]],
  ];
  const vis = new Map<string, boolean>();
  for (const [f, n] of F) {
    const on = dot(n, e) > 0;
    for (let i = 0; i < 4; i++) {
      const a = f[i], b = f[(i + 1) % 4];
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      vis.set(k, (vis.get(k) ?? false) || on);
    }
  }
  for (const [k, on] of vis) {
    const [a, b] = k.split("_").map(Number);
    line(on ? s.front : s.back, P[a], P[b]);
  }
  for (let i = 1; i <= ribs; i++) {
    const u = i / (ribs + 1);
    line(s.front, c.p(x + w * u, y + h, z), c.p(x + w * u, y + h, z + d));
    if (e[2] > 0) line(s.front, c.p(x + w * u, y + h, z + d), c.p(x + w * u, y, z + d));
  }
  return s;
}

/**
 * A cylinder from `base` along `axis` with radius `r`. `ribs` lines run along its side, and `rings` circles go round
 * it between the ends.
 */
export function cyl(c: Iso, base: V3, axis: V3, r: number, ribs = 8, rings = 0, N = 28): Solid {
  const ax = unit(axis);
  const u = unit(cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const v = cross(ax, u);
  const e = c.eye;
  const top = add(base, axis);
  const rim = (o: V3, t: number) => add(add(o, u, r * Math.cos(t)), v, r * Math.sin(t));
  const nrm = (t: number): V3 => add(add([0, 0, 0], u, Math.cos(t)), v, Math.sin(t));
  const pts: P2[] = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    pts.push(c.v(rim(base, t)), c.v(rim(top, t)));
  }
  const s = solid(pts);
  const capFront = dot(ax, e) > 0 ? top : base;
  const ring = (o: V3, full: boolean) => {
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
      const front = full || dot(nrm((t0 + t1) / 2), e) > 0;
      line(front ? s.front : s.back, c.v(rim(o, t0)), c.v(rim(o, t1)));
    }
  };
  ring(base, capFront === base);
  ring(top, capFront === top);
  for (let j = 1; j <= rings; j++) ring(add(base, axis, j / (rings + 1)), false);
  // the silhouette, where the side turns away from the camera
  const a0 = Math.atan2(-dot(u, e), dot(v, e));
  for (const t of [a0, a0 + Math.PI]) line(s.front, c.v(rim(base, t)), c.v(rim(top, t)));
  for (let i = 0; i < ribs; i++) {
    const t = (i / ribs) * Math.PI * 2;
    line(dot(nrm(t), e) > 0 ? s.front : s.back, c.v(rim(base, t)), c.v(rim(top, t)));
  }
  return s;
}

/** A sphere at `o` with `lat` latitude rings and `lon` meridians. */
export function sphere(c: Iso, o: V3, r: number, lat = 5, lon = 10, N = 32): Solid {
  const e = c.eye;
  const pts: P2[] = [];
  const s0 = solid([]);
  const on = (q: V3) => dot([q[0] - o[0], q[1] - o[1], q[2] - o[2]], e) > 0;
  const seg = (a: V3, b: V3) => line(on([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]) ? s0.front : s0.back, c.v(a), c.v(b));
  for (let j = 1; j <= lat; j++) {
    const phi = -Math.PI / 2 + (j / (lat + 1)) * Math.PI;
    const y = o[1] + r * Math.sin(phi), rr = r * Math.cos(phi);
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
      seg([o[0] + rr * Math.cos(t0), y, o[2] + rr * Math.sin(t0)], [o[0] + rr * Math.cos(t1), y, o[2] + rr * Math.sin(t1)]);
    }
  }
  for (let i = 0; i < lon; i++) {
    const t = (i / lon) * Math.PI;
    for (let j = 0; j < N; j++) {
      const p0 = (j / N) * Math.PI * 2, p1 = ((j + 1) / N) * Math.PI * 2;
      const q = (p: number): V3 => [o[0] + r * Math.cos(p) * Math.cos(t), o[1] + r * Math.sin(p), o[2] + r * Math.cos(p) * Math.sin(t)];
      seg(q(p0), q(p1));
    }
  }
  const [cx, cy] = c.v(o), R = r * c.scale;
  for (let i = 0; i < N; i++) pts.push([cx + R * Math.cos((i / N) * Math.PI * 2), cy + R * Math.sin((i / N) * Math.PI * 2)]);
  const s = solid(pts);
  s.front = s0.front;
  s.back = s0.back;
  s.front.addPath(s.fill);
  return s;
}

/** A polyline through world points, projected. */
export function poly(c: Iso, pts: V3[]): Path2D {
  const p = new Path2D();
  pts.forEach((q, i) => {
    const [x, y] = c.v(q);
    i ? p.lineTo(x, y) : p.moveTo(x, y);
  });
  return p;
}

/** A circle lying flat on the ground at height `y`. */
export function ring(c: Iso, x: number, y: number, z: number, r: number, N = 40): Path2D {
  const p = new Path2D();
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2;
    const [px, py] = c.p(x + r * Math.cos(t), y, z + r * Math.sin(t));
    i ? p.lineTo(px, py) : p.moveTo(px, py);
  }
  return p;
}
