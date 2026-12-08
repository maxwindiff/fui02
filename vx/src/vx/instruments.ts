import { VxCanvas, seeded, pad, toneColor, type Theme } from "./core";

type V3 = [number, number, number];
type P = [number, number, number];

class Cam {
  yaw = 0;
  pitch = 0.55;
  scale = 100;
  cx = 0;
  cy = 0;
  persp = 6;

  p(x: number, y: number, z: number): P {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const f = this.persp / Math.max(0.5, this.persp - z2);
    return [this.cx + x1 * this.scale * f, this.cy - y2 * this.scale * f, z2];
  }
}

class Batch {
  paths: Path2D[] = [];
  count = 0;
  constructor(private bands = 4, private zmin = -2, private zmax = 2) {
    for (let i = 0; i < bands; i++) this.paths.push(new Path2D());
  }
  seg(a: P, b: P) {
    const z = (a[2] + b[2]) / 2;
    const k = Math.min(this.bands - 1, Math.max(0, Math.floor(((this.zmax - z) / (this.zmax - this.zmin)) * this.bands)));
    const p = this.paths[k];
    p.moveTo(a[0], a[1]);
    p.lineTo(b[0], b[1]);
    this.count++;
  }
}

function icosphere(sub: number): { v: V3[]; e: [number, number][] } {
  const t = (1 + Math.sqrt(5)) / 2;
  let v: V3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(norm) as V3[];
  let f: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let s = 0; s < sub; s++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let i = cache.get(key);
      if (i == null) {
        i = v.length;
        v.push(norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]));
        cache.set(key, i);
      }
      return i;
    };
    const nf: typeof f = [];
    for (const [a, b, c] of f) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    f = nf;
  }
  const es = new Set<string>();
  const e: [number, number][] = [];
  for (const [a, b, c] of f) {
    for (const [x, y] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const key = x < y ? `${x}_${y}` : `${y}_${x}`;
      if (!es.has(key)) {
        es.add(key);
        e.push([x, y]);
      }
    }
  }
  return { v, e };
}

function norm(p: number[]): V3 {
  const l = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / l, p[1] / l, p[2] / l];
}

const ICO = icosphere(2);

export class VxWire extends VxCanvas {
  private cam = new Cam();
  private spin = 0;

  protected setup() {
    this.bootDur = 1.6;
  }

  protected persistScale() {
    return 0.6;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const mode = this.str("mode", "station");
    const { cam, w, h } = this;
    cam.cx = w / 2;
    cam.cy = h * (mode === "terrain" ? 0.55 : 0.58);
    cam.scale = Math.min(w, h) * (mode === "globe" ? 0.3 : mode === "terrain" ? 0.27 : 0.33);
    cam.pitch = mode === "globe" ? 0.35 : 0.58;
    cam.persp = mode === "globe" ? 9 : 6;
    cam.yaw += dt * (mode === "terrain" ? 0.05 : 0.09);
    this.spin += dt * 0.5;
    if (mode === "terrain") this.terrain(k, th);
    else if (mode === "globe") this.globe(k, th);
    else this.station(k, th);
  }

  /** Strokes each depth band of `batch`, fading toward `far`. With `hidden`, the back half counts as hidden lines, which the settings can dash. */
  private flush(ctx: CanvasRenderingContext2D, batch: Batch, color: string, width: number, near = 1, far = 0.25, hidden = false) {
    const n = batch.paths.length;
    batch.paths.forEach((p, i) => {
      const a = near - ((near - far) * i) / Math.max(1, n - 1);
      this.stroke(ctx, p, color, width, a, hidden && i >= n / 2 ? "back" : "trace");
    });
  }

  private ring(batch: Batch, r: number, y: number, n = 64, cx = 0, cz = 0, dash = 0, k = 1) {
    const { cam } = this;
    let prev = cam.p(cx + r, y, cz);
    const lim = Math.floor(n * k);
    for (let i = 1; i <= lim; i++) {
      const a = (i / n) * Math.PI * 2;
      const cur = cam.p(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
      if (!dash || i % dash !== 0) batch.seg(prev, cur);
      prev = cur;
    }
  }

  private sphere(batch: Batch, cx: number, cy: number, cz: number, r: number, rot: number, k: number) {
    const { cam } = this;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const pts = ICO.v.map(([x, y, z]) => cam.p(cx + (x * cs - z * sn) * r, cy + y * r, cz + (x * sn + z * cs) * r));
    const lim = Math.floor(ICO.e.length * k);
    for (let i = 0; i < lim; i++) {
      const [a, b] = ICO.e[i];
      batch.seg(pts[a], pts[b]);
    }
    return pts;
  }

  private plate(batch: Batch, s: number, y0: number, y1: number, c: number, k: number) {
    const { cam } = this;
    const outline: [number, number][] = [
      [-s + c, -s], [s - c, -s], [s, -s + c], [s, s - c], [s - c, s], [-s + c, s], [-s, s - c], [-s, -s + c],
    ];
    const lim = Math.ceil(outline.length * k);
    for (let i = 0; i < lim; i++) {
      const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length];
      batch.seg(cam.p(ax, y0, az), cam.p(bx, y0, bz));
      batch.seg(cam.p(ax, y1, az), cam.p(bx, y1, bz));
      batch.seg(cam.p(ax, y0, az), cam.p(ax, y1, az));
    }
  }

  private flag(ctx: CanvasRenderingContext2D, base: P, top: P, label: string, color: string, th: Theme, side = 1) {
    const p = new Path2D();
    p.moveTo(base[0], base[1]);
    p.lineTo(top[0], top[1]);
    this.stroke(ctx, p, color, 1, 0.9);
    const fw = 30, fh = 14;
    const fx = side > 0 ? top[0] : top[0] - fw;
    const fy = top[1];
    const box = new Path2D();
    box.rect(fx + 0.5, fy + 0.5, fw, fh);
    this.stroke(ctx, box, color, 1, 1);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < 3; i++) ctx.fillRect(fx + 5 + i * 8, fy + 4, 5, fh - 7);
    ctx.globalAlpha = 1;
    const lx = side > 0 ? fx + fw + 6 : fx - 6;
    this.text(ctx, label, lx, fy + fh / 2, color, 9, side > 0 ? "left" : "right", 0.9, "IBM Plex Mono", 600);
    const dot = new Path2D();
    dot.arc(base[0], base[1], 2.5, 0, Math.PI * 2);
    this.stroke(ctx, dot, color, 1, 1);
  }

  private nameplate(ctx: CanvasRenderingContext2D, a: P, b: P, text: string, color: string, th: Theme) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 40) return;
    ctx.save();
    ctx.setTransform(this.dpr * (dx / len), this.dpr * (dy / len), 0, this.dpr, this.dpr * a[0], this.dpr * a[1]);
    const size = Math.max(10, Math.min(22, len * 0.075));
    const pad_ = len * 0.18;
    const box = new Path2D();
    box.rect(pad_, 3, len - pad_ * 2, size + 8);
    this.stroke(ctx, box, color, 1, 0.9);
    this.text(ctx, text, len / 2, 3 + (size + 8) / 2 + 1, color, size, "center", 1, "Barlow Condensed", 700);
    ctx.restore();
    void th;
  }

  private station(k: number, th: Theme) {
    const { b, g, cam } = this;
    const base = new Batch(4, -1.6, 1.6);
    const rings = new Batch(4, -1.6, 1.6);
    const sph = new Batch(4, -1.6, 1.6);
    const inner = new Batch(3, -1.6, 1.6);
    const kk = (a: number, b_: number) => Math.min(1, Math.max(0, (k - a) / (b_ - a)));
    this.plate(base, 1.3, 0, -0.1, 0.32, kk(0, 0.35));
    this.plate(base, 1.18, 0.005, 0.005, 0.27, kk(0.05, 0.4));
    this.ring(rings, 0.62, 0.01, 72, 0, 0, 0, kk(0.15, 0.45));
    this.ring(rings, 0.82, 0.01, 96, 0, 0, 4, kk(0.2, 0.5));
    this.ring(rings, 1.02, 0.01, 120, 0, 0, 2, kk(0.25, 0.55));
    for (let j = 0; j < 4; j++) this.ring(rings, 0.46 - j * 0.03, 0.06 + j * 0.07, 48, 0, 0, 0, kk(0.3, 0.6));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + this.spin * 0.3;
      if (kk(0.3, 0.6) > i / 10) rings.seg(cam.p(Math.cos(a) * 0.46, 0.06, Math.sin(a) * 0.46), cam.p(Math.cos(a) * 0.37, 0.27, Math.sin(a) * 0.37));
    }
    const sy = 1.0 + Math.sin(this.t * 1.1) * 0.03;
    this.sphere(sph, 0, sy, 0, 0.52, this.spin, kk(0.35, 0.85));
    for (let j = -3; j <= 3; j++) {
      const lat = (j / 4) * (Math.PI / 2);
      this.ring(inner, Math.cos(lat) * 0.34, sy + Math.sin(lat) * 0.34, 40, 0, 0, 0, kk(0.5, 0.9));
    }
    const orb = kk(0.6, 0.95);
    const tilt = 0.45;
    let prev: P | null = null;
    for (let i = 0; i <= 90 * orb; i++) {
      const a = (i / 90) * Math.PI * 2;
      const x = Math.cos(a) * 0.82, z0 = Math.sin(a) * 0.82;
      const cur = cam.p(x, sy + z0 * Math.sin(tilt), z0 * Math.cos(tilt));
      if (prev && i % 3 !== 0) inner.seg(prev, cur);
      prev = cur;
    }
    this.flush(b, base, th.ink, 1.1, 1, 0.35);
    this.flush(b, rings, th.ink4, 0.9, 0.9, 0.25);
    this.flush(b, sph, th.ink2, 1, 1, 0.18, true);
    this.flush(b, inner, th.ink3, 0.8, 0.7, 0.2);

    if (orb > 0.98) {
      for (let n = 0; n < 3; n++) {
        const a = this.spin * 0.8 + (n / 3) * Math.PI * 2;
        const z0 = Math.sin(a) * 0.82;
        const q = cam.p(Math.cos(a) * 0.82, sy + z0 * Math.sin(tilt), z0 * Math.cos(tilt));
        const sq = new Path2D();
        sq.rect(q[0] - 3.5, q[1] - 3.5, 7, 7);
        this.stroke(g, sq, n === 0 ? th.alert : n === 1 ? th.ink3 : th.ink2, 1.2, 1);
      }
    }

    if (k > 0.55) {
      const fronts: [number, number][] = [[-1.3 + 0.32, 1.3], [1.3 - 0.32, 1.3], [1.3, 1.3 - 0.32], [1.3, -1.3 + 0.32], [1.3 - 0.32, -1.3], [-1.3 + 0.32, -1.3], [-1.3, -1.3 + 0.32], [-1.3, 1.3 - 0.32]];
      let best: [P, P] | null = null, bestZ = -Infinity;
      for (let i = 0; i < 8; i += 2) {
        let a = cam.p(fronts[i][0], 0, fronts[i][1]), c = cam.p(fronts[i + 1][0], 0, fronts[i + 1][1]);
        if (c[0] < a[0]) [a, c] = [c, a];
        const z = a[2] + c[2];
        if (z > bestZ) {
          bestZ = z;
          best = [a, c];
        }
      }
      if (best) this.nameplate(g, best[0], best[1], this.str("name", "Asteria :: Station"), th.ink, th);
    }

    if (k > 0.8) {
      const labels = this.str("labels", "GRAV::MATRIX|ORBIT 03|PYLON B").split("|");
      const spots: [number, number, number, number][] = [[-0.95, 0.95, 0.75, -1], [0.95, 0.85, 0.95, 1], [0.7, -0.95, 0.55, 1]];
      spots.forEach(([x, z, hgt, side], i) => {
        if (!labels[i]) return;
        const bse = cam.p(x, 0, z), top = cam.p(x, hgt, z);
        this.flag(g, bse, top, labels[i], [th.alert, th.ink2, th.ink3][i] ?? th.ink, th, side);
      });
    }
  }

  private height(x: number, z: number, t: number) {
    return (
      0.28 * Math.exp(-((x - 0.35) ** 2 + (z + 0.2) ** 2) * 3.5) +
      0.18 * Math.exp(-((x + 0.6) ** 2 + (z - 0.5) ** 2) * 5) +
      0.05 * Math.sin(x * 4 + t * 0.6) * Math.cos(z * 3.3 - t * 0.4) +
      0.03 * Math.sin(x * 9.1 + z * 7.3)
    );
  }

  private terrain(k: number, th: Theme) {
    const { b, g, cam, t } = this;
    const N = Math.round(Math.min(30, Math.max(12, Math.min(this.w, this.h * 1.4) / 22))), S = 1.15;
    const mesh = new Batch(4, -1.8, 1.8);
    const frame = new Batch(3, -1.8, 1.8);
    const hot = new Batch(3, -1.8, 1.8);
    const halo = new Batch(3, -1.8, 1.8);
    const reveal = Math.min(1, k * 1.25);
    const grid: P[][] = [];
    for (let i = 0; i <= N; i++) {
      grid.push([]);
      for (let j = 0; j <= N; j++) {
        const x = -S + (2 * S * i) / N, z = -S + (2 * S * j) / N;
        grid[i].push(cam.p(x, this.height(x, z, t) * Math.min(1, k * 1.6), z));
      }
    }
    const lim = Math.floor((N + 1) * reveal);
    for (let i = 0; i < lim; i++) {
      for (let j = 0; j < N; j++) {
        mesh.seg(grid[i][j], grid[i][j + 1]);
        mesh.seg(grid[j][i], grid[j + 1][i]);
      }
    }
    this.plate(frame, S + 0.12, -0.08, -0.22, 0.22, Math.min(1, k * 2));
    this.plate(frame, S + 0.02, -0.04, -0.04, 0.18, Math.min(1, k * 2));
    const tx = 0.35, tz = -0.2, ty = this.height(tx, tz, t);
    for (let r = 1; r <= 3; r++) this.ring(halo, 0.12 * r + 0.04 * Math.sin(t * 2 - r), ty + 0.02, 48, tx, tz, r === 3 ? 3 : 0, Math.min(1, k * 1.5));
    this.sphere(hot, tx, ty + 0.12, tz, 0.11, this.spin, Math.max(0, (k - 0.5) * 2));
    this.flush(b, mesh, th.ink2, 1, 0.9, 0.2, true);
    this.flush(b, frame, th.ink, 1.1, 1, 0.35);
    this.flush(b, halo, th.ink3, 1.1, 1, 0.5);
    this.flush(b, hot, th.alert, 1.1, 1, 0.5);
    if (k > 0.8) {
      const labels = this.str("labels", "TGT 54:34:12|RIDGE 0.62|BASE K-4").split("|");
      const spots: [number, number, number][] = [[tx, tz, 1], [-0.6, 0.5, -1], [0.8, 0.8, 1]];
      spots.forEach(([x, z, side], i) => {
        if (!labels[i]) return;
        const y = this.height(x, z, t);
        this.flag(g, cam.p(x, y, z), cam.p(x, y + 0.5, z), labels[i], [th.alert, th.ink3, th.ink4][i] ?? th.ink, th, side);
      });
      const a = cam.p(-S - 0.12, -0.22, S + 0.12 - 0.22), c = cam.p(S + 0.12 - 0.22, -0.22, S + 0.12);
      if (c[0] > a[0]) this.nameplate(g, a, c, this.str("name", "Map :: 54-34-12"), th.ink, th);
    }
  }

  private globe(k: number, th: Theme) {
    const { b, g, cam } = this;
    const outer = new Batch(4, -1.5, 1.5);
    const inner = new Batch(4, -1.5, 1.5);
    const box = new Batch(3, -2, 2);
    const kk = (a: number, b_: number) => Math.min(1, Math.max(0, (k - a) / (b_ - a)));
    this.sphere(outer, 0, 0, 0, 1, this.spin * 0.6, kk(0, 0.7));
    for (let j = -5; j <= 5; j++) {
      const lat = (j / 6) * (Math.PI / 2);
      this.ring(inner, Math.cos(lat) * 0.7, Math.sin(lat) * 0.7, 48, 0, 0, 0, kk(0.2, 0.8));
    }
    for (let m = 0; m < 12; m++) {
      const a0 = (m / 12) * Math.PI + this.spin * -0.4;
      let prev: P | null = null;
      for (let i = 0; i <= 40 * kk(0.3, 0.9); i++) {
        const la = (i / 40) * Math.PI - Math.PI / 2;
        const cur = cam.p(Math.cos(la) * Math.cos(a0) * 0.7, Math.sin(la) * 0.7, Math.cos(la) * Math.sin(a0) * 0.7);
        if (prev) inner.seg(prev, cur);
        prev = cur;
      }
    }
    const s = 1.12;
    const corners: V3[] = [[-s, -s, -s], [s, -s, -s], [s, -s, s], [-s, -s, s], [-s, s, -s], [s, s, -s], [s, s, s], [-s, s, s]];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const pc = corners.map(([x, y, z]) => cam.p(x, y * 0.75, z));
    edges.slice(0, Math.ceil(edges.length * kk(0, 0.4))).forEach(([a, c]) => box.seg(pc[a], pc[c]));
    this.flush(b, box, th.ink4, 1, 0.9, 0.3);
    this.flush(b, outer, th.ink, 1, 1, 0.15, true);
    this.flush(b, inner, th.ink2, 0.8, 0.85, 0.15, true);
    if (k > 0.85) {
      const pts: [V3, string, number][] = [
        [[0.6, 0.55, 0.55], this.str("label-a", "NODE A-11"), 1],
        [[-0.7, -0.3, 0.6], this.str("label-b", "Δ 0.042"), -1],
      ];
      pts.forEach(([v, lbl, side], i) => {
        const p = cam.p(v[0], v[1], v[2]);
        const color = i === 0 ? th.alert : th.ink3;
        const ln = new Path2D();
        ln.moveTo(p[0], p[1]);
        const ex = p[0] + side * 40, ey = p[1] - 30;
        ln.lineTo(ex, ey);
        ln.lineTo(ex + side * 70, ey);
        this.stroke(g, ln, color, 1, 0.9);
        const ring = new Path2D();
        ring.arc(p[0], p[1], 4, 0, Math.PI * 2);
        this.stroke(g, ring, color, 1.2, 1);
        this.text(g, lbl, ex + side * 2, ey - 8, color, 10, side > 0 ? "left" : "right", 0.95, "IBM Plex Mono", 600);
      });
    }
  }
}

export class VxRadar extends VxCanvas {
  private blips: { a: number; r: number; code: string }[] = [];
  private arcs: [number, number][][] = [];

  protected setup() {
    const r = seeded(this.num("seed", 3));
    for (let i = 0; i < 7; i++) this.blips.push({ a: r() * Math.PI * 2, r: 0.25 + r() * 0.65, code: `${String.fromCharCode(65 + ((r() * 26) | 0))}-${pad((r() * 99) | 0, 2)}` });
    for (let ring = 0; ring < 2; ring++) {
      const segs: [number, number][] = [];
      let a = 0;
      while (a < Math.PI * 2 - 0.1) {
        const len = 0.08 + r() * 0.5;
        segs.push([a, Math.min(Math.PI * 2, a + len)]);
        a += len + 0.04 + r() * 0.12;
      }
      this.arcs.push(segs);
    }
    this.bootDur = 1.3;
  }

  protected persistScale() {
    return 0.7;
  }

  protected draw(k: number, _dt: number, th: Theme) {
    const { g, b, w, h, t } = this;
    const ink = toneColor(this.getAttribute("tone"), th);
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) / 2 - 22;
    const n = this.num("rings", 9);
    const kk = Math.min(1, k * 1.4);
    for (let i = 1; i <= n; i++) {
      if (i / n > kk) break;
      const rr = (i / n) * R * 0.86;
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(i * 0.85 - t * 3.2), 3);
      const p = new Path2D();
      p.arc(cx, cy, rr, 0, Math.PI * 2);
      this.stroke(g, p, i % 3 === 0 ? th.ink2 : i % 3 === 1 ? ink : th.ink4, i === n ? 1.4 : 1, 0.22 + 0.65 * pulse, "trace");
    }
    this.arcs.forEach((segs, ri) => {
      const rr = R * (0.92 + ri * 0.06);
      const rot = t * (ri ? -0.12 : 0.18);
      const p = new Path2D();
      for (const [a0, a1] of segs) {
        if (a0 / (Math.PI * 2) > kk) break;
        p.moveTo(cx + Math.cos(a0 + rot) * rr, cy + Math.sin(a0 + rot) * rr);
        p.arc(cx, cy, rr, a0 + rot, a1 + rot);
      }
      this.stroke(g, p, ri ? ink : th.ink2, ri ? 2.4 : 3.2, 0.85);
    });
    g.strokeStyle = ink;
    g.globalAlpha = 0.5;
    g.lineWidth = 1;
    g.beginPath();
    for (let d = 0; d < 360; d += 5) {
      const a = (d * Math.PI) / 180;
      const l = d % 30 === 0 ? 8 : 3;
      const r0 = R + 8;
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * (r0 + l), cy + Math.sin(a) * (r0 + l));
    }
    for (let d = 0; d < 360; d += 30) {
      const a = (d * Math.PI) / 180;
      g.moveTo(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8);
      g.lineTo(cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86);
    }
    g.globalAlpha = 0.18;
    g.stroke();
    g.globalAlpha = 1;
    if (R > 90) {
      for (let d = 0; d < 360; d += 30) {
        const a = ((d - 90) * Math.PI) / 180;
        this.text(g, pad(d, 3), cx + Math.cos(a) * (R + 13), cy + Math.sin(a) * (R + 13) - 8 * (Math.sin(a) < -0.9 ? 1 : 0), ink, 8, "center", 0.55);
      }
    }
    if (k < 0.6) return;
    const sweep = (t * 1.1) % (Math.PI * 2);
    // stepped wedges instead of a conic gradient, which Firefox and Safari rasterize slowly at this size
    const WEDGES = 10, span = 0.7;
    g.fillStyle = ink;
    for (let i = 0; i < WEDGES; i++) {
      const a0 = sweep - span + (i / WEDGES) * span;
      g.globalAlpha = 0.18 * Math.max(0.3, th.glow) * ((i + 1) / WEDGES);
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, R * 0.86, a0, a0 + span / WEDGES + 0.004);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
    const sl = new Path2D();
    sl.moveTo(cx, cy);
    sl.lineTo(cx + Math.cos(sweep) * R * 0.86, cy + Math.sin(sweep) * R * 0.86);
    this.stroke(b, sl, ink, 1.2, 0.9);
    this.blips.forEach((bl, i) => {
      const d = (sweep - bl.a + Math.PI * 4) % (Math.PI * 2);
      const e = Math.exp(-d / 1.6);
      const x = cx + Math.cos(bl.a) * bl.r * R * 0.86, y = cy + Math.sin(bl.a) * bl.r * R * 0.86;
      const color = i === 2 ? th.alert : [th.ink3, ink, th.ink4][i % 3];
      const sq = new Path2D();
      sq.rect(x - 3, y - 3, 6, 6);
      this.stroke(g, sq, color, 1.2, 0.2 + 0.8 * e);
      if (e > 0.25 && R > 70) this.text(g, bl.code, x + 7, y - 6, color, 8, "left", e);
    });
    const ch = new Path2D();
    ch.moveTo(cx - 6, cy);
    ch.lineTo(cx + 6, cy);
    ch.moveTo(cx, cy - 6);
    ch.lineTo(cx, cy + 6);
    this.stroke(g, ch, ink, 1, 0.9);
  }
}

export class VxHexnet extends VxCanvas {
  private cam = new Cam();
  private nodes: V3[] = [];
  private labels: string[] = [];
  private edges: [number, number][] = [];
  private packets: { e: number; u: number; v: number; dir: number }[] = [];
  private alerts = new Set<number>();

  protected setup() {
    const r = seeded(this.num("seed", 5));
    const key = (x: number, z: number) => `${Math.round(x * 100)}_${Math.round(z * 100)}`;
    const idx = new Map<string, number>();
    const add = (x: number, z: number) => {
      const kk = key(x, z);
      let i = idx.get(kk);
      if (i == null) {
        i = this.nodes.length;
        this.nodes.push([x, 0, z]);
        this.labels.push(String(100 + ((r() * 900) | 0)));
        idx.set(kk, i);
      }
      return i;
    };
    const es = new Set<string>();
    const s = 0.24;
    const hw = Math.sqrt(3) * s;
    for (let q = -4; q <= 4; q++) {
      for (let rr = -3; rr <= 3; rr++) {
        const cx = q * hw + (rr % 2 ? hw / 2 : 0), cz = rr * s * 1.5;
        if (Math.abs(cx) > 1.25 || Math.abs(cz) > 0.95) continue;
        const ids: number[] = [];
        for (let c = 0; c < 6; c++) {
          const a = (Math.PI / 3) * c + Math.PI / 6;
          ids.push(add(cx + Math.cos(a) * s, cz + Math.sin(a) * s));
        }
        for (let c = 0; c < 6; c++) {
          const a = ids[c], b = ids[(c + 1) % 6];
          const kk = a < b ? `${a}_${b}` : `${b}_${a}`;
          if (!es.has(kk)) {
            es.add(kk);
            this.edges.push([a, b]);
          }
        }
      }
    }
    for (let i = 0; i < 3; i++) this.alerts.add((r() * this.nodes.length) | 0);
    for (let i = 0; i < 6; i++) this.packets.push({ e: (r() * this.edges.length) | 0, u: r(), v: 0.6 + r() * 0.8, dir: 1 });
    this.bootDur = 1.2;
  }

  protected persistScale() {
    return 0.75;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const { g, b, cam, w, h, t } = this;
    cam.cx = w / 2;
    cam.cy = h / 2 + h * 0.04;
    cam.scale = Math.min(w / 2.8, h / 1.95);
    cam.pitch = 0.95;
    cam.yaw = Math.sin(t * 0.15) * 0.12;
    cam.persp = 3.2;
    const pts = this.nodes.map(([x, y, z]) => cam.p(x, y, z));
    const batch = new Batch(3, -1.2, 1.2);
    const lim = Math.floor(this.edges.length * Math.min(1, k * 1.3));
    for (let i = 0; i < lim; i++) {
      const [a, c] = this.edges[i];
      batch.seg(pts[a], pts[c]);
    }
    batch.paths.forEach((p, i) => this.stroke(g, p, th.ink2, 1.1, 0.95 - i * 0.28, "trace"));
    if (k < 0.5) return;
    pts.forEach((p, i) => {
      const near = Math.min(1, Math.max(0, (p[2] + 1.2) / 2.4));
      const isAlert = this.alerts.has(i);
      const color = isAlert ? th.alert : i % 5 === 0 ? th.ink3 : i % 5 === 2 ? th.ink4 : th.ink;
      g.fillStyle = color;
      g.globalAlpha = 0.5 + near * 0.5;
      g.beginPath();
      g.arc(p[0], p[1], isAlert ? 3 : 1.8, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      if (i % 2 === 0 || isAlert) this.text(g, this.labels[i], p[0] + 4, p[1] - 7, color, 7 + near * 3, "left", 0.35 + near * 0.6);
      if (isAlert) {
        const sq = new Path2D();
        const s = 7 + Math.sin(t * 4 + i) * 1.5;
        sq.rect(p[0] - s, p[1] - s, s * 2, s * 2);
        this.stroke(g, sq, th.alert, 1, 0.9);
      }
    });
    for (const pk of this.packets) {
      pk.u += dt * pk.v;
      if (pk.u >= 1) {
        const [, end] = this.edges[pk.e];
        const next = this.edges.map((e, i) => [e, i] as const).filter(([e, i]) => i !== pk.e && (e[0] === end || e[1] === end));
        const pick = next[(Math.random() * next.length) | 0];
        if (pick) {
          const [e, i] = pick;
          if (e[0] !== end) this.edges[i] = [e[1], e[0]];
          pk.e = i;
        }
        pk.u = 0;
      }
      const [a, c] = this.edges[pk.e];
      const pa = pts[a], pc = pts[c];
      const x = pa[0] + (pc[0] - pa[0]) * pk.u, y = pa[1] + (pc[1] - pa[1]) * pk.u;
      b.fillStyle = this.packets.indexOf(pk) % 2 ? th.ink4 : th.ink3;
      if (th.glow > 0.02) {
        const halo = new Path2D();
        halo.arc(x, y, 5.5, 0, Math.PI * 2);
        b.globalCompositeOperation = "lighter";
        b.globalAlpha = 0.22 * th.glow;
        b.fill(halo);
        b.globalCompositeOperation = "source-over";
        b.globalAlpha = 1;
      }
      const dot = new Path2D();
      dot.arc(x, y, 2.2, 0, Math.PI * 2);
      b.fill(dot);
    }
  }
}
