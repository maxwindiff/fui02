import { VxCanvas, hub, rgba, pad, type Theme } from "../../vx";
import { Iso, poly, ring } from "../iso";
import { height, HZ, KEEP, VP, VS, type Obs } from "./model";

const EX = 2.6;
/** Depth below the surface is drawn at a smaller scale than the exaggerated terrain above it. */
const DZ = 1.25;
const SPAN = 16;

/**
 * The volcano in 3D: the terrain as a wireframe, the crust beneath it as a cut-away block with depth rules, the
 * hypocentres of recent quakes inside it, and the P and S wavefronts of the latest one crossing the surface.
 */
export class SsTerrain extends VxCanvas {
  obs: Obs | null = null;
  private cam = Object.assign(new Iso(), { yaw: 0.62, pitch: 0.5 });
  private key = "";
  private drag: { x: number; yaw: number; moved: boolean } | null = null;
  private spots = new Map<string, [number, number]>();
  private hot: string | null = null;

  protected setup() {
    this.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, yaw: this.cam.yaw, moved: false };
      this.setPointerCapture(e.pointerId);
    });
    this.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        if (Math.abs(dx) > 3) this.drag.moved = true;
        if (this.drag.moved) return void (this.cam.yaw = this.drag.yaw - dx * 0.006);
      }
      const h = this.hover;
      let best: string | null = null, d = 12;
      if (h) for (const [id, [x, y]] of this.spots) {
        const dd = Math.hypot(x - h.x, y - h.y);
        if (dd < d) (d = dd), (best = id);
      }
      if (best !== this.hot) hub.setHover((this.hot = best));
    });
    this.addEventListener("pointerup", () => {
      const moved = this.drag?.moved;
      this.drag = null;
      if (!moved) hub.select(this.hot);
    });
    this.style.cursor = "crosshair";
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      const s = this.spots.get(id);
      if (!s) return null;
      const r = this.getBoundingClientRect();
      return { x: r.left + s[0], y: r.top + s[1], r: 6 };
    }));
  }

  protected draw(k: number, dt: number, th: Theme) {
    const o = this.obs;
    if (!o) return;
    const { g, b, w, h } = this;
    const c = this.cam;
    if (!this.drag) c.yaw += dt * 0.02;
    const key = `${w}:${h}`;
    if (key !== this.key) {
      this.key = key;
      const y0 = c.yaw;
      c.yaw = Math.PI / 4;
      c.fit([-SPAN, -10 * DZ, -SPAN], [SPAN, 3 * EX, SPAN], w, h, 14);
      c.yaw = y0;
    }
    c.cx = c.cz = 0;
    const reveal = Math.min(1, k * 1.2);
    const P = (x: number, y: number, z: number) => c.p(x, y * (y >= 0 ? EX : DZ), z);
    // the crust block under the terrain
    const D = -10;
    const blk = new Path2D();
    for (const [x0, z0, x1, z1] of [[-SPAN, -SPAN, SPAN, -SPAN], [SPAN, -SPAN, SPAN, SPAN], [SPAN, SPAN, -SPAN, SPAN], [-SPAN, SPAN, -SPAN, -SPAN]]) {
      const a = P(x0, D, z0), bb = P(x1, D, z1);
      blk.moveTo(a[0], a[1]), blk.lineTo(bb[0], bb[1]);
      const t = P(x0, 0, z0);
      blk.moveTo(a[0], a[1]), blk.lineTo(t[0], t[1]);
    }
    g.strokeStyle = rgba(th.ink, 0.3);
    g.lineWidth = 1;
    g.stroke(blk);
    for (let d = 2; d <= 10; d += 2) {
      g.setLineDash([2, 5]);
      g.strokeStyle = rgba(th.ink, 0.14);
      g.stroke(poly(c, [[-SPAN, -d * DZ, -SPAN], [SPAN, -d * DZ, -SPAN], [SPAN, -d * DZ, SPAN], [-SPAN, -d * DZ, SPAN], [-SPAN, -d * DZ, -SPAN]]));
      g.setLineDash([]);
      const [lx, ly] = P(SPAN, -d, SPAN);
      this.text(g, `${d} KM`, lx + 6, ly, th.ink, 7.5, "left", 0.55);
    }
    // terrain
    const N = 36;
    const lines = new Path2D();
    for (let i = 0; i <= N; i++) {
      for (const along of [0, 1]) {
        for (let j = 0; j <= N * reveal; j++) {
          const u = -SPAN + (i / N) * 2 * SPAN, v = -SPAN + (j / N) * 2 * SPAN;
          const x = along ? u : v, z = along ? v : u;
          const [px, py] = P(x, height(x, z), z);
          j ? lines.lineTo(px, py) : lines.moveTo(px, py);
        }
      }
    }
    this.stroke(g, lines, th.ink, 0.8, 0.5, "trace");
    // hypocentres, older ones fainter
    this.spots.clear();
    const lit = hub.lit;
    for (const q of o.quakes) {
      if (q.declared == null) continue;
      const age = o.t - q.t0;
      const a = Math.max(0.15, 1 - age / 400);
      const [x, y] = P(q.x, -q.depth, q.z);
      const r = 2 + q.mag * 2;
      const id = `ev:${q.id}`;
      this.spots.set(id, [x, y]);
      const hl = lit === id;
      const tone = q.mag >= 3 ? th.alert : th.ink3;
      const glow = g.createRadialGradient(x, y, 0, x, y, r * 3);
      glow.addColorStop(0, rgba(tone, 0.35 * a * th.glow));
      glow.addColorStop(1, rgba(tone, 0));
      g.fillStyle = glow;
      g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
      g.fillStyle = rgba(tone, a * (hl ? 1 : 0.75));
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      if (hl || age < 6) {
        const [ex, ey] = P(q.x, height(q.x, q.z), q.z);
        g.strokeStyle = rgba(th.ink3, 0.6);
        g.setLineDash([2, 2]);
        g.beginPath();
        g.moveTo(x, y), g.lineTo(ex, ey);
        g.stroke();
        g.setLineDash([]);
        this.text(g, `ML ${q.mag.toFixed(1)}  ${q.depth.toFixed(1)} KM`, x + r + 4, y, th.ink3, 8.5, "left", 1, "IBM Plex Mono", 600);
      }
    }
    // wavefronts of quakes still crossing the network
    for (const q of o.quakes) {
      const dtq = o.t - q.t0;
      if (dtq < 0 || dtq > 9) continue;
      for (const [v, tone, wd] of [[VP, th.ink2, 1.2], [VS, th.alert, 1.6]] as [number, string, number][]) {
        const R = v * dtq;
        if (R <= q.depth) continue;
        const rr = Math.sqrt(R * R - q.depth * q.depth);
        if (rr > SPAN * 1.3) continue;
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const x = q.x + Math.cos(a) * rr, z = q.z + Math.sin(a) * rr;
          if (Math.abs(x) > SPAN || Math.abs(z) > SPAN) {
            pts.push([NaN, 0, 0]);
            continue;
          }
          pts.push([x, height(x, z) * EX + 0.05, z]);
        }
        const path = new Path2D();
        let on = false;
        for (const p of pts) {
          if (Number.isNaN(p[0])) {
            on = false;
            continue;
          }
          const [x, y] = c.v(p);
          on ? path.lineTo(x, y) : path.moveTo(x, y);
          on = true;
        }
        this.stroke(b, path, tone, wd, Math.max(0.2, 1 - dtq / 9) * (0.5 + Math.min(0.5, q.mag / 6)));
      }
      // the rupture itself, as a pulse at the hypocentre
      if (dtq < 2) this.stroke(b, ring(c, q.x, -q.depth * DZ, q.z, 0.3 + dtq * 1.4), th.alert, 1.4, 1 - dtq / 2);
    }
    // stations
    for (const s of o.stas) {
      const [x, y] = P(s.x, s.y, s.z);
      const id = `sta:${s.code}`;
      this.spots.set(id, [x, y - 10]);
      const tone = s.offline ? th.ink4 : s.trig ? th.ink2 : th.ink3;
      const tri = new Path2D();
      tri.moveTo(x, y - 7), tri.lineTo(x + 5, y + 2), tri.lineTo(x - 5, y + 2), tri.closePath();
      g.fillStyle = s.trig ? tone : th.void;
      g.fill(tri);
      this.stroke(g, tri, tone, lit === id ? 1.6 : 1.1, 1);
      if (s.trig) this.stroke(b, ring(c, s.x, s.y * EX, s.z, 0.4 + ((o.t - s.trigAt) % 1) * 1.2), th.ink2, 1, 1 - ((o.t - s.trigAt) % 1));
      this.text(g, s.code, x + 7, y - 6, tone, 8.5, "left", lit === id ? 1 : 0.75, "Barlow Condensed", 700);
      if (s.offline) this.text(g, "NO DATA", x + 7, y + 4, th.ink4, 7, "left", 0.9);
    }
    const [sx, sy] = P(0, height(0, 0) + 0.4, 0);
    this.text(g, "HALDOR  1,912 M", sx, sy - 14, th.ink, 9, "center", 0.8, "Barlow Condensed", 700);
  }
}

/**
 * The waveform stack: the last twenty seconds from every station, one trace each, with the trigger state shaded and
 * the P and S picks marked.
 */
export class SsTraces extends VxCanvas {
  obs: Obs | null = null;
  private hot: string | null = null;
  private rows: { id: string; y: number }[] = [];

  protected setup() {
    this.addEventListener("pointermove", () => {
      const h = this.hover;
      const row = h && this.rows.find((r) => Math.abs(r.y - h.y) < 12);
      const id = row ? row.id : null;
      if (id !== this.hot) hub.setHover((this.hot = id));
    });
    this.addEventListener("pointerleave", () => this.hot && hub.setHover((this.hot = null)));
    this.addEventListener("click", () => hub.select(this.hot));
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      const r = this.rows.find((q) => q.id === id);
      if (!r) return null;
      const b = this.getBoundingClientRect();
      return { x: b.left + 40, y: b.top + r.y, r: 5 };
    }));
  }

  protected draw(k: number, _dt: number, th: Theme) {
    const o = this.obs;
    if (!o) return;
    const { g, w, h } = this;
    const n = o.stas.length, lx = 48, x1 = w - 4, top = 4, bot = h - 14;
    const rh = (bot - top) / n;
    const secs = 20, S = secs * HZ;
    const X = (back: number) => x1 - (back / S) * (x1 - lx);
    g.strokeStyle = rgba(th.ink, 0.12);
    g.lineWidth = 1;
    g.beginPath();
    for (let s = 0; s <= secs; s += 5) {
      const x = Math.round(X(s * HZ)) + 0.5;
      g.moveTo(x, top), g.lineTo(x, bot);
    }
    g.stroke();
    for (let s = 0; s <= secs; s += 5) this.text(g, s ? `-${s}S` : "NOW", X(s * HZ), bot + 8, th.ink, 7.5, "center", 0.45);
    this.rows = [];
    const lit = hub.lit;
    const reveal = Math.min(1, k * 1.3);
    o.stas.forEach((s, i) => {
      const y = top + rh * (i + 0.5);
      const id = `sta:${s.code}`;
      this.rows.push({ id, y });
      const hl = lit === id;
      const tone = s.offline ? th.ink4 : s.trig ? th.ink2 : th.ink;
      if (s.trig) {
        g.fillStyle = this.hatch(th.ink2, "diag", 5);
        g.globalAlpha = 0.25;
        g.fillRect(X((o.t - s.trigAt) * HZ), y - rh / 2 + 1, x1 - X((o.t - s.trigAt) * HZ), rh - 2);
        g.globalAlpha = 1;
      }
      if (hl) {
        g.fillStyle = rgba(th.ink4, 0.12);
        g.fillRect(0, y - rh / 2, w, rh);
      }
      this.text(g, s.code, 4, y - 3, tone, 9.5, "left", 1, "Barlow Condensed", 700);
      this.text(g, s.offline ? "----" : `${pad(s.ratio, 1, 1)}`, 4, y + 7, tone, 7.5, "left", 0.6);
      const path = new Path2D();
      const amp = rh * 0.42;
      // gain follows the tremor level, so background noise reads at a steady height and quakes clip
      const noise = (0.07 + o.unrest * 0.16) * 3;
      const step = Math.max(1, Math.floor(S / (x1 - lx) / 1.5));
      let first = true;
      for (let back = Math.floor(S * reveal); back >= 0; back -= step) {
        const idx = (s.head - 1 - back + KEEP * 2) % KEEP;
        let v = s.buf[idx];
        // keep the peak of each bucket so spikes survive the decimation
        for (let j = 1; j < step; j++) {
          const u = s.buf[(idx + j) % KEEP];
          if (Math.abs(u) > Math.abs(v)) v = u;
        }
        // gain follows each station's long-term level, so noise reads at a steady height and quakes clip
        const yy = y - Math.max(-1, Math.min(1, v / noise)) * amp;
        const x = X(back);
        first ? path.moveTo(x, yy) : path.lineTo(x, yy);
        first = false;
      }
      this.stroke(g, path, tone, hl ? 1.2 : 0.9, s.offline ? 0.4 : 0.9);
      for (const p of s.picks) {
        const x = X((o.t - p.t) * HZ);
        if (x < lx) continue;
        const c = p.kind === "P" ? th.ink2 : th.alert;
        g.fillStyle = c;
        g.fillRect(Math.round(x), y - rh / 2 + 2, 1, rh - 4);
        this.text(g, p.kind, x + 3, y - rh / 2 + 6, c, 7.5, "left", 1, "IBM Plex Mono", 600);
      }
    });
  }
}

/** The catalogue as a strip: magnitude stems above the time axis and depth below it, over the last ten minutes. */
export class SsTimeline extends VxCanvas {
  obs: Obs | null = null;
  protected still = true;
  private dots: { id: string; x: number; y: number }[] = [];
  private hot: string | null = null;

  protected setup() {
    this.addEventListener("pointermove", () => {
      const h = this.hover;
      let best: string | null = null, d = 8;
      if (h) for (const p of this.dots) {
        const dd = Math.hypot(p.x - h.x, p.y - h.y);
        if (dd < d) (d = dd), (best = p.id);
      }
      if (best !== this.hot) hub.setHover((this.hot = best));
    });
    this.addEventListener("click", () => hub.select(this.hot));
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      const p = this.dots.find((q) => q.id === id);
      if (!p) return null;
      const b = this.getBoundingClientRect();
      return { x: b.left + p.x, y: b.top + p.y, r: 4 };
    }));
  }

  protected draw(_k: number, _dt: number, th: Theme) {
    const o = this.obs;
    if (!o) return;
    const { g, w, h } = this;
    const x0 = 40, x1 = w - 8, mid = Math.round(h * 0.5) + 0.5, top = 8, bot = h - 14;
    const span = 600;
    const X = (t: number) => x1 - ((o.t - t) / span) * (x1 - x0);
    g.strokeStyle = rgba(th.ink, 0.5);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x0, mid), g.lineTo(x1, mid);
    g.stroke();
    this.text(g, "ML", 4, top + 4, th.ink, 8, "left", 0.6);
    this.text(g, "DEPTH", 4, bot - 4, th.ink, 8, "left", 0.6);
    for (let m = 1; m <= 4; m++) this.text(g, String(m), x0 - 6, mid - (m / 4) * (mid - top), th.ink, 7.5, "right", 0.45);
    for (let d = 2; d <= 8; d += 3) this.text(g, `${d}K`, x0 - 6, mid + (d / 9) * (bot - mid), th.ink, 7.5, "right", 0.45);
    for (let s = 0; s <= span; s += 60) {
      const x = Math.round(X(o.t - s)) + 0.5;
      g.strokeStyle = rgba(th.ink, 0.1);
      g.beginPath();
      g.moveTo(x, top), g.lineTo(x, bot);
      g.stroke();
      this.text(g, s ? `-${s / 60}M` : "NOW", x, h - 4, th.ink, 7.5, "center", 0.45);
    }
    this.dots = [];
    const lit = hub.lit;
    for (const q of o.quakes) {
      if (q.declared == null || o.t - q.t0 > span) continue;
      const x = X(q.t0);
      const id = `ev:${q.id}`;
      const hl = lit === id;
      const c = q.mag >= 3 ? th.alert : th.ink3;
      const ym = mid - (Math.min(4, q.mag) / 4) * (mid - top);
      g.strokeStyle = rgba(c, hl ? 1 : 0.7);
      g.beginPath();
      g.moveTo(Math.round(x) + 0.5, mid), g.lineTo(Math.round(x) + 0.5, ym);
      g.stroke();
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, ym, hl ? 3.5 : 2.2, 0, Math.PI * 2);
      g.fill();
      const yd = mid + (q.depth / 9) * (bot - mid);
      g.fillStyle = rgba(th.ink2, hl ? 1 : 0.6);
      g.fillRect(x - 1.5, yd - 1.5, 3, 3);
      this.dots.push({ id, x, y: ym });
    }
  }
}

