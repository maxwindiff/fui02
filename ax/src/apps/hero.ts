import { AxCanvas, alpha, hideCard, showCard, hub, within, type Spot, type Theme } from "../ax";
import { run } from "./train";
import { CAUSE, CAUSE_TONE, EVERY, N, S, getFleet, gpuCard } from "./fleet";

/*
 * The synthetic fleet's run as a terrain: one ridge per rack of 32 GPUs, back to front, and one column per sample
 * of 10 steps, left to right. A value sets the height of each cell:
 *   - slow: how much later than the median the rack's latest GPU finished, standing as bands for data, compute and
 *     network that sum to it
 *   - data, compute, network: the lateness in one cause
 *   - blame: the rack's share of the steps so far in which it held the critical path
 * A second value can hang below the floor. The loss stands on the back wall and the current step's cross-section
 * on the right wall, under lanes of per-rack values at that step. Each region of the terrain standing above a
 * threshold gets a bracketed box with a pinned label.
 */

export type Height = "slow" | "blame" | "data" | "compute" | "network";
export type Down = "off" | "blame" | "spread";
export type View = "flat" | "front" | "iso";

export const terrain = { height: "slow" as Height, down: "off" as Down, view: "flat" as View };

const CAMS: Record<View, { yaw: number; pitch: number }> = {
  flat: { yaw: 0, pitch: 0 },
  front: { yaw: 0, pitch: 0.24 },
  iso: { yaw: -0.72, pitch: 0.19 },
};
/** The wheel zoom's range, as a multiple of a fit of the whole box. */
const ZMIN = 0.6, ZMAX = 4;

/** Tones by index: the three causes, then a quiet ink for cells near the median. */
const TONES: (keyof Theme)[] = [...CAUSE_TONE, "text"];
const QUIET = 3;
const SCALE: Record<Height, number> = { slow: 0.15, data: 0.3, compute: 0.15, network: 0.25, blame: 1 };
/** One row per rack of 32 GPUs. */
const R = 128, PER = N / R;
/** The margin between the data and the walls, as a share of the floor across and back to front. */
const MX = 0.035, MY = 0.06;
/** The height a region must rise above to get a box, the height of the box labels, and the deepest value below the floor, in terrain units. */
const PLANE = 0.56, PIN = 1.45, DZ = 0.8;
/** The height of the right wall: the section up to 1, then four lanes of per-rack values. */
/** The corner radius of the floor and the height of the border wall around it, in the box's units. */
const ROUND = 0.06, RIM = 0.39;
/** How far outside the border wall the floor ring and the ring floating above the wall stand, in the box's units. */
const RING = 0.1, HALO = 0.035;
/** Where the open finding's emblem stands in front of the border wall, as depth and height. */
const EMBLEM: [number, number] = [-0.17, RIM * 0.55];
/** The bands on the border wall's front, floor to top: slow GPUs, step time, critical-path cause, events. */
const LANE: [number, number][] = [[0.022, 0.165], [0.188, 0.262], [0.282, 0.3], [0.32, 0.375]];
/**
 * The bands on the border wall's sides, floor to top. The right side holds the side section, slow GPUs and blame;
 * the left holds power over temperature and all-reduce wait.
 */
const SIDE: Record<0 | 1, [number, number][]> = {
  1: [[0.022, 0.195], [0.218, 0.248], [0.27, 0.375]],
  0: [[0.022, 0.195], [0.218, 0.375]],
};

interface Grid {
  /** Height from 0 to 1, the raw value, the tone index and the GPU behind each cell, at [r * S + c]. */
  z: Float32Array;
  v: Float32Array;
  tone: Uint8Array;
  who: Int32Array;
  fmt: (v: number) => string;
  zl: [string, string, string];
  /** For a slowdown, the height split between data, compute and network, each part summing to z. */
  parts?: Float32Array[];
}

interface Under {
  z: Float32Array;
  v: Float32Array;
  name: string;
  fmt: (v: number) => string;
  zl: [string, string, string];
}

const pctf = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
const share = (x: number) => `${(x * 100).toFixed(1)}%`;

/**
 * Averages each row's values over the last `w` columns. A rack's worst GPU changes from one sample to the next, and
 * the average turns a fault that lasts into a hill and an intermittent one into a lower plateau.
 */
function smooth(z: Float32Array, w = 6) {
  const C = S;
  for (let r = 0; r < R; r++) {
    let acc = 0;
    const row = z.slice(r * C, r * C + C);
    for (let c = 0; c < C; c++) {
      acc += row[c] - (c >= w ? row[c - w] : 0);
      z[r * C + c] = acc / Math.min(c + 1, w);
    }
  }
}

/** Scales shares so the largest after the first 20 columns stands at full height; the first few steps share blame among few. */
function normalize(z: Float32Array, v: Float32Array) {
  let mx = 1e-6;
  for (let i = 0; i < v.length; i++) if (i % S >= 20) mx = Math.max(mx, v[i]);
  for (let i = 0; i < v.length; i++) z[i] = Math.min(1, v[i] / mx);
}

/** Each rack's share of the samples so far in which one of its GPUs was the last to finish. */
function blame() {
  const f = getFleet(), v = new Float32Array(R * S), count = new Float32Array(R), last = Int32Array.from({ length: R }, (_, r) => r * PER);
  const who = new Int32Array(R * S), tone = new Uint8Array(R * S).fill(QUIET), lastT = new Uint8Array(R).fill(QUIET);
  for (let s = 0; s < S; s++) {
    const g = f.crit[s], r0 = Math.floor(g / PER);
    count[r0]++;
    last[r0] = g;
    lastT[r0] = f.cause[s * N + g];
    for (let r = 0; r < R; r++) {
      const i = r * S + s;
      v[i] = count[r] / (s + 1);
      who[i] = last[r];
      tone[i] = v[i] > 0.02 ? lastT[r] : QUIET;
    }
  }
  return { v, who, tone };
}

function build(height: Height): Grid {
  const f = getFleet(), C = S;
  const z = new Float32Array(R * C), v = new Float32Array(R * C), tone = new Uint8Array(R * C).fill(QUIET), who = new Int32Array(R * C);
  const sc = SCALE[height];
  if (height === "blame") {
    const b = blame();
    normalize(z, b.v);
    return { z, v: b.v, tone: b.tone, who: b.who, fmt: (x) => `${share(x)} of steps`, zl: ["0", "", "MAX"] };
  }
  if (height === "slow") {
    // the rack's latest GPU by how much later than the median it finished, with that lateness split by cause
    const raw = [0, 1, 2].map(() => new Float32Array(R * C));
    for (let s = 0; s < C; s++)
      for (let g = 0; g < N; g++) {
        const o = (s * N + g) * 3, e0 = Math.max(0, f.exc[o]), e1 = Math.max(0, f.exc[o + 1]), e2 = Math.max(0, f.exc[o + 2]);
        const i = Math.floor(g / PER) * C + s, t = e0 + e1 + e2;
        if (t > v[i]) (v[i] = t), (who[i] = g), (raw[0][i] = e0), (raw[1][i] = e1), (raw[2][i] = e2);
      }
    for (let i = 0; i < R * C; i++) {
      const k = v[i] > 0 ? Math.min(1, v[i] / sc) / v[i] : 0;
      for (const p of raw) p[i] *= k;
    }
    for (const p of raw) smooth(p);
    for (let i = 0; i < R * C; i++) {
      const a = raw[0][i], b = raw[1][i], c = raw[2][i];
      z[i] = Math.min(1, a + b + c);
      tone[i] = z[i] < 0.25 ? QUIET : a >= b && a >= c ? 0 : b >= c ? 1 : 2;
    }
    return { z, v, tone, who, parts: raw, fmt: pctf, zl: ["0", pctf(sc / 2), pctf(sc)] };
  }
  const comp = height === "data" ? 0 : height === "compute" ? 1 : 2;
  v.fill(-Infinity);
  for (let s = 0; s < C; s++)
    for (let g = 0; g < N; g++) {
      const e = f.exc[(s * N + g) * 3 + comp], i = Math.floor(g / PER) * C + s;
      if (e > v[i]) (v[i] = e), (who[i] = g);
    }
  for (let i = 0; i < R * C; i++) z[i] = Math.max(0, Math.min(1, v[i] / sc));
  smooth(z);
  for (let i = 0; i < R * C; i++) if (z[i] >= 0.25) tone[i] = comp;
  return { z, v, tone, who, fmt: pctf, zl: ["0", pctf(sc / 2), pctf(sc)] };
}

/**
 * The value hung below the floor:
 *   - blame: the rack's share of the steps so far on the critical path, scaled to the largest share
 *   - spread: the share of the rack's GPUs more than 3% slower than the median, so a single bad GPU and a whole slow
 *     rack at the same height above the floor differ below it
 */
function underGrid(down: Down): Under | null {
  if (down === "blame") {
    const b = blame(), z = new Float32Array(R * S);
    normalize(z, b.v);
    return { z, v: b.v, name: "BLAME", fmt: share, zl: ["0", "", "MAX"] };
  }
  if (down !== "spread") return null;
  const f = getFleet(), v = new Float32Array(R * S), z = new Float32Array(R * S);
  for (let s = 0; s < S; s++) for (let g = 0; g < N; g++) if (f.ex[s * N + g] > 0.03) v[Math.floor(g / PER) * S + s] += 1 / PER;
  for (let i = 0; i < R * S; i++) z[i] = Math.min(1, v[i] / 0.5);
  smooth(z);
  return { z, v, name: "SPREAD", fmt: share, zl: ["0", "25%", "50%"] };
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Marching squares over `z` (R x S, columns up to `upto`) at `lev`; segments come back in grid coordinates. */
function contours(z: Float32Array, upto: number, lev: number) {
  const C = S, out: [number, number, number, number][] = [];
  const at = (r: number, c: number) => z[r * C + c];
  const SEG: Record<number, [number, number][]> = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] };
  for (let r = 0; r < R - 1; r++)
    for (let c = 0; c < Math.min(C - 1, upto); c++) {
      const v0 = at(r, c), v1 = at(r, c + 1), v2 = at(r + 1, c + 1), v3 = at(r + 1, c);
      const k = (v0 > lev ? 1 : 0) | (v1 > lev ? 2 : 0) | (v2 > lev ? 4 : 0) | (v3 > lev ? 8 : 0);
      if (k === 0 || k === 15) continue;
      const t = (a: number, b: number) => (lev - a) / (b - a || 1e-9);
      const e: [number, number][] = [[r, c + t(v0, v1)], [r + t(v1, v2), c + 1], [r + 1, c + t(v3, v2)], [r + t(v0, v3), c]];
      for (const [a, b] of SEG[k]) out.push([e[a][0], e[a][1], e[b][0], e[b][1]]);
    }
  return out;
}

const GAP = 8;

interface Cell {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  top: number;
  tone: number;
  peak: number;
}

/**
 * Finds the regions of `z` above `lev` between columns `from` and `upto`. Cells join when they touch across rows, or when they
 * lie on the same row within `GAP` columns, so an intermittent fault dipping under the plane stays one region. Each
 * comes back with its bounds, its highest point, the cause holding most of its cells, and the cell at its peak.
 */
function cells(z: Float32Array, tone: Uint8Array, from: number, upto: number, lev: number) {
  const C = S, seen = new Uint8Array(R * C), out: Cell[] = [], stack: number[] = [];
  for (let start = 0; start < R * C; start++) {
    if (seen[start] || start % C > upto || start % C < from || z[start] <= lev) continue;
    const cell: Cell = { r0: R, r1: 0, c0: C, c1: 0, top: 0, tone: QUIET, peak: start };
    const votes = [0, 0, 0, 0];
    let n = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!, r = Math.floor(i / C), c = i % C;
      n++;
      votes[tone[i]]++;
      (cell.r0 = Math.min(cell.r0, r)), (cell.r1 = Math.max(cell.r1, r)), (cell.c0 = Math.min(cell.c0, c)), (cell.c1 = Math.max(cell.c1, c));
      if (z[i] > cell.top) (cell.top = z[i]), (cell.peak = i);
      const near = [[r - 1, c], [r + 1, c]];
      for (let k = 1; k <= GAP; k++) near.push([r, c - k], [r, c + k]);
      for (const [rr, cc] of near) {
        const j = rr * C + cc;
        if (rr < 0 || rr >= R || cc < from || cc > upto || seen[j] || z[j] <= lev) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    if (n < 5) continue;
    cell.tone = votes.slice(0, 3).indexOf(Math.max(...votes.slice(0, 3)));
    out.push(cell);
  }
  // regions on the same racks are one fault seen at different times, so they merge into one box
  out.sort((a, b) => b.top - a.top);
  for (let i = 0; i < out.length; i++)
    for (let j = out.length - 1; j > i; j--) {
      const a = out[i], b = out[j];
      if (a.r0 > b.r1 + 1 || b.r0 > a.r1 + 1) continue;
      (a.r0 = Math.min(a.r0, b.r0)), (a.r1 = Math.max(a.r1, b.r1)), (a.c0 = Math.min(a.c0, b.c0)), (a.c1 = Math.max(a.c1, b.c1));
      out.splice(j, 1);
    }
  return out;
}

/**
 * Per-rack values at a sample, for the lanes on the right wall, each averaged over the rack's GPUs and the last 4
 * samples:
 *   - temp: a synthetic inlet-to-die temperature. Racks warm along each pod's row, and rack 37 heats up as it
 *     throttles.
 *   - power: board power, rising with the share of the step spent computing and falling as a GPU throttles
 *   - wait: time spent in all-reduce, which is longest on the fastest GPUs
 *   - slow: GPUs more than 3% slower than the median at this sample
 *   - blame: the share of the samples so far in which one of the rack's GPUs held the critical path
 */
interface Lanes {
  temp: Float32Array;
  power: Float32Array;
  wait: Float32Array;
  slow: Float32Array;
  blame: Float32Array;
}

function lanes(up: number): Lanes {
  const f = getFleet(), temp = new Float32Array(R), power = new Float32Array(R), wait = new Float32Array(R);
  const slow = new Float32Array(R), blame = new Float32Array(R);
  const s0 = Math.max(0, up - 3), n = (up - s0 + 1) * PER;
  for (let s = s0; s <= up; s++) {
    const heat = s * EVERY >= 1200 ? Math.min(1, (s * EVERY - 1200) / 1000) : 0;
    for (let g = 0; g < N; g++) {
      const o = (s * N + g) * 5, r = Math.floor(g / PER);
      const step = f.t[o] + f.t[o + 1] + f.t[o + 2] + f.t[o + 3] + f.t[o + 4], util = (f.t[o + 1] + f.t[o + 2]) / step;
      const hot = r === 37 ? heat : 0;
      power[r] += (180 + 640 * util * (1 - 0.25 * hot)) / n;
      wait[r] += f.t[o + 3] / n;
      temp[r] += (52 + 0.9 * (r % 16) + 14 * util + 3 * Math.sin(g * 12.9898 + s) + 22 * hot) / n;
    }
  }
  for (let g = 0; g < N; g++) if (f.ex[up * N + g] > 0.03) slow[Math.floor(g / PER)]++;
  for (let s = 0; s <= up; s++) blame[Math.floor(f.crit[s] / PER)] += 1 / (up + 1);
  return { temp, power, wait, slow, blame };
}

export class TrainTerrain extends AxCanvas {
  private yaw = CAMS.flat.yaw;
  private pitch = CAMS.flat.pitch;
  private from = { ...CAMS.flat };
  private shown: View = "flat";
  private dragged = false;
  /** True while a drag turns the camera; the terrain then leaves out every other quiet ridge, its glow and its lifted contours. */
  private moving = false;
  /** The wheel zoom, and the offset in pixels that keeps the point under the pointer still while it zooms. */
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private series: { slow: Float32Array; step: Float32Array; cause: Uint8Array; worst: Float32Array } | null = null;
  private span: { of: ArrayLike<number>; lo: number; hi: number } | null = null;
  private gsm: { of: ArrayLike<number>; v: Float32Array } | null = null;
  private rl: { of: unknown; v: Float32Array[] } | null = null;
  /** The step of the open finding's emblem, so that a leader to that step ends on the emblem. */
  private emblem: number | null = null;
  private cache: { key: string; grid: Grid } | null = null;
  private below: { key: string; u: Under | null } | null = null;
  private floor = { cv: document.createElement("canvas"), key: "" };
  private lane: { at: number; l: Lanes } | null = null;
  private geo: { key: string; floor: number[]; rows: number[][][]; cells: Cell[]; band: Uint8Array; keep: Uint8Array } | null = null;
  private pts = new Float32Array(R * S * 2);
  /** The pinned rack, drawn in the accent across the terrain. */
  sel: number | null = null;
  private P!: (x: number, y: number, z: number) => [number, number];

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    let d: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
    this.cv.addEventListener("pointerdown", (e) => {
      d = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false };
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3) {
        d.moved = true;
        if (!this.moving) this.dispatchEvent(new Event("orbit"));
        this.dragged = true;
        this.moving = true;
        this.yaw = Math.max(-1.2, Math.min(1.2, d.yaw + (e.clientX - d.x) * 0.006));
        this.pitch = Math.max(0, Math.min(1.55, d.pitch + (e.clientY - d.y) * 0.005));
        this.invalidate();
        return;
      }
      const cell = this.hover ? this.pick(this.hover.x, this.hover.y) : null;
      hub.setHover(cell ? `step:${cell.c * EVERY}` : null);
    });
    this.cv.addEventListener("pointerup", (e) => {
      const moved = d?.moved;
      if (this.moving) (this.moving = false), this.invalidate();
      d = null;
      if (moved) return;
      const r = this.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const row = this.pick(x, y)?.r ?? null;
      this.sel = row === this.sel ? null : row;
      this.invalidate();
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const r = this.cv.getBoundingClientRect(), mx = e.clientX - r.left - this.w / 2, my = e.clientY - r.top - this.h / 2;
        const z = Math.max(ZMIN, Math.min(ZMAX, this.zoom * Math.exp(-e.deltaY * 0.0015))), f = z / this.zoom;
        this.pan = { x: mx - f * (mx - this.pan.x), y: my - f * (my - this.pan.y) };
        this.zoom = z;
        this.invalidate();
      },
      { passive: false },
    );
    this.cv.style.cursor = "grab";
  }

  /** Moves the camera to a preset over 500 ms, from wherever a drag left it, and undoes any zoom. */
  setView(v: View) {
    terrain.view = v;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.from = { yaw: this.yaw, pitch: this.pitch };
    this.shown = v;
    this.dragged = false;
    this.tween("cam", 500);
  }

  refresh() {
    this.cache = null;
    this.geo = null;
    this.below = null;
    this.invalidate();
  }

  private col() {
    return Math.max(0, Math.min(S - 1, Math.floor(run.cursor / EVERY)));
  }

  private grid(): Grid {
    if (this.cache?.key !== terrain.height) this.cache = { key: terrain.height, grid: build(terrain.height) };
    return this.cache.grid;
  }

  private under(): Under | null {
    if (this.below?.key !== terrain.down) this.below = { key: terrain.down, u: underGrid(terrain.down) };
    return this.below.u;
  }

  /**
   * The contours, the alert-plane cut and the regions above the plane, all of which change only with the height and
   * the replay column. Contours come from a lightly smoothed copy of the heights, so single cells do not draw rings,
   * and the row contours are bucketed by the strip they cross, each segment as four numbers (r0, c0, r1, c1).
   */
  private geometry(G: Grid, up: number) {
    const key = `${terrain.height}|${up}`;
    if (this.geo?.key === key) return this.geo;
    const C = S, zs = new Float32Array(R * C);
    for (let r = 0; r < R; r++)
      for (let c = 0; c <= up; c++) {
        let s = 0, n = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const rr = r + j, cc = c + i;
            if (rr < 0 || rr >= R || cc < 0 || cc > up) continue;
            const w = i || j ? 1 : 2;
            s += G.z[rr * C + cc] * w;
            n += w;
          }
        zs[r * C + c] = s / n;
      }
    const floor: number[] = [], rows = Array.from({ length: R }, () => [[], []] as number[][]);
    [0.33, PLANE, 0.75].forEach((lev, li) => {
      for (const [r0, c0, r1, c1] of contours(zs, up, lev)) {
        floor.push(r0, c0, r1, c1);
        if (li !== 1) rows[Math.floor(Math.min(r0, r1))][li >> 1].push(r0, c0, r1, c1);
      }
    });
    const band = new Uint8Array(R), keep = new Uint8Array(R);
    for (let r = 0; r < R; r++) for (let c = 0; c <= up && !keep[r]; c++) if (G.tone[r * C + c] !== QUIET) keep[r] = 1;
    if (G.parts)
      for (let r = 0; r < R; r++)
        for (let c = 0; c <= up; c++) if (G.parts[0][r * C + c] > 0.08 || G.parts[2][r * C + c] > 0.08) band[r] = 1;
    const found = cells(G.z, G.tone, terrain.height === "blame" ? 20 : 0, up, PLANE);
    this.geo = { key, floor, rows, cells: found, band, keep };
    return this.geo;
  }

  /**
   * The fleet at each sample, for the bands on the border wall's front: GPUs more than 3% slower than the median, the
   * step time of the GPU on the critical path, the cause it was slow in, and the largest slowdown.
   */
  private fleetSeries() {
    if (this.series) return this.series;
    const f = getFleet(), slow = new Float32Array(S), step = new Float32Array(S), cause = new Uint8Array(S), worst = new Float32Array(S);
    for (let s = 0; s < S; s++) {
      for (let g = 0; g < N; g++) {
        const e = f.ex[s * N + g];
        if (e > 0.03) slow[s]++;
        worst[s] = Math.max(worst[s], e);
      }
      const o = (s * N + f.crit[s]) * 5;
      step[s] = f.t[o] + f.t[o + 1] + f.t[o + 2] + f.t[o + 3] + f.t[o + 4];
      cause[s] = f.cause[s * N + f.crit[s]];
    }
    return (this.series = { slow, step, cause, worst });
  }

  private pick(x: number, y: number) {
    const u = this.col();
    let best = -1, bd = 9;
    for (let r = 0; r < R; r++)
      for (let c = 0; c <= u; c++) {
        const i = r * S + c, dd = Math.hypot(this.pts[i * 2] - x, this.pts[i * 2 + 1] - y);
        if (dd < bd) (bd = dd), (best = i);
      }
    return best < 0 ? null : { r: Math.floor(best / S), c: best % S };
  }

  private anchorOf(id: string): Spot | null {
    if (!this.cache || !this.isConnected || !this.P || !run.d) return null;
    const rc = this.cv.getBoundingClientRect();
    const at = (x: number, y: number, z: number): Spot | null => {
      const [sx, sy] = this.P(x, y, z);
      const p: Spot = { x: rc.left + sx, y: rc.top + sy, kind: "point" };
      return within(this, p) ? p : null;
    };
    const steps = run.d.meta.steps, X = (s: number) => this.colX(Math.min(1, s / (steps - 1)));
    if (id.startsWith("step:")) {
      const s = Number(id.slice(5));
      return s === this.emblem ? at(X(s), ...EMBLEM) : at(X(s), 0, RIM);
    }
    if (id.startsWith("eval:")) {
      const s = Number(id.slice(5)), e = run.d.events.find((x) => x.kind === "eval" && x.step === s);
      return e ? at(X(s), 1, this.lossZ(e.val!)) : null;
    }
    if (id.startsWith("gnorm:")) {
      const s = Math.min(steps - 1, Number(id.slice(6)));
      return at(X(s), 1, this.gnZ(this.gnorm()[s]));
    }
    if (id === "forecast") return at(X(steps - 1), 1, this.lossZ(run.fit ? run.fit.a + run.fit.b * Math.pow(steps - 1, -run.fit.c) : run.ewma[steps - 1]));
    return null;
  }

  /**
   * The floor spans 0 to 1 on both axes, and the data keeps a margin inside it, so the terrain stands clear of the
   * walls. `colX` places a fraction of the columns across, and `rowY` places rack row `r` with the first at the back.
   */
  private colX(f: number) {
    return MX + f * (1 - 2 * MX);
  }

  private rowY(r: number) {
    return MY + (1 - (r + 0.5) / R) * (1 - 2 * MY);
  }

  /** Loss on the back wall, from the lowest EWMA loss at 0.7 up to the highest at 1.9 terrain units. */
  private lossZ(v: number) {
    if (this.span?.of !== run.ewma) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 20; i < run.ewma.length; i++) (lo = Math.min(lo, run.ewma[i])), (hi = Math.max(hi, run.ewma[i]));
      this.span = { of: run.ewma, lo, hi };
    }
    const { lo, hi } = this.span;
    return 0.7 + 1.2 * ((v - lo) / Math.max(1e-6, hi - lo));
  }

  /** Each rank's own loss, smoothed as the run's loss is, for the strip behind the loss curve. */
  private rankLoss() {
    const d = run.d!;
    if (this.rl?.of !== d) {
      const v = d.ranks.map((rk) => {
        let e = rk.loss[0];
        return Float32Array.from(rk.loss, (x) => (e = e * 0.96 + x * 0.04));
      });
      this.rl = { of: d, v };
    }
    return this.rl.v;
  }

  /** Rank 0's grad norm, smoothed so the back wall shows its trend; the anchors point at the same curve. */
  private gnorm() {
    const raw = run.d!.ranks[0].gnorm;
    if (this.gsm?.of !== raw) {
      const v = new Float32Array(raw.length);
      let m = raw[0];
      for (let s = 0; s < raw.length; s++) v[s] = m += (raw[s] - m) * 0.08;
      this.gsm = { of: raw, v };
    }
    return this.gsm.v;
  }

  /** Grad norm on the back wall, in a band above where the loss settles, so the terrain never hides it. */
  private gnZ(v: number) {
    return 1.3 + 0.2 * Math.min(2, v);
  }

  protected describe() {
    return `Run terrain: racks by steps, height ${terrain.height}`;
  }

  /**
   * Draws a callout tag at (x, y): the name in its ink and the value dimmer beside it, over a dark backing so it
   * reads over the terrain. `dir` 1 runs the tag rightward from x, -1 leftward.
   */
  private tag(th: Theme, x: number, y: number, dir: 1 | -1, name: string, val: string, ink: string) {
    const g = this.g;
    this.font(6.5);
    const wn = g.measureText(name).width;
    this.font(6);
    const wv = g.measureText(val).width, w = wn + 5 + wv, left = dir > 0 ? x : x - w;
    g.fillStyle = alpha(th.void, 0.92);
    g.fillRect(left - 3, y - 6, w + 6, 12);
    this.label(name, left, y, alpha(ink, 0.95), 6.5, "left");
    this.label(val, left + wn + 5, y, alpha(th.text, 0.55), 6, "left");
  }

  /**
   * Draws a column of callouts beside a corner of the border wall at (cx, cy), on the side away from `mid`, the
   * floor's centre on screen. Each item joins its anchor on a band by an elbow to its tag. The column sorts by the
   * anchors' heights on screen, so no two elbows cross.
   */
  private callouts(th: Theme, cx: number, cy: number, mid: number, items: { ax: number; ay: number; name: string; val: string; ink: string }[]) {
    const g = this.g, dir = cx < mid ? -1 : 1, x0 = cx + dir * 18;
    items.sort((a, b) => a.ay - b.ay);
    const y0 = Math.max(10, Math.min(this.h - 10 - (items.length - 1) * 13, cy - ((items.length - 1) * 13) / 2));
    items.forEach((it, n) => {
      const ty = y0 + n * 13;
      g.strokeStyle = alpha(it.ink, 0.6);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(it.ax, it.ay);
      g.lineTo(x0 - dir * 7, ty);
      g.lineTo(x0 - dir * 2, ty);
      g.stroke();
      g.fillStyle = it.ink;
      g.fillRect(it.ax - 1.5, it.ay - 1.5, 3, 3);
      this.tag(th, x0, ty, dir, it.name, it.val, it.ink);
    });
  }

  /** Strokes `p` with a soft additive halo under it, for the marks meant to glow. */
  private glow(p: Path2D, ink: string, w: number, a = 1) {
    const g = this.g;
    this.blend(() => {
      g.lineWidth = w * 5;
      g.strokeStyle = alpha(ink, 0.07 * a);
      g.stroke(p);
      g.lineWidth = w * 2.4;
      g.strokeStyle = alpha(ink, 0.16 * a);
      g.stroke(p);
    });
    g.lineWidth = w;
    g.strokeStyle = alpha(ink, a);
    g.stroke(p);
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    // g follows this.g, which a layer swaps for its own canvas while it paints
    let g = this.g;
    const G = this.grid(), U = terrain.down === "off" ? null : this.under(), up = this.col(), C = S;
    if (!this.dragged) {
      const k = this.eased("cam"), to = CAMS[this.shown];
      this.yaw = this.from.yaw + (to.yaw - this.from.yaw) * k;
      this.pitch = this.from.pitch + (to.pitch - this.from.pitch) * k;
    }
    // the box is 1.8 across, 1 deep and 0.5 high per terrain unit; the back wall rises to 2 units
    const BX = 1.8, BY = 1, BZ = 0.5, TOP = 2;
    const cy0 = Math.cos(this.yaw), sy0 = Math.sin(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const raw = (x: number, y: number, z: number): [number, number] => {
      const X = (x - 0.5) * BX, Y = (y - 0.5) * BY, Z = z * BZ;
      return [X * cy0 - Y * sy0, -((X * sy0 + Y * cy0) * sp + Z * cp)];
    };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [0, 1]) for (const y of [-0.12, 1]) for (const z of [U ? -DZ : 0, TOP]) {
      const [a, b] = raw(x, y, z);
      (x0 = Math.min(x0, a)), (x1 = Math.max(x1, a)), (y0 = Math.min(y0, b)), (y1 = Math.max(y1, b));
    }
    // the side callouts need room beside the box only once the camera turns, and a flat camera stands closer, so
    // the margins and the fit change smoothly with the turn and the tilt
    const turn = Math.min(1, Math.abs(this.yaw) / 0.5), close = (1 - turn) * Math.max(0, 1 - this.pitch / 0.4);
    const ml = 112, mr = 70 + 70 * turn, mt = 30, mb = 22;
    // a fit of the whole box, then the wheel zoom about the canvas centre and its offset
    const kf = (1 + 0.08 * close) * Math.min((this.w - ml - mr) / (x1 - x0), (this.h - mt - mb) / (y1 - y0)), k = kf * this.zoom;
    const fx = ml + (this.w - ml - mr - (x1 - x0) * kf) / 2 - x0 * kf, fy = mt + (this.h - mt - mb - (y1 - y0) * kf) / 2 - y0 * kf;
    const ox = this.w / 2 + this.zoom * (fx - this.w / 2) + this.pan.x, oy = this.h / 2 + this.zoom * (fy - this.h / 2) + this.pan.y;
    const P = (this.P = (x: number, y: number, z: number): [number, number] => {
      const [a, b] = raw(x, y, z);
      return [ox + a * k, oy + b * k];
    });
    const xs = (c: number) => this.colX((c + 0.5) / C), ys = (r: number) => this.rowY(r);
    const tones = TONES.map((t) => th[t] as string), wall = th.s2 as string;
    const steps = d.meta.steps, SX = (s: number) => this.colX(s / (steps - 1));
    const quad = (pts: [number, number, number][]) => {
      g.beginPath();
      pts.forEach((q, i) => (i ? g.lineTo(...P(...q)) : g.moveTo(...P(...q))));
      g.closePath();
    };
    const line3 = (a: [number, number, number], b: [number, number, number], ink: string, dash: number[] = []) => {
      g.setLineDash(dash);
      g.strokeStyle = ink;
      g.beginPath();
      g.moveTo(...P(...a));
      g.lineTo(...P(...b));
      g.stroke();
      g.setLineDash([]);
    };

    // the floor's rounded outline, counterclockwise from the front left, as fractions of the floor; the corners
    // are round in the box's units, so they stretch across the floor's fractions
    // An outline `d` further out keeps the corners' centres, so its segments face the same ways as the floor's.
    const rx = ROUND / BX, ry = ROUND / BY;
    const outline = (d: number) => {
      const ex = (ROUND + d) / BX, ey = (ROUND + d) / BY, o: [number, number][] = [];
      for (const [cx, cy, a0] of [[1 - rx, ry, -Math.PI / 2], [1 - rx, 1 - ry, 0], [rx, 1 - ry, Math.PI / 2], [rx, ry, Math.PI]])
        for (let q = 0; q <= 6; q++) o.push([cx + ex * Math.cos(a0 + (q / 12) * Math.PI), cy + ey * Math.sin(a0 + (q / 12) * Math.PI)]);
      return o;
    };
    const rim = outline(0), halo = outline(HALO), ring = outline(RING), ring2 = outline(RING * 0.6);
    // a band of the rim between two outline points faces away from the camera when its outward normal points the
    // way the camera looks; those bands draw before the terrain and the rest after it
    const far = (i: number) => {
      const [ax, ay] = rim[i], [bx, by] = rim[(i + 1) % rim.length];
      const tx = (bx - ax) * BX, ty = (by - ay) * BY;
      return ty * sy0 - tx * cy0 > 0;
    };
    // a path along the segments of outline `o` at height z on one side, far or near
    const edge = (o: [number, number][], z: number, side: boolean) => {
      const p = new Path2D();
      for (let i = 0; i < o.length; i++) {
        if (far(i) !== side) continue;
        p.moveTo(...P(...o[i], z));
        p.lineTo(...P(...o[(i + 1) % o.length], z));
      }
      return p;
    };
    // The border wall is glass: tinted in the wall's ink near its foot and its top, clear between them, with glowing
    // lips along both edges.
    const band = (side: boolean, a: number) => {
      for (const [f0, f1, k] of [[0, 0.05, 1], [0.05, 0.14, 0.45], [0.14, 0.26, 0.15], [0.8, 0.9, 0.3], [0.9, 1, 0.75]]) {
        g.beginPath();
        for (let i = 0; i < rim.length; i++) {
          if (far(i) !== side) continue;
          const [ax, ay] = rim[i], [bx, by] = rim[(i + 1) % rim.length];
          g.moveTo(...P(ax, ay, f0 * RIM));
          g.lineTo(...P(bx, by, f0 * RIM));
          g.lineTo(...P(bx, by, f1 * RIM));
          g.lineTo(...P(ax, ay, f1 * RIM));
          g.closePath();
        }
        g.fillStyle = alpha(wall, a * k);
        g.fill();
      }
      const lips = edge(rim, RIM, side);
      lips.addPath(edge(rim, 0, side));
      this.glow(lips, wall, 1, side ? 0.4 : 0.95);
    };
    // Outside the wall, a ring on the floor carries the step ruler, and a broken ring floats above the wall's top.
    const rings = (side: boolean) => {
      const k = side ? 0.45 : 1;
      this.glow(edge(ring, 0, side), wall, 1, 0.55 * k);
      g.lineWidth = 1;
      g.strokeStyle = alpha(wall, 0.18 * k);
      g.stroke(edge(ring2, 0, side));
      g.setLineDash([28, 4, 3, 4]);
      g.strokeStyle = alpha(wall, 0.4 * k);
      g.stroke(edge(halo, RIM + 0.1, side));
      g.setLineDash([]);
      if (side) return;
      const ry0 = -RING / BY;
      g.beginPath();
      for (let st = 0; st < steps; st += 100) {
        g.moveTo(...P(SX(st), ry0, 0));
        g.lineTo(...P(SX(st), ry0 - (st % 500 ? 0.012 : 0.03), 0));
      }
      g.strokeStyle = alpha(wall, 0.6);
      g.stroke();
    };

    // the border wall's sides carry one value per rack in each band:
    //   - right: the terrain seen from the side at the replay step as bars, slow GPUs as a strip brighter with more
    //     of the rack's 32 GPUs more than 3% slower than the median, and blame as a comb of ticks
    //   - left: power as bars under one gradient over temperature as a heat strip, and all-reduce wait as a line
    // A side facing the camera draws over the terrain, with a column of tags beside its far corner naming its bands,
    // each joined by an elbow to its band, with the band's highest rack and its value. A side facing away draws
    // before the terrain, on a lighter backing and without tags, so the terrain covers it the way it stands.
    const farSide = (x: 0 | 1) => (x ? sy0 > 0 : sy0 < 0);
    const rackSide = (x: 0 | 1) => {
      const away = farSide(x);
      if (this.lane?.at !== up) this.lane = { at: up, l: lanes(up) };
      const L = this.lane.l, hw = (1 - 2 * MY) / R / 2, B = SIDE[x], X0 = A0 + Ax * x, Y0 = B0 + Bx * x;
      const span = (q: number, v: number) => B[q][0] + (B[q][1] - B[q][0]) * Math.max(0, Math.min(1, v));
      // cells add to a path per ink, so a band fills in a few calls instead of one per rack
      const cell = (p: Path2D, r: number, z0: number, z1: number, inset = 0) => {
        const y0 = ys(r) - hw + inset * hw, y1 = ys(r) + hw - inset * hw;
        p.moveTo(X0 + Ay * y0, Y0 + By * y0 + Bz * z0);
        p.lineTo(X0 + Ay * y1, Y0 + By * y1 + Bz * z0);
        p.lineTo(X0 + Ay * y1, Y0 + By * y1 + Bz * z1);
        p.lineTo(X0 + Ay * y0, Y0 + By * y0 + Bz * z1);
        p.closePath();
      };
      const bins = (n: number, f: (r: number) => number, z0: number, z1: number, ink: string, lo: number, hi: number) => {
        const ps = Array.from({ length: n }, () => new Path2D());
        for (let r = 0; r < R; r++) cell(ps[Math.min(n - 1, Math.floor(n * Math.max(0, Math.min(1, f(r)))))], r, z0, z1);
        ps.forEach((p, q) => {
          g.fillStyle = alpha(ink, lo + ((hi - lo) * q) / (n - 1));
          g.fill(p);
        });
      };
      const bars = (q: number, f: (r: number) => number, ink: string, inset: number) => {
        const [a, b] = [P(x, 0.5, B[q][1]), P(x, 0.5, B[q][0])];
        const grad = g.createLinearGradient(a[0], a[1], b[0], b[1]);
        grad.addColorStop(0, alpha(ink, 0.95));
        grad.addColorStop(1, alpha(ink, 0.08));
        const p = new Path2D();
        for (let r = 0; r < R; r++) cell(p, r, B[q][0], span(q, f(r)), inset);
        g.fillStyle = grad;
        g.fill(p);
      };
      quad([[x, MY, B[0][0]], [x, 1 - MY, B[0][0]], [x, 1 - MY, RIM - 0.008], [x, MY, RIM - 0.008]]);
      g.fillStyle = alpha(th.void, away ? 0.12 : 0.3);
      g.fill();
      for (const [z0] of B.slice(1)) line3([x, MY, z0 - 0.007], [x, 1 - MY, z0 - 0.007], alpha(th.text, 0.14));
      type Tag = [number, string, string, Float32Array, (v: number) => string];
      let tags: Tag[];
      if (x === 1) {
        bars(0, (r) => G.z[r * C + up], th.accent, 0.25);
        bins(5, (r) => L.slow[r] / 32, ...B[1], th.text, 0.06, 0.9);
        let bm = 1e-6;
        for (let r = 0; r < R; r++) bm = Math.max(bm, L.blame[r]);
        const comb = new Path2D();
        for (let r = 0; r < R; r++) if (L.blame[r]) cell(comb, r, B[2][0], span(2, L.blame[r] / bm), 0.5);
        g.fillStyle = alpha(th.accent, 0.85);
        g.fill(comb);
        tags = [
          [2, "BLAME", th.accent, L.blame, share],
          [1, "SLOW GPUS", th.text, L.slow, (v) => `${v}/32`],
          [0, terrain.height.toUpperCase(), th.accent, Float32Array.from({ length: R }, (_, r) => G.v[r * C + up]), G.fmt],
        ];
      } else {
        bins(8, (r) => ((L.temp[r] - 58) / 24) ** 1.5, ...B[0], th.s4, 0.04, 0.55);
        bars(0, (r) => (L.power[r] - 540) / 200, th.s1, 0.35);
        let lo = Infinity, hi = -Infinity;
        for (let r = 0; r < R; r++) (lo = Math.min(lo, L.wait[r])), (hi = Math.max(hi, L.wait[r]));
        const area = new Path2D(), wait = new Path2D();
        area.moveTo(...P(x, ys(0), B[1][0]));
        for (let r = 0; r < R; r++) {
          const pt = P(x, ys(r), span(1, 0.1 + (0.85 * (L.wait[r] - lo)) / Math.max(1e-6, hi - lo)));
          area.lineTo(...pt);
          r ? wait.lineTo(...pt) : wait.moveTo(...pt);
        }
        area.lineTo(...P(x, ys(R - 1), B[1][0]));
        area.closePath();
        g.fillStyle = alpha(th.s3, 0.12);
        g.fill(area);
        this.glow(wait, th.s3, 1, 0.9);
        tags = [
          [1, "WAIT", th.s3, L.wait, (v) => `${v.toFixed(1)} ms`],
          [0, "POWER", th.s1, L.power, (v) => `${v.toFixed(0)} W`],
          [0, "TEMP", th.s4, L.temp, (v) => `${v.toFixed(0)}°C`],
        ];
      }
      if (away || Math.abs(this.yaw) < 0.25) return;
      // each side's tags stand beside its far corner
      const [cx, cy] = P(x, 1, RIM / 2);
      this.callouts(th, cx, cy, P(0.5, 0.5, 0)[0], tags.map(([q, name, ink, vals, fmt]) => {
        let best = 0;
        for (let r = 1; r < R; r++) if (vals[r] > vals[best]) best = r;
        const [ax, ay] = P(x, 1 - MY, (B[q][0] + B[q][1]) / 2);
        return { ax, ay, name, val: `${fmt(vals[best])} · R${best}`, ink };
      }));
    };

    const geo = this.geometry(G, up);
    // P is affine, so the hot loops below project with these coefficients instead of calling it
    const [A0, B0] = P(0, 0, 0), [A1, B1] = P(1, 0, 0), [A2, B2] = P(0, 1, 0), [, B3] = P(0, 0, 1);
    const Ax = A1 - A0, Bx = B1 - B0, Ay = A2 - A0, By = B2 - B0, Bz = B3 - B0;
    const XC = Float32Array.from({ length: C }, (_, c) => xs(c));
    const hov = this.hover && !this.moving ? this.pick(this.hover.x, this.hover.y) : null;
    const cam = `${this.yaw.toFixed(4)}|${this.pitch.toFixed(4)}|${this.w}|${this.h}|${terrain.height}|${terrain.down}|${up}|${this.moving}|${this.zoom}|${this.pan.x}|${this.pan.y}`;

    // the floor, the back wall and the left rim change with the camera and the replay column, not every step
    this.layer("back", cam, () => {
      g = this.g;
      // below the floor: the second value as curtains hanging from each row, covered by everything drawn after
      if (U) {
        for (let r = 0; r < R; r += 2) {
          const y = ys(r), cur = new Path2D(), ln = new Path2D();
          cur.moveTo(...P(xs(0), y, 0));
          for (let c = 0; c <= up; c++) {
            const [sx, sy] = P(xs(c), y, -U.z[r * C + c] * DZ);
            cur.lineTo(sx, sy);
            c ? ln.lineTo(sx, sy) : ln.moveTo(sx, sy);
          }
          cur.lineTo(...P(xs(up), y, 0));
          cur.closePath();
          g.fillStyle = alpha(th.s2, 0.08);
          g.fill(cur);
          g.lineWidth = 1;
          g.strokeStyle = alpha(th.s2, 0.6);
          g.stroke(ln);
        }
        U.zl.forEach((s, i) => {
          if (!s || !i) return;
          const [lx, ly] = P(1, 0, (-i / 2) * DZ);
          this.label(s, lx + 6, ly, alpha(th.s2, 0.8), 6.5, "left");
        });
        const [nx, ny] = P(1, 0, -DZ);
        this.label(U.name, nx + 6, ny + 10, th.s2, 7, "left");
        line3([1, 0, 0], [1, 0, -DZ], alpha(th.s2, 0.4));
      }

      // the floor: its outline, the data's outline inside it, the grid as a raster and its contours at ground level
      const fk = `${terrain.height}|${up}|${th.void}|${th.text}`;
      if (this.floor.key !== fk) {
        const cv = this.floor.cv;
        cv.width = C;
        cv.height = R;
        const ig = cv.getContext("2d")!, im = ig.createImageData(C, R), px = im.data, bg = rgb(th.void), tc = tones.map(rgb);
        for (let r = 0; r < R; r++)
          for (let c = 0; c <= up; c++) {
            const i = r * C + c, q = i * 4, t = tc[G.tone[i]], a = G.tone[i] === QUIET ? 0.1 + G.z[i] * 0.4 : 0.35 + 0.65 * G.z[i];
            for (let j = 0; j < 3; j++) px[q + j] = bg[j] + (t[j] - bg[j]) * a;
            px[q + 3] = 255;
          }
        ig.putImageData(im, 0, 0);
        this.floor.key = fk;
      }
      const o = P(MX, 1 - MY, 0), ax = P(1 - MX, 1 - MY, 0), by = P(MX, MY, 0);
      g.save();
      g.globalAlpha = 0.3 + 0.55 * Math.max(0, (this.pitch - 0.3) / 1.2);
      g.transform((ax[0] - o[0]) / C, (ax[1] - o[1]) / C, (by[0] - o[0]) / R, (by[1] - o[1]) / R, o[0], o[1]);
      g.imageSmoothingEnabled = false;
      g.drawImage(this.floor.cv, 0, 0);
      g.restore();
      g.lineWidth = 1;
      g.beginPath();
      rim.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y, 0)) : g.moveTo(...P(x, y, 0))));
      g.closePath();
      g.strokeStyle = alpha(th.text, 0.3);
      g.stroke();
      quad([[MX, MY, 0], [1 - MX, MY, 0], [1 - MX, 1 - MY, 0], [MX, 1 - MY, 0]]);
      g.strokeStyle = alpha(th.text, 0.1);
      g.stroke();
      // floor ticks in the margin: every 500 steps along the front, every pod down the left
      for (let s = 0; s < steps; s += 500) line3([SX(s), 0, 0], [SX(s), MY * 0.6, 0], alpha(th.text, 0.3));
      for (let p = 0; p <= 8; p++) line3([0, ys(p * 16 - 0.5), 0], [MX * 0.6, ys(p * 16 - 0.5), 0], alpha(th.text, 0.3));

      g.beginPath();
      for (let q = 0; q < (this.moving ? 0 : geo.floor.length); q += 4) {
        g.moveTo(...P(xs(geo.floor[q + 1]), ys(geo.floor[q]), 0));
        g.lineTo(...P(xs(geo.floor[q + 3]), ys(geo.floor[q + 2]), 0));
      }
      g.strokeStyle = alpha(th.text, 0.18);
      g.stroke();

      // behind the floor, two planes of an open 3D grid: the loss's plane at the floor's back edge and a fainter one
      // further back. Their lines run past the chart and fade with distance from it, and at each crossing of major
      // lines a cross stands with a line in depth joining the two planes and fading on past the back one.
      {
        // a line from a to b whose ink fades in over the first `fa` of its length and out over the last `fb`
        const fade = (a: [number, number, number], b: [number, number, number], peak: number, fa: number, fb: number) => {
          if (peak <= 0.002) return;
          const pa = P(...a), pb = P(...b), gr = g.createLinearGradient(pa[0], pa[1], pb[0], pb[1]);
          gr.addColorStop(0, alpha(th.text, fa ? 0 : peak));
          gr.addColorStop(Math.max(0.001, fa), alpha(th.text, peak));
          gr.addColorStop(Math.min(0.999, 1 - fb), alpha(th.text, peak));
          gr.addColorStop(1, alpha(th.text, fb ? 0 : peak));
          g.strokeStyle = gr;
          g.beginPath();
          g.moveTo(...pa);
          g.lineTo(...pb);
          g.stroke();
        };
        const H = TOP + 0.9, W0 = -0.35, W1 = 1.35, BACK = 1.4;
        // how much a crossing at step st and height z fades, away from the chart's span
        const near = (st: number, z: number) => (st < 0 || st > steps ? 0.45 : 1) * (z > TOP ? 1 - (z - TOP) / (H - TOP) : 1);
        g.lineWidth = 1;
        for (const [y, k] of [[1, 1], [BACK, 0.5]] as const) {
          for (let st = -500; st <= steps + 500; st += 250) {
            if (k < 1 && st % 500) continue;
            fade([SX(st), y, 0], [SX(st), y, H], (st % 500 ? 0.05 : 0.11) * k * near(st, 0), 0.02, 0.45);
          }
          for (let z = 0.25; z < H; z += 0.25) {
            if (k < 1 && z % 0.5) continue;
            fade([W0, y, z], [W1, y, z], (z % 0.5 ? 0.05 : 0.11) * k * near(steps / 2, z), 0.25, 0.25);
          }
        }
        for (let st = -500; st <= steps + 500; st += 500)
          for (let z = 0; z < H; z += 0.5) {
            const a = near(st, z);
            fade([SX(st), 1, z], [SX(st), BACK + 0.35, z], 0.09 * a, 0, 0.3);
            for (const [y, k] of [[1, 0.5], [BACK, 0.28]] as const) {
              if (!z) continue;
              const [cx, cy] = P(SX(st), y, z);
              g.fillStyle = alpha(th.text, k * a);
              g.fillRect(cx - 2.5, cy - 0.5, 5, 1);
              g.fillRect(cx - 0.5, cy - 2.5, 1, 5);
            }
          }
      }
      band(true, 0.12);
      rings(true);

    });
    g = this.g;

    // the back wall: loss with a halo, its forecast, validation points, and grad norm above it. From a raised camera
    // it draws behind the terrain; from a flat one the terrain stands over it in the same plane, so it draws on top.
    const lossWall = () => {
      const gp = new Path2D(), lp = new Path2D();
      const gsm = this.gnorm();
      // Behind the loss, a strip runs back in depth with each rank's own loss at its own depth, so the curve reads as
      // a line from a flat camera and as a ribbon from a raised one, twisting where one rank's loss leaves the rest.
      {
        const rl = this.rankLoss(), dep = (r: number) => 1 + 0.045 * (r + 1);
        const edge = (r: number, back = false) => {
          const pts: [number, number][] = [];
          for (let s = 0; s <= run.cursor; s += 4) pts.push(P(SX(s), r < 0 ? 1 : dep(r), this.lossZ(r < 0 ? run.ewma[s] : rl[r][s])));
          return back ? pts.reverse() : pts;
        };
        for (let r = 0; r < rl.length; r++) {
          const band = new Path2D(), ln = new Path2D();
          [...edge(r - 1), ...edge(r, true)].forEach((q, i) => (i ? band.lineTo(...q) : band.moveTo(...q)));
          band.closePath();
          g.fillStyle = alpha(th.s1, 0.07 - 0.012 * r);
          g.fill(band);
          edge(r).forEach((q, i) => (i ? ln.lineTo(...q) : ln.moveTo(...q)));
          g.lineWidth = 1;
          g.strokeStyle = alpha(th.s1, 0.28 - 0.05 * r);
          g.stroke(ln);
        }
        const [ax, ay] = P(SX(run.cursor), 1, this.lossZ(run.ewma[run.cursor])), [bx, by] = P(SX(run.cursor), dep(rl.length - 1), this.lossZ(rl[rl.length - 1][run.cursor]));
        this.hair(ax, ay, bx, by, alpha(th.s1, 0.5), 1);
      }
      for (let s = 0; s <= run.cursor; s += 4) {
        const [lx, ly] = P(SX(s), 1, this.lossZ(run.ewma[s]));
        s ? lp.lineTo(lx, ly) : lp.moveTo(lx, ly);
        const [gx, gy] = P(SX(s), 1, this.gnZ(gsm[s]));
        s ? gp.lineTo(gx, gy) : gp.moveTo(gx, gy);
      }
      g.lineWidth = 1;
      g.strokeStyle = alpha(th.s4, 0.7);
      g.stroke(gp);
      const [gx0, gy0] = P(MX, 1, this.gnZ(1));
      this.label("GRAD NORM", gx0, gy0 - 10, alpha(th.s4, 0.8), 6.5);
      this.glow(lp, th.s1, 1.3);
      if (run.fit && run.cursor > 600) {
        const fit = run.fit, fp = new Path2D();
        for (let s = run.cursor; s < steps; s += 20) {
          const [fx, fy] = P(SX(s), 1, this.lossZ(fit.a + fit.b * Math.pow(s, -fit.c)));
          s === run.cursor ? fp.moveTo(fx, fy) : fp.lineTo(fx, fy);
        }
        g.setLineDash([3, 3]);
        g.lineWidth = 1;
        g.strokeStyle = alpha(th.s1, 0.5);
        g.stroke(fp);
        g.setLineDash([]);
      }
      for (const e of d.events) {
        if (e.kind !== "eval" || e.step > run.cursor) continue;
        const [vx, vy] = P(SX(e.step), 1, this.lossZ(e.val!));
        g.fillStyle = hub.isLit(`eval:${e.step}`) ? th.accent : th.s3;
        g.fillRect(vx - 2, vy - 2, 4, 4);
      }
      const [tx, ty] = P(MX, 1, TOP);
      this.label("LOSS", tx, ty + 8, alpha(th.text, 0.55), 7);
      const [cx, cy] = P(SX(run.cursor), 1, this.lossZ(run.ewma[run.cursor]));
      this.label(run.ewma[run.cursor].toFixed(3), cx + 5, cy - 6, th.s1, 8);
    };
    const lossOnTop = this.pitch < 0.12;
    if (!lossOnTop) lossWall();

    // everything from the right wall to the front rim, again redrawn only when the camera, column or highlight changes
    this.layer("terrain", cam, () => {
      g = this.g;
      for (const x of [0, 1] as const) if (farSide(x)) rackSide(x);

      // the terrain, back row first. Each ridge is filled part way so the ridges behind show through, its cause bands
      // stack inside it, and the high stretches glow.
      const hot = new Map<number, Path2D>();
      for (let r = 0; r < R; r++) {
        // a drag skips every other quiet ridge, never a coloured or pinned one
        if (this.moving && r % 2 && !geo.keep[r] && r !== this.sel) continue;
        const y = ys(r), rx = A0 + Ay * y, ry = B0 + By * y, base = new Path2D(), lines = new Map<number, Path2D>();
        base.moveTo(rx + Ax * XC[0], ry + Bx * XC[0]);
        let px = 0, py = 0;
        for (let c = 0; c < C; c++) {
          const i = r * C + c, zz = c <= up ? G.z[i] : 0;
          const sx = rx + Ax * XC[c], sy = ry + Bx * XC[c] + Bz * zz;
          this.pts[i * 2] = sx;
          this.pts[i * 2 + 1] = sy;
          base.lineTo(sx, sy);
          if (c > 0) {
            const t = c <= up ? G.tone[i] : -1, lv = t < 0 ? 0 : t === QUIET ? 1 : 2 + Math.min(2, Math.floor(zz * 3));
            const key = (t + 1) * 8 + lv;
            let p = lines.get(key);
            if (!p) lines.set(key, (p = new Path2D()));
            p.moveTo(px, py);
            p.lineTo(sx, sy);
            if (t >= 0 && t !== QUIET && zz > 0.35 && !this.moving) {
              let h = hot.get(t);
              if (!h) hot.set(t, (h = new Path2D()));
              h.moveTo(px, py);
              h.lineTo(sx, sy);
            }
          }
          (px = sx), (py = sy);
        }
        base.lineTo(rx + Ax * XC[C - 1], ry + Bx * XC[C - 1]);
        base.closePath();
        g.fillStyle = alpha(th.panel, 0.2);
        g.fill(base);
        // data and network bands, on the rows where either rises; compute stays a plain ridge, since its near-white
        // ink at any strength greys over every ridge
        if (G.parts && geo.band[r]) {
          const acc = new Float32Array(up + 1);
          G.parts.forEach((part, j) => {
            if (j === 1) {
              for (let c = 0; c <= up; c++) acc[c] += part[r * C + c];
              return;
            }
            const band = new Path2D();
            for (let c = 0; c <= up; c++) {
              const sy = ry + Bx * XC[c] + Bz * Math.min(1, acc[c] + part[r * C + c]);
              c ? band.lineTo(rx + Ax * XC[c], sy) : band.moveTo(rx + Ax * XC[c], sy);
            }
            for (let c = up; c >= 0; c--) {
              band.lineTo(rx + Ax * XC[c], ry + Bx * XC[c] + Bz * Math.min(1, acc[c]));
              acc[c] += part[r * C + c];
            }
            band.closePath();
            g.fillStyle = alpha(tones[j], 0.22);
            g.fill(band);
          });
        }
        g.lineWidth = 1;
        for (const [key, p] of lines) {
          const t = Math.floor(key / 8) - 1, lv = key % 8;
          g.strokeStyle = t < 0 ? alpha(th.text, 0.05) : alpha(tones[t], lv === 1 ? 0.13 : [0, 0, 0.55, 0.8, 1][lv]);
          g.stroke(p);
        }
      }
      // the contours lifted to their height, in a stroke per level for the whole terrain
      (this.moving ? [] : [0, 1]).forEach((li) => {
        const z = li ? 0.75 : 0.33;
        g.strokeStyle = alpha(th.text, 0.25 + li * 0.4);
        g.lineWidth = 1;
        g.beginPath();
        for (const row of geo.rows) {
          const ss = row[li];
          for (let q = 0; q < ss.length; q += 4) {
            g.moveTo(A0 + Ax * xs(ss[q + 1]) + Ay * ys(ss[q]), B0 + Bx * xs(ss[q + 1]) + By * ys(ss[q]) + Bz * z);
            g.lineTo(A0 + Ax * xs(ss[q + 3]) + Ay * ys(ss[q + 2]), B0 + Bx * xs(ss[q + 3]) + By * ys(ss[q + 2]) + Bz * z);
          }
        }
        g.stroke();
      });
      this.blend(() => {
        for (const [t, p] of hot) {
          g.lineWidth = 7;
          g.strokeStyle = alpha(tones[t], 0.07);
          g.stroke(p);
          g.lineWidth = 2.6;
          g.strokeStyle = alpha(tones[t], 0.2);
          g.stroke(p);
        }
      });

      // lines across the rows every third column, so the ridges read as one surface
      this.blend(() => {
        g.lineWidth = 1;
        g.strokeStyle = alpha(th.text, 0.06);
        g.beginPath();
        for (let c = 0; c <= up; c += this.moving ? 6 : 3) {
          for (let r = 0; r < R; r += this.moving ? 2 : 1) {
            const q = (r * C + c) * 2;
            r ? g.lineTo(this.pts[q], this.pts[q + 1]) : g.moveTo(this.pts[q], this.pts[q + 1]);
          }
        }
        g.stroke();
      });

      // short brackets at the corners of a box over each region above the threshold, from the threshold to its peak
      geo.cells.slice(0, 5).forEach((cl) => {
        const ink = tones[cl.tone === QUIET ? 1 : cl.tone];
        const xa = xs(cl.c0 - 0.5), xb = xs(Math.min(up, cl.c1) + 0.5), ya = ys(cl.r1 + 0.5), yb = ys(cl.r0 - 0.5), zt = Math.min(1.05, cl.top + 0.06);
        const corner = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
          line3([x, y, z], [x + dx * Math.min(0.25 * (xb - xa), 0.02), y, z], alpha(ink, 0.8));
          line3([x, y, z], [x, y + dy * Math.min(0.25 * (yb - ya), 0.03), z], alpha(ink, 0.8));
          line3([x, y, z], [x, y, z + dz * Math.min(0.25 * (zt - PLANE), 0.06)], alpha(ink, 0.8));
        };
        g.lineWidth = 1;
        for (const [x, dx] of [[xa, 1], [xb, -1]] as const)
          for (const [y, dy] of [[ya, 1], [yb, -1]] as const)
            for (const [z, dz] of [[PLANE, 1], [zt, -1]] as const) corner(x, y, z, dx, dy, dz);
        quad([[xa, ya, zt], [xb, ya, zt], [xb, yb, zt], [xa, yb, zt]]);
        g.fillStyle = alpha(ink, 0.05);
        g.fill();
      });

      // the replay position on the terrain: a thin profile over the column and a dashed line across the floor
      {
        const xc = xs(up), prof = new Path2D();
        for (let r = 0; r < R; r++) {
          const [sx, sy] = P(xc, ys(r), G.z[r * C + up]);
          r ? prof.lineTo(sx, sy) : prof.moveTo(sx, sy);
        }
        g.strokeStyle = alpha(th.accent, 0.55);
        g.lineWidth = 1;
        g.stroke(prof);
        line3([xc, 0, 0], [xc, 1, 0], alpha(th.accent, 0.45), [2, 3]);
      }

      rings(false);
      band(false, 0.22);

      for (const x of [0, 1] as const) if (!farSide(x)) rackSide(x);

      // the border wall's front carries the fleet over the run, one value per sample in each band:
      //   - slow GPUs as bars
      //   - the critical path's step time as a glowing line over an area
      //   - the cause the critical-path GPU was slow in, as a strip brighter with the largest slowdown
      //   - evaluations and checkpoints as ticks
      {
        const F = this.fleetSeries(), hw = (1 - 2 * MX) / C / 2;
        const span = (q: number, v: number) => LANE[q][0] + (LANE[q][1] - LANE[q][0]) * Math.max(0, Math.min(1, v));
        const cell = (p: Path2D, c: number, z0: number, z1: number, inset = 0) => {
          const x0 = xs(c) - hw + inset * hw, x1 = xs(c) + hw - inset * hw;
          p.moveTo(A0 + Ax * x0, B0 + Bx * x0 + Bz * z0);
          p.lineTo(A0 + Ax * x1, B0 + Bx * x1 + Bz * z0);
          p.lineTo(A0 + Ax * x1, B0 + Bx * x1 + Bz * z1);
          p.lineTo(A0 + Ax * x0, B0 + Bx * x0 + Bz * z1);
          p.closePath();
        };
        quad([[MX, 0, LANE[0][0]], [1 - MX, 0, LANE[0][0]], [1 - MX, 0, RIM - 0.008], [MX, 0, RIM - 0.008]]);
        g.fillStyle = alpha(th.void, 0.3);
        g.fill();
        for (const [z0] of LANE.slice(1)) line3([MX, 0, z0 - 0.006], [1 - MX, 0, z0 - 0.006], alpha(th.text, 0.12));
        let sm = 1, lo = Infinity, hi = -Infinity;
        for (let c = 0; c < C; c++) (sm = Math.max(sm, F.slow[c])), (lo = Math.min(lo, F.step[c])), (hi = Math.max(hi, F.step[c]));
        {
          const [a, b] = [P(0.5, 0, LANE[0][1]), P(0.5, 0, LANE[0][0])];
          const grad = g.createLinearGradient(a[0], a[1], b[0], b[1]);
          grad.addColorStop(0, alpha(th.text, 0.9));
          grad.addColorStop(1, alpha(th.text, 0.08));
          // slow GPUs in modules of 25 samples with a gap between them, each framed by ticks at its corners
          const bars = new Path2D(), ticks = new Path2D(), M = 25, tz = 0.012;
          for (let c = 0; c <= up; c++) if (c % M !== M - 1) cell(bars, c, LANE[0][0], span(0, Math.sqrt(F.slow[c] / sm)), 0.3);
          g.fillStyle = grad;
          g.fill(bars);
          for (let m = 0; m * M <= up; m++) {
            const xa = xs(m * M) - hw, xb = xs(Math.min(up, m * M + M - 2)) + hw, tx = Math.min(0.006, (xb - xa) / 3);
            for (const [x, dx] of [[xa, 1], [xb, -1]] as const)
              for (const [z, dz] of [[LANE[0][0], 1], [LANE[0][1], -1]] as const) {
                ticks.moveTo(...P(x + dx * tx, 0, z));
                ticks.lineTo(...P(x, 0, z));
                ticks.lineTo(...P(x, 0, z + dz * tz));
              }
          }
          g.lineWidth = 1;
          g.strokeStyle = alpha(wall, 0.7);
          g.stroke(ticks);
        }
        {
          const area = new Path2D(), ln = new Path2D();
          area.moveTo(...P(xs(0), 0, LANE[1][0]));
          for (let c = 0; c <= up; c++) {
            const pt = P(xs(c), 0, span(1, 0.08 + (0.85 * (F.step[c] - lo)) / Math.max(1e-6, hi - lo)));
            area.lineTo(...pt);
            c ? ln.lineTo(...pt) : ln.moveTo(...pt);
          }
          area.lineTo(...P(xs(up), 0, LANE[1][0]));
          area.closePath();
          g.fillStyle = alpha(th.s1, 0.1);
          g.fill(area);
          this.glow(ln, th.s1, 1, 0.85);
        }
        for (let t = 0; t < 3; t++) {
          const bins = Array.from({ length: 4 }, () => new Path2D());
          for (let c = 0; c <= up; c++) if (F.cause[c] === t) cell(bins[Math.min(3, Math.floor((4 * F.worst[c]) / 0.3))], c, ...LANE[2]);
          bins.forEach((p, q) => {
            g.fillStyle = alpha(tones[t], 0.2 + 0.25 * q);
            g.fill(p);
          });
        }
        // each evaluation and checkpoint as a small module of its own: evaluations narrow, checkpoints wider and lower
        g.lineWidth = 1;
        for (const kind of ["eval", "ckpt"] as const) {
          const ink = kind === "eval" ? th.s3 : th.text, w = kind === "eval" ? 0.0035 : 0.008;
          const z1 = kind === "eval" ? LANE[3][1] : (LANE[3][0] + LANE[3][1]) / 2, p = new Path2D();
          for (const e of d.events) {
            if (e.kind !== kind || e.step > run.cursor) continue;
            const x = SX(e.step);
            p.moveTo(...P(x - w, 0, LANE[3][0]));
            p.lineTo(...P(x + w, 0, LANE[3][0]));
            p.lineTo(...P(x + w, 0, z1));
            p.lineTo(...P(x - w, 0, z1));
            p.closePath();
          }
          g.fillStyle = alpha(ink, 0.25);
          g.fill(p);
          g.strokeStyle = alpha(ink, 0.85);
          g.stroke(p);
        }

        // the front's callouts stand beside its corner on the side facing away, where the side carries no tags or pods
        {
          const tags: [number, string, string, string][] = [
            [3, "EVENTS", th.s3, `${d.events.filter((e) => e.step <= run.cursor).length}`],
            [2, "CAUSE", tones[F.cause[up]], CAUSE[F.cause[up]]],
            [1, "STEP", th.s1, `${F.step[up].toFixed(0)} ms`],
            [0, "SLOW", th.text, `${F.slow[up]} GPU`],
          ];
          const fx = sy0 > 0.05 ? 1 : 0, [cx, cy] = P(fx, 0, RIM / 2);
          this.callouts(th, cx, cy, P(0.5, 0.5, 0)[0], tags.map(([q, name, ink, val]) => {
            const [ax, ay] = P(fx ? 1 - MX : MX, 0, (LANE[q][0] + LANE[q][1]) / 2);
            return { ax, ay, name, val, ink };
          }));
        }
      }

      // below-floor profiles again over the terrain, faint, since the terrain hides most of them from above
      if (U && this.pitch > 0.35) {
        g.strokeStyle = alpha(th.s2, 0.35);
        g.lineWidth = 1;
        for (let r = 0; r < R; r += 2) {
          let any = false;
          for (let c = 0; c <= up; c++) if (U.z[r * C + c] > 0.15) any = true;
          if (!any) continue;
          g.beginPath();
          for (let c = 0; c <= up; c++) {
            const [sx, sy] = P(xs(c), ys(r), -U.z[r * C + c] * DZ);
            c ? g.lineTo(sx, sy) : g.moveTo(sx, sy);
          }
          g.stroke();
        }
      }

    });
    g = this.g;

    if (lossOnTop) lossWall();

    // the pinned and hovered racks, over the cached terrain so a hover never repaints it
    for (const r of new Set([this.sel, hov?.r])) {
      if (r == null) continue;
      const p = new Path2D();
      for (let c = 0; c <= up; c++) c ? p.lineTo(this.pts[(r * C + c) * 2], this.pts[(r * C + c) * 2 + 1]) : p.moveTo(this.pts[r * C * 2], this.pts[r * C * 2 + 1]);
      g.lineWidth = 1.6;
      g.strokeStyle = th.accent;
      g.stroke(p);
    }

    // a pin above the peak of the region under the pointer, or holding the pinned rack, with the rack and its value
    geo.cells.slice(0, 5).forEach((cl) => {
      const on = (r: number | null | undefined, c?: number) => r != null && r >= cl.r0 && r <= cl.r1 && (c == null || (c >= cl.c0 - 3 && c <= cl.c1 + 3));
      if (!on(hov?.r, hov?.c) && !on(this.sel)) return;
      const ink = tones[cl.tone === QUIET ? 1 : cl.tone];
      const pr = Math.floor(cl.peak / C), pc = cl.peak % C, top = PIN;
      line3([xs(pc), ys(pr), G.z[cl.peak]], [xs(pc), ys(pr), top], alpha(ink, 0.7));
      const [bx, by] = P(xs(pc), ys(pr), top);
      g.fillStyle = ink;
      g.beginPath();
      g.arc(bx, by, 2.5, 0, Math.PI * 2);
      g.fill();
      const name = cl.r0 === cl.r1 ? `RACK ${cl.r0}` : `RACKS ${cl.r0}–${cl.r1}`;
      g.fillStyle = alpha(th.void, 0.75);
      g.fillRect(bx + 3, by - 10, 74, 21);
      this.hair(bx + 3, by - 10, bx + 3, by + 11, ink, 1);
      this.label(name, bx + 6, by - 4, alpha(ink, 0.95), 7);
      const at = terrain.height === "blame" ? G.v[cl.peak] : G.z[cl.peak] * SCALE[terrain.height];
      this.label(`${G.fmt(at)} · S${pc * EVERY}`, bx + 6, by + 6, alpha(th.text, 0.55), 6.5);
    });

    // the floor ring: steps under its ruler, the cause legend after the last step, and pods along the side facing
    // the camera
    const ry0 = -RING / BY - 0.03;
    for (let s = 0; s < steps; s += 500) {
      const [lx, ly] = P(SX(s), ry0, 0);
      if (Math.abs(s - run.cursor) > 150) this.label(String(s), lx, ly + 8, alpha(th.text, 0.45), 7, "center");
    }
    const [cx, cy] = P(xs(up), ry0, 0);
    this.label(`S${run.cursor}`, cx, cy + 8, th.accent, 7.5, "center");
    for (let p = 0; p < 8 && Math.abs(this.yaw) >= 0.25; p++) {
      const near = sy0 < 0 ? 1 : 0, [lx, ly] = P(near ? 1 + RING / BX : -RING / BX, ys(p * 16 + 8), 0);
      this.label(`P${p}`, lx + (near ? 6 : -6), ly + 6, alpha(th.text, 0.55), 7, near ? "left" : "right");
    }
    {
      const [lx, ly] = P(SX(steps - 1), ry0, 0);
      // near the canvas's foot the legend moves up beside the step labels instead of under them
      const low = ly + 20 > this.h - 30;
      let x = Math.min(this.w - 8, low ? lx - 24 : lx), y = low ? this.h - 8 - 22 : ly + 20;
      CAUSE.forEach((s, i) => {
        g.fillStyle = tones[i];
        g.fillRect(x - 6, y - 3, 5, 5);
        this.label(s, x - 9, y, alpha(th.text, 0.5), 6.5, "right");
        y += 11;
      });
    }

    // the open finding's emblem, standing out of the front of the border wall at its step
    const f = hub.inspect;
    this.emblem = null;
    if (f) {
      const id = f.evidence.find((e) => /^(step|eval|gnorm):\d+$/.test(e)), st = id ? Number(id.split(":")[1]) : f.range?.[0];
      if (st != null) {
        const ink = f.severity === "alert" ? th.alert : f.severity === "warn" ? th.warn : th.accent;
        this.emblem = st;
        const zm = EMBLEM[1], x = SX(Math.min(steps - 1, st)), [ex, ey] = P(x, EMBLEM[0], zm), hx = new Path2D(), inner = new Path2D(), stem = new Path2D();
        stem.moveTo(...P(x, 0, zm));
        stem.lineTo(ex, ey);
        this.glow(stem, ink, 1, 0.8);
        for (let q = 0; q < 6; q++) {
          const a = Math.PI / 6 + (q * Math.PI) / 3;
          q ? hx.lineTo(ex + 11 * Math.cos(a), ey + 11 * Math.sin(a)) : hx.moveTo(ex + 11 * Math.cos(a), ey + 11 * Math.sin(a));
          q ? inner.lineTo(ex + 4 * Math.cos(a), ey + 4 * Math.sin(a)) : inner.moveTo(ex + 4 * Math.cos(a), ey + 4 * Math.sin(a));
        }
        hx.closePath();
        inner.closePath();
        g.fillStyle = alpha(th.void, 0.85);
        g.fill(hx);
        this.glow(hx, ink, 1.2);
        g.fillStyle = ink;
        g.fill(inner);
        this.tag(th, ex + 16, ey, 1, f.metric ?? f.title.toUpperCase(), `S${st}`, ink);
      }
    }

    // hover card
    const h = this.hover;
    if (!hov || !h) return hideCard(this);
    const i = hov.r * C + hov.c, rc = this.cv.getBoundingClientRect();
    const card = gpuCard(th, G.who[i], hov.c);
    if (terrain.height !== "slow") card.rows.push([terrain.height.toUpperCase(), G.fmt(G.v[i])]);
    if (U) card.rows.push([U.name, U.fmt(U.v[i])]);
    showCard(this, card, rc.left + h.x, rc.top + h.y);
  }
}
