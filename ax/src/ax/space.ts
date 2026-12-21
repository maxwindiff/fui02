import { AxCanvas, alpha, capture, degrees, keys, pad, reducedMotion, seeded, ticker, toneColor, type Listener, type ListenOpts, type Theme } from "./core";
import type { LightCam } from "./light";

function mix(a: string, b: string, k: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** `n` colors along the stops, for height and activation ramps. */
function ramp(stops: string[], n: number) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (stops.length - 1);
    const j = Math.min(stops.length - 2, Math.floor(t));
    return mix(stops[j], stops[j + 1], t - j);
  });
}

/** Smooth 3D value noise in about [-1, 1]. */
function noise3(x: number, y: number, z: number) {
  const h = (i: number, j: number, k: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

function fbm(x: number, y: number, z: number, oct = 4) {
  let a = 0.5, s = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x * f, y * f, z * f);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}

/**
 * Base for 3D views drawn with Canvas 2D. Drag orbits the camera and the wheel zooms. While live data is on, the
 * view turns slowly and redraws at up to 30 Hz; otherwise it redraws only on interaction.
 */
export abstract class AxView3D extends AxCanvas {
  /** A wipe would slice the solids in the scene, so a scene fades up on arrival. */
  protected arrive: "wipe" | "fade" | "own" = "fade";
  protected yaw = 0.6;
  protected pitch = 0.42;
  protected dist = 4.2;
  protected zoom = 1;
  protected spin = 0.1;
  protected t = 0;
  protected dragging = false;
  // projection output, written by `pr` to avoid allocating per point
  protected px = 0;
  protected py = 0;
  protected pz = 0;
  protected ps = 0;
  /** Screen offset added to every projection, for views that center themselves after a trial projection. */
  protected offX = 0;
  protected offY = 0;
  private cy = 1;
  private sy = 0;
  private cp = 1;
  private sp = 0;
  private f = 1;
  private stop3: (() => void) | null = null;

  protected setup() {
    this.yaw = this.num("yaw", this.yaw);
    this.pitch = this.num("pitch", this.pitch);
    let last: [number, number] | null = null;
    this.cv.style.cursor = "grab";
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      last = [e.clientX, e.clientY];
      this.dragging = true;
      this.cv.style.cursor = "grabbing";
      capture(this.cv, e.pointerId);
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (!last) return;
      this.yaw += (e.clientX - last[0]) * 0.008;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + (e.clientY - last[1]) * 0.006));
      last = [e.clientX, e.clientY];
      this.invalidate();
    });
    const end = () => {
      last = null;
      this.dragging = false;
      this.cv.style.cursor = "grab";
    };
    this.cv.addEventListener("pointerup", end);
    this.cv.addEventListener("lostpointercapture", end);
    this.cv.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoom = Math.max(0.5, Math.min(3, this.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.0018 : 0.0012))));
        this.invalidate();
      },
      { passive: false },
    );
    this.setup3d();
  }

  protected setup3d(): void {}

  state(): [string, string][] {
    return [["YAW", degrees(this.yaw)], ["ALT", degrees(this.pitch)], ["ZOOM", `${this.zoom.toFixed(2)}×`], ...super.state()];
  }

  protected connected() {
    super.connected();
    let acc = 0;
    this.stop3 = ticker.add((dt) => {
      if (!this.store.s.live || reducedMotion.matches) return;
      this.t += dt;
      if (!this.dragging && !this.hasAttribute("still")) this.yaw += dt * this.spin;
      acc += dt;
      if (acc < 1 / 30) return;
      acc = 0;
      this.step(this.t);
      this.invalidate();
    });
  }

  protected disconnected() {
    super.disconnected();
    this.stop3?.();
  }

  protected step(_t: number): void {}

  protected camera(scale = 0.95) {
    this.cy = Math.cos(this.yaw);
    this.sy = Math.sin(this.yaw);
    this.cp = Math.cos(this.pitch);
    this.sp = Math.sin(this.pitch);
    this.f = Math.min(this.w, this.h * 1.25) * scale * this.zoom;
  }

  /** Projects a world point into `px`, `py` (CSS px), `pz` (toward the viewer is larger) and `ps` (px per unit). */
  protected pr(x: number, y: number, z: number, cx = this.w / 2, cyy = this.h / 2) {
    const x1 = x * this.cy + z * this.sy;
    const z1 = -x * this.sy + z * this.cy;
    const y2 = y * this.cp - z1 * this.sp;
    const z2 = y * this.sp + z1 * this.cp;
    const s = (this.f * 0.42 * this.dist) / (this.dist - z2);
    this.px = cx + this.offX + x1 * s;
    this.py = cyy + this.offY - y2 * s;
    this.pz = z2;
    this.ps = s;
  }

  /** The current camera for `Light`, with the scene's origin at (`cx`, `cy`) as in `pr()`. */
  protected lightCam(cx = this.w / 2, cy = this.h / 2): LightCam {
    return { yaw: this.yaw, pitch: this.pitch, dist: this.dist, f: this.f * 0.42 * this.dist, cx: cx + this.offX, cy: cy + this.offY };
  }

  protected hud(th: Theme, title: string, h = this.h) {
    const deg = (r: number) => (((r * 180) / Math.PI) % 360 + 360) % 360;
    this.label(`${title} · AZ ${deg(-this.yaw).toFixed(1).padStart(5, "0")}° EL ${((this.pitch * 180) / Math.PI).toFixed(1)}° R ${(this.dist / this.zoom).toFixed(2)}`, 6, 8, th.text, 7.5, "left", 0.6);
    // axis gizmo
    const ox = 22, oy = h - 20;
    const axes: [number, number, number, string, string][] = [
      [1, 0, 0, th.alert, "X"],
      [0, 1, 0, th.ok, "Y"],
      [0, 0, 1, th.s1, "Z"],
    ];
    for (const [x, y, z, c, n] of axes) {
      const x1 = x * this.cy + z * this.sy;
      const z1 = -x * this.sy + z * this.cy;
      const y2 = y * this.cp - z1 * this.sp;
      const g = this.g;
      g.strokeStyle = c;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(ox, oy);
      g.lineTo(ox + x1 * 12, oy - y2 * 12);
      g.stroke();
      this.label(n, ox + x1 * 17, oy - y2 * 17, c, 7, "center", 1, true, 700);
    }
  }
}

export interface TerrainData {
  /** Grid points per side. */
  n: number;
  /** n x n heights, row by row. */
  heights: ArrayLike<number>;
}

/** Fires `scan` each time the scan line crosses a third column, with the height profile under it. */
export interface AxTerrain {
  addEventListener(type: "scan", fn: Listener<AxTerrain, CustomEvent<{ col: number; x: number; profile: number[] }>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxTerrain, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * A heightfield rendered as a point cloud with mesh lines, a scan plane and a peak callout. It fires `scan` with
 * the height profile under the scan plane a few times a second.
 */
export class AxTerrain extends AxView3D {
  private n = 84;
  private hgt: Float32Array = new Float32Array(0);
  private buckets: number[][] = [];
  private peak = 0;
  private scan = 0;
  private lastScan = -1;

  protected setup3d() {
    if (this.hasAttribute("sample")) {
      const n = this.num("grid", 84);
      const seed = this.num("seed", 3);
      const h = new Float64Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = i / (n - 1), z = j / (n - 1);
          const ridge = 1 - Math.abs(fbm(x * 2.2 + seed, 0.3, z * 2.2, 3));
          const bump = Math.exp(-((x - 0.58) ** 2 + (z - 0.42) ** 2) / 0.02) * 0.55;
          h[j * n + i] = ridge * 0.55 + fbm(x * 5 + seed, 1.7, z * 5, 3) * 0.25 + bump;
        }
      this.data = { n, heights: h };
    }
    this.pitch = this.num("pitch", 0.55);
  }

  protected describe() {
    if (!this.hgt.length) return "Terrain, no data";
    return `Terrain on a ${this.n} by ${this.n} grid, scan at ${Math.round(this.scan * 100)}% across`;
  }

  get data(): TerrainData {
    return { n: this.n, heights: this.hgt };
  }

  /** Replaces the height grid. Heights are rescaled to 0-1 between their lowest and highest point. */
  set data(d: TerrainData) {
    const n = (this.n = d.n);
    this.hgt = new Float32Array(n * n);
    let hi = -Infinity, lo = Infinity;
    for (let k = 0; k < n * n; k++) {
      const v = d.heights[k] ?? 0;
      this.hgt[k] = v;
      hi = Math.max(hi, v);
      lo = Math.min(lo, v);
    }
    this.peak = 0;
    this.lastScan = -1;
    const B = 18;
    this.buckets = Array.from({ length: B }, () => []);
    for (let k = 0; k < n * n; k++) {
      // the stored heights are float32 while lo and hi are float64, so the lowest point can land just below 0
      this.hgt[k] = Math.max(0, Math.min(1, (this.hgt[k] - lo) / (hi - lo)));
      if (this.hgt[k] > this.hgt[this.peak]) this.peak = k;
      this.buckets[Math.min(B - 1, Math.floor(this.hgt[k] * B))].push(k);
    }
    this.invalidate();
  }

  /** Share of grid points in each of `bins` equal height bands. */
  histogram(bins: number) {
    const out = new Array(bins).fill(0);
    for (const h of this.hgt) out[Math.min(bins - 1, Math.floor(h * bins))]++;
    const max = Math.max(...out);
    return out.map((v) => v / max);
  }

  protected step(t: number) {
    this.scan = (t / 7) % 1;
    if (!this.hgt.length) return;
    const col = Math.round(this.scan * (this.n - 1));
    if (col !== this.lastScan && col % 3 === 0) {
      this.lastScan = col;
      const prof = Array.from({ length: this.n }, (_, j) => this.hgt[j * this.n + col]);
      this.dispatchEvent(new CustomEvent("scan", { detail: { col, x: this.scan, profile: prof } }));
    }
  }

  private wy(h: number) {
    return h * 0.62 - 0.28;
  }

  protected draw(th: Theme) {
    const g = this.g;
    const n = this.n;
    if (!this.hgt.length) return;
    this.camera(0.8);
    const W = (i: number) => (i / (n - 1)) * 2 - 1;
    const colors = ramp([th.s1, th.ok, th.s2, th.warn, th.alert], this.buckets.length);

    // base ring with dashed arcs and bearing ticks
    const ringY = -0.34, R = 1.32;
    g.lineWidth = 1.5;
    for (let a = 0; a < 360; a += 4) {
      if (a % 40 > 28) continue;
      const r0 = (a * Math.PI) / 180, r1 = ((a + 3.2) * Math.PI) / 180;
      this.pr(Math.cos(r0) * R, ringY, Math.sin(r0) * R);
      const x0 = this.px, y0 = this.py, z0 = this.pz;
      this.pr(Math.cos(r1) * R, ringY, Math.sin(r1) * R);
      g.strokeStyle = alpha(th.text, z0 > 0 ? 0.65 : 0.22);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(this.px, this.py);
      g.stroke();
    }
    for (let a = 0; a < 360; a += 10) {
      const r = (a * Math.PI) / 180;
      this.pr(Math.cos(r) * R * 1.03, ringY, Math.sin(r) * R * 1.03);
      const x0 = this.px, y0 = this.py;
      this.pr(Math.cos(r) * R * (a % 90 ? 1.07 : 1.11), ringY, Math.sin(r) * R * (a % 90 ? 1.07 : 1.11));
      this.hair(x0, y0, this.px, this.py, th.text, 0.4);
      if (a % 90 === 0) this.label(pad(a, 3), this.px, this.py - 6, th.text, 7.5, "center", 0.7);
    }

    // mesh lines every sixth row and column
    g.lineWidth = 1 / this.dpr;
    g.strokeStyle = alpha(th.text, 0.16);
    g.beginPath();
    for (let j = 0; j < n; j += 6) {
      for (let i = 0; i < n; i++) {
        this.pr(W(i), this.wy(this.hgt[j * n + i]), W(j));
        i ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
      }
    }
    for (let i = 0; i < n; i += 6) {
      for (let j = 0; j < n; j++) {
        this.pr(W(i), this.wy(this.hgt[j * n + i]), W(j));
        j ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
      }
    }
    g.stroke();

    // points, one fill color per height bucket
    this.buckets.forEach((idx, b) => {
      g.fillStyle = colors[b];
      g.globalAlpha = 0.55 + (b / this.buckets.length) * 0.45;
      for (const p of idx) {
        const i = p % n, j = (p / n) | 0;
        this.pr(W(i), this.wy(this.hgt[p]), W(j));
        const s = Math.max(1, Math.min(2.4, this.ps * 0.011));
        g.fillRect(this.px - s / 2, this.py - s / 2, s, s);
      }
    });
    g.globalAlpha = 1;

    // scan plane
    const col = Math.round(this.scan * (n - 1));
    const sp = new Path2D();
    for (let j = 0; j < n; j++) {
      this.pr(W(col), this.wy(this.hgt[j * n + col]) + 0.01, W(j));
      j ? sp.lineTo(this.px, this.py) : sp.moveTo(this.px, this.py);
    }
    this.line(sp, th.text, 1.2, 0.95);
    this.pr(W(col), ringY, -1);
    const bx0 = this.px, by0 = this.py;
    this.pr(W(col), ringY, 1);
    this.hair(bx0, by0, this.px, this.py, th.text, 0.5, [2, 2]);
    this.label(`SCAN X ${this.scan.toFixed(2)}`, this.px + 4, this.py + 8, th.text, 7.5, "left", 0.85, true, 700);

    // peak callout
    const pi = this.peak % n, pj = (this.peak / n) | 0;
    this.pr(W(pi), this.wy(1), W(pj));
    const ax = this.px, ay = this.py;
    g.strokeStyle = th.alert;
    g.lineWidth = 1;
    g.strokeRect(Math.round(ax) - 3.5, Math.round(ay) - 3.5, 7, 7);
    const lx = ax + 28, ly = ay - 34;
    this.hair(ax + 3, ay - 3, lx, ly, th.alert, 0.9);
    this.hair(lx, ly, lx + 92, ly, th.alert, 0.9);
    this.label("PEAK · SECTOR 66217", lx + 2, ly - 7, th.alert, 7.5, "left", 1, false, 700);
    this.label(`H 0.982  X ${pad(pi, 3)}  Z ${pad(pj, 3)}`, lx + 2, ly + 7, th.text, 7.5, "left", 0.8);

    // height legend
    const lgx = this.w - 14, lgy = 22, lgh = Math.min(140, this.h - 60);
    colors.forEach((c, b) => {
      g.fillStyle = c;
      g.fillRect(lgx, lgy + lgh - ((b + 1) / colors.length) * lgh, 5, lgh / colors.length - 0.5);
    });
    for (const v of [0, 0.5, 1]) this.label(v.toFixed(1), lgx - 4, lgy + lgh - v * lgh, th.text, 7, "right", 0.6);

    this.hud(th, `GRID ${n}×${n}`);
  }
}

export interface GeoSite {
  lat: number;
  lon: number;
  label: string;
  tone: string;
}

export interface GlobeData {
  sites: GeoSite[];
  /** Great-circle routes as pairs of site indices. */
  routes: [number, number][];
}

/**
 * A wireframe globe with land points, sites and great-circle routes from `data`, and an inclined orbit. `sample`
 * places six sites.
 */
export class AxGlobe extends AxView3D {
  private land: number[] = [];
  private sites: GeoSite[] = [];

  protected describe() {
    return `Globe with ${this.sites.length} sites: ${this.sites.map((s) => s.label).join(", ")}`;
  }
  private routes: [number, number][] = [];

  get data(): GlobeData {
    return { sites: this.sites, routes: this.routes };
  }

  set data(d: GlobeData) {
    this.sites = d.sites;
    this.routes = d.routes;
    this.invalidate();
  }

  protected setup3d() {
    if (this.hasAttribute("sample"))
      this.data = {
        sites: [
          { lat: 51, lon: 0, label: "HUB A-07", tone: "s1" },
          { lat: 35, lon: 139, label: "NODE B-12", tone: "s1" },
          { lat: -33, lon: 151, label: "SITE C-03", tone: "alert" },
          { lat: 40, lon: -74, label: "RELAY D-41", tone: "s1" },
          { lat: 1, lon: 103, label: "DEPOT E-09", tone: "s2" },
          { lat: -23, lon: -46, label: "ARRAY F-22", tone: "s4" },
        ],
        routes: [
          [0, 1],
          [0, 3],
          [2, 4],
          [3, 5],
          [1, 4],
          [0, 4],
        ],
      };
    this.spin = 0.16;
    this.pitch = this.num("pitch", 0.35);
    // a closer camera makes the near hemisphere bulge past the silhouette circle
    this.dist = 10;
    const N = 6000;
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const a = golden * i;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (fbm(x * 1.6 + 3, y * 1.6, z * 1.6, 4) > -0.02) this.land.push(x, y, z);
    }
  }

  private vec(lat: number, lon: number, r = 1): [number, number, number] {
    const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
    return [Math.cos(la) * Math.cos(lo) * r, Math.sin(la) * r, -Math.cos(la) * Math.sin(lo) * r];
  }

  protected draw(th: Theme) {
    const g = this.g;
    this.camera(0.82);
    this.pr(0, 0, 0);
    const cx = this.px, cy = this.py, rad = this.ps;

    const halo = g.createRadialGradient(cx, cy, rad * 0.9, cx, cy, rad * 1.25);
    halo.addColorStop(0, alpha(th.accent, 0.16 * (0.4 + th.glow)));
    halo.addColorStop(1, alpha(th.accent, 0));
    g.fillStyle = halo;
    g.fillRect(cx - rad * 1.3, cy - rad * 1.3, rad * 2.6, rad * 2.6);
    g.fillStyle = alpha(th.void, 0.6);
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.fill();

    // graticule, front and back as separate paths
    const front = new Path2D(), back = new Path2D();
    const seg = (pts: [number, number, number][]) => {
      let prevF: boolean | null = null;
      for (const [x, y, z] of pts) {
        this.pr(x, y, z);
        const f = this.pz > 0;
        const path = f ? front : back;
        if (f !== prevF) path.moveTo(this.px, this.py);
        else path.lineTo(this.px, this.py);
        prevF = f;
      }
    };
    for (let lat = -75; lat <= 75; lat += 15) seg(Array.from({ length: 73 }, (_, i) => this.vec(lat, i * 5)));
    for (let lon = 0; lon < 360; lon += 15) seg(Array.from({ length: 37 }, (_, i) => this.vec(-90 + i * 5, lon)));
    g.lineWidth = 1 / this.dpr;
    g.strokeStyle = alpha(th.accent, 0.1);
    g.stroke(back);
    g.strokeStyle = alpha(th.accent, 0.3);
    g.stroke(front);

    // land points on the near side
    g.fillStyle = alpha(th.text, 0.75);
    const L = this.land;
    for (let i = 0; i < L.length; i += 3) {
      this.pr(L[i], L[i + 1], L[i + 2]);
      if (this.pz < 0.05) continue;
      const s = 1.1 + this.pz * 1.1;
      g.fillRect(this.px - s / 2, this.py - s / 2, s, s);
    }
    g.strokeStyle = alpha(th.accent, 0.7);
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.stroke();

    // routes
    const ph = (this.t / 4) % 1;
    this.routes.forEach(([a, b], ri) => {
      const A = this.vec(this.sites[a].lat, this.sites[a].lon), B = this.vec(this.sites[b].lat, this.sites[b].lon);
      const dot = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
      const om = Math.acos(Math.max(-1, Math.min(1, dot)));
      const pts: [number, number, number, boolean][] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const k0 = Math.sin((1 - t) * om) / Math.sin(om), k1 = Math.sin(t * om) / Math.sin(om);
        const lift = 1 + Math.sin(t * Math.PI) * om * 0.12;
        this.pr((A[0] * k0 + B[0] * k1) * lift, (A[1] * k0 + B[1] * k1) * lift, (A[2] * k0 + B[2] * k1) * lift);
        pts.push([this.px, this.py, t, this.pz > -0.25]);
      }
      const fp = new Path2D();
      let open = false;
      for (const [x, y, , vis] of pts) {
        if (vis) open ? fp.lineTo(x, y) : fp.moveTo(x, y);
        open = vis;
      }
      this.line(fp, th.s3, 1, 0.75);
      const q = pts[Math.round(((ph + ri * 0.17) % 1) * 40)];
      if (q[3]) {
        g.fillStyle = th.s3;
        g.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3);
      }
    });

    // sites
    for (const s of this.sites) {
      const [x, y, z] = this.vec(s.lat, s.lon);
      this.pr(x, y, z);
      if (this.pz < 0) continue;
      const bx = this.px, by = this.py;
      this.pr(x * 1.14, y * 1.14, z * 1.14);
      const c = toneColor(s.tone, th);
      this.hair(bx, by, this.px, this.py, c, 0.9);
      g.strokeStyle = c;
      g.lineWidth = 1;
      g.strokeRect(Math.round(bx) - 2.5, Math.round(by) - 2.5, 5, 5);
      const right = this.px >= cx;
      const tx = this.px + (right ? 5 : -5);
      this.font(7.5, false, 600);
      const tw = g.measureText(s.label).width;
      const x0 = right ? tx : tx - tw - 8;
      g.fillStyle = alpha(th.void, 0.85);
      g.fillRect(x0, this.py - 7, tw + 8, 14);
      g.fillStyle = c;
      g.fillRect(right ? x0 : x0 + tw + 6, this.py - 7, 2, 14);
      this.label(s.label, x0 + (right ? 5 : 3), this.py, s.tone === "alert" ? th.alert : th.text, 7.5, "left", 1, false, 600);
    }

    // inclined orbit with satellites
    const inc = 0.62, R = 1.32;
    const orbit = (a: number): [number, number, number] => [Math.cos(a) * R, Math.sin(a) * R * Math.sin(inc), Math.sin(a) * R * Math.cos(inc)];
    const op = new Path2D(), ob = new Path2D();
    let pf: boolean | null = null;
    for (let i = 0; i <= 120; i++) {
      const [x, y, z] = orbit((i / 120) * Math.PI * 2);
      this.pr(x, y, z);
      const f = this.pz > 0 || Math.hypot(this.px - cx, this.py - cy) > rad;
      const p = f ? op : ob;
      f === pf ? p.lineTo(this.px, this.py) : p.moveTo(this.px, this.py);
      pf = f;
    }
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    g.strokeStyle = alpha(th.s2, 0.2);
    g.stroke(ob);
    g.strokeStyle = alpha(th.s2, 0.75);
    g.stroke(op);
    g.setLineDash([]);
    for (let k = 0; k < 3; k++) {
      const [x, y, z] = orbit(this.t * 0.35 + (k * Math.PI * 2) / 3);
      this.pr(x, y, z);
      if (this.pz < 0 && Math.hypot(this.px - cx, this.py - cy) < rad) continue;
      g.fillStyle = th.s2;
      g.fillRect(this.px - 2.5, this.py - 2.5, 5, 5);
      this.label(`SAT-0${k + 1}`, this.px + 6, this.py - 5, th.s2, 7, "left", 0.9, true, 700);
    }

    const subLon = ((((-this.yaw * 180) / Math.PI) % 360) + 540) % 360 - 180;
    this.hud(th, `SUBPT ${Math.abs((this.pitch * 180) / Math.PI).toFixed(1)}${this.pitch >= 0 ? "N" : "S"} ${Math.abs(subLon).toFixed(1).padStart(5, "0")}${subLon >= 0 ? "E" : "W"}`);
  }
}

export type Prim =
  | { kind: "box"; c: [number, number, number]; s: [number, number, number] }
  | { kind: "cyl"; c: [number, number, number]; r: number; h: number; seg?: number }
  | { kind: "rod"; a: [number, number, number]; b: [number, number, number] };

export interface Part {
  code: string;
  name: string;
  dim: string;
  tone: string;
  lift: number;
  prims: Prim[];
}

/**
 * An exploded assembly drawn as depth-cued wireframe, with part callouts and a dimension line. Set `data` to the
 * parts, bottom first. `sample` shows a five-part sensor mast.
 */
export class AxSchematic extends AxView3D {
  private parts: Part[] = [];

  protected describe() {
    return `Exploded assembly of ${this.parts.length} parts: ${this.parts.map((p) => p.code).join(", ")}`;
  }

  get data(): Part[] {
    return this.parts;
  }

  set data(parts: Part[]) {
    this.parts = parts;
    this.invalidate();
  }

  private static SAMPLE: Part[] = [
    { code: "P-01", name: "Base plate", dim: "240×240×12 MM", tone: "s1", lift: -0.3, prims: [{ kind: "box", c: [0, -0.62, 0], s: [1.5, 0.08, 1.5] }] },
    { code: "P-02", name: "Bearing ring", dim: "Ø180 × 16 MM", tone: "s1", lift: -0.08, prims: [{ kind: "cyl", c: [0, -0.42, 0], r: 0.62, h: 0.1, seg: 40 }, { kind: "cyl", c: [0, -0.42, 0], r: 0.48, h: 0.1, seg: 40 }] },
    { code: "P-03", name: "Core housing", dim: "120×120×80 MM", tone: "s2", lift: 0.12, prims: [{ kind: "box", c: [0, -0.08, 0], s: [0.8, 0.5, 0.8] }, { kind: "box", c: [0, -0.08, 0], s: [0.86, 0.06, 0.86] }] },
    { code: "P-04", name: "Sensor head", dim: "Ø64 × 40 MM", tone: "s4", lift: 0.34, prims: [{ kind: "cyl", c: [0, 0.3, 0], r: 0.3, h: 0.22, seg: 28 }, { kind: "cyl", c: [0, 0.43, 0], r: 0.16, h: 0.05, seg: 20 }] },
    { code: "P-05", name: "Antenna mast", dim: "L 140 MM", tone: "s3", lift: 0.55, prims: [{ kind: "rod", a: [0, 0.46, 0], b: [0, 1.0, 0] }, { kind: "rod", a: [-0.12, 0.86, 0], b: [0.12, 0.86, 0] }, { kind: "rod", a: [0, 0.86, -0.12], b: [0, 0.86, 0.12] }] },
  ];
  private explode = 1;

  protected setup3d() {
    if (this.hasAttribute("sample")) this.parts = AxSchematic.SAMPLE;
    this.spin = 0.12;
    this.pitch = this.num("pitch", 0.38);
  }

  protected step(t: number) {
    this.explode = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.45));
  }

  private edges(p: Prim, dy: number): [number, number, number, number, number, number][] {
    const out: [number, number, number, number, number, number][] = [];
    if (p.kind === "rod") {
      out.push([p.a[0], p.a[1] + dy, p.a[2], p.b[0], p.b[1] + dy, p.b[2]]);
    } else if (p.kind === "box") {
      const [cx, cy, cz] = p.c, [sx, sy, sz] = p.s.map((v) => v / 2);
      const v = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [cx + a * sx, cy + dy + b * sy, cz + c * sz])));
      const pairs = [
        [0, 1], [2, 3], [4, 5], [6, 7],
        [0, 2], [1, 3], [4, 6], [5, 7],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      for (const [a, b] of pairs) out.push([v[a][0], v[a][1], v[a][2], v[b][0], v[b][1], v[b][2]]);
    } else {
      const n = p.seg ?? 32;
      const [cx, cy, cz] = p.c;
      for (const yy of [cy + dy - p.h / 2, cy + dy + p.h / 2])
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
          out.push([cx + Math.cos(a0) * p.r, yy, cz + Math.sin(a0) * p.r, cx + Math.cos(a1) * p.r, yy, cz + Math.sin(a1) * p.r]);
        }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        out.push([cx + Math.cos(a) * p.r, cy + dy - p.h / 2, cz + Math.sin(a) * p.r, cx + Math.cos(a) * p.r, cy + dy + p.h / 2, cz + Math.sin(a) * p.r]);
      }
    }
    return out;
  }

  protected draw(th: Theme) {
    const g = this.g;
    this.camera(0.66);
    const ox = this.w * 0.4;
    this.offY = -this.h * 0.15;

    // floor grid
    g.lineWidth = 1 / this.dpr;
    for (let i = -6; i <= 6; i++) {
      const a = (i / 6) * 1.2;
      for (const [x0, z0, x1, z1] of [
        [a, -1.2, a, 1.2],
        [-1.2, a, 1.2, a],
      ]) {
        this.pr(x0, -0.95, z0, ox);
        const sx = this.px, sy = this.py;
        this.pr(x1, -0.95, z1, ox);
        g.strokeStyle = alpha(th.accent, i === 0 ? 0.25 : 0.1);
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(this.px, this.py);
        g.stroke();
      }
    }

    // center axis
    this.pr(0, -0.95, 0, ox);
    const ax0 = [this.px, this.py];
    this.pr(0, 1.35, 0, ox);
    this.hair(ax0[0], ax0[1], this.px, this.py, th.text, 0.35, [4, 3]);

    const anchors: { y: number; x: number; part: Part }[] = [];
    for (const part of this.parts) {
      const dy = part.lift * this.explode;
      const c = toneColor(part.tone, th);
      let rx = -Infinity, ry = 0;
      for (const prim of part.prims) {
        for (const [x0, y0, z0, x1, y1, z1] of this.edges(prim, dy)) {
          this.pr(x0, y0, z0, ox);
          const sx = this.px, sy = this.py, d0 = this.pz;
          this.pr(x1, y1, z1, ox);
          const depth = (d0 + this.pz) / 2;
          g.strokeStyle = c;
          g.globalAlpha = 0.25 + Math.max(0, Math.min(1, (depth + 0.9) / 1.8)) * 0.7;
          g.lineWidth = prim.kind === "rod" ? 1.4 : 1;
          g.beginPath();
          g.moveTo(sx, sy);
          g.lineTo(this.px, this.py);
          g.stroke();
          if (sx > rx) (rx = sx), (ry = sy);
          if (this.px > rx) (rx = this.px), (ry = this.py);
        }
      }
      g.globalAlpha = 1;
      anchors.push({ x: rx, y: ry, part });
    }

    // bolt holes on the base plate
    for (const [bx, bz] of [
      [-0.6, -0.6],
      [0.6, -0.6],
      [-0.6, 0.6],
      [0.6, 0.6],
    ]) {
      this.pr(bx, -0.58 + this.parts[0].lift * this.explode, bz, ox);
      g.strokeStyle = alpha(th.s1, 0.8);
      g.beginPath();
      g.arc(this.px, this.py, 2.5, 0, Math.PI * 2);
      g.stroke();
    }

    // dimension line along the base plate's front edge
    const dy0 = this.parts[0].lift * this.explode;
    this.pr(-0.75, -0.66 + dy0, 0.95, ox);
    const d0x = this.px, d0y = this.py;
    this.pr(0.75, -0.66 + dy0, 0.95, ox);
    this.hair(d0x, d0y, this.px, this.py, th.text, 0.7);
    for (const [x, y] of [
      [d0x, d0y],
      [this.px, this.py],
    ]) {
      g.fillStyle = th.text;
      g.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    this.label("240.00", (d0x + this.px) / 2, (d0y + this.py) / 2 + 8, th.text, 7.5, "center", 0.85, true, 700);

    // callouts, stacked in a column on the right
    const col = this.w - 128;
    anchors.sort((a, b) => a.y - b.y);
    const gap = Math.min(42, (this.h - 40) / anchors.length);
    anchors.forEach((a, i) => {
      const ty = 26 + i * gap;
      const c = toneColor(a.part.tone, th);
      this.hair(a.x + 2, a.y, col - 18, a.y, c, 0.55);
      this.hair(col - 18, a.y, col - 6, ty, c, 0.55);
      this.hair(col - 6, ty, col, ty, c, 0.55);
      g.fillStyle = c;
      g.fillRect(Math.round(a.x) - 1.5, Math.round(a.y) - 1.5, 3, 3);
      g.fillRect(col, ty - 9, 2, 26);
      this.label(a.part.code, col + 6, ty - 3, c, 7.5, "left", 1, true, 700);
      this.label(a.part.name.toUpperCase(), col + 36, ty - 3, th.text, 7.5, "left", 1, false, 600);
      this.label(a.part.dim, col + 6, ty + 9, th.text, 7, "left", 0.6);
    });
    this.label(`EXPLODE ${(this.explode * 100).toFixed(0).padStart(3, "0")}%`, 6, 20, th.s2, 7.5, "left", 0.9, true, 700);
    this.hud(th, "ASSY SX-7");
  }
}

export interface Arch {
  name: string;
  layers: number;
  heads: number;
  kvHeads: number;
  dModel: number;
  dFF: number;
  vocab: number;
  ctx: number;
  norm: string;
  act: string;
  pos: string;
  params: string;
}

export const ARCHS: Record<string, Arch> = {
  gpt2: { name: "GPT-2 small", layers: 12, heads: 12, kvHeads: 12, dModel: 768, dFF: 3072, vocab: 50257, ctx: 1024, norm: "LayerNorm", act: "GELU", pos: "Learned abs", params: "124M" },
  llama3: { name: "Llama 3 8B", layers: 32, heads: 32, kvHeads: 8, dModel: 4096, dFF: 14336, vocab: 128256, ctx: 8192, norm: "RMSNorm", act: "SwiGLU", pos: "RoPE θ 500k", params: "8.0B" },
};

/** Fires `layer` with the index of a clicked layer. */
export interface AxNetwork {
  addEventListener(type: "layer", fn: Listener<AxNetwork, CustomEvent<number>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxNetwork, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * A decoder-only transformer laid out along x: token embedding, one slab per layer (attention heads, then the MLP),
 * the residual stream underneath, and the output head. A forward-pass pulse runs through the layers while live data
 * is on. Hover a slab for its shape; click it to fire `layer` with its index.
 */
export class AxNetwork extends AxView3D {
  arch: Arch = ARCHS.gpt2;
  private act: Float32Array[] = [];
  private pulse = 0;
  private hoverLayer = -1;
  selected = 3;
  private centers: { x: number; y: number }[] = [];

  static observedAttributes = ["arch"];

  attributeChangedCallback() {
    this.arch = ARCHS[this.str("arch", "gpt2")] ?? ARCHS.gpt2;
    this.build();
    this.selected = Math.min(this.selected, this.arch.layers - 1);
    this.invalidate();
  }

  protected setup3d() {
    // the slabs face along x, so a turning camera would pass through edge-on views; the forward pulse carries the motion
    this.spin = 0;
    this.yaw = this.num("yaw", -0.44);
    this.pitch = this.num("pitch", 0.22);
    this.dist = 8;
    this.build();
    this.cv.addEventListener("pointermove", () => {
      if (!this.hover) return;
      let best = -1, bd = 30;
      this.centers.forEach((c, i) => {
        const d = Math.abs(c.x - this.hover!.x);
        if (d < bd) (bd = d), (best = i);
      });
      if (best !== this.hoverLayer) {
        this.hoverLayer = best;
        this.invalidate();
      }
    });
    const pick = (i: number) => {
      this.selected = i;
      this.dispatchEvent(new CustomEvent("layer", { detail: i, bubbles: true }));
      this.invalidate();
    };
    this.cv.addEventListener("click", () => this.hoverLayer >= 0 && pick(this.hoverLayer));
    keys(this, {
      ArrowLeft: () => pick(Math.max(0, this.selected - 1)),
      ArrowRight: () => pick(Math.min(this.arch.layers - 1, this.selected + 1)),
      Home: () => pick(0),
      End: () => pick(this.arch.layers - 1),
    });
  }

  private build() {
    const cells = this.arch.heads + this.arch.kvHeads + this.mlpCells();
    if (!this.hasAttribute("sample")) {
      this.act = Array.from({ length: this.arch.layers }, () => new Float32Array(cells));
      return;
    }
    const r = seeded(this.arch.layers * 7 + 1);
    this.act = Array.from({ length: this.arch.layers }, () => Float32Array.from({ length: cells }, () => r() ** 1.6));
  }

  /**
   * 0-1 activity per cell, one array per layer. Each layer has a cell per query head, then per KV head, then the
   * MLP cells.
   */
  protected describe() {
    const a = this.arch;
    return `${a.name} transformer, ${a.layers} layers of ${a.heads} heads, layer ${this.selected} selected`;
  }

  get activations(): Float32Array[] {
    return this.act;
  }

  set activations(a: Float32Array[]) {
    this.act = a;
    this.invalidate();
  }

  private mlpCells() {
    return Math.round((this.arch.dFF / this.arch.dModel) * 8);
  }

  protected step(t: number) {
    this.pulse = ((t * this.arch.layers) / 6) % (this.arch.layers + 4) - 2;
  }

  private quad(x: number, y0: number, y1: number, z0: number, z1: number, fill: string | null, stroke: string | null, a = 1) {
    const g = this.g;
    g.beginPath();
    this.pr(x, y0, z0);
    g.moveTo(this.px, this.py);
    this.pr(x, y1, z0);
    g.lineTo(this.px, this.py);
    this.pr(x, y1, z1);
    g.lineTo(this.px, this.py);
    this.pr(x, y0, z1);
    g.lineTo(this.px, this.py);
    g.closePath();
    g.globalAlpha = a;
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = 1 / this.dpr;
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  protected draw(th: Theme) {
    const g = this.g;
    const A = this.arch;
    const span = A.layers > 16 ? 6.6 : 4.2;
    this.camera((0.86 * 4.2) / span);
    const x0 = -span / 2;
    const dx = span / (A.layers + 3);
    this.offX = this.offY = 0;
    this.pr(x0, 0, 0);
    const ax0 = this.px, ay0 = this.py;
    this.pr(x0 + dx * (A.layers + 2), 0, 0);
    this.offX = this.w / 2 - (ax0 + this.px) / 2;
    this.offY = this.h / 2 - (ay0 + this.py) / 2;
    const heat = ramp([th.band, th.s1, th.s2, th.warn], 12);
    const hc = (v: number) => heat[Math.min(11, Math.max(0, Math.floor(v * 12)))];
    const env = (i: number) => Math.exp(-((i - this.pulse) ** 2) / 1.2);

    // residual stream
    const rs = new Path2D();
    this.pr(x0 - dx * 0.4, -0.72, 0);
    rs.moveTo(this.px, this.py);
    this.pr(x0 + dx * (A.layers + 2.4), -0.72, 0);
    rs.lineTo(this.px, this.py);
    this.line(rs, th.s3, 2, 0.8);
    this.label("RESIDUAL d=" + A.dModel, this.px + 6, this.py, th.s3, 7.5, "left", 0.8, true, 700);

    // embedding
    const ex = x0;
    const ev = env(-1);
    for (let k = 0; k < 14; k++) {
      const y0 = -0.6 + k * 0.09;
      for (let m = 0; m < 4; m++) this.quad(ex, y0, y0 + 0.08, -0.2 + m * 0.1, -0.11 + m * 0.1, hc(0.2 + ev * 0.6 * (((k * 7 + m * 3) % 5) / 5)), null, 0.9);
    }
    this.quad(ex, -0.62, 0.66, -0.22, 0.2, null, alpha(th.text, 0.6));
    this.pr(ex, 0.72, 0);
    this.label("WTE", this.px, this.py - 12, th.text, 7.5, "center", 1, false, 700);
    this.label(`${A.vocab.toLocaleString("en-US")}×${A.dModel}`, this.px, this.py - 2, th.text, 7, "center", 0.6);

    // layers back to front: sort slab order by depth of their centers
    const order = Array.from({ length: A.layers }, (_, i) => i);
    const depth = order.map((i) => {
      this.pr(x0 + dx * (i + 1.5), 0, 0);
      return this.pz;
    });
    order.sort((a, b) => depth[a] - depth[b]);
    this.centers = [];
    // heads sit in a narrow, tall card so that neighbouring layers overlap as little as possible
    const hcols = A.heads >= 24 ? 4 : 2;
    const hrows = Math.ceil(A.heads / hcols);
    const mc = this.mlpCells();
    for (const i of order) {
      const x = x0 + dx * (i + 1.5);
      const e = env(i);
      const sel = i === this.selected, hov = i === this.hoverLayer;
      const act = this.act[i];
      const edge = sel ? th.accent : hov ? th.text : alpha(th.text, 0.35);
      // attention heads on a YZ grid
      const ax = x - dx * 0.22;
      const cell = 0.95 / hrows;
      const z0 = (-hcols * cell) / 2;
      this.quad(ax, -0.38, -0.35 + hrows * cell + 0.02, z0 - 0.03, z0 + hcols * cell + 0.02, alpha(th.void, 0.88), edge, sel || hov ? 1 : 0.7);
      for (let h = 0; h < A.heads; h++) {
        const r = Math.floor(h / hcols), c = h % hcols;
        const y = -0.35 + r * cell, z = z0 + c * cell;
        this.quad(ax, y, y + cell * 0.84, z, z + cell * 0.84, hc(act[h] * (0.25 + e * 0.75)), null, 0.95);
      }
      // grouped KV heads sit behind the query heads
      if (A.kvHeads < A.heads) {
        const kc = (hcols * cell) / (A.kvHeads / 2);
        for (let k = 0; k < A.kvHeads; k++) {
          const zz = z0 + (k % (A.kvHeads / 2)) * kc, yy = -0.52 + Math.floor(k / (A.kvHeads / 2)) * 0.07;
          this.quad(ax, yy, yy + 0.05, zz, zz + kc * 0.8, alpha(th.s2, 0.3 + e * 0.6), null, 1);
        }
      }
      // MLP: taller plane, d_ff / d_model wider in cells
      const mx = x + dx * 0.22;
      const mr = Math.ceil(mc / 2);
      const mh = 1.2 / mr;
      this.quad(mx, -0.57, -0.55 + mr * mh + 0.02, -0.13, 0.13, alpha(th.void, 0.88), edge, sel || hov ? 1 : 0.7);
      for (let m = 0; m < mc; m++) {
        const r = Math.floor(m / 2), c = m % 2;
        const y = -0.55 + r * mh, z = -0.11 + c * 0.115;
        this.quad(mx, y, y + mh * 0.78, z, z + 0.1, hc(act[A.heads + A.kvHeads + m] * (0.2 + e * 0.8)), null, 0.92);
      }
      // norm taps from the residual stream
      for (const tx of [ax - dx * 0.08, mx - dx * 0.08]) {
        this.pr(tx, -0.72, 0);
        const bx = this.px, by = this.py;
        this.pr(tx, -0.57, 0);
        this.hair(bx, by, this.px, this.py, th.s3, 0.5);
        g.fillStyle = th.s3;
        g.fillRect(bx - 2, by - 2, 4, 4);
      }
      this.pr(x, -0.86, 0);
      this.centers[i] = { x: this.px, y: this.py };
      const every = A.layers > 16 ? 4 : 1;
      if (i % every === 0 || sel || hov) this.label(`L${pad(i, 2)}`, this.px, this.py, sel ? th.accent : th.text, 7.5, "center", sel || hov ? 1 : 0.6, true, 700);
    }

    // final norm and LM head
    const hx = x0 + dx * (A.layers + 2);
    for (let k = 0; k < 12; k++) this.quad(hx, -0.55 + k * 0.1, -0.47 + k * 0.1, -0.15, 0.15, hc(0.15 + env(A.layers) * 0.7 * ((k * 5) % 7) / 7), null, 0.9);
    this.quad(hx, -0.57, 0.65, -0.17, 0.17, null, alpha(th.text, 0.6));
    this.pr(hx, 0.72, 0);
    this.label("LM HEAD", this.px, this.py - 12, th.text, 7.5, "center", 1, false, 700);
    this.label(`${A.norm.toUpperCase()} → SOFTMAX`, this.px, this.py - 2, th.text, 7, "center", 0.6);

    // pulse marker on the residual stream
    if (this.pulse > -1 && this.pulse < A.layers + 1) {
      this.pr(x0 + dx * (this.pulse + 1.5), -0.72, 0);
      g.fillStyle = th.warn;
      g.fillRect(this.px - 3, this.py - 3, 6, 6);
    }

    if (this.hoverLayer >= 0 && this.hover) {
      const i = this.hoverLayer;
      const c = this.centers[i];
      const lines = [`LAYER ${pad(i, 2)} · ${A.name.toUpperCase()}`, `ATTN ${A.heads}H × ${A.dModel / A.heads}${A.kvHeads < A.heads ? ` · KV ${A.kvHeads}` : ""}`, `MLP ${A.dFF} · ${A.act.toUpperCase()}`, `NORM ${A.norm.toUpperCase()}`];
      const w = 150, x = Math.min(this.w - w - 4, c.x + 10), y = 18;
      g.fillStyle = alpha(th.void, 0.9);
      g.fillRect(x, y, w, 52);
      g.fillStyle = th.accent;
      g.fillRect(x, y, 2, 52);
      lines.forEach((s, k) => this.label(s, x + 7, y + 8 + k * 12, k ? th.text : th.accent, 7.5, "left", k ? 0.8 : 1, true, k ? 500 : 700));
    }
    this.hud(th, `${A.name.toUpperCase()} · ${A.layers}L`);
  }
}
