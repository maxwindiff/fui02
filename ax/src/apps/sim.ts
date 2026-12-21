import { AxCanvas, AxView3D, Light, canGlow, DIALECTS, additive, alpha, ease, el, fmt, hatchPattern, reducedMotion, setText, sevTone, solid, store, theme, ticker, type Theme, type AxTable, type AxIssues, type ArtPainter, type Column, type Finding, hub, type Spot, within, markRow, noteTag, panelTabs, type Analyzer, type Job, stepFor, stepTicks } from "../ax";
import { SiteLight, type SitePart } from "./site-light";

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
const JOINTS = ["TURRET", "BOOM", "STICK", "BUCKET"];

function refresh() {
  for (const n of document.querySelectorAll("sm-scene, sm-time, sm-joints, sm-fold")) (n as AxCanvas).invalidate();
  document.dispatchEvent(new Event("sm-frame"));
}

function seek(f: number) {
  sim.f = Math.max(0, Math.min(E().frames.length - 1, Math.round(f)));
  sim.pos = sim.f;
}

/* motion ----------------------------------------------------------------------------------------------------- */

const dur = () => DIALECTS[store.s.dialect].dur;
const clamp = (u: number) => (u < 0 ? 0 : u > 1 ? 1 : u);

/**
 * Linear progress at `now` of a motion that starts `delay` ms after `t0` and lasts `ms`, both at the snap dialect and
 * scaled by the dialect's duration. With reduced motion every motion has already ended.
 */
function lin(now: number, t0: number, ms: number, delay = 0) {
  return reducedMotion.matches ? 1 : clamp((now - t0 - delay * dur()) / (ms * dur()));
}
const eased = (now: number, t0: number, ms: number, delay = 0) => ease(lin(now, t0, ms, delay));

let until = 0;
let slot = -1;
let stopMotion: (() => void) | null = null;

/**
 * Redraws the sim views for the next `ms` on the shared 30 Hz grid, advancing the playhead flight and the lock-on
 * sequence on each frame. The subscription ends with the last motion, so nothing runs at rest.
 */
function animate(ms: number) {
  if (reducedMotion.matches) return refresh();
  until = Math.max(until, performance.now() + ms);
  stopMotion ??= ticker.add((_, now) => {
    const s = Math.floor(now / (1000 / 30));
    if (s === slot) return;
    slot = s;
    advance(now);
    refresh();
    if (now > until && !flight.on) (stopMotion?.(), (stopMotion = null));
  });
}

/** A seek on its way. The playhead eases from frame `from` to frame `to`, and two ghosts trail it by GHOST ms each. */
const flight = { from: 0, to: 0, t0: -1e9, ms: 0, on: false };
const GHOST = 70;

/** How far the playhead flies, in seconds of replay time. A seek farther than this jumps. */
const NEAR = 5;
const near = (f: number) => Math.abs(f - sim.pos) * D().dt <= NEAR;

/**
 * Moves the playhead to frame `f`. Within NEAR seconds of replay time it flies there in 180 to 300 ms, longer the
 * farther it goes. Farther away, a flight would race through unrelated motion, so the playhead jumps instead.
 */
function flyTo(f: number) {
  f = Math.max(0, Math.min(E().frames.length - 1, Math.round(f)));
  if (reducedMotion.matches || !near(f) || f === sim.f) {
    flight.on = false;
    seek(f);
    return refresh();
  }
  flight.from = sim.pos;
  flight.to = f;
  flight.t0 = performance.now();
  flight.ms = 180 + (120 * Math.abs(f - sim.pos) * D().dt) / NEAR;
  flight.on = true;
  animate(flight.ms * dur() + 2 * GHOST + 40);
}

const flown = (now: number) => flight.from + (flight.to - flight.from) * eased(now, flight.t0, flight.ms);

/** The frames of the ghosts behind the playhead with their strengths, while they have not caught up with it. */
function ghosts(now: number): [number, number][] {
  if (reducedMotion.matches || now > flight.t0 + flight.ms * dur() + 2 * GHOST) return [];
  return [[flown(now - GHOST), 0.32], [flown(now - 2 * GHOST), 0.14]];
}

/**
 * Opening a finding locks the views onto its evidence. The camera eases toward the evidence while a reticle closes on
 * it. Then the playhead flies to a second before the pass, the pass replays once at 1x, and the replay holds on its
 * last frame. When the pass lies far from the playhead, the playhead jumps to it before the camera moves. The stages
 * run 0 camera, 1 playhead flight, 2 replay, 3 hold.
 */
interface Lock { id: string; ep: number; f0: number; f1: number; aim: "rock" | "truck" | "tip"; tip: number; t0: number; stage: 0 | 1 | 2 | 3; go: number }
let lock: Lock | null = null;
const CAM = 600, PLAY_AT = 380, HOLD = 150;

/**
 * The pinned finding, whose evidence the joints and timeline re-ink, and when the ink starts to draw over. With a
 * lock-on the ink waits for the playhead to land.
 */
const ink = { id: "", t0: -1e9 };
const INK = 700;

function advance(now: number) {
  if (lock?.stage === 0 && now - lock.t0 >= PLAY_AT * dur()) {
    lock.stage = 1;
    flyTo(store.s.live ? lock.f0 : lock.f1);
  }
  if (flight.on) {
    if (lin(now, flight.t0, flight.ms) < 1) {
      sim.pos = flown(now);
      sim.f = Math.round(sim.pos);
      return;
    }
    flight.on = false;
    seek(flight.to);
  }
  if (lock?.stage === 1) {
    lock.stage = store.s.live ? 2 : 3;
    lock.go = now + HOLD * dur();
    sim.playing = lock.stage === 2;
  }
}

/** Ends the replay of a lock-on and leaves the playhead where it is, for a scrub or a press of play. */
function endReplay() {
  if (!lock || lock.stage === 3) return;
  lock.stage = 3;
  flight.on = false;
  sim.playing = false;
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
type Layer = "shell" | "core" | "glass" | "hyd" | "sensor" | "load" | "hot";
type FrameId = "base" | "upper" | "boom" | "stick" | "bucket" | "truck";
interface Lbl { name: string; sub?: () => string; at: V }
/** `fine` parts are the small fittings that only the lit scene draws. */
interface Part { frame: FrameId; mesh: Mesh; layer: Layer; label?: Lbl; fine?: boolean }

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
  fittings((frame, m, layer = "shell") => P.push({ frame, mesh: m, layer, fine: true }));
  parts = P;
}

/** An open wire through `pts`, with no faces. */
const wire = (...runs: V[][]): Mesh => {
  const p: V[] = [], e: [number, number][] = [];
  for (const r of runs) r.forEach((v, i) => (p.push(v), i && e.push([p.length - 2, p.length - 1])));
  return { p, f: [], e };
};

/** The machines' small fittings: track shoes, tire lugs, grilles, rails, pins and ribs. */
function fittings(add: (frame: FrameId, m: Mesh, layer?: Layer) => void) {
  // shoes at even steps around the track's outline
  const loop: [number, number][] = [[-2.45, 1.0], [-2.78, 0.72], [-2.78, 0.36], [-2.42, 0.0], [2.42, 0.0], [2.78, 0.36], [2.78, 0.72], [2.45, 1.0], [-2.45, 1.0]];
  let left = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    const [a, b] = [loop[i], loop[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    let s = left;
    for (; s < l; s += 0.21) {
      const x = a[0] + ux * s, z = a[1] + uz * s, q = (du: number, dn: number): [number, number] => [x + ux * du + uz * dn, z + uz * du - ux * dn];
      for (const y of [1.0, -1.75]) add("base", prismY([q(-0.085, -0.02), q(0.085, -0.02), q(0.085, 0.05), q(0.03, 0.05), q(0.02, 0.1), q(-0.02, 0.1), q(-0.03, 0.05), q(-0.085, 0.05)], y - 0.04, y + 0.79));
    }
    left = s - l;
  }
  for (const y of [1.375, -1.375]) for (const x of [-2.3, 2.3]) for (let k = 0; k < 6; k++) add("base", cyl("y", [x + Math.cos(k * 1.047) * 0.24, y, 0.52 + Math.sin(k * 1.047) * 0.24], 0.045, 0.6, 6), "core");
  for (let k = 0; k < 28; k++) add("base", cyl("z", [Math.cos(k * 0.2244) * 0.93, Math.sin(k * 0.2244) * 0.93, 1.31], 0.035, 0.05, 5), "core");
  // engine cover grilles, counterweight seams, exhaust, rails and the walkway
  for (let x = -2.25; x < -0.5; x += 0.13) add("upper", box(x, x + 0.05, -1.63, -1.6, 1.8, 2.55));
  for (let z = 1.55; z < 2.5; z += 0.16) add("upper", box(-3.72, -3.69, -0.62, 0.62, z, z + 0.06));
  for (let y = -1.35; y < 0.2; y += 0.22) add("upper", box(-2.2, -0.6, y, y + 0.05, 2.75, 2.79));
  add("upper", cyl("z", [-2.05, -0.2, 3.0], 0.1, 0.55, 10), "core");
  add("upper", cyl("z", [-2.05, -0.2, 3.3], 0.13, 0.08, 10));
  const rail = (y: number, x0: number, x1: number, z0: number, z1: number) => {
    const posts: V[][] = [];
    for (let k = 0; k <= 5; k++) posts.push([[x0 + ((x1 - x0) * k) / 5, y, z0], [x0 + ((x1 - x0) * k) / 5, y, z1]]);
    return wire([[x0, y, z1], [x1, y, z1]], [[x0, y, (z0 + z1) / 2], [x1, y, (z0 + z1) / 2]], ...posts);
  };
  add("upper", rail(-1.55, -2.35, -0.35, 2.75, 3.25));
  add("upper", rail(0.3, -2.35, -0.35, 2.75, 3.25));
  add("upper", rail(-1.55, -0.25, 1.55, 2.6, 3.0));
  // the cab: roof guard, door line, screen, wiper, seat back, joysticks, mirror and work lamps
  for (let x = 0.25; x < 1.8; x += 0.19) add("upper", box(x, x + 0.04, 0.6, 1.55, 3.36, 3.4), "glass");
  add("upper", wire([[0.95, 1.61, 1.6], [0.95, 1.61, 3.3]], [[0.2, 1.61, 2.35], [1.95, 1.61, 2.35]], [[1.98, 0.6, 2.3], [1.98, 1.55, 2.3]], [[1.95, 0.8, 2.4], [1.9, 1.3, 3.0]]), "glass");
  add("upper", box(0.42, 0.55, 0.85, 1.35, 2.2, 2.95), "core");
  for (const y of [0.78, 1.42]) add("upper", cyl("z", [1.15, y, 2.3], 0.03, 0.35, 5), "sensor");
  add("upper", box(1.15, 1.45, 1.0, 1.25, 2.25, 2.5), "sensor");
  for (const y of [0.72, 1.05, 1.4]) add("upper", box(1.83, 1.95, y, y + 0.13, 3.36, 3.48), "sensor");
  add("upper", wire([[1.9, 1.6, 2.9], [2.15, 1.95, 2.95], [2.15, 1.95, 2.5]]));
  add("upper", box(2.1, 2.2, 1.85, 2.05, 2.5, 2.8), "glass");
  // boom, stick and bucket: pins, stiffeners, hose runs, wear plates
  const pins: [FrameId, number, number, number, number][] = [["boom", 0, 0, 0.2, 1.0], ["boom", 7, 0, 0.19, 0.9], ["boom", 2.7, 0.1, 0.13, 1.35], ["boom", 3.5, 1.75, 0.13, 0.5], ["stick", 3.35, 0, 0.15, 0.75], ["stick", -0.95, 0.62, 0.12, 0.7], ["stick", 0.4, 0.5, 0.11, 0.6], ["bucket", 0, 0, 0.16, 0.9]];
  for (const [f, x, z, r, l] of pins) {
    add(f, cyl("y", [x, 0, z], r, l, 12), "core");
    add(f, cyl("y", [x, 0, z], r * 0.45, l + 0.12, 8), "core");
  }
  for (const y of [-0.39, 0.39]) {
    add("boom", wire([[0.5, y, 0.22], [1.7, y, 0.72], [3.4, y, 1.1], [5.3, y, 0.74], [6.7, y, 0.1]]));
    add("boom", wire([[0.9, y, 0.72], [1.9, y, 1.12], [3.4, y, 1.42], [5.0, y, 1.12], [6.2, y, 0.62]]));
    for (const x of [1.6, 2.5, 3.4, 4.4, 5.4]) add("boom", wire([[x, y, 0.75 - Math.abs(x - 3.4) * 0.12], [x, y, 1.5 - (x - 3.2) ** 2 * 0.085]]));
    add("stick", wire([[-0.6, y * 0.78, 0.3], [0.4, y * 0.78, 0.05], [3.0, y * 0.7, 0.03]]));
  }
  for (const y of [-0.2, -0.12, -0.04]) add("boom", wire([[0.3, y, 0.35], [1.6, y, 1.24], [3.4, y, 1.7], [5.4, y, 1.2], [6.8, y, 0.35]]), "hyd");
  for (const y of [0.1, 0.18]) add("stick", wire([[-0.4, y, 0.58], [1.0, y, 0.4], [2.8, y, 0.3]]), "hyd");
  for (const v of [-0.88, -0.44, 0, 0.44, 0.88]) add("bucket", wire([[0.03, v, 0.45], [0.45, v, 0.88], [1.06, v, 0.98], [1.57, v, 0.62], [1.85, v, 0.02]]));
  for (const v of [-0.72, -0.36, 0, 0.36, 0.72]) add("bucket", prismY([[1.9, -0.06], [2.12, -0.1], [1.92, 0.07]], v - 0.05, v + 0.05), "core");
  // the truck: tire lugs and hubs, body ribs, grille, rails, lamps and steps
  for (const x of [3.6, -3.1, -4.85])
    for (const y of [1.45, -1.45]) {
      for (let k = 0; k < 22; k++) {
        const a = (k / 22) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), q = (r: number, t: number): [number, number] => [x + c * r - s * t, 0.85 + s * r + c * t];
        add("truck", prismY([q(0.82, -0.05), q(0.91, -0.04), q(0.91, 0.04), q(0.82, 0.05)], k % 2 ? y - 0.37 : y - 0.05, k % 2 ? y + 0.05 : y + 0.37));
      }
      for (let k = 0; k < 8; k++) add("truck", cyl("y", [x + Math.cos(k * 0.785) * 0.27, y, 0.85 + Math.sin(k * 0.785) * 0.27], 0.04, 0.86, 5), "core");
      add("truck", cyl("y", [x, y, 0.85], 0.6, 0.77, 20));
    }
  for (const y of [-1.76, 1.7]) for (let x = -6.0; x < -0.8; x += 0.62) add("truck", box(x, x + 0.1, y, y + 0.06, 1.95, 3.28));
  for (const y of [-1.8, 1.7]) add("truck", box(-6.45, -0.6, y, y + 0.1, 3.3, 3.42));
  for (let y = -0.95; y < 1.0; y += 0.16) add("truck", box(4.6, 4.64, y, y + 0.06, 1.35, 2.2));
  for (const y of [-1.0, 0.82]) add("truck", box(4.6, 4.68, y, y + 0.18, 1.0, 1.2), "sensor");
  add("truck", cyl("z", [2.4, 1.15, 2.9], 0.09, 1.3, 10), "core");
  for (let k = 0; k < 5; k++) add("truck", box(2.55, 2.95, -1.35, -1.15, 0.6 + k * 0.3, 0.64 + k * 0.3));
  add("truck", wire([[2.6, -1.15, 2.55], [2.6, -1.15, 3.1], [4.5, -1.15, 2.85], [4.5, -1.15, 2.3]], [[2.6, 1.15, 2.55], [2.6, 1.15, 3.1], [4.5, 1.15, 2.85], [4.5, 1.15, 2.3]]));
  add("truck", wire([[0.95, -1.26, 2.5], [2.6, -1.26, 2.5]], [[1.7, -1.26, 1.4], [1.7, -1.26, 3.7]], [[2.6, -1.1, 2.6], [2.48, -1.1, 3.6]], [[2.6, 0.8, 2.6], [2.48, 0.8, 3.6]]), "glass");
  add("truck", box(1.2, 1.7, -0.4, 0.2, 1.4, 2.2), "core");
  add("truck", cyl("z", [1.5, -0.1, 3.86], 0.1, 0.16, 10), "sensor");
  for (const y of [-0.45, 0.45]) add("truck", wire([[-6.2, y, 1.32], [0.4, y, 1.32]], [[0.4, y, 1.2], [3.0, y, 1.35]]), "hyd");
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
  /** A camera flight: yaw, pitch and zoom easing from `from` to `to`. */
  private fly: { from: number[]; to: number[]; t0: number } | null = null;

  static YAW = 1.15;

  protected setup3d() {
    for (const t of ["pointerdown", "wheel"]) this.cv.addEventListener(t, () => (this.fly = null));
    this.spin = 0;
    this.yaw = SimScene.YAW;
    this.pitch = 0.42;
    this.dist = 4.5;
    this.zoom = 1.2;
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
      const p: Spot = { x: rc.left + this.px, y: rc.top + this.py, kind: "object" };
      return within(this, p) ? p : null;
    });
  }

  private cam() {
    const free = this.h - this.low - this.high;
    this.camera((0.9 * Math.min(this.w, free * 1.25)) / Math.min(this.w, this.h * 1.25));
  }

  /** Widths in CSS px that panels cover along the right, bottom and top edges. The camera centers on the rest. */
  private inset = 0;
  private low = 0;
  private high = 0;

  setInset(right: number, bottom: number, top: number) {
    if (right === this.inset && bottom === this.low && top === this.high) return;
    this.inset = right;
    this.low = bottom;
    this.high = top;
    this.invalidate();
  }

  private get midY() {
    return (this.high + this.h - this.low) / 2;
  }

  protected pr(x: number, y: number, z: number, cx = (this.w - this.inset) / 2, cyy = this.midY) {
    super.pr(x, y, z, cx, cyy);
  }

  /** The view-plane position of a world point, with the base at `base`, as the camera's yaw sees it. */
  static plane(w: V, base: number[]) {
    return [(w[0] - base[0] - 3) / 11, -(w[1] - 3) / 11];
  }

  /**
   * Eases the camera to `yaw`, a lower pitch and `zoom`, and slides the view so the world point `w` sits near the
   * middle. The yaw turns the short way round. Reduced motion lands on the final camera at once.
   */
  flyTo(w: V, base: number[], want: number, zoom: number) {
    const from = [this.yaw, this.pitch, this.zoom, this.offX, this.offY];
    const to = [this.yaw + Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)), 0.42, zoom, 0, 0];
    // a trial projection at the final camera finds the slide that brings the point most of the way to the middle
    [this.yaw, this.pitch, this.zoom, this.offX, this.offY] = to;
    this.cam();
    this.pr((w[0] - base[0] - 3) / 11, (w[2] - 1.2) / 11, -(w[1] - 3) / 11);
    to[3] = ((this.w - this.inset) / 2 - this.px) * 0.7;
    to[4] = (this.midY + (this.h - this.low - this.high) * 0.05 - this.py) * 0.7;
    if (reducedMotion.matches) {
      [this.yaw, this.pitch, this.zoom, this.offX, this.offY] = to;
      this.fly = null;
    } else {
      [this.yaw, this.pitch, this.zoom, this.offX, this.offY] = from;
      this.fly = { from, to, t0: performance.now() };
    }
    this.invalidate();
  }

  stopFlight() {
    this.fly = null;
  }

  /** Eases the view slide of a lock-on back out, keeping the angle and zoom. */
  release() {
    if (!this.offX && !this.offY) return (this.fly = null);
    const to = [this.yaw, this.pitch, this.zoom, 0, 0];
    if (reducedMotion.matches) [this.offX, this.offY] = [0, 0];
    this.fly = reducedMotion.matches ? null : { from: [this.yaw, this.pitch, this.zoom, this.offX, this.offY], to, t0: performance.now() };
    this.invalidate();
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

  /** World-space geometry collected for the lit scene in place of `faces` and `edges`. */
  private live: SitePart[] | null = null;
  private grains: number[] | null = null;
  private site: SiteLight | null = null;

  /** The lit renderer, where the palette and the browser can carry it. */
  private lit(th: Theme) {
    const L = canGlow(th) ? Light.get() : null;
    if (!L) return (this.site = null);
    return (this.site ??= new SiteLight(L));
  }

  private emit(pts: V[], m: Mesh, layer: Layer) {
    if (this.live) return void this.live.push({ frame: "world", mesh: { ...m, p: pts }, layer });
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
  private hyd(a: V, b: V, r: number, layer: Layer = "hyd") {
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
      this.emit(pts, m, layer);
    };
    tube(0, L * 0.58, r);
    tube(L * 0.55, L, r * 0.45);
  }

  /** Counts the frames drawn, so the HUD over the scene can tell when its backdrop changed. */
  frames = 0;

  protected draw(th: Theme) {
    this.frames++;
    if (!sim.trucks.length) return;
    if (!parts.length) buildParts();
    const g = this.g;
    const fr = F(), d = D();
    const S = store.s;
    if (this.fly) {
      const { from, to, t0 } = this.fly;
      const k = eased(this.now, t0, CAM);
      [this.yaw, this.pitch, this.zoom, this.offX, this.offY] = from.map((v, i) => v + (to[i] - v) * k);
      if (k >= 1) this.fly = null;
    }
    this.cam();
    const site = this.lit(th);
    this.faces = [];
    this.edges = [];
    this.labels = [];
    this.live = site ? [] : null;
    this.grains = site ? [] : null;
    if (!site) {
      if (S.sceneLidar) this.lidar(th);
      if (S.sceneRing) this.ring(th);
      this.rock(th);
    }

    for (const pt of parts) {
      if (site && !pt.label) continue;
      if (!site && pt.fine) continue;
      if (!S.sceneCore && (pt.layer === "core" || pt.layer === "hyd")) continue;
      if (!site) this.emit(pt.mesh.p.map((p) => this.world(pt.frame, p)), pt.mesh, pt.layer);
      if (pt.label) {
        const w = this.world(pt.frame, pt.label.at);
        this.P(w[0], w[1], w[2]);
        this.labels.push({ x: this.px, y: this.py, name: pt.label.name, sub: pt.label.sub?.() ?? "", layer: pt.layer });
      }
    }
    const hot = S.sceneCore ? this.relief() : new Map<string, number>();
    if (S.sceneCore) {
      const lay = (j: string): Layer => (hot.has(j) ? "hot" : "hyd");
      for (const y of [-0.55, 0.55]) this.hyd(this.world("upper", [1.55, y, 1.65]), this.world("boom", [2.7, y, 0.1]), 0.16, lay("boom"));
      this.hyd(this.world("boom", [3.5, 0, 1.75]), this.world("stick", [-0.95, 0, 0.62]), 0.17, lay("stick"));
      this.hyd(this.world("stick", [0.4, 0, 0.5]), this.world("stick", [3.05, 0, 0.62]), 0.14, lay("bucket"));
      for (const y of [-1.0, 1.0]) this.hyd(this.world("truck", [-0.9, y, 1.1]), this.world("truck", [-2.6, y, 1.95]), 0.13);
    }
    this.bucketLoad(fr.fill / d.machine.rated);
    this.heap(th);

    if (site) {
      this.material(th);
      this.light(site, th);
      this.live = this.grains = null;
      if (S.sceneRing) this.ring(th, true);
      this.rock(th, true);
    }
    this.faces.sort((a, b) => a.z - b.z);
    const tone = (l: Layer) => (l === "shell" ? th.text : l === "glass" || l === "sensor" ? th.s3 : l === "load" ? th.warn : l === "hot" ? th.alert : th.s4);
    const fillA: Record<Layer, number> = { shell: 0.045, core: 0.035, glass: 0.07, hyd: 0.0175, sensor: 0.2, load: 0.22, hot: 0.16 };
    const lineA: Record<Layer, number> = { shell: 0.5, core: 0.375, glass: 0.55, hyd: 0.2, sensor: 0.95, load: 0.7, hot: 1 };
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
    for (const layer of ["shell", "glass", "core", "load", "hyd", "sensor", "hot"] as Layer[]) {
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
    if (!site) this.material(th);
    // a hot cylinder gets corner brackets that close on its middle over the first 0.3 s of the flash
    for (const [j, a] of hot) {
      const [p, q] = j === "boom" ? [this.world("upper", [1.55, 0, 1.65]), this.world("boom", [2.7, 0, 0.1])] : j === "stick" ? [this.world("boom", [3.5, 0, 1.75]), this.world("stick", [-0.95, 0, 0.62])] : [this.world("stick", [0.4, 0, 0.5]), this.world("stick", [3.05, 0, 0.62])];
      this.P((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
      const r = 7 + 12 * (1 - Math.min(1, a / 0.3)), c = 4;
      g.strokeStyle = th.alert;
      g.lineWidth = 1.25;
      g.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.moveTo(this.px + sx * r, this.py + sy * (r - c));
        g.lineTo(this.px + sx * r, this.py + sy * r);
        g.lineTo(this.px + sx * (r - c), this.py + sy * r);
      }
      g.stroke();
      g.lineWidth = 1;
    }
    if (S.sceneTrail && !site) this.trail(th);
    this.reticle(th);
    // tip bracket
    this.P(fr.tip[0], fr.tip[1], fr.tip[2]);
    this.bracket(this.px, this.py, hub.isLit("tip") ? th.accent : alpha(th.text, 0.8), "TIP");
    if (S.sceneLabels) this.callouts(th);
    this.readouts(th);
  }

  /** Renders the site through `Light`: ground, lidar, machines, trails and loose material. */
  private light(site: SiteLight, th: Theme) {
    const S = store.s, fr = F(), d = D(), T = terrainNow(), t = d.terrain, ps = E().passes.find((p) => p.k === fr.pass);
    const runs = new Map<number, V[][]>();
    if (S.sceneTrail) {
      const fs = E().frames, cur = fs[sim.f].pass;
      let last = -1;
      for (let i = 0; i <= sim.f; i++) {
        const q = fs[i];
        if (q.pass >= 0 && cur - q.pass <= 7) {
          let r = runs.get(q.pass);
          if (!r) runs.set(q.pass, (r = []));
          if (last !== q.pass) r.push([]);
          r[r.length - 1].push(q.tip as V);
        }
        last = q.pass;
      }
    }
    const trails = [...runs].flatMap(([k, r]) => r.map((p) => ({ p, a: k === fr.pass ? 1 : 0.5 * (2 / 3) ** (fr.pass - k - 1), hot: k === fr.pass })));
    site.render(this.g, this.w, this.h, this.dpr, this.lightCam((this.w - this.inset) / 2, this.midY), this.t, th, {
      parts,
      live: this.live!,
      world: (f, p) => this.world(f as FrameId, p),
      base: fr.base,
      terrain: { x0: t.x0, y0: t.y0, cell: t.cell, nx: t.nx, ny: t.ny, h: T.cur, age: T.age },
      t: fr.t,
      heading: fr.q[0],
      dig: ps?.psi_dig ?? null,
      dump: ps?.psi_truck ?? null,
      past: [],
      truck: { x: fr.truck, y: E().spot[1], yaw: E().yaw },
      rock: d.rock,
      rockLit: hub.isLit("rock"),
      trails,
      grains: this.grains!,
      show: { lidar: S.sceneLidar, cuts: S.sceneCuts, ring: S.sceneRing, glass: S.sceneGlass, core: S.sceneCore },
    });
  }

  /**
   * The bucket tip's paths: the pass under way in full, and every earlier pass of the episode fading by a third per
   * pass. They add up where passes follow the same path, so the usual dig-to-dump route glows and a pass that strays
   * leaves a faint line of its own.
   */
  private trail(th: Theme) {
    const g = this.g;
    const fs = E().frames, f = sim.f, cur = fs[f].pass;
    const paths = new Map<number, Path2D>();
    let last = -1;
    for (let i = 0; i <= f; i++) {
      const fr = fs[i];
      if (fr.pass < 0 || cur - fr.pass > 7) continue;
      this.P(fr.tip[0], fr.tip[1], fr.tip[2]);
      let p = paths.get(fr.pass);
      if (!p) paths.set(fr.pass, (p = new Path2D()));
      last === fr.pass ? p.lineTo(this.px, this.py) : p.moveTo(this.px, this.py);
      last = fr.pass;
    }
    g.lineWidth = 1.25;
    additive(g, th, () => {
      for (const [k, p] of paths) {
        g.strokeStyle = alpha(th.s3, k === cur ? 0.85 : 0.4 * (2 / 3) ** (cur - k - 1));
        g.stroke(p);
      }
    });
    g.lineWidth = 1;
  }

  /**
   * The joints whose cylinders flash for a pressure relief, with how far into the flash each one is. The flash runs on
   * 0.3 s, off 0.15 s and on 0.5 s of replay time, and holds on throughout with reduced motion.
   */
  private relief() {
    const t = F().t, hot = new Map<string, number>();
    for (const ev of E().events) {
      const a = t - ev.t;
      if (ev.kind === "relief" && ev.joint && a >= 0 && a < 0.95 && (a < 0.3 || a >= 0.45 || reducedMotion.matches)) hot.set(ev.joint, a);
    }
    return hot;
  }

  /** The ground height under a world point, from the heightfield at the current frame. */
  private ground(x: number, y: number) {
    const t = D().terrain, T = terrainNow();
    const ix = Math.max(0, Math.min(t.nx - 1, Math.floor((x - t.x0) / t.cell))), iy = Math.max(0, Math.min(t.ny - 1, Math.floor((y - t.y0) / t.cell)));
    return T.cur[iy * t.nx + ix];
  }

  /**
   * Material in the air, as a function of the frame alone so that a scrub shows the same dots. A spill drops dots from
   * the bucket on a parabola, and they lie where they land for 6 s. A dump streams from the bucket into the body.
   */
  private material(th: Theme) {
    const e = E(), fr = F(), dt = D().dt, n = e.frames.length;
    // falling spill dots draw white with a warn core, since warn alone disappears over the dig face's orange returns
    const dots = new Path2D(), cores = new Path2D(), air = new Path2D(), airCores = new Path2D();
    const dot = (x: number, y: number, z: number, s: number, falling = false) => {
      if (this.grains) return void this.grains.push(x, y, z, s, falling ? 1 : 0.25);
      this.P(x, y, z);
      (falling ? air : dots).rect(this.px - s / 2, this.py - s / 2, s, s);
      (falling ? airCores : cores).rect(this.px - 0.5, this.py - 0.5, 1, 1);
    };
    for (const ev of e.events) {
      const a0 = fr.t - ev.t;
      if (ev.kind !== "spill" || a0 < 0 || a0 > 6) continue;
      const fi = Math.min(n - 2, Math.round(ev.t / dt));
      const p0 = e.frames[fi].tip, p1 = e.frames[fi + 1].tip;
      const v = [0, 1, 2].map((i) => ((p1[i] - p0[i]) / dt) * 0.25);
      const gz = this.ground(p0[0], p0[1]);
      for (let i = 0; i < 16; i++) {
        let a = a0 - i * 0.05;
        if (a < 0) break;
        const hs = Math.imul(i + 7 + ev.pass * 31, 2654435761) >>> 0;
        const jx = ((hs & 255) / 255 - 0.5) * 0.5, jy = (((hs >> 8) & 255) / 255 - 0.5) * 0.5;
        const z0 = p0[2] - 0.35, vz = Math.min(0, v[2]);
        // the landing time solves z0 + vz a - 4.9 a^2 = ground
        const land = (vz + Math.sqrt(vz * vz + 19.6 * Math.max(0, z0 - gz))) / 9.8;
        a = Math.min(a, land);
        dot(p0[0] + (v[0] + jx) * a, p0[1] + (v[1] + jy) * a, Math.max(gz, z0 + vz * a - 4.9 * a * a), a >= land ? 2 : 2.6, a < land);
      }
    }
    if (fr.phase === "dump") {
      const dm = e.dumps.find((x) => x.pass === fr.pass);
      const a = dm ? fr.t - dm.t : -1;
      if (dm && a > -0.6 && a < 0.9) {
        const tip = fr.tip, bed = D().truck.top + 0.2, m = Math.round(4 + dm.v * 3);
        for (let j = 0; j < m; j++) {
          const s = (fr.t * 1.7 + j / m) % 1;
          const hs = Math.imul(j + 3, 2654435761) >>> 0;
          dot(tip[0] + ((hs & 255) / 255 - 0.5) * 0.9, tip[1] + (((hs >> 8) & 255) / 255 - 0.5) * 0.9, tip[2] - 0.3 - (tip[2] - 0.3 - bed) * s * s, 2.4);
        }
      }
    }
    if (this.grains) return;
    solid(this.g, () => {
      this.g.fillStyle = alpha(th.warn, 0.95);
      this.g.fill(dots);
      this.g.fillStyle = alpha(th.text, 0.9);
      this.g.fill(cores);
      this.g.fill(air);
      this.g.fillStyle = th.warn;
      this.g.fill(airCores);
    });
  }

  /**
   * Corner brackets around the evidence of the locked finding. They close from wide to tight as the camera settles,
   * and they follow the evidence while it moves.
   */
  private reticle(th: Theme) {
    const f = hub.inspect;
    if (!lock || !f || f.id !== lock.id || lock.ep !== sim.ep) return;
    const pts: V[] = [];
    if (lock.aim === "truck") {
      for (const x of [-6.4, -0.5]) for (const y of [-1.7, 1.7]) for (const z of [1.7, 3.4]) pts.push(this.world("truck", [x, y, z]));
    } else if (lock.aim === "rock") {
      const [cx, cy, r] = D().rock, gz = this.ground(cx, cy);
      for (let i = 0; i < 8; i++) pts.push([cx + Math.cos(i * 0.785) * r, cy + Math.sin(i * 0.785) * r, gz + 0.1]);
    } else {
      const tp = F().tip;
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) pts.push([tp[0] + x, tp[1] + y, tp[2] + z]);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      this.P(p[0], p[1], p[2]);
      x0 = Math.min(x0, this.px);
      x1 = Math.max(x1, this.px);
      y0 = Math.min(y0, this.py);
      y1 = Math.max(y1, this.py);
    }
    const k = eased(this.now, lock.t0, 420, 200);
    const pad = 5 + (1 - k) * 34, c = 8;
    x0 -= pad;
    y0 -= pad;
    x1 += pad;
    y1 += pad;
    const g = this.g;
    g.strokeStyle = alpha(sevTone(th, f.severity), 0.3 + 0.65 * k);
    g.lineWidth = 1.25;
    g.beginPath();
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x1, y1, -1, -1], [x0, y1, 1, -1]]) {
      g.moveTo(x, y + sy * c);
      g.lineTo(x, y);
      g.lineTo(x + sx * c, y);
    }
    g.stroke();
    g.lineWidth = 1;
    if (k >= 1) this.label(f.id.toUpperCase(), x0, y0 - 7, sevTone(th, f.severity), 7, "left", 0.9, true, 600);
  }

  /** Over the lit scene, type gets a soft dark halo, so it reads against bright ground. */
  protected label(s: string, x: number, y: number, color: string, px = 8, align: CanvasTextAlign = "left", a = 1, mono = true, weight = 500) {
    if (!this.site) return super.label(s, x, y, color, px, align, a, mono, weight);
    this.g.shadowColor = theme(this).void;
    this.g.shadowBlur = 5 * this.dpr;
    super.label(s, x, y, color, px, align, a, mono, weight);
    super.label(s, x, y, color, px, align, a, mono, weight);
    this.g.shadowBlur = 0;
    this.g.shadowColor = "transparent";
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
    // The scan reaches about 1.5 times past the surveyed grid, at a coarser spacing so the dot count stays about the
    // same. Its outline is a wobbling oval, and the dots thin out toward it. Past the grid, each point takes the
    // height of the nearest edge cell plus rolling ground that grows with the distance out.
    const cx = t.x0 + (t.nx * t.cell) / 2, cy = t.y0 + (t.ny * t.cell) / 2, hx = t.nx * t.cell * 0.8, hy = t.ny * t.cell * 0.8, st = t.cell * 1.42;
    const mx = Math.ceil((2 * hx) / st), my = Math.ceil((2 * hy) / st);
    for (let iy = 0; iy < my; iy++)
      for (let ix = 0; ix < mx; ix++) {
        const hsh = Math.imul(iy * mx + ix + 7919, 2654435761) >>> 0;
        const x = cx - hx + (ix + 0.5 + ((hsh & 1023) / 1023 - 0.5) * 0.8) * st, y = cy - hy + (iy + 0.5 + (((hsh >> 10) & 1023) / 1023 - 0.5) * 0.8) * st;
        const u = (x - cx) / hx, v = (y - cy) / hy, rr = Math.hypot(u, v), a = Math.atan2(v, u);
        const edge = 0.93 + 0.06 * Math.sin(3 * a + 0.7) + 0.04 * Math.sin(7 * a + 2.1) + 0.02 * Math.sin(13 * a);
        if (rr > edge || (rr > edge - 0.2 && ((hsh >>> 20) & 1023) / 1023 < (rr - edge + 0.2) / 0.2)) continue;
        const fx = (x - t.x0) / t.cell, fy = (y - t.y0) / t.cell;
        const gx = Math.max(0, Math.min(t.nx - 1, Math.floor(fx))), gy = Math.max(0, Math.min(t.ny - 1, Math.floor(fy)));
        const c = gy * t.nx + gx, out = Math.max(-fx, fx - t.nx, -fy, fy - t.ny, 0);
        const h = T.cur[c] + Math.min(1, out / 6) * (0.9 * Math.sin(x * 0.19 + y * 0.11) + 0.6 * Math.sin(x * 0.07 - y * 0.23 + 1.3));
        this.P(x, y, h);
        const px = this.px - sz / 2, py = this.py - sz / 2;
        if (px < -4 || py < -4 || px > this.w + 4 || py > this.h + 4) continue;
        const k = Math.max(0, Math.min(nb - 1, Math.floor(((h + 0.6) / 5.4) * nb)));
        const fz = this.fade(this.pz);
        const fb = Math.max(0, Math.min(nf - 1, Math.floor(((fz - 0.28) / 0.72) * nf)));
        if (store.s.sceneCuts && !out && fr.t - T.age[c] < 30) {
          hot[fb].rect(px - 0.3, py - 0.3, sz + 0.6, sz + 0.6);
          continue;
        }
        bins[k][fb].rect(px, py, sz, sz);
      }
    // on a light ground the series inks are too pale for single-pixel dots, so they are pulled toward the text
    // color. A print palette grades from the text ink to the second series ink instead, as two overprinted inks would.
    // On a dark ground they lean toward a mid grey, so the tip paths in the same inks stand out over the cloud.
    const grey = mix(th.text, th.void, 0.45);
    const ink = (k: number) => (th.print ? mix(th.text, th.s2, k) : th.light ? mix(mix(th.s3, th.s4, k), th.text, 0.35) : mix(mix(th.s3, th.s4, k), grey, 0.45));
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
  private ring(th: Theme, typeOnly = false) {
    const g = this.g;
    const o = 0.75;
    const fr = F();
    const [bx, bz] = fr.base;
    const at = (a: number, r: number) => (this.P(bx + Math.cos(a) * r, Math.sin(a) * r, bz + 0.05), [this.px, this.py] as const);
    const N = 120;
    if (!typeOnly) {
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
    }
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
    if (ps && !typeOnly) {
      mark(ps.psi_dig, alpha(th.s3, o), 10.3, 11.6);
      mark(ps.psi_truck, alpha(th.ok, o), 10.3, 11.6);
    }
    if (store.s.sceneTrail && !typeOnly)
      for (let k = 4; k >= 1; k--) {
        const past = E().frames[Math.max(0, sim.f - k * 2)];
        if (Math.abs(past.q[0] - fr.q[0]) > 0.004) mark(past.q[0], alpha(th.text, (0.5 - k * 0.1) * o), 10.15, 11.65);
      }
    const f = hub.inspect;
    if (ps && f?.id === "spot" && f.evidence.includes(`truck:${sim.ep}`)) {
      // the wide swing as a band inside the ring, from the median truck's heading to this truck's
      const a0 = ps.psi_dig + (artData().medSw * Math.PI) / 180, a1 = ps.psi_truck;
      const k = f.id === ink.id ? eased(this.now, ink.t0, 500, 150) : 1;
      const am = a0 + (a1 - a0) * k, n = 24;
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        const [x, y] = at(a0 + ((am - a0) * i) / n, 10.35);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      for (let i = n; i >= 0; i--) {
        const [x, y] = at(a0 + ((am - a0) * i) / n, 9.75);
        g.lineTo(x, y);
      }
      g.closePath();
      g.fillStyle = alpha(th.warn, 0.32);
      g.fill();
      g.strokeStyle = alpha(th.warn, 0.9);
      g.stroke();
      mark(a0, alpha(th.text, 0.7 * o), 9.6, 10.5);
      // the wedge from the turret out to the band, as in the finding's diagram
      const [cx, cy] = at(0, 0), [mx, my] = at(a0, 9.75), [ax, ay] = at(am, 9.75);
      g.setLineDash([3, 3]);
      g.strokeStyle = alpha(th.text, 0.6);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(mx, my);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = th.warn;
      g.lineWidth = 1.25;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(ax, ay);
      g.stroke();
      g.lineWidth = 1;
      if (k >= 1) {
        // the open ground between the machines, along the truck's ray, keeps the tag off both bodies
        const [lx, ly] = at(a1, 5.5);
        noteTag(g, th, `+${deg(Math.abs(a1 - a0)).toFixed(0)}° THIS PASS`, lx, ly, "warn", "left", true);
      }
    }
    if (!typeOnly) mark(fr.q[0], alpha(th.text, o), 10.0, 11.8);
    const [hx, hy] = at(fr.q[0], 9.5);
    this.label(`${((360 - deg(fr.q[0])) % 360).toFixed(1).padStart(5, "0")}°`, hx, hy, th.text, 7.5, "center", 0.9 * o);
  }

  private rock(th: Theme, typeOnly = false) {
    const [cx, cy, r] = D().rock;
    const g = this.g;
    const lit = hub.isLit("rock");
    // another finding's lock-on leaves the patch labels quiet, and a lock-on to the patch puts its code on the reticle
    const d = lock && lock.ep === sim.ep && lock.aim !== "rock" ? 0.45 : 1;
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
    if (!typeOnly) g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    const b = F().base, aw = Math.atan2(cy, cx - b[0]);
    this.P(cx + Math.cos(aw) * (r + 1.5), cy + Math.sin(aw) * (r + 1.5), 4.8);
    this.label("HARD GROUND", this.px, this.py, th.alert, 7.5, "center", (lit ? 1 : 0.6) * d);
    this.label("8× HARDNESS", this.px, this.py + 9, th.alert, 6.5, "center", (lit ? 0.8 : 0.4) * d);
    const mk = hub.mark("rock");
    if (mk?.notes.length && !(lock && lock.ep === sim.ep)) noteTag(g, th, mk.notes.join(" "), this.px, this.py + 20, mk.sev, "left", lit);
  }

  /** Pale component callouts: a marker on the part, an elbow leader and a two-line label, stacked per side. */
  private callouts(th: Theme) {
    const g = this.g;
    const k = store.theme().scale;
    const gap = 20 * k;
    // a lock-on leaves the reticle as the one annotation at full strength
    const d = lock?.ep === sim.ep ? 0.45 : 1;
    const sides = [[], this.labels];
    sides.forEach((ls, si) => {
      ls.sort((a, b) => a.y - b.y);
      const ys = ls.map((l) => l.y - 10);
      for (let it = 0; it < 40; it++)
        for (let i = 1; i < ys.length; i++) {
          const o = ys[i - 1] + gap - ys[i];
          if (o > 0) (ys[i - 1] -= o / 2, ys[i] += o / 2);
        }
      ls.forEach((l, i) => {
        // each label stands a short elbow right of its own part, its shelf as long as its name
        const ty = ys[i];
        const tx = Math.min(this.w - this.inset - 70, l.x + 34 + Math.abs(ty + 4 - l.y) * 0.4);
        this.font(7.5, true, 600);
        const sw = Math.max(this.g.measureText(l.name).width, (this.font(6.5), this.g.measureText(l.sub).width)) + 6;
        const c = l.layer === "shell" ? th.text : l.layer === "glass" || l.layer === "sensor" ? th.s3 : l.layer === "load" ? th.warn : th.s4;
        g.strokeStyle = alpha(c, 0.45 * d);
        g.beginPath();
        g.moveTo(l.x, l.y);
        g.lineTo(tx, ty + 4);
        g.lineTo(tx + (si ? sw : -sw), ty + 4);
        g.stroke();
        g.fillStyle = alpha(c, 0.9 * d);
        g.beginPath();
        g.moveTo(l.x, l.y - 2.5);
        g.lineTo(l.x + 2.5, l.y);
        g.lineTo(l.x, l.y + 2.5);
        g.lineTo(l.x - 2.5, l.y);
        g.closePath();
        g.fill();
        const ax = si ? tx + 1 : tx - 1;
        this.label(l.name, ax, ty - 2, th.text, 7.5, si ? "left" : "right", 0.62 * d, false, 600);
        if (l.sub) this.label(l.sub, ax, ty + 9, c, 6.5, si ? "left" : "right", 0.55 * d);
      });
    });
  }

  private readouts(th: Theme) {
    const fr = F(), e = E();
    this.g.save();
    this.g.translate(6, this.high);
    const n = e.passes.length;
    this.hud(th, `${e.id} · PASS ${fr.pass >= 0 ? fr.pass + 1 : "–"}/${n} · ${fr.phase.toUpperCase()} · T ${fr.t.toFixed(1)}s`, this.h - this.low - this.high);
    this.label("352", 8, 40, th.text, 30, "left", 0.78, false, 300);
    this.label("CAT", 62, 32, th.text, 8, "left", 0.5, false, 600);
    this.label(`${D().truck.model.toUpperCase()} · ${D().trucks.length} TRUCKS`, 62, 44, th.text, 7, "left", 0.4);
    const box = (x: number, k: string, v: string, c: string) => {
      const y = 40;
      this.label(k, x, y - 12, c, 6.5, "left", 0.7, true, 600);
      this.label(`> ${v} <`, x, y + 2, th.text, 13, "left", 0.9, false, 400);
    };
    box(this.w - this.inset - 250, "SWING", `${((360 - deg(fr.q[0])) % 360).toFixed(1)}°`, th.s4);
    box(this.w - this.inset - 140, "PAYLOAD", `${fr.payload.toFixed(1)} T`, th.warn);
    this.g.restore();
  }

  protected step() {
    if (!sim.playing || flight.on) return;
    const n = E().frames.length;
    const rp = lock?.stage === 2 ? lock : null;
    if (rp && performance.now() < rp.go) return;
    sim.pos = Math.min(rp ? rp.f1 : n - 1, sim.pos + ((rp ? 1 : sim.speed) * 10) / 30);
    sim.f = Math.floor(sim.pos);
    if (rp && sim.pos >= rp.f1) (rp.stage = 3), (sim.playing = false);
    if (sim.f >= n - 1) sim.playing = false;
    refresh();
  }
}

/* evidence windows ------------------------------------------------------------------------------------------- */

interface Span { phase: string; pass: number; t0: number; t1: number }
const spanCache: Span[][] = [];

/** The runs of one phase of one pass in an episode, with their start and end times. */
function spans(ep: number) {
  if (spanCache[ep]) return spanCache[ep];
  const fs = sim.trucks[ep].frames, out: Span[] = [];
  let s = 0;
  for (let i = 1; i <= fs.length; i++)
    if (i === fs.length || fs[i].phase !== fs[s].phase || fs[i].pass !== fs[s].pass) {
      out.push({ phase: fs[s].phase, pass: fs[s].pass, t0: fs[s].t, t1: fs[i - 1].t });
      s = i;
    }
  return (spanCache[ep] = out);
}

/**
 * The time windows of the current episode that a finding is about: its passes, or for a wide spot the swings, for an
 * off payload the dumps and for a late truck the wait before it.
 */
function windows(f: Finding | null): [number, number][] {
  if (!f || f.id !== ink.id) return [];
  const ep = sim.ep, e = E(), out: [number, number][] = [];
  for (const id of f.evidence) {
    const m = /^pass:(\d+):(\d+)$/.exec(id);
    const p = m && Number(m[1]) === ep ? e.passes[Number(m[2])] : null;
    if (p) out.push([p.t0, p.t0 + p.cycle]);
  }
  if (out.length) return out;
  const phase = (ph: string) => spans(ep).filter((s) => s.phase === ph).map((s) => [s.t0, s.t1] as [number, number]);
  if (f.id === "wait" && f.evidence.includes(`ep:${ep}`)) return [[0, e.arrive]];
  if (f.id === "spot" && f.evidence.includes(`truck:${ep}`)) return phase("swing");
  if (f.id === "payload" && f.evidence.includes(`ep:${ep}`)) return e.passes.map((p) => [p.t0, p.t0 + p.cycle]);
  return out;
}

/**
 * How far the ink of the pinned finding has drawn over the time axis, from 0 to 1. During a lock-on the ink waits for
 * the camera, grows with the playhead's flight so that it reaches the replay's first frame as the playhead lands, then
 * follows the playhead through the replay. It covers the whole axis once the replay holds or stops. A finding without
 * a lock-on sweeps over in INK ms.
 */
function sweep(now: number) {
  if (!lock || lock.id !== ink.id || lock.ep !== sim.ep) return eased(now, ink.t0, INK);
  const n = E().frames.length - 1;
  if (lock.stage === 0) return 0;
  if (lock.stage === 1) return (lock.f0 / n) * (flight.on ? eased(now, flight.t0, flight.ms) : 1);
  return lock.stage === 2 ? sim.pos / n : 1;
}

/** Time at a fractional frame, for a playhead between frames. */
function tAt(pos: number) {
  const fs = E().frames, i = Math.max(0, Math.min(fs.length - 1, Math.floor(pos))), j = Math.min(fs.length - 1, i + 1);
  return fs[i].t + (fs[j].t - fs[i].t) * (pos - i);
}

/** Frame index of a time in the current episode, clamped to the episode. */
const frameAt = (t: number) => Math.max(0, Math.min(E().frames.length - 1, Math.round(t / D().dt)));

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
      let p: Spot | null = null;
      if (id.startsWith("ev:")) {
        const [ep, k] = id.slice(3).split(":").map(Number);
        if (ep !== sim.ep || !E().events[k]) return null;
        p = { x: rc.left + this.x(E().events[k].t), y: rc.top + 38.5, r: 3, kind: "point" };
      } else if (id.startsWith("pass:")) {
        const [ep, k] = id.slice(5).split(":").map(Number);
        const ps = ep === sim.ep ? E().passes[k] : null;
        if (!ps) return null;
        const x0 = this.x(ps.t0), x1 = this.x(ps.t0 + ps.cycle);
        p = { x: rc.left + (x0 + x1 - 1) / 2, y: rc.top + 22.5, w: x1 - x0 - 1, h: 11, kind: "row" };
      }
      return p && within(this, p) ? p : null;
    });
    // a press flies the playhead to the pointer, and a drag then moves it with the pointer
    const go = (e: PointerEvent, drag = false) => {
      const f = (((e.offsetX - this.L) / (this.w - this.L - 6)) * this.dur()) / D().dt;
      sim.playing = false;
      if (!drag) return flyTo(f);
      flight.on = false;
      flight.t0 = -1e9;
      seek(f);
      refresh();
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.offsetX < this.L) return;
      this.cv.setPointerCapture(e.pointerId);
      endReplay();
      go(e);
      const mv = (ev: PointerEvent) => go(ev, true);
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
    const f = hub.inspect, win = windows(f);
    // everything but the playhead depends only on the episode, the hub and the size, so it stays in layers
    const key = `${sim.ep}:${this.hubRev}`;
    this.layer("tracks", `${key}:${win.length > 0}`, () => this.tracks(th, win.length ? 0.65 : 1));
    if (f && win.length) {
      const k = sweep(this.now), xr = this.x(this.dur() * k), g = this.g;
      g.save();
      g.beginPath();
      g.rect(0, 0, xr, this.h);
      g.clip();
      this.layer("ink", key, () => this.ink(th, win, f));
      g.restore();
      if (k < 1 && lock?.stage !== 2) for (const [t0, t1] of win) if (xr >= this.x(t0) && xr <= this.x(t1)) this.hair(xr, 50, xr, this.h - 2, th.text, 0.9);
    }
    for (const [gf, a] of ghosts(this.now)) {
      const gx = this.x(tAt(gf));
      this.hair(gx, 0, gx, this.h, th.accent, a);
    }
    const t = tAt(sim.pos), x = this.x(t);
    this.hair(x, 0, x, this.h, th.accent, 1);
    this.label(`${t.toFixed(1)}s`, x + 3, this.h - 6, th.accent, 7.5);
  }

  /** The three trace rows: bucket fill, truck payload and the highest cylinder pressure. */
  private rows(th: Theme) {
    const d = D(), rh = (this.h - 52) / 3;
    const spec: [string, number, number, (f: Frame) => number, string, number][] = [
      ["BUCKET M³", 0, 4.2, (f) => f.fill, th.warn, d.machine.rated],
      ["PAYLOAD T", 0, 46, (f) => f.payload, th.s4, d.truck.rated],
      ["MAX BAR", 0, 380, (f) => Math.max(...f.bar), th.s2, d.machine.relief],
    ];
    return spec.map(([name, lo, hi, fn, c, ref], ri) => {
      const y0 = 50 + ri * rh, h = rh - 4;
      return { name, fn, c, ref, y0, h, Y: (v: number) => y0 + h - 1 - ((v - lo) / (hi - lo)) * (h - 2) };
    });
  }

  private tracks(th: Theme, dim: number) {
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
    for (const [ri, r] of this.rows(th).entries()) {
      key(r.name, r.y0 + r.h / 2);
      this.track(th, r.y0, r.h);
      this.hair(this.L, r.Y(r.ref), this.w - 6, r.Y(r.ref), alpha(r.c, 0.5), 1, [3, 3]);
      const p = new Path2D();
      e.frames.forEach((f, i) => (i ? p.lineTo(this.x(f.t), r.Y(r.fn(f))) : p.moveTo(this.x(f.t), r.Y(r.fn(f)))));
      if (ri === 0) {
        const a = new Path2D(p);
        a.lineTo(this.x(this.dur()), r.y0 + r.h - 1);
        a.lineTo(this.x(0), r.y0 + r.h - 1);
        g.fillStyle = alpha(r.c, 0.14 * dim);
        g.fill(a);
      }
      this.line(p, r.c, 1, 0.9 * dim);
    }
  }

  /** The traces inside a finding's windows at full strength, under a severity rule along the pass row. */
  private ink(th: Theme, win: [number, number][], f: Finding) {
    const g = this.g, e = E(), rows = this.rows(th);
    for (const [t0, t1] of win) {
      const x0 = this.x(t0), x1 = this.x(t1);
      g.fillStyle = sevTone(th, f.severity);
      g.fillRect(x0, 14, Math.max(1, x1 - x0 - 1), 1.5);
      g.fillStyle = alpha(th.text, 0.04);
      g.fillRect(x0, 48, x1 - x0, this.h - 50);
      for (const [ri, r] of rows.entries()) {
        const p = new Path2D();
        for (let i = frameAt(t0), j = i; i <= frameAt(t1); i++) {
          const fr = e.frames[i];
          i === j ? p.moveTo(this.x(fr.t), r.Y(r.fn(fr))) : p.lineTo(this.x(fr.t), r.Y(r.fn(fr)));
        }
        if (ri === 0) {
          const a = new Path2D(p);
          a.lineTo(x1, r.y0 + r.h - 1);
          a.lineTo(x0, r.y0 + r.h - 1);
          g.fillStyle = alpha(r.c, 0.3);
          g.fill(a);
        }
        this.line(p, r.c, 1.4, 1);
      }
    }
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
      const p: Spot = { x: rc.left + L + (f / (E().frames.length - 1)) * W, y: rc.top + j * rh + rh * 0.62, kind: "point" };
      return within(this, p) ? p : null;
    });
  }

  /** With `bare`, as beside the folded passes, the joint names and ranges stay with the passes and the plot starts at the edge. */
  private geom() {
    const L = this.hasAttribute("bare") ? 12 : 34;
    return { L, W: this.w - L - 4, rh: (this.h - 12) / 4 };
  }

  protected draw(th: Theme) {
    if (!sim.trucks.length) return;
    const f = hub.inspect, win = f?.id === "wait" ? [] : windows(f);
    const { L, W, rh } = this.geom();
    const n = E().frames.length;
    const X = (pos: number) => L + (pos / (n - 1)) * W;
    // the traces depend only on the episode, the hub and the size, so they stay in layers under the playhead
    const key = `${sim.ep}:${this.hubRev}`;
    this.layer("traces", `${key}:${win.length > 0}`, () => this.traces(th, win.length ? 0.65 : 1));
    if (f && win.length) {
      const k = sweep(this.now), xr = L + W * k, g = this.g;
      g.save();
      g.beginPath();
      g.rect(0, 0, xr, this.h);
      g.clip();
      this.layer("ink", key, () => this.ink(th, win));
      g.restore();
      if (k < 1 && lock?.stage !== 2) for (const [t0, t1] of win) if (xr >= X(frameAt(t0)) && xr <= X(frameAt(t1))) this.hair(xr, 0, xr, 4 * rh, th.text, 0.9);
    }
    for (const [gf, a] of ghosts(this.now)) this.hair(X(gf), 0, X(gf), 4 * rh, th.accent, a);
    const x = X(sim.pos);
    this.hair(x, 0, x, 4 * rh, th.accent, 1);
    const fr = F();
    for (let j = 0; j < 4; j++) {
      const v = j === 0 ? `${Math.round(Math.abs(fr.tau[0]))} kN·m` : `${Math.round(fr.bar[j - 1])} bar`;
      this.label(`${deg(fr.q[j]).toFixed(1)}° · ${v}`, Math.min(x + 4, L + W - 80), j * rh + 8, th.accent, 7.5);
    }
  }

  /** The scales of joint `j`: angle above, cylinder pressure or swing torque below. */
  private row(j: number) {
    const e = E(), d = D();
    const { rh } = this.geom();
    const y0 = j * rh;
    const qh = rh * 0.52, py0 = y0 + qh + 3, ph = rh - qh - 8;
    let mn = Infinity, mx = -Infinity;
    for (const f of e.frames) (mn = Math.min(mn, f.q[j], f.cmd[j])), (mx = Math.max(mx, f.q[j], f.cmd[j]));
    const pad = (mx - mn) * 0.1 + 0.02;
    mn -= pad;
    mx += pad;
    const max = j === 0 ? d.machine.tau_max.swing : d.machine.relief * 1.08;
    return {
      y0, qh, mn, mx,
      Y: (v: number) => y0 + 3 + (1 - (v - mn) / (mx - mn)) * (qh - 4),
      PY: (v: number) => py0 + ph - (Math.min(v, max) / max) * ph,
      val: (f: Frame) => (j === 0 ? Math.abs(f.tau[0]) : f.bar[j - 1]),
      lim: j === 0 ? d.machine.tau_max.swing : d.machine.relief,
    };
  }

  private traces(th: Theme, dim: number) {
    const g = this.g;
    const e = E();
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
      const { y0, qh, mn, mx, Y, PY, val, lim } = this.row(j);
      if (L > 12) {
        this.label(JOINTS[j], 2, y0 + 8, th.text, 7.5, "left", 1, false, 600);
        this.label(`${deg(mn).toFixed(0)}…${deg(mx).toFixed(0)}°`, 2, y0 + 18, alpha(th.text, 0.35), 6.5);
      }
      this.hair(L, y0 + qh, L + W, y0 + qh, th.line, 0.6);
      const qp = new Path2D(), cp = new Path2D();
      e.frames.forEach((f, i) => {
        i ? qp.lineTo(X(i), Y(f.q[j])) : qp.moveTo(X(i), Y(f.q[j]));
        i ? cp.lineTo(X(i), Y(f.cmd[j])) : cp.moveTo(X(i), Y(f.cmd[j]));
      });
      g.setLineDash([2, 2]);
      this.line(cp, alpha(th.text, 0.55), 1, 0.8 * dim);
      g.setLineDash([]);
      this.line(qp, th.s1, 1.2, 0.95 * dim);
      this.hair(L, PY(lim), L + W, PY(lim), alpha(th.alert, 0.6), 1, [3, 3]);
      const pp = new Path2D();
      e.frames.forEach((f, i) => (i ? pp.lineTo(X(i), PY(val(f))) : pp.moveTo(X(i), PY(val(f)))));
      this.line(pp, alpha(th.s4, 0.85), 1, 0.85 * dim);
      e.frames.forEach((f, i) => {
        if (val(f) >= lim * 0.97) {
          g.fillStyle = th.alert;
          g.fillRect(X(i) - 0.5, PY(lim) - 1, 1.5, 2.5);
        }
      });
      this.label(j === 0 ? `τ ${lim} kN·m` : `${lim} bar`, L + W - 2, PY(lim) - 5, alpha(th.alert, 0.7), 6.5, "right");
    }
  }

  /**
   * Each joint inside a finding's windows: the actual angle in white over its command, the gap between them hatched,
   * and the pressure at full strength. A severity rule marks each window on the time axis.
   */
  private ink(th: Theme, win: [number, number][]) {
    const g = this.g, e = E();
    const { L, W, rh } = this.geom();
    const n = e.frames.length, B = 4 * rh;
    const rows = [0, 1, 2, 3].map((j) => this.row(j));
    const X = (i: number) => L + (i / (n - 1)) * W;
    const hatch = hatchPattern(g, th.text, this.dpr);
    for (const [t0, t1] of win) {
      const i0 = frameAt(t0), i1 = frameAt(t1);
      g.fillStyle = th.text;
      g.fillRect(X(i0), B - 1, Math.max(1, X(i1) - X(i0)), 2);
      this.hair(X(i0), 0, X(i0), B, alpha(th.text, 0.22), 1);
      this.hair(X(i1), 0, X(i1), B, alpha(th.text, 0.22), 1);
      for (let j = 0; j < 4; j++) {
        const { Y, PY, val } = rows[j];
        const qp = new Path2D(), cp = new Path2D(), gap = new Path2D(), pp = new Path2D();
        for (let i = i0; i <= i1; i++) {
          const fr = e.frames[i];
          i === i0 ? (qp.moveTo(X(i), Y(fr.q[j])), cp.moveTo(X(i), Y(fr.cmd[j])), pp.moveTo(X(i), PY(val(fr)))) : (qp.lineTo(X(i), Y(fr.q[j])), cp.lineTo(X(i), Y(fr.cmd[j])), pp.lineTo(X(i), PY(val(fr))));
          i === i0 ? gap.moveTo(X(i), Y(fr.q[j])) : gap.lineTo(X(i), Y(fr.q[j]));
        }
        for (let i = i1; i >= i0; i--) gap.lineTo(X(i), Y(e.frames[i].cmd[j]));
        gap.closePath();
        g.globalAlpha = 0.5;
        g.fillStyle = hatch;
        g.fill(gap);
        g.globalAlpha = 1;
        g.setLineDash([2, 2]);
        this.line(cp, alpha(th.text, 0.75), 1, 0.9);
        g.setLineDash([]);
        this.line(qp, th.text, 1.3, 1);
        this.line(pp, th.s4, 1.1, 1);
      }
    }
  }
}

/**
 * Every pass of every truck folded onto one cycle: each joint's angle and pressure against the seconds since its pass
 * began. The passes draw at low strength and add up, so the usual motion forms a bright core and a pass that strays,
 * such as one in hard ground, leaves a faint line of its own. The pass under way draws on top in full, up to the
 * playhead.
 */
export class SimFold extends AxCanvas {
  private folds: { ep: number; k: number; i0: number; i1: number; hard: boolean }[] = [];
  private span = 1;
  private rng: { mn: number; mx: number; max: number }[] = [];
  private last: SimFold["folds"][number] | null = null;
  private sweep: SimFold["folds"][number] | null = null;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
  }

  /** Splits the episodes into passes and finds each joint's range over all of them, once the data is in. */
  private fold() {
    if (this.folds.length || !sim.trucks.length) return;
    const d = D();
    this.rng = JOINTS.map((_, j) => ({ mn: Infinity, mx: -Infinity, max: j === 0 ? d.machine.tau_max.swing : d.machine.relief * 1.08 }));
    sim.trucks.forEach((e, ep) => {
      for (const p of e.passes) {
        const i0 = e.frames.findIndex((f) => f.pass === p.k);
        if (i0 < 0) continue;
        let i1 = i0;
        while (i1 + 1 < e.frames.length && e.frames[i1 + 1].pass === p.k) i1++;
        this.folds.push({ ep, k: p.k, i0, i1, hard: p.hard > 0.3 });
        this.span = Math.max(this.span, e.frames[i1].t - e.frames[i0].t);
        for (let i = i0; i <= i1; i++) e.frames[i].q.forEach((q, j) => ((this.rng[j].mn = Math.min(this.rng[j].mn, q)), (this.rng[j].mx = Math.max(this.rng[j].mx, q))));
      }
    });
  }

  private geom() {
    const rh = (this.h - 12) / 4;
    return { L: 34, W: this.w - 34 - 4, rh, qh: rh * 0.52 };
  }

  /** The paths of pass `fo` for joint `j` up to frame `upto`: its angle and its pressure. */
  private paths(fo: SimFold["folds"][number], j: number, upto = Infinity) {
    const { L, W, rh, qh } = this.geom();
    const e = sim.trucks[fo.ep], t0 = e.frames[fo.i0].t, r = this.rng[j];
    const pad = (r.mx - r.mn) * 0.1 + 0.02, mn = r.mn - pad, mx = r.mx + pad;
    const y0 = j * rh, py0 = y0 + qh + 3, ph = rh - qh - 8;
    const q = new Path2D(), p = new Path2D();
    for (let i = fo.i0; i <= Math.min(fo.i1, upto); i++) {
      const f = e.frames[i], x = L + ((f.t - t0) / this.span) * W;
      const y = y0 + 3 + (1 - (f.q[j] - mn) / (mx - mn)) * (qh - 4);
      const v = j === 0 ? Math.abs(f.tau[0]) : f.bar[j - 1];
      const py = py0 + ph - (Math.min(v, r.max) / r.max) * ph;
      i === fo.i0 ? (q.moveTo(x, y), p.moveTo(x, py)) : (q.lineTo(x, y), p.lineTo(x, py));
    }
    return { q, p, x: L + ((e.frames[Math.min(fo.i1, upto)].t - t0) / this.span) * W };
  }

  protected draw(th: Theme) {
    this.fold();
    if (!this.folds.length) return;
    const { L, W, rh, qh } = this.geom();
    const B = 4 * rh;
    // the layer swaps this.g for its own context while it paints
    this.layer("folds", String(this.folds.length), () => {
      for (const t of stepTicks(0, this.span, stepFor(this.span, W, 60))) {
        const x = L + (t / this.span) * W;
        this.hair(x, 0, x, B, alpha(th.text, 0.08), 1);
        this.label(`${t}s`, x, B + 8, alpha(th.text, 0.5), 7, "center");
      }
      this.hair(L, B, L + W, B, alpha(th.text, 0.3), 1);
      // about a tenth of full strength per pass, so a dozen passes on the same path reach full ink
      const a = Math.min(0.5, 1 / Math.sqrt(this.folds.length));
      this.g.lineWidth = 1;
      for (let j = 0; j < 4; j++) {
        this.label(JOINTS[j], 2, j * rh + 8, th.text, 7.5, "left", 1, false, 600);
        this.hair(L, j * rh + qh, L + W, j * rh + qh, th.line, 0.6);
        this.blend(() => {
          const g = this.g;
          for (const fo of this.folds) {
            const { q, p } = this.paths(fo, j);
            g.strokeStyle = alpha(fo.hard ? th.alert : th.text, a);
            g.stroke(q);
            g.strokeStyle = alpha(th.s4, a);
            g.stroke(p);
          }
        });
      }
    });
    const fr = F(), cur = this.folds.find((fo) => fo.ep === sim.ep && fo.k === fr.pass) ?? null;
    // when the pass changes, the cursor sweeps back to the start over the pass it drew, and the bright curve behind
    // it gives way to the same pass in the history ink underneath, the erasing edge trailing the cursor by taking
    // twice as long
    if (this.last && cur !== this.last) {
      this.sweep = this.last;
      this.tween("sweep", 240);
      this.tween("erase", 480);
    }
    this.last = cur;
    const k = this.eased("sweep"), ke = this.eased("erase");
    if (this.sweep && ke < 1) {
      const x0 = this.paths(this.sweep, 0).x, xc = x0 + (L - x0) * k, xe = x0 + (L - x0) * ke, g = this.g;
      g.save();
      g.beginPath();
      g.rect(0, 0, xe, B);
      g.clip();
      for (let j = 0; j < 4; j++) {
        const { q, p } = this.paths(this.sweep, j);
        this.line(q, th.s1, 1.25);
        this.line(p, th.s4, 1);
      }
      g.restore();
      this.hair(xc, 0, xc, B, th.accent, 1);
      return;
    }
    this.sweep = null;
    if (!cur) return;
    this.glow(() => {
      for (let j = 0; j < 4; j++) {
        const { q, p, x } = this.paths(cur, j, sim.f);
        this.line(q, th.s1, 1.25);
        this.line(p, th.s4, 1);
        if (j === 0) this.hair(x, 0, x, B, th.accent, 1);
      }
    }, 0.4);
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
        id: "rock", art: "rock", job: "hard digging", severity: "alert", title: `Hard ground adds ${dc.toFixed(1)} s per pass`, metric: `+${dc.toFixed(1)} s`, where: eps.map((i) => trucks[i].id).join(" "),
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
        id: "spot", art: "spot", job: "truck spotting", severity: "warn", title: `${far.map((x) => x.t.id).join(", ")} spotted ${Math.round(far[0].sw - base)}° wide`, metric: `+${(slope * (far[0].sw - base)).toFixed(1)} s/pass`, where: far.map((x) => x.t.id).join(" "),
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
        id: "wait", art: "wait", job: "truck exchange", severity: "warn", title: `Excavator idle ${Math.round(late[0].w)} s for ${late[0].t.id}`, metric: `${Math.round(late[0].w)} s`, where: late.map((x) => x.t.id).join(" "),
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
        id: "payload", art: "payload", job: "payload audit", severity: off.length ? "warn" : "info", title: off.length ? `${off.length} truck${off.length > 1 ? "s" : ""} off target payload` : "Payloads within 92 to 105 %", metric: `${Math.round(avg * 100)} %`, where: off.length ? off.map((x) => x.t.id).join(" ") : `${trucks.length} trucks`,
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
        id: "spill", art: "spill", job: "spillage", severity: "info", title: "Spills follow heaped buckets", metric: `${tot.toFixed(2)} m³`, where: `${sp.length} passes`,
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
        id: "rate", art: "rate", job: "production", severity: "info", title: `${fmt(t)} t loaded in ${Math.round(hrs * 60)} min`, metric: `${fmt(t / hrs)} t/h`, where: `${trucks.length} trucks`,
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

/* finding diagrams ------------------------------------------------------------------------------------------- */

const seg = (k: number, a: number, b: number) => clamp((k - a) / (b - a));
const out3 = (u: number) => 1 - (1 - u) ** 3;

let artCache: ReturnType<typeof buildArt> | null = null;
const artData = () => (artCache ??= buildArt());

/** What the diagrams draw, gathered once from the episodes: dig points, swings, exchanges and cycles. */
function buildArt() {
  const trucks = sim.trucks, dt = D().dt;
  const all = trucks.flatMap((t, ei) => t.passes.filter((p) => p.t_end).map((p) => ({ p, ei })));
  const dig = new Map<string, number[]>();
  trucks.forEach((t, ei) => {
    for (const s of spans(ei)) if (s.phase === "dig") dig.set(`${ei}:${s.pass}`, t.frames[Math.min(t.frames.length - 1, Math.round((s.t0 + s.t1) / 2 / dt))].tip);
  });
  const sw = trucks.map((t) => mean(t.passes.map((p) => p.swing)));
  const arrive = trucks.map((t) => t.arrive);
  const relief = new Set(trucks.flatMap((t, ei) => t.events.filter((e) => e.kind === "relief").map((e) => `${ei}:${e.pass}`)));
  return { all, dig, sw, medSw: median(sw), far: sw.indexOf(Math.max(...sw)), arrive, medArrive: median(arrive), late: arrive.indexOf(Math.max(...arrive)), relief };
}

/** The pass under the playhead, for diagrams that draw it bold. */
const isCur = (ei: number, k: number) => ei === sim.ep && k === F().pass;

/**
 * Wraps a painter so that it draws in fixed units: 96 by 22 for the glyph on a finding's row and 150 by 54 for the
 * diagram of an opened finding, scaled to the box it gets. While the row opens or closes, the units and every mark
 * move between the two forms with the open amount `o`. The glyph also writes the finding's location, such as its
 * trucks, since the row has no text column for it.
 */
function painter(fn: (g: CanvasRenderingContext2D, o: number, k: number, th: Theme, f: Finding) => void): ArtPainter {
  return (g, w, h, k, f, o) => {
    const th = theme();
    g.save();
    g.scale(w / lerp(96, 150, o), h / lerp(22, 54, o));
    g.lineWidth = 1;
    try {
      fn(g, o, k, th, f);
    } finally {
      g.restore();
    }
  };
}

const lerp = (a: number, b: number, o: number) => a + (b - a) * o;
/** Strength of the marks only the glyph draws, which fade over the first third of a morph. */
const glyphOnly = (o: number) => clamp(1 - 3 * o);
/** Strength of the marks only the diagram draws, which fade in over the last third of a morph. */
const artOnly = (o: number) => clamp(3 * o - 2);

/** Runs `draw` at strength `a`, and skips it at 0. */
function faded(g: CanvasRenderingContext2D, a: number, draw: () => void) {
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
const where = (g: CanvasRenderingContext2D, th: Theme, s: string, x: number, y: number, c: string) => txt(g, th, s.toUpperCase(), x, y, c, 8);

function txt(g: CanvasRenderingContext2D, th: Theme, s: string, x: number, y: number, c: string, px = 7.5, align: CanvasTextAlign = "left", weight = 500) {
  g.font = `${weight} ${px}px ${th.mono}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = c;
  g.fillText(s, x, y);
}

function stroke(g: CanvasRenderingContext2D, c: string, w: number, pts: number[]) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]);
  g.stroke();
}

/** One painter per rule. Each draws its claim from the data the rule read, and bolds the pass under the playhead. */
function simArt(): Record<string, ArtPainter> {
  return {
    // the dig face from above: the hard patch, a point per pass, and stall ticks where the cylinders hit relief
    rock: painter((g, o, k, th, f) => {
      const A = artData(), [rx, ry, rr] = D().rock;
      const u0 = out3(seg(k, 0, 0.35)), ub = out3(seg(k, 0.45, 0.95));
      // the map spans the patch and a ring of soil around it, so only the passes that dug near it show
      const span = rr * 2.1, sc = 26 / span;
      const X = (x: number) => 28 + (x - rx) * sc, Y = (y: number) => 27 - (y - ry) * sc;
      // the glyph's patch moves and grows into the patch on the map
      const dx = lerp(10, X(rx), o), dy = lerp(11, Y(ry), o), dr = lerp(6.5, rr * sc, o);
      g.setLineDash([2, 2]);
      g.strokeStyle = alpha(th.alert, 0.9);
      g.beginPath();
      g.arc(dx, dy, dr, -Math.PI / 2, -Math.PI / 2 + u0 * Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      // the glyph: stall ticks on the patch, cycles in soil and in hard ground as bars, and the trucks loaded meanwhile
      faded(g, glyphOnly(o), () => {
        const hardC = mean(A.all.filter((x) => x.p.hard > 0.3).map((x) => x.p.cycle)), softC = mean(A.all.filter((x) => x.p.hard <= 0.3 && x.p.swing < 100).map((x) => x.p.cycle));
        [-0.6, 0.7, 2.1].forEach((a, i) => k > 0.4 + i * 0.15 && stroke(g, th.alert, 1.2, [dx + Math.cos(a) * dr, dy + Math.sin(a) * dr, dx + Math.cos(a) * dr * 1.54, dy + Math.sin(a) * dr * 1.54]));
        g.fillStyle = alpha(th.text, 0.5);
        g.fillRect(22, 6, 22 * (softC / hardC) * ub, 2.5);
        g.fillStyle = th.alert;
        g.fillRect(22, 13.5, 22 * ub, 2.5);
        const ids = (f.where ?? "").split(" ");
        ids.slice(0, 2).forEach((id, i) => where(g, th, i && ids.length > 2 ? `${id} +${ids.length - 2}` : id, 52, ids.length > 1 ? 6.5 + i * 9 : 11, th.alert));
      });
      faded(g, artOnly(o), () => {
        const pts = A.all.map((x) => ({ ...x, tip: A.dig.get(`${x.ei}:${x.p.k}`) })).filter((x) => x.tip && Math.hypot(x.tip[0] - rx, x.tip[1] - ry) < span);
        const shown = Math.floor(pts.length * out3(seg(k, 0.15, 0.7)));
        let nr = 0;
        pts.forEach((p, i) => {
          if (i >= shown) return;
          const x = X(p.tip![0]), y = Y(p.tip![1]), hard = p.p.hard > 0.3;
          if (isCur(p.ei, p.p.k)) {
            g.fillStyle = th.text;
            g.fillRect(x - 1.5, y - 1.5, 3, 3);
            g.strokeStyle = th.text;
            g.strokeRect(x - 3.5, y - 3.5, 7, 7.5);
          } else {
            g.fillStyle = hard ? th.alert : alpha(th.text, 0.4);
            g.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
          }
          if (!A.relief.has(`${p.ei}:${p.p.k}`)) return;
          if (k < 0.6 + 0.04 * nr++) return;
          const ex = p.tip![0] - rx, ey = p.tip![1] - ry, l = Math.hypot(ex, ey) || 1;
          stroke(g, th.alert, 1.2, [x + (ex / l) * 2.5, y - (ey / l) * 2.5, x + (ex / l) * 6.5, y - (ey / l) * 6.5]);
        });
        txt(g, th, `${A.relief.size} PASSES STALLED`, 66, 10, th.alert);
        txt(g, th, "AT RELIEF", 66, 21, alpha(th.alert, 0.7));
        txt(g, th, "8× HARDNESS", 66, 38, alpha(th.text, 0.5));
      });
    }),

    // the swing wedge: dig heading, the median truck's heading, and this truck's wider one
    spot: painter((g, o, k, th, f) => {
      const A = artData(), e = sim.trucks[A.far], sw = A.sw[A.far], med = A.medSw;
      const cx = lerp(16, 30, o), cy = lerp(20, 50, o), R = lerp(18, 44, o);
      const P = (a: number, r: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy - r * Math.sin((a * Math.PI) / 180)];
      const u1 = out3(seg(k, 0, 0.3)), u2 = out3(seg(k, 0.3, 0.8));
      const ray = (a: number, c: string, w: number, dash: number[] = []) => {
        g.setLineDash(dash);
        stroke(g, c, w, [cx, cy, ...P(a, R * u1)]);
        g.setLineDash([]);
      };
      const am = med + (sw - med) * u2, ri = R - lerp(5, 8, o), n = 16;
      g.beginPath();
      for (let i = 0; i <= n; i++) g.lineTo(...(P(med + ((am - med) * i) / n, R) as [number, number]));
      for (let i = n; i >= 0; i--) g.lineTo(...(P(med + ((am - med) * i) / n, ri) as [number, number]));
      g.closePath();
      g.fillStyle = alpha(th.warn, 0.3);
      g.fill();
      if (u2 > 0) stroke(g, th.warn, 1, Array.from({ length: n + 1 }, (_, i) => P(med + ((am - med) * i) / n, R)).flat());
      ray(0, alpha(th.text, 0.7), 1);
      ray(med, alpha(th.text, 0.55), 1, [2, 2]);
      ray(sw, th.warn, lerp(1, 1.3, o));
      // the truck's id sits beside the tips of the median and wide rays
      faded(g, glyphOnly(o), () => where(g, th, f.where ?? "", 21, 6, th.warn));
      faded(g, artOnly(o), () => {
        if (k > 0.7)
          for (const p of e.passes) {
            const cur = isCur(A.far, p.k);
            stroke(g, cur ? th.text : alpha(th.warn, 0.6), cur ? 1.6 : 1, [...P(p.swing, cur ? R - 10 : R + 2), ...P(p.swing, R + (cur ? 7 : 5))]);
          }
        txt(g, th, "DIG", cx + R, cy - 4, alpha(th.text, 0.55), 7.5, "right");
        txt(g, th, `+${Math.round(sw - med)}°`, 98, 11, th.warn, 10, "left", 600);
        txt(g, th, `MEDIAN ${med.toFixed(0)}°`, 98, 27, alpha(th.text, 0.55));
        txt(g, th, `${e.id} ${sw.toFixed(0)}°`, 98, 37, th.warn);
        txt(g, th, `${e.passes.length} PASSES`, 98, 47, alpha(th.text, 0.4));
      });
    }),

    // the exchange: from the last truck out to the late truck spotted, the gap past the median hatched
    wait: painter((g, o, k, th, f) => {
      const A = artData(), T = Math.max(...A.arrive) * 1.12, late = A.arrive[A.late], med = A.medArrive;
      const x0 = lerp(2, 8, o), x1 = lerp(68, 142, o), by = lerp(15, 32, o);
      const X = (t: number) => x0 + (t / T) * (x1 - x0);
      const u0 = out3(seg(k, 0, 0.25)), u1 = out3(seg(k, 0.2, 0.65)), u2 = out3(seg(k, 0.4, 0.9));
      const gh = lerp(4, 6, o);
      g.fillStyle = alpha(th.warn, 0.12);
      g.fillRect(X(med), by - gh, (X(late) - X(med)) * u1, gh);
      g.fillStyle = hatchPattern(g, th.warn, Math.min(2, devicePixelRatio || 1));
      g.fillRect(X(med), by - gh, (X(late) - X(med)) * u1, gh);
      stroke(g, alpha(th.text, 0.4), 1, [x0, by + 0.5, x0 + (x1 - x0) * u0, by + 0.5]);
      faded(g, artOnly(o), () => {
        if (k > 0.15)
          A.arrive.forEach((t, i) => {
            const cur = i === sim.ep;
            stroke(g, cur ? th.text : alpha(th.text, 0.4), cur ? 1.4 : 1, [X(t), by - (cur ? 7 : 3), X(t), by + (cur ? 4 : 0)]);
          });
      });
      stroke(g, alpha(th.text, lerp(0.8, 0.85, o)), 1, [X(med), by - lerp(6, 10, o), X(med), by + lerp(2, 4, o)]);
      if (k > 0.6) stroke(g, th.warn, lerp(1.3, 1.4, o), [X(late), by - lerp(8, 12, o), X(late), by + lerp(3, 6, o)]);
      faded(g, glyphOnly(o), () => {
        const ids = (f.where ?? "").split(" ");
        where(g, th, ids.length > 1 ? `${ids[0]} +${ids.length - 1}` : ids[0], X(late) + 3, by - 3, th.warn);
      });
      faded(g, artOnly(o), () => {
        txt(g, th, `MEDIAN ${med.toFixed(0)} S`, X(med) - 2, by + 12, alpha(th.text, 0.6), 7.5);
        txt(g, th, `${sim.trucks[A.late].id} ${late.toFixed(0)} S`, X(late) + 3, by - 15, th.warn, 7.5, "right");
        txt(g, th, `+${(late - med).toFixed(0)} S`, X(late) - 14, by + 12, th.warn, 7.5, "right", 600);
        // the late truck slides into its spot along the bar
        const tx = x0 + (X(late) - 11 - x0) * u2;
        g.strokeStyle = th.warn;
        g.lineWidth = 1;
        g.strokeRect(tx + 0.5, by + 5.5, 7, 4);
        g.strokeRect(tx + 7.5, by + 4.5, 3, 5);
        if (A.late === sim.ep && F().t < T) {
          const px = X(F().t);
          stroke(g, th.accent, 1, [px, by - 9, px, by + 10]);
        }
      });
    }),

    // each truck's payload as a column with a fill tick at each dump, against the rated line and the 92 to 105 % band
    payload: painter((g, o, k, th, f) => {
      const d = D(), rated = d.truck.rated, top = 46, fr = F();
      const cx0 = lerp(4, 8, o), step = lerp(4, 8, o), base = lerp(20, 50, o), hh = lerp(18, 46, o);
      const Y = (v: number) => base - (v / top) * hh;
      const xr = cx0 + step * (sim.trucks.length - 1);
      g.fillStyle = alpha(th.text, 0.16);
      g.fillRect(cx0 - 4, Y(rated * 1.05), xr - cx0 + 8, Y(rated * 0.92) - Y(rated * 1.05));
      faded(g, artOnly(o), () => {
        for (const r of [0.92, 1.05]) stroke(g, alpha(th.text, 0.45), 1, [cx0 - 4, Y(rated * r) + 0.5, xr + 4, Y(rated * r) + 0.5]);
      });
      g.setLineDash([lerp(1.5, 3, o), lerp(1, 2, o)]);
      stroke(g, th.text, 1, [cx0 - 4, Y(rated), xr + 4, Y(rated)]);
      g.setLineDash([]);
      const ticks = artOnly(o);
      sim.trucks.forEach((t, i) => {
        const u = out3(seg(k, i * 0.05, i * 0.05 + 0.4)), r = t.payload / rated;
        const off = r < 0.92 || r > 1.05, cur = i === sim.ep, x = cx0 + i * step;
        const c = off ? th.warn : cur ? th.text : alpha(th.text, 0.55);
        stroke(g, c, lerp(1, 1.5, o), [x, Y(0), x, Y(t.payload * u)]);
        faded(g, ticks, () => {
          const sum = t.dumps.reduce((a, x) => a + x.v, 0) || 1;
          let v = 0;
          for (const dm of t.dumps) {
            v += (dm.v / sum) * t.payload;
            if (v > t.payload * u + 0.01) break;
            // a dump still ahead of the playhead draws as a faint tick
            stroke(g, cur && dm.t > fr.t ? alpha(th.text, 0.3) : c, 1, [x - 2.5, Y(v), x + 2.5, Y(v)]);
          }
          if (cur) stroke(g, th.text, 1, [x - 3, base + 2.5, x + 3, base + 2.5]);
        });
      });
      const off = sim.trucks.filter((t) => t.payload / rated < 0.92 || t.payload / rated > 1.05).length;
      faded(g, glyphOnly(o), () => where(g, th, f.where ?? "", 52, 11, off ? th.warn : alpha(th.text, 0.6)));
      faded(g, artOnly(o), () => {
        txt(g, th, `${rated} T RATED`, 94, 9, alpha(th.text, 0.6));
        txt(g, th, "92 TO 105 %", 94, 20, alpha(th.text, 0.45));
        txt(g, th, `${off} OFF`, 94, 31, off ? th.warn : alpha(th.text, 0.45));
      });
    }),

    // a heaped bucket with material falling past the lip, and one tick per spilling pass sized by its volume
    spill: painter((g, o, k, th, f) => {
      const A = artData(), sp = A.all.filter((x) => x.p.spill > 0.05);
      const u0 = seg(k, 0, 0.3), u1 = seg(k, 0.2, 0.45);
      const s = lerp(0.42, 1, o), ox = lerp(1, 0, o), oy = lerp(1, 0, o), gy = lerp(20, 49, o);
      g.save();
      g.translate(ox, oy);
      g.scale(s, s);
      g.lineWidth = 1.2 / Math.sqrt(s);
      g.setLineDash([90 * u0, 200]);
      g.strokeStyle = alpha(th.text, 0.85);
      g.beginPath();
      g.moveTo(6, 12);
      g.quadraticCurveTo(6, 40, 20, 40);
      g.lineTo(28, 38);
      g.quadraticCurveTo(35, 31, 38, 22);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(6, 12);
      g.quadraticCurveTo(22, -4, 38, 22);
      g.closePath();
      g.fillStyle = alpha(th.warn, 0.3 * u1);
      g.fill();
      g.strokeStyle = alpha(th.warn, u1);
      g.stroke();
      g.restore();
      g.fillStyle = th.warn;
      for (let gi = 0; gi < 3; gi++)
        for (let j = 0; j < 4; j++) {
          const st = 0.35 + gi * 0.12 + j * 0.025, u = seg(k, st, st + 0.28);
          if (u <= 0) continue;
          const lx = ox + 39 * s, ly = oy + 23 * s, dx = (6 + gi * 7 + j * 1.5) * lerp(0.4, 1, o);
          const x = lx + u * dx, y = ly + (gy - ly) * u * u, z = u >= 1 ? 1.2 : 1.6;
          g.fillRect(x - z / 2, y - z / 2, z, z);
        }
      // a tick per spilling pass, which moves from the glyph's short row to the diagram's baseline
      faded(g, artOnly(o), () => stroke(g, alpha(th.text, 0.3), 1, [40, 50.5, 146, 50.5]));
      const by = lerp(20, 50, o);
      sp.forEach((x, i) => {
        if (k < 0.6 + (0.3 * i) / sp.length) return;
        const v = x.p.spill / 0.14, cur = o > 0.5 && isCur(x.ei, x.p.k);
        const tx = lerp(26 + (i * 20) / Math.max(1, sp.length - 1), 72 + (i * 72) / sp.length, o), h = lerp(2 + v * 7, 3 + v * 10, o);
        stroke(g, cur ? th.text : alpha(th.warn, lerp(0.85, 0.8, o)), lerp(1, cur ? 1.8 : 1.2, o), [tx, by, tx, by - h]);
      });
      faded(g, glyphOnly(o), () => where(g, th, f.where ?? "", 52, 11, alpha(th.text, 0.6)));
      faded(g, artOnly(o), () => {
        txt(g, th, "M³ SPILLED PER PASS", 146, 9, alpha(th.text, 0.55), 7.5, "right");
        txt(g, th, `MOST ${Math.max(...sp.map((x) => x.p.spill)).toFixed(2)}`, 146, 20, th.warn, 7.5, "right");
      });
    }),

    // every pass's cycle time as a tick, stacked where they bunch, with the median
    rate: painter((g, o, k, th, f) => {
      const A = artData(), cs = A.all.map((x) => x.p.cycle), med = median(cs);
      const lo = Math.floor(Math.min(...cs)), hi = Math.ceil(Math.max(...cs));
      const x0 = lerp(2, 8, o), x1 = lerp(44, 142, o), by = lerp(18, 44, o);
      const X = (c: number) => x0 + ((c - lo) / (hi - lo)) * (x1 - x0);
      const shown = Math.floor(cs.length * out3(seg(k, 0, 0.7)));
      faded(g, artOnly(o), () => stroke(g, alpha(th.text, 0.3), 1, [x0, by + 0.5, x1, by + 0.5]));
      // overlapping ticks build up where cycles bunch
      A.all.forEach((x, i) => {
        if (i >= shown) return;
        const xx = X(x.p.cycle), cur = o > 0.5 && isCur(x.ei, x.p.k);
        stroke(g, cur ? th.text : alpha(th.text, lerp(0.3, 0.28, o)), cur ? lerp(1, 1.6, o) : 1, [xx, by - lerp(8, cur ? 26 : 18, o), xx, by]);
      });
      faded(g, glyphOnly(o), () => where(g, th, f.where ?? "", 52, 11, alpha(th.text, 0.6)));
      faded(g, artOnly(o), () => {
        txt(g, th, `${lo} S`, x0, by + 6, alpha(th.text, 0.45), 7.5);
        txt(g, th, `${hi} S`, x1, by + 6, alpha(th.text, 0.45), 7.5, "right");
        txt(g, th, `MEDIAN ${med.toFixed(1)} S`, X(med) - 3, 14, th.accent, 7.5, "right");
      });
      if (k > 0.8) stroke(g, th.accent, lerp(1.4, 1.2, o), [X(med), lerp(3, 12, o), X(med), by + 2]);
    }),
  };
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
  for (const [n, c] of [["sm-scene", SimScene], ["sm-time", SimTime], ["sm-joints", SimJoints], ["sm-fold", SimFold]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

/**
 * Where a lock-on goes for a finding: the episode, the frames it replays, and what the camera aims at. Evidence in the
 * episode on screen comes first. A finding with no episode in its evidence has no lock-on.
 */
function lockPlan(f: Finding): Pick<Lock, "ep" | "f0" | "f1" | "aim" | "tip"> | null {
  const dt = D().dt;
  const ps = f.evidence.map((id) => /^pass:(\d+):(\d+)$/.exec(id)).filter((m) => m).map((m) => [Number(m![1]), Number(m![2])]);
  const eps = f.evidence.map((id) => /^(?:ep|truck):(\d+)$/.exec(id)).filter((m) => m).map((m) => Number(m![1]));
  let ep: number, pass: Pass | undefined;
  if (ps.length) {
    const [e0, k] = ps.find(([x]) => x === sim.ep) ?? ps[0];
    ep = e0;
    pass = sim.trucks[ep].passes[k];
  } else if (eps.length) ep = eps.includes(sim.ep) ? sim.ep : eps[0];
  else return null;
  const e = sim.trucks[ep], last = e.frames.length - 1;
  const fi = (t: number) => Math.max(0, Math.min(last, Math.round(t / dt)));
  if (f.id === "wait") return { ep, f0: fi(e.arrive - 6), f1: fi(e.arrive + 2), aim: "truck", tip: 0 };
  pass ??= f.id === "spot" ? e.passes.reduce((a, b) => (b.swing > a.swing ? b : a)) : e.passes[e.passes.length - 1];
  const p = pass;
  const spill = e.events.find((x) => x.kind === "spill" && x.pass === p.k);
  return { ep, f0: fi(p.t0 - 1), f1: fi(p.t0 + p.cycle), aim: f.id === "rock" ? "rock" : f.id === "spill" ? "tip" : "truck", tip: fi(spill ? spill.t : p.t0 + p.cycle / 2) };
}

export function mountSim(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  stage.innerHTML = `
    <sm-scene class="ax-back"></sm-scene>
    <ax-split id="sm-left3" class="ax-over" dir="col" sizes="66,34">
      <ax-panel code="S1" id="sm-site" class="is-window" title="Site" sub="Replay">
        <div slot="meta" class="transport" id="sm-tr"></div>
        <div class="sm-stage fill">
          <div class="sm-hud" id="sm-hud">
            <div class="sm-hud__head"><span>S2</span>JOINTS<i>PASSES · TRACKING</i></div>
            <div class="sm-hud__body">
              <sm-fold></sm-fold>
              <sm-joints bare></sm-joints>
            </div>
          </div>
        </div>
      </ax-panel>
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
  const issues = document.createElement("ax-issues") as AxIssues;
  issues.painters = simArt();
  panelTabs(stage.querySelector<HTMLElement>("#sm-side")!, [
    { key: "trucks", label: "Trucks", node: table },
    { key: "issues", label: "Issues", node: issues, count: true },
  ], "issues");
  const scene = stage.querySelector("sm-scene") as SimScene;
  // the scene centres its camera on the part of the stage the HUD leaves clear
  const hudEl = stage.querySelector<HTMLElement>("#sm-hud")!;
  const clear = new ResizeObserver(() => {
    const s = scene.getBoundingClientRect(), box = hudEl.parentElement!.getBoundingClientRect();
    scene.setInset(s.right - hudEl.getBoundingClientRect().left + 16, s.bottom - box.bottom, box.top - s.top);
  });
  clear.observe(hudEl);
  clear.observe(hudEl.parentElement!);
  // Chrome can keep the HUD's blurred backdrop from an older frame of the scene, so each new frame of the scene nudges
  // the backdrop's opacity by a hair, which makes the compositor sample it again
  let seen = -1, flip = false;
  const stopNudge = ticker.add(() => {
    if (scene.frames === seen) return;
    seen = scene.frames;
    flip = !flip;
    hudEl.style.setProperty("--nudge", flip ? "0.999" : "1");
  });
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
    setText(sp, `${lock?.stage === 2 ? 1 : sim.speed}×`);
    setText(tlabel, `${F().t.toFixed(1)} / ${E().frames[E().frames.length - 1].t.toFixed(1)} s`);
  };
  btn.addEventListener("click", () => {
    const was = sim.playing;
    endReplay();
    if (sim.f >= E().frames.length - 1) flyTo(0);
    sim.playing = !was;
    paintTr();
  });
  sp.addEventListener("click", () => {
    sim.speed = sim.speed === 4 ? 8 : sim.speed === 8 ? 1 : sim.speed === 1 ? 2 : 4;
    paintTr();
  });
  document.addEventListener("sm-frame", paintTr, { signal: hub.signal });
  // the open diagram bolds the pass under the playhead, so it redraws when the pass, phase or second changes
  let artKey = "";
  document.addEventListener("sm-frame", () => {
    const fr = F(), k = `${sim.ep}:${fr.pass}:${fr.phase}:${Math.floor(fr.t)}`;
    if (k !== artKey) (artKey = k), issues.redrawArt();
  }, { signal: hub.signal });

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
    endReplay();
    if (i !== sim.ep) {
      sim.ep = i;
      flight.on = false;
      seek(Math.min(sim.pos, E().frames.length - 1));
    }
    flyTo(0);
    sim.playing = true;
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
      if (p) (flyTo((p.t0 + p.cycle * 0.35) / d.dt), (sim.playing = false));
    }
  }, { signal: hub.signal });

  const cancelLock = () => {
    ink.id = "";
    if (!lock) return;
    if (lock.stage < 3) (flight.on = false), (sim.playing = false);
    lock = null;
    scene.release();
    animate(CAM + 100);
  };
  const lockOn = (f: Finding | null) => {
    cancelLock();
    if (!f) return;
    ink.id = f.id;
    ink.t0 = performance.now();
    animate(INK + 100);
    const plan = lockPlan(f);
    if (!plan) return;
    // evidence in another episode or far from the playhead comes up at once, so the camera turns onto it
    const at0 = store.s.live ? plan.f0 : plan.f1;
    if (plan.ep !== sim.ep || !near(at0)) {
      sim.ep = plan.ep;
      flight.on = false;
      seek(at0);
    }
    sim.playing = false;
    lock = { id: f.id, ...plan, t0: performance.now(), stage: 0, go: 0 };
    // the camera faces the rock or the bucket head on, and takes in the excavator and the truck from the angle the
    // tab opens at, where both machines show their long sides
    const e = E(), at = e.frames[plan.aim === "tip" ? plan.tip : plan.f1], b = at.base;
    const truck = (fr: Frame): V => [fr.truck - 2 * Math.cos(e.yaw), e.spot[1] - 2 * Math.sin(e.yaw), 2];
    const face = (w: V) => {
      const [X, Z] = SimScene.plane(w, b);
      return Math.atan2(-X, Z) + 0.3;
    };
    if (plan.aim === "rock") scene.flyTo([D().rock[0], D().rock[1], 1], b, face([D().rock[0], D().rock[1], 1]), 1.15);
    else if (plan.aim === "tip") scene.flyTo(at.tip as V, b, face(at.tip as V), 1.2);
    else {
      // a late truck is still on its way in, so the camera takes in the middle of its approach
      const t = f.id === "wait" ? e.frames[Math.round((plan.f0 + plan.f1) / 2)] : at;
      const tw = truck(t), xw: V = [b[0], 0, b[1] + 1.5], u = f.id === "wait" ? 0.65 : 0.5;
      scene.flyTo([xw[0] + (tw[0] - xw[0]) * u, xw[1] + (tw[1] - xw[1]) * u, 1.8], b, SimScene.YAW, 1.05);
    }
    if (reducedMotion.matches) {
      lock.stage = 3;
      seek(plan.f1);
      return refresh();
    }
    animate(CAM + 100);
  };
  issues.addEventListener("pin", (ev) => lockOn(ev.detail));
  hub.addEventListener("change", () => {
    if (hub.inspect?.id !== ink.id) cancelLock();
  }, { signal: hub.signal });
  hub.anchor((id) => {
    if (!id.startsWith("ep:")) return null;
    const i = Number(id.slice(3));
    const idx = ((table as unknown as { view: typeof rows }).view).findIndex((r) => r.i === i);
    const trEl = table.querySelectorAll("tbody tr")[idx] as HTMLElement | undefined;
    if (!trEl) return null;
    const b = trEl.getBoundingClientRect();
    const p: Spot = { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, kind: "row" };
    return within(table, { x: b.left + 4, y: p.y }) ? p : null;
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
  return () => {
    stopNudge();
    lock = null;
    flight.on = false;
    stopMotion?.();
    stopMotion = null;
  };
}
