import { AxCanvas, AxView3D, alpha, el, fmt, setText, solid, store, type Theme, type AxTable, type Column, hub, within, markRow, noteTag, panelTabs, type Analyzer, type Job, stepFor, stepTicks } from "../ax";

interface Pass { k: number; t0: number; t_end?: number; psi_dig: number; psi_truck: number; swing: number; u: number; bank: number; fill: number; spill: number; relief: number; peak: number; hard: number; cycle: number }
interface Ev { t: number; kind: string; pass: number; v?: number; joint?: string; phase?: string; hard?: boolean }
interface Dump { t: number; pass: number; u: number; w: number; v: number }
interface Frame { t: number; phase: string; pass: number; q: number[]; cmd: number[]; tau: number[]; bar: number[]; tip: number[]; fill: number; payload: number; truck: number; base: number[] }
interface Truck { id: string; spot: number[]; yaw: number; late: boolean; base: number[]; tram: boolean; arrive: number; leave: number; payload: number; passes: Pass[]; dumps: Dump[]; events: Ev[]; frames: Frame[]; cuts: number[][] }
interface Doc {
  mujoco: string;
  machine: { model: string; L: number[]; pin: number[]; width: number; rated: number; relief: number; tau_max: Record<string, number> };
  truck: { model: string; rated: number; body: number[]; top: number };
  rock: number[];
  terrain: { x0: number; y0: number; cell: number; nx: number; ny: number; h: number[] };
  dt: number;
  trucks: Truck[];
}

export const sim = { doc: null as unknown as Doc, trucks: [] as Truck[], ep: 0, f: 0, pos: 0, playing: true, speed: 4 };
const E = () => sim.trucks[sim.ep];
const F = () => E().frames[Math.min(sim.f, E().frames.length - 1)];
const D = () => sim.doc;
const JOINTS = ["SWING", "BOOM", "STICK", "BUCKET"];

function refresh() {
  for (const n of document.querySelectorAll("sm-scene, sm-time, sm-joints")) (n as AxCanvas).invalidate();
  document.dispatchEvent(new Event("sm-frame"));
}

function seek(f: number) {
  sim.f = Math.max(0, Math.min(E().frames.length - 1, Math.round(f)));
  sim.pos = sim.f;
}

function mix(a: string, b: string, k: number) {
  const pa = parseInt(a.slice(1, 7), 16), pb = parseInt(b.slice(1, 7), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

const deg = (r: number) => (r * 180) / Math.PI;

/* terrain ---------------------------------------------------------------------------------------------------- */

/**
 * The lidar heightfield at the current frame. Each truck starts from the ground the previous truck left, and its
 * cut list moves the ground forward frame by frame. `age` holds the time each cell last changed in this truck.
 */
const terr = { cur: new Float32Array(0), age: new Float32Array(0), starts: [] as Float32Array[], ep: -1, f: -1, ci: 0 };

function startOf(ep: number): Float32Array {
  if (terr.starts[ep]) return terr.starts[ep];
  let h: Float32Array;
  if (ep === 0) {
    const t = D().terrain;
    h = new Float32Array(t.nx * t.ny);
    let v = 0;
    t.h.forEach((d, i) => (h[i] = (v += d) / 100));
  } else {
    h = startOf(ep - 1).slice();
    for (const [, c, v] of sim.trucks[ep - 1].cuts) h[c] = v / 100;
  }
  terr.starts[ep] = h;
  return h;
}

function terrainNow() {
  const e = E();
  if (terr.ep !== sim.ep || sim.f < terr.f) {
    terr.cur = startOf(sim.ep).slice();
    terr.age = new Float32Array(terr.cur.length).fill(-1e9);
    terr.ci = 0;
    terr.ep = sim.ep;
  }
  const cuts = e.cuts;
  while (terr.ci < cuts.length && cuts[terr.ci][0] <= sim.f) {
    const [fi, c, v] = cuts[terr.ci++];
    terr.cur[c] = v / 100;
    terr.age[c] = e.frames[fi].t;
  }
  terr.f = sim.f;
  return terr;
}

/* meshes ----------------------------------------------------------------------------------------------------- */

type V = [number, number, number];
interface Mesh { p: V[]; f: number[][]; e: [number, number][] }
type Layer = "shell" | "core" | "glass" | "hyd" | "sensor" | "load";
type FrameId = "base" | "upper" | "boom" | "stick" | "bucket" | "truck";
interface Lbl { name: string; sub?: () => string; at: V }
interface Part { frame: FrameId; mesh: Mesh; layer: Layer; label?: Lbl }

function mesh(p: V[], f: number[][], e?: [number, number][]): Mesh {
  if (!e) {
    const seen = new Set<string>();
    e = [];
    for (const fc of f)
      fc.forEach((a, i) => {
        const b = fc[(i + 1) % fc.length];
        const k = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (!seen.has(k)) (seen.add(k), e!.push([a, b]));
      });
  }
  return { p, f, e };
}

function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
  const p: V[] = [];
  for (const z of [z0, z1]) for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) p.push([x, y, z]);
  return mesh(p, [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]);
}

/** A side profile in x-z extruded across y. */
function prismY(prof: [number, number][], y0: number, y1: number) {
  const n = prof.length;
  const p: V[] = [...prof.map(([x, z]) => [x, y0, z] as V), ...prof.map(([x, z]) => [x, y1, z] as V)];
  const f = [prof.map((_, i) => i), prof.map((_, i) => n + i)];
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return mesh(p, f);
}

/** A footprint in x-y extruded up z. */
function prismZ(prof: [number, number][], z0: number, z1: number) {
  const n = prof.length;
  const p: V[] = [...prof.map(([x, y]) => [x, y, z0] as V), ...prof.map(([x, y]) => [x, y, z1] as V)];
  const f = [prof.map((_, i) => i), prof.map((_, i) => n + i)];
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return mesh(p, f);
}

/** A cylinder along an axis. Only the end rings and four lines along it are drawn as edges. */
function cyl(axis: "x" | "y" | "z", c: V, r: number, len: number, n = 14) {
  const p: V[] = [];
  for (const s of [-len / 2, len / 2])
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r;
      p.push(axis === "x" ? [c[0] + s, c[1] + u, c[2] + v] : axis === "y" ? [c[0] + u, c[1] + s, c[2] + v] : [c[0] + u, c[1] + v, c[2] + s]);
    }
  const f = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => n + i)];
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  const e: [number, number][] = [];
  for (let i = 0; i < n; i++) e.push([i, (i + 1) % n], [n + i, n + ((i + 1) % n)]);
  for (let k = 0; k < 4; k++) e.push([Math.round((k * n) / 4), n + Math.round((k * n) / 4)]);
  return mesh(p, f, e);
}

/** A box section swept through stations (u, w, height, breadth) in a plane frame, as for a boom or stick. */
function loft(st: [number, number, number, number][]) {
  const p: V[] = [];
  st.forEach(([u, w, h, b], i) => {
    const a = st[Math.max(0, i - 1)], c = st[Math.min(st.length - 1, i + 1)];
    let du = c[0] - a[0], dw = c[1] - a[1];
    const l = Math.hypot(du, dw) || 1;
    du /= l;
    dw /= l;
    const nu = -dw * (h / 2), nw = du * (h / 2);
    p.push([u - nu, -b / 2, w - nw], [u - nu, b / 2, w - nw], [u + nu, b / 2, w + nw], [u + nu, -b / 2, w + nw]);
  });
  const f = [[0, 1, 2, 3]];
  for (let i = 0; i + 1 < st.length; i++) {
    const a = i * 4, b = a + 4;
    f.push([a, a + 1, b + 1, b], [a + 1, a + 2, b + 2, b + 1], [a + 2, a + 3, b + 3, b + 2], [a + 3, a, b, b + 3]);
  }
  const k = (st.length - 1) * 4;
  f.push([k, k + 1, k + 2, k + 3]);
  return mesh(p, f);
}

let parts: Part[] = [];

function buildParts() {
  const P: Part[] = [];
  const add = (frame: FrameId, m: Mesh, layer: Layer, label?: Lbl) => P.push({ frame, mesh: m, layer, label });
  const fr = () => F();
  const track: [number, number][] = [[-2.75, 0.4], [-2.4, 0], [2.4, 0], [2.75, 0.4], [2.45, 1.0], [-2.45, 1.0]];
  add("base", prismY(track, 1.0, 1.75), "shell");
  add("base", prismY(track, -1.75, -1.0), "shell");
  for (const y of [1.375, -1.375]) {
    for (const x of [-2.3, 2.3]) add("base", cyl("y", [x, y, 0.52], 0.42, 0.55), "core");
    for (const x of [-1.5, -0.75, 0, 0.75, 1.5]) add("base", cyl("y", [x, y, 0.18], 0.14, 0.5, 8), "core");
  }
  add("base", box(-1.3, 1.3, -1.0, 1.0, 0.55, 1.15), "shell");
  add("base", cyl("z", [0, 0, 1.22], 1.05, 0.15, 24), "core", { name: "TURRET", sub: () => `${deg(fr().q[0]).toFixed(1)}°`, at: [-1.05, 0, 1.22] });
  add("upper", box(-2.4, 1.6, -1.6, 1.6, 1.3, 1.55), "shell");
  add("upper", prismZ([[-2.4, -1.6], [-3.1, -1.55], [-3.55, -1.0], [-3.7, 0], [-3.55, 1.0], [-3.1, 1.55], [-2.4, 1.6]], 1.35, 2.55), "shell");
  add("upper", box(-2.4, -0.3, -1.6, 0.35, 1.55, 2.75), "shell");
  add("upper", box(-2.15, -1.0, -1.15, -0.05, 1.65, 2.45), "core");
  add("upper", box(-2.38, -2.22, -1.45, 0.25, 1.6, 2.65), "core");
  add("upper", cyl("x", [-0.75, -0.6, 1.95], 0.22, 0.6, 12), "core");
  add("upper", box(-0.3, 0.75, -1.6, -0.85, 1.55, 2.6), "shell");
  add("upper", box(0.75, 1.6, -1.6, -0.9, 1.55, 2.35), "shell");
  add("upper", cyl("z", [0.15, -0.4, 1.85], 0.25, 0.6, 12), "core");
  add("upper", box(0.0, 0.6, -0.35, 0.3, 1.55, 1.95), "core");
  add("upper", prismY([[0.1, 1.55], [1.8, 1.55], [2.05, 2.25], [1.85, 3.35], [0.1, 3.35]], 0.55, 1.6), "glass");
  add("upper", box(0.5, 1.05, 0.85, 1.35, 1.6, 2.25), "core");
  add("upper", cyl("z", [1.55, 1.1, 3.43], 0.1, 0.16, 10), "sensor");
  add("upper", cyl("z", [-3.0, 1.05, 2.7], 0.06, 0.3, 6), "sensor");
  add("upper", cyl("z", [-3.0, -1.05, 2.7], 0.06, 0.3, 6), "sensor");
  add("upper", box(0.55, 1.25, -0.55, 0.55, 1.55, 2.3), "shell");
  add("boom", loft([[0, 0, 0.55, 0.75], [1.6, 0.75, 0.9, 0.75], [3.4, 1.15, 1.0, 0.75], [5.4, 0.75, 0.8, 0.7], [7.0, 0, 0.5, 0.65]]), "shell", { name: "BOOM", sub: () => `${deg(fr().q[1]).toFixed(1)}°`, at: [3.4, 0.38, 1.65] });
  add("stick", loft([[-1.0, 0.5, 0.45, 0.6], [-0.2, 0.1, 0.8, 0.62], [1.6, 0, 0.62, 0.58], [3.35, 0, 0.42, 0.52]]), "shell", { name: "STICK", sub: () => `${deg(fr().q[2]).toFixed(1)}°`, at: [1.6, 0.3, 0.3] });
  add("stick", box(2.9, 3.4, -0.2, 0.2, 0.3, 0.6), "core");
  const bucket: [number, number][] = [[-0.1, -0.25], [0.05, 0.45], [0.45, 0.85], [1.05, 0.95], [1.55, 0.6], [1.85, 0.0]];
  add("bucket", prismY(bucket, -0.9, 0.9), "shell", { name: "BUCKET", sub: () => `${deg(fr().q[3]).toFixed(1)}°`, at: [1.05, 0.9, 0.95] });
  for (const v of [-0.72, -0.36, 0, 0.36, 0.72]) add("bucket", box(1.72, 1.98, v - 0.06, v + 0.06, -0.06, 0.06), "core");
  add("bucket", box(-0.25, 0.15, -0.22, 0.22, 0.3, 0.62), "core");
  // truck: John Deere 460E, origin at the articulation joint on the ground
  const T = (m: Mesh, layer: Layer, label?: Lbl) => add("truck", m, layer, label);
  T(box(0.0, 4.6, -0.55, 0.55, 0.8, 1.3), "core");
  T(prismY([[2.5, 1.2], [4.6, 1.25], [4.6, 2.3], [2.6, 2.55]], -1.15, 1.15), "shell");
  T(box(2.8, 4.2, -0.6, 0.6, 1.35, 2.2), "core");
  T(prismY([[0.7, 1.35], [2.55, 1.35], [2.65, 2.5], [2.45, 3.75], [0.8, 3.75]], -1.25, 0.95), "glass");
  T(box(-0.5, 0.6, -0.5, 0.5, 0.75, 1.55), "core");
  T(box(-6.3, -0.5, -0.6, 0.6, 0.85, 1.3), "core");
  for (const x of [3.6, -3.1, -4.85])
    for (const y of [1.45, -1.45]) {
      T(cyl("y", [x, y, 0.85], 0.85, 0.75, 16), "shell");
      T(cyl("y", [x, y, 0.85], 0.4, 0.8, 10), "core");
    }
  T(prismY([[-6.4, 1.95], [-0.7, 1.75], [-0.45, 3.4], [-0.9, 3.55], [-6.55, 3.3]], -1.7, 1.7), "shell");
  parts = P;
}

/* 3d scene --------------------------------------------------------------------------------------------------- */

interface Face { z: number; xy: number[]; layer: Layer; a: number }

/**
 * The site in 3D: the lidar point cloud, a heading ring around the excavator, and the excavator and truck as
 * layered wireframes. Exterior shells are pale and translucent, internals and hydraulics draw in the fourth series
 * ink, glass and sensors in the third. Faces sort back to front so the translucent fills stack.
 */
export class SimScene extends AxView3D {
  private faces: Face[] = [];
  private edges: { xy: number[]; layer: Layer; a: number }[] = [];
  private labels: { x: number; y: number; name: string; sub: string; layer: Layer }[] = [];

  protected setup3d() {
    this.spin = 0;
    this.yaw = 1.15;
    this.pitch = 0.5;
    this.dist = 4.5;
    this.zoom = 1.05;
    this.setAttribute("still", "");
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !sim.trucks.length) return null;
      let w: V | null = null;
      if (id === "rock") w = [D().rock[0], D().rock[1], 1.5];
      else if (id === "tip") w = F().tip as V;
      else if (id === `truck:${sim.ep}`) w = this.world("truck", [-3.3, 0, 3.4]);
      if (!w) return null;
      const rc = this.cv.getBoundingClientRect();
      this.cam();
      this.P(w[0], w[1], w[2]);
      const p = { x: rc.left + this.px, y: rc.top + this.py };
      return within(this, p) ? p : null;
    });
  }

  private cam() {
    this.camera(0.9);
  }

  private P(x: number, y: number, z: number) {
    const b = F().base;
    this.pr((x - b[0] - 3.0) / 11, (z - 1.2) / 11, -(y - 3.0) / 11);
  }

  private fade(pz: number) {
    return store.s.sceneDepth ? Math.max(0.28, Math.min(1, 0.6 + pz * 0.9)) : 1;
  }

  /** Maps a point in a frame to world coordinates for the current frame. */
  private world(frame: FrameId, p: V): V {
    const fr = F(), d = D();
    if (frame === "truck") {
      const c = Math.cos(E().yaw), s = Math.sin(E().yaw);
      return [fr.truck + p[0] * c - p[1] * s, E().spot[1] + p[0] * s + p[1] * c, p[2]];
    }
    const [bx, bz] = fr.base;
    if (frame === "base") return [bx + p[0], p[1], bz + p[2]];
    const psi = fr.q[0], c = Math.cos(psi), s = Math.sin(psi);
    let r: number, z: number, y = p[1];
    if (frame === "upper") (r = p[0], z = p[2]);
    else {
      const [L1, L2] = d.machine.L;
      let or = d.machine.pin[0], oz = d.machine.pin[1], a = fr.q[1];
      if (frame !== "boom") {
        or += L1 * Math.cos(a);
        oz += L1 * Math.sin(a);
        a += fr.q[2];
        if (frame === "bucket") {
          or += L2 * Math.cos(a);
          oz += L2 * Math.sin(a);
          a += fr.q[3];
        }
      }
      r = or + p[0] * Math.cos(a) - p[2] * Math.sin(a);
      z = oz + p[0] * Math.sin(a) + p[2] * Math.cos(a);
    }
    if (frame === "upper") return [bx + r * c - y * s, r * s + y * c, bz + z];
    return [bx + r * c - y * s, r * s + y * c, bz + z];
  }

  private emit(pts: V[], m: Mesh, layer: Layer) {
    const xy: number[] = [], zs: number[] = [];
    for (const w of pts) {
      this.P(w[0], w[1], w[2]);
      xy.push(this.px, this.py);
      zs.push(this.pz);
    }
    for (const fc of m.f) {
      let z = 0;
      const f: number[] = [];
      for (const i of fc) {
        z += zs[i];
        f.push(xy[i * 2], xy[i * 2 + 1]);
      }
      z /= fc.length;
      this.faces.push({ z, xy: f, layer, a: this.fade(z) });
    }
    for (const [a, b] of m.e) this.edges.push({ xy: [xy[a * 2], xy[a * 2 + 1], xy[b * 2], xy[b * 2 + 1]], layer, a: this.fade((zs[a] + zs[b]) / 2) });
  }

  /** A hydraulic cylinder between two world points: a wide barrel and a thin rod. */
  private hyd(a: V, b: V, r: number) {
    const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L = Math.hypot(...d);
    const u: V = [d[0] / L, d[1] / L, d[2] / L];
    const ref: V = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const n1: V = [u[1] * ref[2] - u[2] * ref[1], u[2] * ref[0] - u[0] * ref[2], u[0] * ref[1] - u[1] * ref[0]];
    const nl = Math.hypot(...n1);
    n1.forEach((_, i) => (n1[i] /= nl));
    const n2: V = [u[1] * n1[2] - u[2] * n1[1], u[2] * n1[0] - u[0] * n1[2], u[0] * n1[1] - u[1] * n1[0]];
    const tube = (s0: number, s1: number, rr: number) => {
      const n = 8, pts: V[] = [];
      for (const s of [s0, s1])
        for (let i = 0; i < n; i++) {
          const t = (i / n) * Math.PI * 2, cc = Math.cos(t) * rr, ss = Math.sin(t) * rr;
          pts.push([a[0] + u[0] * s + n1[0] * cc + n2[0] * ss, a[1] + u[1] * s + n1[1] * cc + n2[1] * ss, a[2] + u[2] * s + n1[2] * cc + n2[2] * ss]);
        }
      const m = cyl("x", [0, 0, 0], 1, 1, n);
      this.emit(pts, m, "hyd");
    };
    tube(0, L * 0.58, r);
    tube(L * 0.55, L, r * 0.45);
  }

  protected draw(th: Theme) {
    if (!sim.trucks.length) return;
    if (!parts.length) buildParts();
    const g = this.g;
    const fr = F(), d = D();
    const S = store.s;
    this.cam();
    if (S.sceneLidar) this.lidar(th);
    if (S.sceneRing) this.ring(th);
    this.rock(th);

    this.faces = [];
    this.edges = [];
    this.labels = [];
    for (const pt of parts) {
      if (!S.sceneCore && (pt.layer === "core" || pt.layer === "hyd")) continue;
      const pts = pt.mesh.p.map((p) => this.world(pt.frame, p));
      this.emit(pts, pt.mesh, pt.layer);
      if (pt.label) {
        const w = this.world(pt.frame, pt.label.at);
        this.P(w[0], w[1], w[2]);
        this.labels.push({ x: this.px, y: this.py, name: pt.label.name, sub: pt.label.sub?.() ?? "", layer: pt.layer });
      }
    }
    if (S.sceneCore) {
      for (const y of [-0.55, 0.55]) this.hyd(this.world("upper", [1.55, y, 1.65]), this.world("boom", [2.7, y, 0.1]), 0.16);
      this.hyd(this.world("boom", [3.5, 0, 1.75]), this.world("stick", [-0.95, 0, 0.62]), 0.17);
      this.hyd(this.world("stick", [0.4, 0, 0.5]), this.world("stick", [3.05, 0, 0.62]), 0.14);
      for (const y of [-1.0, 1.0]) this.hyd(this.world("truck", [-0.9, y, 1.1]), this.world("truck", [-2.6, y, 1.95]), 0.13);
    }
    this.bucketLoad(fr.fill / d.machine.rated);
    this.heap(th);

    this.faces.sort((a, b) => a.z - b.z);
    const tone = (l: Layer) => (l === "shell" ? th.text : l === "glass" || l === "sensor" ? th.s3 : l === "load" ? th.warn : th.s4);
    const fillA: Record<Layer, number> = { shell: 0.045, core: 0.035, glass: 0.07, hyd: 0.0175, sensor: 0.2, load: 0.22 };
    const lineA: Record<Layer, number> = { shell: 0.5, core: 0.375, glass: 0.55, hyd: 0.2, sensor: 0.95, load: 0.7 };
    // faces stay flat tints on a print palette, since stacked halftone screens turn the models into noise
    if (S.sceneGlass)
      solid(g, () => {
        for (const f of this.faces) {
          g.beginPath();
          g.moveTo(f.xy[0], f.xy[1]);
          for (let i = 2; i < f.xy.length; i += 2) g.lineTo(f.xy[i], f.xy[i + 1]);
          g.closePath();
          g.fillStyle = alpha(tone(f.layer), fillA[f.layer] * f.a);
          g.fill();
        }
      });
    g.lineWidth = 1;
    for (const layer of ["shell", "glass", "core", "load", "hyd", "sensor"] as Layer[]) {
      const buckets = [0.35, 0.55, 0.75, 1].map(() => new Path2D());
      for (const ed of this.edges) {
        if (ed.layer !== layer) continue;
        const k = ed.a < 0.45 ? 0 : ed.a < 0.65 ? 1 : ed.a < 0.85 ? 2 : 3;
        buckets[k].moveTo(ed.xy[0], ed.xy[1]);
        buckets[k].lineTo(ed.xy[2], ed.xy[3]);
      }
      buckets.forEach((p, k) => {
        g.strokeStyle = alpha(tone(layer), lineA[layer] * [0.35, 0.55, 0.75, 1][k]);
        g.stroke(p);
      });
    }
    if (S.sceneTrail) this.trail(th);
    // tip bracket
    this.P(fr.tip[0], fr.tip[1], fr.tip[2]);
    this.bracket(this.px, this.py, hub.isLit("tip") ? th.accent : alpha(th.text, 0.8), "TIP");
    if (S.sceneLabels) this.callouts(th);
    this.readouts(th);
  }

  /** The bucket tip's path over the last 4 s, fading with age. */
  private trail(th: Theme) {
    const g = this.g;
    const fs = E().frames, f = sim.f, n = 40;
    const xy: number[] = [];
    for (let i = Math.max(0, f - n); i <= f; i++) {
      const tp = fs[i].tip;
      this.P(tp[0], tp[1], tp[2]);
      xy.push(this.px, this.py, f - i);
    }
    const buckets = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let i = 3; i < xy.length; i += 3) {
      const b = Math.min(3, Math.floor((xy[i + 2] / n) * 4));
      buckets[b].moveTo(xy[i - 3], xy[i - 2]);
      buckets[b].lineTo(xy[i], xy[i + 1]);
    }
    g.lineWidth = 1.25;
    buckets.forEach((p, b) => {
      g.strokeStyle = alpha(th.s3, 0.85 - b * 0.22);
      g.stroke(p);
    });
    g.lineWidth = 1;
  }

  private bracket(x: number, y: number, c: string, code: string) {
    const g = this.g;
    g.strokeStyle = c;
    g.lineWidth = 1;
    g.beginPath();
    for (const sx of [-1, 1]) {
      g.moveTo(x + sx * 7, y - 6);
      g.lineTo(x + sx * 9, y - 6);
      g.lineTo(x + sx * 9, y + 6);
      g.lineTo(x + sx * 7, y + 6);
    }
    g.stroke();
    this.label(code, x + 12, y - 7, c, 6.5, "left", 0.8);
  }

  /** The material in the bucket, as a mound inside the bucket profile that grows with the fill. */
  private bucketLoad(k: number) {
    if (k <= 0.02) return;
    const s = Math.min(1.15, k);
    const prof: [number, number][] = [[0.1, 0.35], [0.45, 0.72], [1.05, 0.8], [1.5, 0.5], [1.72, 0.06], [1.2, -0.12 - 0.35 * s], [0.55, -0.18 - 0.3 * s], [0.05, -0.05]];
    const sc: [number, number][] = prof.map(([u, w]) => [u, w > 0 ? w : w * s]);
    const m = prismY(sc.map(([u, w]) => [u, 0.85 - (0.85 - w) * Math.min(1, s)] as [number, number]), -0.82, 0.82);
    this.emit(m.p.map((p) => this.world("bucket", p)), m, "load");
  }

  /** The payload in the truck body: one mound per dump, at the spot along the body where it landed. */
  private heap(th: Theme) {
    const e = E(), fr = F(), d = D();
    const [bx0, bx1, hw] = d.truck.body;
    const ds = e.dumps.filter((x) => x.t <= fr.t);
    if (!ds.length) return;
    const nx = 14, ny = 7;
    const floor = 1.95;
    const pts: V[] = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = bx0 + 0.2 + (i / (nx - 1)) * (bx1 - bx0 - 0.5), y = -hw + 0.15 + (j / (ny - 1)) * (2 * hw - 0.3);
        let h = 0;
        for (const dm of ds) {
          const cx = bx0 + dm.u * (bx1 - bx0), cy = dm.w * hw;
          const vol = Math.min(1, (fr.t - dm.t) / 1.2) * dm.v;
          h += (vol / (2 * Math.PI * 1.5 * 1.1)) * Math.exp(-((x - cx) ** 2) / (2 * 1.5 ** 2) - ((y - cy) ** 2) / (2 * 1.1 ** 2));
        }
        pts.push([x, y, Math.min(d.truck.top + 0.7, floor + h * 1.15)]);
      }
    const f: number[][] = [];
    for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) f.push([j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i]);
    const m = mesh(pts, f);
    this.emit(pts.map((p) => this.world("truck", p)), m, "load");
    void th;
  }

  /** The heightfield as lidar returns: points colored by height, with recent cuts and the scan sweep brightened. */
  private lidar(th: Theme) {
    const g = this.g;
    const t = D().terrain;
    const T = terrainNow();
    const fr = F();
    const nb = 10, nf = 5;
    // Dots are batched by height x fade bucket, so depth cueing is graded per bucket
    // instead of dropping every dot past a threshold (which cut a hard hole in the terrain).
    const bins = Array.from({ length: nb }, () => Array.from({ length: nf }, () => new Path2D()));
    const hot = Array.from({ length: nf }, () => new Path2D());
    const sz = Math.max(1.1, 1.25 * this.zoom * (this.w / 900));
    for (let iy = 0; iy < t.ny; iy++)
      for (let ix = 0; ix < t.nx; ix++) {
        const c = iy * t.nx + ix;
        const hsh = Math.imul(c, 2654435761) >>> 0;
        const x = t.x0 + (ix + 0.5 + ((hsh & 1023) / 1023 - 0.5) * 0.8) * t.cell, y = t.y0 + (iy + 0.5 + (((hsh >> 10) & 1023) / 1023 - 0.5) * 0.8) * t.cell, h = T.cur[c];
        this.P(x, y, h);
        const px = this.px - sz / 2, py = this.py - sz / 2;
        if (px < -4 || py < -4 || px > this.w + 4 || py > this.h + 4) continue;
        const k = Math.max(0, Math.min(nb - 1, Math.floor(((h + 0.6) / 5.4) * nb)));
        const fz = this.fade(this.pz);
        const fb = Math.max(0, Math.min(nf - 1, Math.floor(((fz - 0.28) / 0.72) * nf)));
        if (store.s.sceneCuts && fr.t - T.age[c] < 30) {
          hot[fb].rect(px - 0.3, py - 0.3, sz + 0.6, sz + 0.6);
          continue;
        }
        bins[k][fb].rect(px, py, sz, sz);
      }
    // on a light ground the series inks are too pale for single-pixel dots, so they are pulled toward the text
    // color. A print palette grades from the text ink to the second series ink instead, as two overprinted inks would.
    const ink = (k: number) => (th.print ? mix(th.text, th.s2, k) : th.light ? mix(mix(th.s3, th.s4, k), th.text, 0.35) : mix(th.s3, th.s4, k));
    solid(g, () => {
      bins.forEach((row, k) => {
        const ha = 0.6 + 0.4 * (k / (nb - 1));
        row.forEach((p, fb) => {
          g.fillStyle = alpha(ink(k / (nb - 1)), ha * (0.45 + (fb / (nf - 1)) * 0.55));
          g.fill(p);
        });
      });
      hot.forEach((p, fb) => {
        g.fillStyle = alpha(th.warn, 0.45 + (fb / (nf - 1)) * 0.55);
        g.fill(p);
      });
    });
  }

  /** The heading ring around the swing axis: a thick band, degree ticks and labels, and heading markers. */
  private ring(th: Theme) {
    const g = this.g;
    const o = 0.75;
    const fr = F();
    const [bx, bz] = fr.base;
    const at = (a: number, r: number) => (this.P(bx + Math.cos(a) * r, Math.sin(a) * r, bz + 0.05), [this.px, this.py] as const);
    const N = 120;
    g.beginPath();
    for (let i = 0; i <= N; i++) {
      const [x, y] = at((i / N) * Math.PI * 2, 10.5);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    for (let i = N; i >= 0; i--) {
      const [x, y] = at((i / N) * Math.PI * 2, 10.85);
      g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = alpha(th.s4, 0.26 * o);
    g.fill("evenodd");
    g.strokeStyle = alpha(th.s4, 0.7 * o);
    g.lineWidth = 1;
    g.stroke();
    g.beginPath();
    for (let dgr = 0; dgr < 360; dgr += 10) {
      const a = (dgr * Math.PI) / 180;
      const [x0, y0] = at(a, 11.1);
      const [x1, y1] = at(a, dgr % 30 ? 11.3 : 11.6);
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
    }
    g.strokeStyle = alpha(th.text, 0.4 * o);
    g.stroke();
    for (let dgr = 0; dgr < 360; dgr += 30) {
      const [x, y] = at((dgr * Math.PI) / 180, 12.2);
      this.label(String((360 - dgr) % 360).padStart(3, "0"), x, y, th.text, 7, "center", 0.55 * o);
    }
    const mark = (a: number, c: string, r0: number, r1: number) => {
      const [x0, y0] = at(a, r0), [x1, y1] = at(a, r1);
      g.strokeStyle = c;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.lineWidth = 1;
    };
    const ps = E().passes.find((p) => p.k === fr.pass);
    if (ps) {
      mark(ps.psi_dig, alpha(th.s3, o), 10.3, 11.6);
      mark(ps.psi_truck, alpha(th.ok, o), 10.3, 11.6);
    }
    if (store.s.sceneTrail)
      for (let k = 4; k >= 1; k--) {
        const past = E().frames[Math.max(0, sim.f - k * 2)];
        if (Math.abs(past.q[0] - fr.q[0]) > 0.004) mark(past.q[0], alpha(th.text, (0.5 - k * 0.1) * o), 10.15, 11.65);
      }
    mark(fr.q[0], alpha(th.text, o), 10.0, 11.8);
    const [hx, hy] = at(fr.q[0], 9.5);
    this.label(`${((360 - deg(fr.q[0])) % 360).toFixed(1).padStart(5, "0")}°`, hx, hy, th.text, 7.5, "center", 0.9 * o);
  }

  private rock(th: Theme) {
    const [cx, cy, r] = D().rock;
    const g = this.g;
    const lit = hub.isLit("rock");
    g.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      const T = terrainNow(), t = D().terrain;
      const ix = Math.max(0, Math.min(t.nx - 1, Math.floor((x - t.x0) / t.cell))), iy = Math.max(0, Math.min(t.ny - 1, Math.floor((y - t.y0) / t.cell)));
      this.P(x, y, T.cur[iy * t.nx + ix] + 0.1);
      i ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
    }
    g.setLineDash([3, 3]);
    g.strokeStyle = alpha(th.alert, lit ? 0.95 : 0.45);
    g.lineWidth = lit ? 1.5 : 1;
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    const b = F().base, aw = Math.atan2(cy, cx - b[0]);
    this.P(cx + Math.cos(aw) * (r + 1.5), cy + Math.sin(aw) * (r + 1.5), 4.8);
    this.label("HARD GROUND", this.px, this.py, th.alert, 7.5, "center", lit ? 1 : 0.6);
    this.label("8× HARDNESS", this.px, this.py + 9, th.alert, 6.5, "center", lit ? 0.8 : 0.4);
    const mk = hub.mark("rock");
    if (mk?.notes.length) noteTag(g, th, mk.notes.join(" "), this.px, this.py + 20, mk.sev, "left", lit);
  }

  /** Pale component callouts: a marker on the part, an elbow leader and a two-line label, stacked per side. */
  private callouts(th: Theme) {
    const g = this.g;
    const k = store.s.scale;
    const gap = 20 * k;
    const sides = [[], this.labels];
    const col = [0, Math.min(this.w - 90, Math.max(...this.labels.map((l) => l.x)) + 50)];
    sides.forEach((ls, si) => {
      ls.sort((a, b) => a.y - b.y);
      const ys = ls.map((l) => l.y - 10);
      for (let it = 0; it < 40; it++)
        for (let i = 1; i < ys.length; i++) {
          const o = ys[i - 1] + gap - ys[i];
          if (o > 0) (ys[i - 1] -= o / 2, ys[i] += o / 2);
        }
      ls.forEach((l, i) => {
        const ty = ys[i];
        const tx = col[si];
        const c = l.layer === "shell" ? th.text : l.layer === "glass" || l.layer === "sensor" ? th.s3 : l.layer === "load" ? th.warn : th.s4;
        g.strokeStyle = alpha(c, 0.45);
        g.beginPath();
        g.moveTo(l.x, l.y);
        g.lineTo(tx, ty + 4);
        g.lineTo(tx + (si ? 70 : -70) * k, ty + 4);
        g.stroke();
        g.fillStyle = alpha(c, 0.9);
        g.beginPath();
        g.moveTo(l.x, l.y - 2.5);
        g.lineTo(l.x + 2.5, l.y);
        g.lineTo(l.x, l.y + 2.5);
        g.lineTo(l.x - 2.5, l.y);
        g.closePath();
        g.fill();
        const ax = si ? tx + 1 : tx - 1;
        this.label(l.name, ax, ty - 2, th.text, 7.5, si ? "left" : "right", 0.62, false, 600);
        if (l.sub) this.label(l.sub, ax, ty + 9, c, 6.5, si ? "left" : "right", 0.55);
      });
    });
  }

  private readouts(th: Theme) {
    const fr = F(), e = E();
    const n = e.passes.length;
    this.hud(th, `${e.id} · PASS ${fr.pass >= 0 ? fr.pass + 1 : "–"}/${n} · ${fr.phase.toUpperCase()} · T ${fr.t.toFixed(1)}s`);
    this.label("352", 8, 40, th.text, 30, "left", 0.78, false, 300);
    this.label("CAT", 62, 32, th.text, 8, "left", 0.5, false, 600);
    this.label(`${D().truck.model.toUpperCase()} · ${D().trucks.length} TRUCKS`, 62, 44, th.text, 7, "left", 0.4);
    const box = (x: number, k: string, v: string, c: string) => {
      const y = 40;
      this.label(k, x, y - 12, c, 6.5, "left", 0.7, true, 600);
      this.label(`> ${v} <`, x, y + 2, th.text, 13, "left", 0.9, false, 400);
    };
    box(this.w - 250, "SWING", `${((360 - deg(fr.q[0])) % 360).toFixed(1)}°`, th.s4);
    box(this.w - 140, "PAYLOAD", `${fr.payload.toFixed(1)} T`, th.warn);
  }

  protected step() {
    if (!sim.playing) return;
    const n = E().frames.length;
    sim.pos = Math.min(n - 1, sim.pos + (sim.speed * 10) / 30);
    sim.f = Math.floor(sim.pos);
    if (sim.f >= n - 1) sim.playing = false;
    refresh();
  }
}

/* timeline: phases, passes, events, bucket, payload, pressure ----------------------------------------------- */

export class SimTime extends AxCanvas {
  private L = 70;
  private hubRev = 0;

  protected setup() {
    this.listen(hub, "change", () => {
      this.hubRev++;
      this.invalidate();
    });
    hub.anchor((id) => {
      if (!this.isConnected || !sim.trucks.length) return null;
      const rc = this.cv.getBoundingClientRect();
      let p: { x: number; y: number } | null = null;
      if (id.startsWith("ev:")) {
        const [ep, k] = id.slice(3).split(":").map(Number);
        if (ep !== sim.ep || !E().events[k]) return null;
        p = { x: rc.left + this.x(E().events[k].t), y: rc.top + 38 };
      } else if (id.startsWith("pass:")) {
        const [ep, k] = id.slice(5).split(":").map(Number);
        const ps = ep === sim.ep ? E().passes[k] : null;
        if (!ps) return null;
        p = { x: rc.left + this.x(ps.t0 + ps.cycle / 2), y: rc.top + 22 };
      }
      return p && within(this, p) ? p : null;
    });
    const go = (e: PointerEvent) => {
      const t = ((e.offsetX - this.L) / (this.w - this.L - 6)) * this.dur();
      seek(t / D().dt);
      sim.playing = false;
      refresh();
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.offsetX < this.L) return;
      this.cv.setPointerCapture(e.pointerId);
      go(e);
      const mv = (ev: PointerEvent) => go(ev);
      this.cv.addEventListener("pointermove", mv);
      this.cv.addEventListener("lostpointercapture", () => this.cv.removeEventListener("pointermove", mv), { once: true });
    });
  }

  private dur() {
    return E().frames[E().frames.length - 1].t;
  }

  private x(t: number) {
    return this.L + (t / this.dur()) * (this.w - this.L - 6);
  }

  private track(th: Theme, y: number, h: number) {
    const g = this.g;
    const x0 = this.L, w = this.w - this.L - 6;
    g.fillStyle = alpha(th.text, 0.03);
    g.fillRect(x0, y, w, h);
    g.strokeStyle = alpha(th.text, 0.07);
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y + 0.5, w - 1, h - 1);
  }

  protected draw(th: Theme) {
    if (!sim.trucks.length) return;
    // everything but the playhead depends only on the episode, the hub and the size, so it stays in a layer
    this.layer("tracks", `${sim.ep}:${this.hubRev}`, () => this.tracks(th));
    const x = this.x(F().t);
    this.hair(x, 0, x, this.h, th.accent, 1);
    this.label(`${F().t.toFixed(1)}s`, x + 3, this.h - 6, th.accent, 7.5);
  }

  private tracks(th: Theme) {
    const g = this.g;
    const e = E(), d = D();
    const tones: Record<string, string> = { wait: th.line, tram: th.s2, return: th.s3, dig: th.s4, swing: th.s2, dump: th.ok };
    const key = (s: string, y: number) => this.label(s, 2, y, alpha(th.text, 0.5), 7.5);
    key("PHASE", 8);
    this.track(th, 2, 12);
    let cur = e.frames[0].phase, start = 0;
    e.frames.forEach((f, i) => {
      if (f.phase !== cur || i === e.frames.length - 1) {
        const x0 = this.x(e.frames[start].t), x1 = this.x(f.t);
        g.fillStyle = alpha(tones[cur] ?? th.text, cur === "wait" ? 0.9 : 0.45);
        g.fillRect(x0, 3, Math.max(1, x1 - x0 - 0.5), 10);
        if (x1 - x0 > 26) this.label(cur.toUpperCase(), x0 + 3, 8, th.text, 6.5, "left", 0.85);
        cur = f.phase;
        start = i;
      }
    });
    key("PASS", 22);
    this.track(th, 16, 13);
    for (const p of e.passes) {
      const x0 = this.x(p.t0), x1 = this.x(p.t0 + p.cycle);
      const lit = hub.isLit(`pass:${sim.ep}:${p.k}`);
      const c = p.hard > 0.3 ? th.alert : th.s4;
      g.fillStyle = alpha(c, 0.12);
      g.fillRect(x0, 17, x1 - x0 - 1, 11);
      g.fillStyle = alpha(c, 0.55);
      g.fillRect(x0, 26, (x1 - x0 - 1) * Math.min(1.1, p.fill / d.machine.rated) / 1.1, 2);
      if (lit) {
        g.strokeStyle = th.text;
        g.strokeRect(x0 + 0.5, 16.5, x1 - x0 - 2, 12);
      }
      this.label(`P${p.k + 1}`, x0 + 3, 21.5, th.text, 6.5, "left", 0.8);
      const mk = hub.mark(`pass:${sim.ep}:${p.k}`);
      if (mk?.notes.length && x1 - x0 > 30) noteTag(g, th, mk.notes[0], x0 + 16, 21.5, mk.sev, "left", lit);
    }
    key("EVENTS", 38);
    this.track(th, 31, 15);
    e.events.forEach((ev, k) => {
      const x = this.x(ev.t);
      const bad = ev.kind === "relief" || ev.kind === "spill" || ev.kind === "underload" || ev.kind === "overload" || ev.kind === "late";
      const c = ev.kind === "relief" || ev.kind === "overload" ? th.alert : bad ? th.warn : ev.kind === "tram" ? th.s2 : th.ok;
      const lit = hub.isLit(`ev:${sim.ep}:${k}`);
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(x, 33);
      g.lineTo(x + 3.5, 38.5);
      g.lineTo(x, 44);
      g.lineTo(x - 3.5, 38.5);
      g.fill();
      if (lit) {
        g.strokeStyle = th.text;
        g.strokeRect(x - 5.5, 31.5, 11, 14);
      }
      if (ev.kind !== "relief" && ev.kind !== "spill") this.label(ev.kind.toUpperCase(), x + 5, 38.5, c, 6.5, "left", 0.85);
    });
    const rest = this.h - 52;
    const rows: [string, number, number, (f: Frame) => number, string, number | null][] = [
      ["BUCKET M³", 0, 4.2, (f) => f.fill, th.warn, d.machine.rated],
      ["PAYLOAD T", 0, 46, (f) => f.payload, th.s4, d.truck.rated],
      ["MAX BAR", 0, 380, (f) => Math.max(...f.bar), th.s2, d.machine.relief],
    ];
    const rh = rest / rows.length;
    rows.forEach(([name, lo, hi, fn, c, ref], ri) => {
      const y0 = 50 + ri * rh, h = rh - 4;
      key(name, y0 + h / 2);
      this.track(th, y0, h);
      const Y = (v: number) => y0 + h - 1 - ((v - lo) / (hi - lo)) * (h - 2);
      if (ref != null) this.hair(this.L, Y(ref), this.w - 6, Y(ref), alpha(c, 0.5), 1, [3, 3]);
      const p = new Path2D();
      e.frames.forEach((f, i) => (i ? p.lineTo(this.x(f.t), Y(fn(f))) : p.moveTo(this.x(f.t), Y(fn(f)))));
      if (ri === 0) {
        const a = new Path2D(p);
        a.lineTo(this.x(this.dur()), y0 + h - 1);
        a.lineTo(this.x(0), y0 + h - 1);
        g.fillStyle = alpha(c, 0.14);
        g.fill(a);
      }
      this.line(p, c, 1, 0.9);
    });
  }
}

/* joints: swing, boom, stick, bucket against their targets, with cylinder pressure ---------------------------- */

export class SimJoints extends AxCanvas {
  private hubRev = 0;

  protected setup() {
    this.listen(hub, "change", () => {
      this.hubRev++;
      this.invalidate();
    });
    hub.anchor((id) => {
      if (!this.isConnected || !sim.trucks.length || !id.startsWith("bar:")) return null;
      const [ep, j, f] = id.slice(4).split(":").map(Number);
      if (ep !== sim.ep) return null;
      const rc = this.cv.getBoundingClientRect();
      const { L, W, rh } = this.geom();
      const p = { x: rc.left + L + (f / (E().frames.length - 1)) * W, y: rc.top + j * rh + rh * 0.62 };
      return within(this, p) ? p : null;
    });
  }

  private geom() {
    return { L: 34, W: this.w - 34 - 4, rh: (this.h - 12) / 4 };
  }

  protected draw(th: Theme) {
    if (!sim.trucks.length) return;
    // the traces depend only on the episode, the hub and the size, so they stay in a layer under the playhead
    this.layer("traces", `${sim.ep}:${this.hubRev}`, () => this.traces(th));
    const { L, W, rh } = this.geom();
    const x = L + (sim.f / (E().frames.length - 1)) * W;
    this.hair(x, 0, x, 4 * rh, th.accent, 1);
    const f = F();
    for (let j = 0; j < 4; j++) {
      const v = j === 0 ? `${Math.round(Math.abs(f.tau[0]))} kN·m` : `${Math.round(f.bar[j - 1])} bar`;
      this.label(`${deg(f.q[j]).toFixed(1)}° · ${v}`, Math.min(x + 4, L + W - 80), j * rh + 8, th.accent, 7);
    }
  }

  private traces(th: Theme) {
    const g = this.g;
    const e = E(), d = D();
    const { L, W, rh } = this.geom();
    const n = e.frames.length;
    const X = (i: number) => L + (i / (n - 1)) * W;
    // time ticks at the first 1, 2 or 5 step giving at least 60px between them, ruled through all four joints
    const t0 = e.frames[0].t, t1 = e.frames[n - 1].t;
    const span = Math.max(1e-6, t1 - t0);
    const B = 4 * rh;
    for (const t of stepTicks(t0, t1, stepFor(span, W, 60))) {
      const x = L + ((t - t0) / span) * W;
      this.hair(x, 0, x, B, alpha(th.text, 0.08), 1);
      this.hair(x, B, x, B + 3, alpha(th.text, 0.4), 1);
      this.label(`${t}s`, x, B + 8, alpha(th.text, 0.5), 7, "center");
    }
    this.hair(L, B, L + W, B, alpha(th.text, 0.3), 1);
    for (let j = 0; j < 4; j++) {
      const y0 = j * rh;
      const qh = rh * 0.52, py0 = y0 + qh + 3, ph = rh - qh - 8;
      let mn = Infinity, mx = -Infinity;
      for (const f of e.frames) (mn = Math.min(mn, f.q[j], f.cmd[j])), (mx = Math.max(mx, f.q[j], f.cmd[j]));
      const pad = (mx - mn) * 0.1 + 0.02;
      mn -= pad;
      mx += pad;
      const Y = (v: number) => y0 + 3 + (1 - (v - mn) / (mx - mn)) * (qh - 4);
      this.label(JOINTS[j], 2, y0 + 8, th.text, 7.5, "left", 1, false, 600);
      this.label(`${deg(mn).toFixed(0)}…${deg(mx).toFixed(0)}°`, 2, y0 + 18, alpha(th.text, 0.35), 6.5);
      this.hair(L, y0 + qh, L + W, y0 + qh, th.line, 0.6);
      const qp = new Path2D(), cp = new Path2D();
      e.frames.forEach((f, i) => {
        i ? qp.lineTo(X(i), Y(f.q[j])) : qp.moveTo(X(i), Y(f.q[j]));
        i ? cp.lineTo(X(i), Y(f.cmd[j])) : cp.moveTo(X(i), Y(f.cmd[j]));
      });
      g.setLineDash([2, 2]);
      this.line(cp, alpha(th.text, 0.55), 1, 0.8);
      g.setLineDash([]);
      this.line(qp, th.s1, 1.2, 0.95);
      const max = j === 0 ? d.machine.tau_max.swing : d.machine.relief * 1.08;
      const val = (f: Frame) => (j === 0 ? Math.abs(f.tau[0]) : f.bar[j - 1]);
      const PY = (v: number) => py0 + ph - (Math.min(v, max) / max) * ph;
      const lim = j === 0 ? d.machine.tau_max.swing : d.machine.relief;
      this.hair(L, PY(lim), L + W, PY(lim), alpha(th.alert, 0.6), 1, [3, 3]);
      const pp = new Path2D();
      e.frames.forEach((f, i) => (i ? pp.lineTo(X(i), PY(val(f))) : pp.moveTo(X(i), PY(val(f)))));
      this.line(pp, alpha(th.s4, 0.85), 1, 0.85);
      e.frames.forEach((f, i) => {
        if (val(f) >= lim * 0.97) {
          g.fillStyle = th.alert;
          g.fillRect(X(i) - 0.5, PY(lim) - 1, 1.5, 2.5);
        }
      });
      this.label(j === 0 ? `τ ${lim} kN·m` : `${lim} bar`, L + W - 2, PY(lim) - 5, alpha(th.alert, 0.7), 6.5, "right");
    }
  }
}

/* analyst ---------------------------------------------------------------------------------------------------- */

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function simJobs(): Job[] {
  const trucks = sim.trucks, d = D();
  const jobs: Job[] = [];
  const all = trucks.flatMap((t, ei) => t.passes.filter((p) => p.t_end).map((p) => ({ p, ei, t })));

  jobs.push({
    id: "rock", label: "hard digging",
    run: function* () {
      const hard = all.filter((x) => x.p.hard > 0.3), soft = all.filter((x) => x.p.hard <= 0.3 && x.p.swing < 100);
      yield 0.5;
      if (!hard.length) return [];
      const dc = mean(hard.map((x) => x.p.cycle)) - mean(soft.map((x) => x.p.cycle));
      const rel = trucks.flatMap((t, ei) => t.events.map((ev, k) => ({ ev, k, ei })).filter((x) => x.ev.kind === "relief" && x.ev.hard));
      const eps = [...new Set(hard.map((x) => x.ei))];
      return [{
        id: "rock", job: "hard digging", severity: "alert", title: `Hard ground adds ${dc.toFixed(1)} s per pass`, metric: `+${dc.toFixed(1)} s`, where: eps.map((i) => trucks[i].id).join(" "),
        facts: [
          ["Passes in hard ground", `${hard.length} of ${all.length}, ${fmt(hard.reduce((a, x) => a + x.p.hard, 0), 1)} m³ bank`],
          ["Cycle", `${mean(hard.map((x) => x.p.cycle)).toFixed(1)} s in hard ground, ${mean(soft.map((x) => x.p.cycle)).toFixed(1)} s in soil`],
          ["At relief", `${fmt(hard.reduce((a, x) => a + x.p.relief, 0), 1)} s across ${rel.length} events, ${d.machine.relief} bar`],
          ["Patch", `${d.rock[0].toFixed(1)}, ${d.rock[1].toFixed(1)} m, r ${d.rock[2]} m, 8× hardness`],
        ],
        evidence: ["rock", ...eps.map((i) => `ep:${i}`), ...hard.map((x) => `pass:${x.ei}:${x.p.k}`), ...rel.map((x) => `ev:${x.ei}:${x.k}`)],
        notes: Object.fromEntries([["rock", "STALLS STICK"], ...eps.map((i) => [`ep:${i}`, "HARD"]), ...hard.map((x) => [`pass:${x.ei}:${x.p.k}`, "HARD"])]),
      }];
    },
  });

  jobs.push({
    id: "spot", label: "truck spotting",
    run: function* () {
      const per = trucks.map((t, ei) => ({ ei, t, sw: mean(t.passes.map((p) => p.swing)) }));
      const soft = all.filter((x) => x.p.hard <= 0.3);
      const xs = soft.map((x) => x.p.swing), ys = soft.map((x) => x.p.cycle);
      const mx = mean(xs), my = mean(ys);
      const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / Math.max(1e-9, xs.reduce((a, x) => a + (x - mx) ** 2, 0));
      yield 0.6;
      const far = per.filter((x) => x.sw > 100);
      if (!far.length) return [];
      const base = median(per.map((x) => x.sw));
      return [{
        id: "spot", job: "truck spotting", severity: "warn", title: `${far.map((x) => x.t.id).join(", ")} spotted ${Math.round(far[0].sw - base)}° wide`, metric: `+${(slope * (far[0].sw - base)).toFixed(1)} s/pass`, where: far.map((x) => x.t.id).join(" "),
        facts: [
          ["Mean swing", far.map((x) => `${x.t.id} ${x.sw.toFixed(0)}°`).join(", ") + `, median truck ${base.toFixed(0)}°`],
          ["Cost of swing", `${(slope * 10).toFixed(2)} s per 10° per pass, from ${soft.length} passes in soil`],
          ["Spot", far.map((x) => `${x.t.id} at ${x.t.spot.map((v) => v.toFixed(1)).join(", ")} m`).join("; ")],
        ],
        evidence: far.flatMap((x) => [`ep:${x.ei}`, `truck:${x.ei}`]),
        notes: Object.fromEntries(far.map((x) => [`ep:${x.ei}`, `SWING ${x.sw.toFixed(0)}°`])),
      }];
    },
  });

  jobs.push({
    id: "wait", label: "truck exchange",
    run: function* () {
      const waits = trucks.map((t, ei) => ({ ei, t, w: t.arrive }));
      yield 0.5;
      const late = waits.filter((x) => x.w > 30);
      const med = median(waits.map((x) => x.w));
      if (!late.length) return [];
      const ev = late.flatMap((x) => x.t.events.map((e, k) => ({ e, k })).filter((y) => y.e.kind === "late").map((y) => `ev:${x.ei}:${y.k}`));
      return [{
        id: "wait", job: "truck exchange", severity: "warn", title: `Excavator idle ${Math.round(late[0].w)} s for ${late[0].t.id}`, metric: `${Math.round(late[0].w)} s`, where: late.map((x) => x.t.id).join(" "),
        facts: [
          ["Exchange", `median ${med.toFixed(0)} s from truck out to truck spotted`],
          ["Lost", `${Math.round(late.reduce((a, x) => a + x.w - med, 0))} s, about ${((late.reduce((a, x) => a + x.w - med, 0) / mean(all.map((x) => x.p.cycle)))).toFixed(1)} passes`],
        ],
        evidence: [...late.map((x) => `ep:${x.ei}`), ...ev],
        notes: Object.fromEntries(late.map((x) => [`ep:${x.ei}`, `LATE ${Math.round(x.w)} s`])),
      }];
    },
  });

  jobs.push({
    id: "payload", label: "payload audit",
    run: function* () {
      const rows = trucks.map((t, ei) => ({ ei, t, r: t.payload / d.truck.rated }));
      yield 0.5;
      const off = rows.filter((x) => x.r < 0.92 || x.r > 1.05);
      const avg = mean(rows.map((x) => x.r));
      return [{
        id: "payload", job: "payload audit", severity: off.length ? "warn" : "info", title: off.length ? `${off.length} truck${off.length > 1 ? "s" : ""} off target payload` : "Payloads within 92 to 105 %", metric: `${Math.round(avg * 100)} %`, where: off.length ? off.map((x) => x.t.id).join(" ") : `${trucks.length} trucks`,
        facts: [
          ["Mean", `${fmt(avg * d.truck.rated, 1)} t of ${d.truck.rated} t rated`],
          ...off.map((x) => [x.t.id, `${x.t.payload.toFixed(1)} t, ${Math.round(x.r * 100)} %, ${x.t.passes.length} passes`] as [string, string]),
          ["Passes", `${mean(trucks.map((t) => t.passes.length)).toFixed(1)} per truck`],
        ],
        evidence: off.map((x) => `ep:${x.ei}`),
        notes: Object.fromEntries(off.map((x) => [`ep:${x.ei}`, `${x.r < 1 ? "UNDER" : "OVER"} ${Math.round(x.r * 100)}%`])),
      }];
    },
  });

  jobs.push({
    id: "spill", label: "spillage",
    run: function* () {
      const sp = all.filter((x) => x.p.spill > 0.05);
      yield 0.5;
      if (!sp.length) return [];
      const tot = sp.reduce((a, x) => a + x.p.spill, 0);
      const heap = sp.filter((x) => x.p.fill > d.machine.rated);
      return [{
        id: "spill", job: "spillage", severity: "info", title: "Spills follow heaped buckets", metric: `${tot.toFixed(2)} m³`, where: `${sp.length} passes`,
        facts: [
          ["Spilled", `${tot.toFixed(2)} m³ loose over ${sp.length} of ${all.length} passes`],
          ["Heaped", `${heap.length} of ${sp.length} spilling buckets held more than ${d.machine.rated} m³ at swing`],
        ],
        evidence: sp.map((x) => `pass:${x.ei}:${x.p.k}`),
        notes: Object.fromEntries(sp.map((x) => [`pass:${x.ei}:${x.p.k}`, "SPILL"])),
      }];
    },
  });

  jobs.push({
    id: "rate", label: "production",
    run: function* () {
      const t = trucks.reduce((a, x) => a + x.payload, 0);
      const hrs = trucks.reduce((a, x) => a + x.frames[x.frames.length - 1].t, 0) / 3600;
      yield 0.5;
      return [{
        id: "rate", job: "production", severity: "info", title: `${fmt(t)} t loaded in ${Math.round(hrs * 60)} min`, metric: `${fmt(t / hrs)} t/h`, where: `${trucks.length} trucks`,
        facts: [
          ["Cycle", `median ${median(all.map((x) => x.p.cycle)).toFixed(1)} s, ${all.length} passes`],
          ["Bank", `${fmt(all.reduce((a, x) => a + x.p.bank, 0), 0)} m³ cut`],
          ["Tram", `${trucks.filter((x) => x.tram).length} moves to keep the face in reach`],
        ],
        evidence: [],
      }];
    },
  });
  return jobs;
}

/* page ------------------------------------------------------------------------------------------------------- */

interface Packed { n: number; cols: Record<string, { s: number; w: number; d: number[] }>; runs: [number, string, number][] }

/** Rebuilds per-frame records from the delta-encoded columns that `pack` in datagen/sim.py writes. */
function unpack(p: Packed): Frame[] {
  const col = (k: string) => {
    const { s, w, d } = p.cols[k];
    const out = Array.from({ length: p.n }, () => new Array<number>(w));
    for (let j = 0; j < w; j++) for (let i = 0, v = 0; i < p.n; i++) out[i][j] = (v += d[j * p.n + i]) / s;
    return out;
  };
  const [t, q, cmd, tau, bar, tip, fill, payload, truck, base] = ["t", "q", "cmd", "tau", "bar", "tip", "fill", "payload", "truck", "base"].map(col);
  let run = 0;
  return t.map(([tt], i) => {
    while (run + 1 < p.runs.length && p.runs[run + 1][0] <= i) run++;
    return { t: tt, phase: p.runs[run][1], pass: p.runs[run][2], q: q[i], cmd: cmd[i], tau: tau[i], bar: bar[i], tip: tip[i], fill: fill[i][0], payload: payload[i][0], truck: truck[i][0], base: base[i] };
  });
}

export async function loadSim() {
  if (sim.trucks.length) return;
  const d = await (await fetch("./data/sim.json")).json();
  d.trucks = d.trucks.map((t: Omit<Truck, "frames"> & { frames: Packed }) => ({ ...t, frames: unpack(t.frames) }));
  sim.doc = d;
  sim.trucks = d.trucks;
}

export function defineSim() {
  for (const [n, c] of [["sm-scene", SimScene], ["sm-time", SimTime], ["sm-joints", SimJoints]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

export function mountSim(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  stage.innerHTML = `
    <ax-split id="sm-left2" dir="col" sizes="66,34">
      <ax-split id="sm-top2" dir="row" sizes="64,36">
        <ax-panel code="S1" title="Site" sub="Replay">
          <div slot="meta" class="transport" id="sm-tr"></div>
          <sm-scene class="fill"></sm-scene>
        </ax-panel>
        <ax-panel code="S2" title="Joints" sub="Tracking" foldable>
          <sm-joints class="fill"></sm-joints>
        </ax-panel>
      </ax-split>
      <ax-split id="sm-bot3" dir="row" sizes="55,45">
        <ax-panel code="S3" title="Timeline" sub="Passes" foldable>
          <sm-time class="fill"></sm-time>
        </ax-panel>
        <ax-panel code="S4" id="sm-side" stacked></ax-panel>
      </ax-split>
    </ax-split>`;
  const table = document.createElement("ax-table") as AxTable;
  table.id = "sm-trucks";
  table.className = "fill";
  panelTabs(stage.querySelector<HTMLElement>("#sm-side")!, [
    { key: "trucks", label: "Trucks", node: table },
    { key: "issues", label: "Issues", node: document.createElement("ax-issues"), count: true },
  ], "issues");
  const d = D();
  const moved = sim.trucks.reduce((a, t) => a + t.payload, 0);
  ctx.innerHTML = "";
  for (const [k, v] of [["MACHINE", d.machine.model], ["TRUCKS", `${sim.trucks.length} × ${d.truck.model}`], ["LOADED", `${fmt(moved)} t`], ["ENGINE", `MuJoCo ${d.mujoco}`]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  const tr = stage.querySelector("#sm-tr")!;
  const btn = el("span", "transport__btn");
  const tlabel = el("span", "ctx-v");
  const sp = el("span", "transport__btn");
  sp.style.width = "26px";
  sp.style.font = "600 8px var(--ax-m)";
  tr.append(btn, sp, tlabel);
  const paintTr = () => {
    btn.innerHTML = sim.playing ? `<svg viewBox="0 0 8 8"><rect x="1" y="1" width="2" height="6"/><rect x="5" y="1" width="2" height="6"/></svg>` : `<svg viewBox="0 0 8 8"><path d="M1 1 L7 4 L1 7Z"/></svg>`;
    setText(sp, `${sim.speed}×`);
    setText(tlabel, `${F().t.toFixed(1)} / ${E().frames[E().frames.length - 1].t.toFixed(1)} s`);
  };
  btn.addEventListener("click", () => {
    if (sim.f >= E().frames.length - 1) seek(0);
    sim.playing = !sim.playing;
    paintTr();
  });
  sp.addEventListener("click", () => {
    sim.speed = sim.speed === 4 ? 8 : sim.speed === 8 ? 1 : sim.speed === 1 ? 2 : 4;
    paintTr();
  });
  document.addEventListener("sm-frame", paintTr, { signal: hub.signal });

  const cols: Column[] = [
    { key: "id", label: "Truck", type: "id" },
    { key: "status", label: "Result", type: "status" },
    { key: "payload", label: "Payload", type: "num", decimals: 1, unit: "t" },
    { key: "passes", label: "Passes", type: "num" },
    { key: "cycle", label: "Cycle", type: "num", decimals: 1, unit: "s" },
    { key: "swing", label: "Swing", type: "num", unit: "°" },
    { key: "wait", label: "Wait", type: "num", unit: "s" },
    { key: "relief", label: "Relief", type: "num", decimals: 1, unit: "s" },
  ];
  table.columns = cols;
  const rows = sim.trucks.map((t, i) => {
    const r = t.payload / d.truck.rated;
    return {
      i, id: t.id, status: r > 1.05 ? `alert:${Math.round(r * 100)}%` : r < 0.92 ? `warn:${Math.round(r * 100)}%` : `ok:${Math.round(r * 100)}%`,
      payload: t.payload, passes: t.passes.length, cycle: mean(t.passes.map((p) => p.cycle)), swing: mean(t.passes.map((p) => p.swing)), wait: t.arrive,
      relief: t.passes.reduce((a, p) => a + p.relief, 0),
    };
  });
  table.rows = rows;
  const go = (i: number) => {
    sim.ep = i;
    seek(0);
    sim.playing = true;
    refresh();
  };
  table.addEventListener("select", (ev) => {
    const r = (ev as CustomEvent).detail as (typeof rows)[number] | null;
    if (r) go(r.i);
  });
  hub.addEventListener("focus", (ev) => {
    const id = (ev as CustomEvent<string>).detail;
    const m = /^(?:ep|truck|pass):(\d+)/.exec(id);
    if (m && Number(m[1]) !== sim.ep) go(Number(m[1]));
    const pm = /^pass:(\d+):(\d+)/.exec(id);
    if (pm) {
      const p = E().passes[Number(pm[2])];
      if (p) (seek((p.t0 + p.cycle * 0.35) / d.dt), (sim.playing = false), refresh());
    }
  }, { signal: hub.signal });
  hub.anchor((id) => {
    if (!id.startsWith("ep:")) return null;
    const i = Number(id.slice(3));
    const idx = ((table as unknown as { view: typeof rows }).view).findIndex((r) => r.i === i);
    const trEl = table.querySelectorAll("tbody tr")[idx] as HTMLElement | undefined;
    if (!trEl) return null;
    const b = trEl.getBoundingClientRect();
    const p = { x: b.left + 4, y: b.top + b.height / 2 };
    return within(table, p) ? p : null;
  });
  table.decorate = (r, trEl) => {
    const i = (r as (typeof rows)[number]).i;
    trEl.classList.toggle("is-lit", hub.isLit(`ep:${i}`) || i === sim.ep);
    markRow(trEl, `ep:${i}`);
  };
  hub.addEventListener("change", () => table.redecorate(), { signal: hub.signal });
  const first = sim.trucks.findIndex((t) => t.passes.some((p) => p.hard > 0.3));
  sim.ep = Math.max(0, first);
  seek(Math.round(sim.trucks[sim.ep].arrive / d.dt));
  sim.playing = true;
  paintTr();
  refresh();
  queueMicrotask(() => hub.select([]));
  analyzer.submit(simJobs());
  return () => {};
}
