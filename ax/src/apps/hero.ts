import { AxCanvas, alpha, hideCard, showCard, hub, noteTag, within, type Card, type Spot, type Theme } from "../ax";
import { run, type TrainData } from "./train";
import { CAUSE, CAUSE_TONE, EVERY, N, S, dp, getFleet, gpuCard, pod, pp, rack } from "./fleet";

/*
 * The run as a terrain. A grid of rows by columns becomes a surface in a box: the columns run across, the rows run
 * back to front, and a value sets the height. Each row is drawn as a ridge line in the ink of its cause, the grid lies
 * on the floor as a raster, and contour lines trace the surface at three heights so a hot region reads as a storm
 * cell. The axes are configurable:
 *   - across: training steps, or pipeline stages at the replay position
 *   - rows: GPUs of the synthetic fleet in hardware order, its pipeline stages or replicas, the run's own ranks, or
 *     the model's layer groups
 *   - height: how much slower than the median, blame for the critical path, the slowdown in one cause, or the update
 *     ratio
 * Across steps, the loss curve stands on the back wall with the forecast, and a slice at the replay position shows
 * the current step across all rows.
 */

export type Across = "step" | "stage";
export type Rows = "gpu" | "stage" | "replica" | "rank" | "layer";
export type Height = "slow" | "blame" | "data" | "compute" | "network" | "ratio";
export type Down = "off" | "blame" | "spread" | "grad";
export type View = "front" | "iso" | "top";

export const terrain = { across: "step" as Across, rows: "gpu" as Rows, height: "slow" as Height, down: "off" as Down, view: "iso" as View };

const CAMS: Record<View, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0.24 },
  iso: { yaw: -0.5, pitch: 0.62 },
  top: { yaw: 0, pitch: 1.52 },
};

/** Tones by index: the three causes, then a quiet ink for cells near the median, then warn. */
const TONES: (keyof Theme)[] = [...CAUSE_TONE, "text", "warn"];
const QUIET = 3, WARN = 4;
/** The margin between the data and the walls, as a share of the floor across and back to front. */
const MX = 0.035, MY = 0.07;
const SCALE: Record<Height, number> = { slow: 0.15, data: 0.3, compute: 0.15, network: 0.25, blame: 1, ratio: 1 };
/**
 * A slowdown as a height. The slowest of many GPUs is a few percent above the median by chance alone, so heights
 * start at 3%, and a pooled row of healthy GPUs lies flat.
 */
const lift = (v: number, h: Height) => Math.max(0, Math.min(1, (v - 0.03) / (SCALE[h] - 0.03)));

interface Grid {
  R: number;
  C: number;
  /** Height from 0 to 1, the raw value, the tone index and the GPU or rank behind each cell, at [r * C + c]. */
  z: Float32Array;
  v: Float32Array;
  tone: Uint8Array;
  who: Int32Array;
  row: (r: number) => string;
  ticks: [number, string][];
  /** The hub id of a row, when the rest of the page knows the row by one. */
  id: (r: number) => string | null;
  fmt: (v: number) => string;
  /** Labels for the height axis at 0, half and full height. */
  zl: [string, string, string];
  /** For a slowdown, the height split between data, compute and network, each part from 0 to 1 and summing to z. */
  parts?: Float32Array[];
}

/** A second value for the same cells, hung below the floor. */
interface Under {
  z: Float32Array;
  v: Float32Array;
  name: string;
  fmt: (v: number) => string;
  zl: [string, string, string];
}

const pctf = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

/** Pools GPUs into rows for the step-across grids: 64 rows of 64 in hardware order, 32 stages or 16 replicas. */
function rowOf(rows: Rows): { R: number; of: (g: number) => number; first: (r: number) => number; row: (r: number) => string; ticks: [number, string][] } {
  if (rows === "stage") return { R: 32, of: pp, first: (r) => r * 8, row: (r) => `PP ${r}`, ticks: Array.from({ length: 8 }, (_, k) => [k * 4, `PP${k * 4}`]) };
  if (rows === "replica") return { R: 16, of: dp, first: (r) => r * 256, row: (r) => `DP ${r}`, ticks: Array.from({ length: 8 }, (_, k) => [k * 2, `DP${k * 2}`]) };
  return { R: 64, of: (g) => g >> 6, first: (r) => r * 64, row: (r) => `P${pod(r * 64)} · R${rack(r * 64)}–${rack(r * 64 + 63)}`, ticks: Array.from({ length: 8 }, (_, k) => [k * 8, `P${k}`]) };
}

/**
 * Averages each row's heights over the last `w` columns. A pooled row is jagged from one sample to the next, and the
 * average turns a fault that lasts into a hill and an intermittent one into a lower plateau.
 */
function smooth(z: Float32Array, R: number, C: number, w = 6) {
  for (let r = 0; r < R; r++) {
    let acc = 0;
    const row = z.slice(r * C, r * C + C);
    for (let c = 0; c < C; c++) {
      acc += row[c] - (c >= w ? row[c - w] : 0);
      z[r * C + c] = acc / Math.min(c + 1, w);
    }
  }
}

/**
 * Splits each cell's height between the causes in proportion to their share of its lateness, smooths each part when
 * asked, and sets the height to their sum and the tone to the largest part.
 */
function stack(raw: Float32Array[], v: Float32Array, z: Float32Array, tone: Uint8Array, R: number, C: number, smoothed: boolean) {
  for (let i = 0; i < R * C; i++) {
    const k = v[i] > 0 ? lift(v[i], "slow") / v[i] : 0;
    for (const p of raw) p[i] *= k;
  }
  if (smoothed) for (const p of raw) smooth(p, R, C);
  for (let i = 0; i < R * C; i++) {
    const a = raw[0][i], b = raw[1][i], c = raw[2][i];
    z[i] = Math.min(1, a + b + c);
    tone[i] = z[i] < 0.08 ? QUIET : a >= b && a >= c ? 0 : b >= c ? 1 : 2;
  }
  return raw;
}

/** Scales blame shares so the largest share in the grid stands at full height. */
function normalize(z: Float32Array, v: Float32Array) {
  let mx = 1e-6;
  for (const x of v) mx = Math.max(mx, x);
  for (let i = 0; i < v.length; i++) z[i] = v[i] / mx;
}

function fleetGrid(rows: Rows, height: Height): Grid {
  const f = getFleet(), { R, of, first, row, ticks } = rowOf(rows), C = S;
  const z = new Float32Array(R * C), v = new Float32Array(R * C), tone = new Uint8Array(R * C).fill(QUIET), who = new Int32Array(R * C);
  const comp = height === "data" ? 0 : height === "compute" ? 1 : height === "network" ? 2 : -1;
  let parts: Float32Array[] | undefined;
  if (height === "blame") {
    // each row's share of the samples so far in which one of its GPUs was the last to finish
    const count = new Float32Array(R), lastG = Int32Array.from({ length: R }, (_, r) => first(r)), lastT = new Uint8Array(R).fill(QUIET);
    for (let s = 0; s < C; s++) {
      const g = f.crit[s], r0 = of(g);
      count[r0]++;
      lastG[r0] = g;
      lastT[r0] = f.cause[s * N + g];
      for (let r = 0; r < R; r++) {
        const i = r * C + s;
        v[i] = count[r] / (s + 1);
        who[i] = lastG[r];
        tone[i] = v[i] > 0.02 ? lastT[r] : QUIET;
      }
    }
    normalize(z, v);
  } else if (height === "slow") {
    // each row's latest GPU by how much later than the median it finished, with that lateness split by cause
    const raw = [0, 1, 2].map(() => new Float32Array(R * C));
    for (let s = 0; s < C; s++)
      for (let g = 0; g < N; g++) {
        const o = (s * N + g) * 3, e0 = Math.max(0, f.exc[o]), e1 = Math.max(0, f.exc[o + 1]), e2 = Math.max(0, f.exc[o + 2]), i = of(g) * C + s;
        if (e0 + e1 + e2 > v[i]) (v[i] = e0 + e1 + e2), (who[i] = g), (raw[0][i] = e0), (raw[1][i] = e1), (raw[2][i] = e2);
      }
    parts = stack(raw, v, z, tone, R, C, true);
  } else {
    v.fill(-Infinity);
    for (let s = 0; s < C; s++)
      for (let g = 0; g < N; g++) {
        const e = comp < 0 ? f.ex[s * N + g] : f.exc[(s * N + g) * 3 + comp];
        const i = of(g) * C + s;
        if (e > v[i]) (v[i] = e), (who[i] = g);
      }
    for (let i = 0; i < R * C; i++) {
      z[i] = lift(v[i], height);
      const s = i % C;
      if (z[i] > 0.08) tone[i] = comp < 0 ? f.cause[s * N + who[i]] : comp;
    }
    smooth(z, R, C);
  }
  const sc = SCALE[height];
  return {
    R, C, z, v, tone, who, row, ticks, id: () => null, parts,
    fmt: height === "blame" ? (x) => `${(x * 100).toFixed(1)}% of steps` : pctf,
    zl: height === "blame" ? ["0", "", "MAX"] : ["0", pctf(sc / 2), pctf(sc)],
  };
}

/** The run's own ranks, with the 3000 steps pooled ten to a column by their largest value. */
function rankGrid(d: TrainData, height: Height): Grid {
  const R = d.ranks.length, C = S;
  const z = new Float32Array(R * C), v = new Float32Array(R * C), tone = new Uint8Array(R * C).fill(QUIET), who = new Int32Array(R * C);
  const n = d.ranks[0].t0.length, count = new Float32Array(R), raw = [0, 1, 2].map(() => new Float32Array(R * C));
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
  };
  for (let s = 0; s < n; s++) {
    const col = Math.min(C - 1, Math.floor(s / EVERY));
    const comp = d.ranks.map((rk) => rk.fwd[s] + rk.bwd[s]), data = d.ranks.map((rk) => rk.data[s]), ar = run.arSum.map((a) => a[s]);
    const mc = Math.max(1e-6, med(comp)), md = med(data), ma = med(ar);
    let last = 0;
    for (let r = 0; r < R; r++) if (comp[r] + data[r] > comp[last] + data[last]) last = r;
    count[last]++;
    for (let r = 0; r < R; r++) {
      const e = [(data[r] - md) / mc, (comp[r] - mc) / mc, (ar[r] - ma) / mc];
      const k = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2;
      const val = height === "blame" ? count[r] / (s + 1) : height === "slow" ? e[k] : e[height === "data" ? 0 : height === "compute" ? 1 : 2];
      const i = r * C + col;
      if (height === "slow") {
        const p = e.map((x) => Math.max(0, x)), tot = p[0] + p[1] + p[2];
        if (tot > v[i] || s % EVERY === 0) (v[i] = tot), p.forEach((x, j) => (raw[j][i] = x));
      } else if (height === "blame" || val > v[i] || s % EVERY === 0) {
        v[i] = val;
        tone[i] = height === "blame" ? 1 : height === "data" ? 0 : height === "compute" ? 1 : 2;
      }
      who[i] = r;
    }
  }
  let parts: Float32Array[] | undefined;
  if (height === "slow") parts = stack(raw, v, z, tone, R, C, true);
  else {
    if (height === "blame") normalize(z, v);
    for (let i = 0; i < R * C; i++) {
      if (height !== "blame") z[i] = lift(v[i], height);
      if (z[i] < 0.08) tone[i] = QUIET;
    }
    if (height !== "blame") smooth(z, R, C);
  }
  const sc = SCALE[height];
  return {
    R, C, z, v, tone, who, parts, row: (r) => `Rank ${r}`, ticks: Array.from({ length: R }, (_, r) => [r, `R${r}`]), id: (r) => `rank:${r}`,
    fmt: height === "blame" ? (x) => `${(x * 100).toFixed(1)}% of steps` : pctf,
    zl: height === "blame" ? ["0", "", "MAX"] : ["0", pctf(sc / 2), pctf(sc)],
  };
}

function layerGrid(d: TrainData): Grid {
  const m = d.model, R = m.groups.length, C = Math.min(S, m.steps.length);
  const z = new Float32Array(R * C), v = new Float32Array(R * C), tone = new Uint8Array(R * C), who = new Int32Array(R * C);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const ratio = m.u[c][r] / (m.w[c][r] + 1e-9), i = r * C + c;
      v[i] = ratio;
      z[i] = Math.max(0, Math.min(1, (Math.log10(ratio + 1e-12) + 4.5) / 3));
      tone[i] = ratio > 1e-2 ? WARN : 1;
      who[i] = r;
    }
  return {
    R, C, z, v, tone, who, row: (r) => m.groups[r].toUpperCase(), ticks: m.groups.map((g, r) => [r, g.toUpperCase()]), id: (r) => `layer:${m.groups[r]}`,
    fmt: (x) => x.toExponential(1), zl: ["3e-5", "1e-3", "3e-2"],
  };
}

/** Pipeline stages across and replicas back to front, each cell the worst of the last eight samples over its 8 TP GPUs. */
function stageGrid(height: Height, c: number): Grid {
  const f = getFleet(), R = 16, C = 32;
  const z = new Float32Array(R * C), v = new Float32Array(R * C), tone = new Uint8Array(R * C).fill(QUIET), who = new Int32Array(R * C);
  const comp = height === "data" ? 0 : height === "compute" ? 1 : height === "network" ? 2 : -1;
  let parts: Float32Array[] | undefined;
  if (height === "blame") {
    for (let s = 0; s <= c; s++) {
      const g = f.crit[s], i = dp(g) * C + pp(g);
      v[i] += 1 / (c + 1);
      who[i] = g;
      tone[i] = f.cause[s * N + g];
    }
    normalize(z, v);
  } else if (height === "slow") {
    const raw = [0, 1, 2].map(() => new Float32Array(R * C));
    for (let s = Math.max(0, c - 7); s <= c; s++)
      for (let g = 0; g < N; g++) {
        const o = (s * N + g) * 3, e0 = Math.max(0, f.exc[o]), e1 = Math.max(0, f.exc[o + 1]), e2 = Math.max(0, f.exc[o + 2]), i = dp(g) * C + pp(g);
        if (e0 + e1 + e2 > v[i]) (v[i] = e0 + e1 + e2), (who[i] = g), (raw[0][i] = e0), (raw[1][i] = e1), (raw[2][i] = e2);
      }
    parts = stack(raw, v, z, tone, R, C, false);
  } else {
    v.fill(-Infinity);
    for (let s = Math.max(0, c - 7); s <= c; s++)
      for (let g = 0; g < N; g++) {
        const e = comp < 0 ? f.ex[s * N + g] : f.exc[(s * N + g) * 3 + comp], i = dp(g) * C + pp(g);
        if (e > v[i]) (v[i] = e), (who[i] = g), (tone[i] = comp < 0 ? f.cause[s * N + g] : comp);
      }
    for (let i = 0; i < R * C; i++) {
      z[i] = lift(v[i], height);
      if (z[i] < 0.08) tone[i] = QUIET;
    }
  }
  const sc = SCALE[height];
  return {
    R, C, z, v, tone, who, parts, row: (r) => `DP ${r}`, ticks: Array.from({ length: 8 }, (_, k) => [k * 2, `DP${k * 2}`]), id: () => null,
    fmt: height === "blame" ? (x) => `${(x * 100).toFixed(1)}% of steps` : pctf,
    zl: height === "blame" ? ["0", "", "MAX"] : ["0", pctf(sc / 2), pctf(sc)],
  };
}

/**
 * The value hung below the floor, on the same rows and columns as the terrain above:
 *   - blame: each row's share of the steps so far in which it held the critical path, scaled to the largest share
 *   - spread: the share of a row's GPUs more than 3% slower than the median, so a single bad GPU and a whole slow rack
 *     at the same height above the floor differ below it
 *   - grad: each layer group's gradient norm, scaled to the largest
 */
function underGrid(d: TrainData, c: number): Under | null {
  const t = terrain, f = getFleet();
  const share = (x: number) => `${(x * 100).toFixed(1)}%`;
  if (t.down === "grad" && t.rows === "layer" && t.across === "step") {
    const m = d.model, R = m.groups.length, C = Math.min(S, m.steps.length), v = new Float32Array(R * C), z = new Float32Array(R * C);
    for (let r = 0; r < R; r++) for (let k = 0; k < C; k++) v[r * C + k] = m.g[k][r];
    normalize(z, v);
    return { z, v, name: "GRAD", fmt: (x) => x.toFixed(3), zl: ["0", "", "MAX"] };
  }
  if (t.down === "blame" && t.rows === "rank" && t.across === "step") {
    const g = rankGrid(d, "blame");
    return { z: g.z, v: g.v, name: "BLAME", fmt: share, zl: ["0", "", "MAX"] };
  }
  if (t.across === "stage") {
    if (t.down === "blame") {
      const g = stageGrid("blame", c);
      return { z: g.z, v: g.v, name: "BLAME", fmt: share, zl: ["0", "", "MAX"] };
    }
    if (t.down !== "spread") return null;
    const R = 16, C = 32, v = new Float32Array(R * C), z = new Float32Array(R * C), w = Math.min(8, c + 1);
    for (let s = c - w + 1; s <= c; s++) for (let g = 0; g < N; g++) if (f.ex[s * N + g] > 0.03) v[dp(g) * C + pp(g)] += 1 / (8 * w);
    for (let i = 0; i < R * C; i++) z[i] = Math.min(1, v[i] / 0.5);
    return { z, v, name: "SPREAD", fmt: share, zl: ["0", "25%", "50%"] };
  }
  if (t.rows === "rank" || t.rows === "layer") return null;
  if (t.down === "blame") {
    const g = fleetGrid(t.rows, "blame");
    return { z: g.z, v: g.v, name: "BLAME", fmt: share, zl: ["0", "", "MAX"] };
  }
  if (t.down !== "spread") return null;
  const { R, of } = rowOf(t.rows), C = S, v = new Float32Array(R * C), z = new Float32Array(R * C), per = N / R;
  for (let s = 0; s < C; s++) for (let g = 0; g < N; g++) if (f.ex[s * N + g] > 0.03) v[of(g) * C + s] += 1 / per;
  for (let i = 0; i < R * C; i++) z[i] = Math.min(1, v[i] / 0.5);
  smooth(z, R, C);
  return { z, v, name: "SPREAD", fmt: share, zl: ["0", "25%", "50%"] };
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Marching squares over `z` (R x C, columns up to `upto`) at `lev`; segments come back in grid coordinates. */
function contours(z: Float32Array, R: number, C: number, upto: number, lev: number) {
  const out: [number, number, number, number][] = [];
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

export class TrainTerrain extends AxCanvas {
  private yaw = CAMS.iso.yaw;
  private pitch = CAMS.iso.pitch;
  private from = { ...CAMS.iso };
  private shown: View = "iso";
  private dragged = false;
  private cache: { key: string; grid: Grid } | null = null;
  private below: { key: string; u: Under | null } | null = null;
  private floor = { cv: document.createElement("canvas"), key: "" };
  private pts: Float32Array = new Float32Array(0);
  private ledger: { x0: number; y0: number; x1: number; y1: number; r: number }[] = [];
  /** The pinned row, drawn in the accent across the terrain. */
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
        this.dragged = true;
        this.yaw = Math.max(-1.2, Math.min(1.2, d.yaw + (e.clientX - d.x) * 0.006));
        this.pitch = Math.max(0.06, Math.min(1.55, d.pitch + (e.clientY - d.y) * 0.005));
        this.invalidate();
        return;
      }
      this.hoverHub();
    });
    this.cv.addEventListener("pointerup", (e) => {
      const moved = d?.moved;
      d = null;
      if (moved) return;
      const r = this.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const hit = this.ledger.find((l) => x >= l.x0 && x <= l.x1 && y >= l.y0 && y <= l.y1);
      const cell = hit ? null : this.pick(x, y);
      const row = hit ? hit.r : cell ? cell.r : null;
      this.sel = row === this.sel ? null : row;
      this.invalidate();
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.style.cursor = "grab";
  }

  /** Moves the camera to a preset over 500 ms, from wherever a drag left it. */
  setView(v: View) {
    terrain.view = v;
    this.from = { yaw: this.yaw, pitch: this.pitch };
    this.shown = v;
    this.dragged = false;
    this.tween("cam", 500);
  }

  refresh() {
    this.cache = null;
    this.below = null;
    this.sel = null;
    this.invalidate();
  }

  private col() {
    return Math.max(0, Math.min(S - 1, Math.floor(run.cursor / EVERY)));
  }

  private grid(): Grid {
    const t = terrain, c = this.col(), d = run.d!;
    const key = t.across === "stage" ? `stage|${t.height}|${c}` : `${t.rows}|${t.height}`;
    if (this.cache?.key === key) return this.cache.grid;
    const grid = t.across === "stage" ? stageGrid(t.height, c) : t.rows === "layer" ? layerGrid(d) : t.rows === "rank" ? rankGrid(d, t.height) : fleetGrid(t.rows, t.height);
    this.cache = { key, grid };
    return grid;
  }

  private under(): Under | null {
    const t = terrain, c = this.col();
    const key = `${t.across}|${t.rows}|${t.down}|${t.across === "stage" ? c : ""}`;
    if (this.below?.key !== key) this.below = { key, u: t.down === "off" ? null : underGrid(run.d!, c) };
    return this.below.u;
  }

  private upto(G: Grid) {
    return terrain.across === "stage" ? G.C - 1 : Math.min(G.C - 1, this.col());
  }

  private pick(x: number, y: number) {
    const G = this.cache?.grid;
    if (!G) return null;
    const u = this.upto(G);
    let best = -1, bd = 9;
    for (let r = 0; r < G.R; r++)
      for (let c = 0; c <= u; c++) {
        const i = r * G.C + c, dd = Math.hypot(this.pts[i * 2] - x, this.pts[i * 2 + 1] - y);
        if (dd < bd) (bd = dd), (best = i);
      }
    return best < 0 ? null : { r: Math.floor(best / G.C), c: best % G.C };
  }

  private hoverHub() {
    const G = this.cache?.grid, h = this.hover;
    const cell = G && h ? this.pick(h.x, h.y) : null;
    if (!G || !cell) return hub.setHover(null);
    hub.setHover(G.id(cell.r) ?? (terrain.across === "step" ? `step:${cell.c * EVERY}` : null));
  }

  private anchorOf(id: string): Spot | null {
    const G = this.cache?.grid;
    if (!G || !this.isConnected || !this.P || !run.d) return null;
    const rc = this.cv.getBoundingClientRect();
    const at = (x: number, y: number, z: number, kind: Spot["kind"]): Spot | null => {
      const [sx, sy] = this.P(x, y, z);
      const p: Spot = { x: rc.left + sx, y: rc.top + sy, kind };
      return within(this, p) ? p : null;
    };
    const steps = run.d.meta.steps;
    if (terrain.across === "step") {
      if (id.startsWith("step:")) return at(this.colX(Math.min(1, Number(id.slice(5)) / (steps - 1))), 0, 0, "point");
      if (id.startsWith("eval:")) {
        const s = Number(id.slice(5)), e = run.d.events.find((x) => x.kind === "eval" && x.step === s);
        return e ? at(this.colX(s / (steps - 1)), 1, this.lossZ(e.val!) * 2, "point") : null;
      }
      if (id.startsWith("gnorm:")) return at(this.colX(Number(id.slice(6)) / (steps - 1)), 1, 0.05, "point");
      if (id === "forecast") return at(this.colX(1), 1, this.lossZ(run.fit ? run.fit.a + run.fit.b * Math.pow(steps - 1, -run.fit.c) : run.ewma[steps - 1]) * 2, "point");
    }
    for (let r = 0; r < G.R; r++) {
      const rid = G.id(r);
      if (rid && (id === rid || (id.startsWith("rs:") && id.startsWith(`rs:${rid.slice(5)}:`)))) {
        if (id.startsWith("rs:")) {
          const c = Math.min(G.C - 1, Math.floor(Number(id.split(":")[2]) / EVERY));
          return at(this.colX((c + 0.5) / G.C), this.rowY(r, G.R), G.z[r * G.C + c], "point");
        }
        const [sx, sy] = this.P(0, this.rowY(r, G.R), 0);
        const p: Spot = { x: rc.left + sx - 30, y: rc.top + sy, w: 52, h: 12, kind: "text" };
        return within(this, p) ? p : null;
      }
    }
    return null;
  }

  /**
   * The floor spans 0 to 1 on both axes, and the data keeps a margin inside it, so the terrain stands clear of the
   * walls. `colX` places a fraction of the columns across, and `rowY` places row `r` with the first row at the back.
   */
  private colX(f: number) {
    return MX + f * (1 - 2 * MX);
  }

  private rowY(r: number, R: number) {
    return MY + (1 - (r + 0.5) / R) * (1 - 2 * MY);
  }

  private lossRange() {
    let lo = Infinity, hi = -Infinity;
    for (let i = 20; i < run.ewma.length; i++) (lo = Math.min(lo, run.ewma[i])), (hi = Math.max(hi, run.ewma[i]));
    return [lo, hi];
  }

  /** Loss on the back wall, from the lowest EWMA loss at a third of the wall to the highest at the top. */
  private lossZ(v: number) {
    const [lo, hi] = this.lossRange();
    return 0.35 + 0.6 * ((v - lo) / Math.max(1e-6, hi - lo));
  }

  protected describe() {
    const t = terrain;
    return `Run terrain: ${t.rows} by ${t.across}, height ${t.height}`;
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g, G = this.grid(), U = this.under(), up = this.upto(G), stepX = terrain.across === "step";
    // camera: a preset tween, or wherever a drag left it
    if (!this.dragged) {
      const k = this.eased("cam"), to = CAMS[this.shown];
      this.yaw = this.from.yaw + (to.yaw - this.from.yaw) * k;
      this.pitch = this.from.pitch + (to.pitch - this.from.pitch) * k;
    }
    // the box is 1.8 across and 0.5 high per unit of height; the back wall rises to twice the terrain's height, and
    // a value below the floor hangs to 0.8 of it
    const BX = 1.8, BY = !stepX ? 0.9 : terrain.rows === "rank" ? 0.55 : 1, BZ = 0.5, zTop = stepX ? 2 : 1, DZ = 0.8;
    const cy0 = Math.cos(this.yaw), sy0 = Math.sin(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const raw = (x: number, y: number, z: number): [number, number] => {
      const X = (x - 0.5) * BX, Y = (y - 0.5) * BY, Z = z * BZ;
      return [X * cy0 - Y * sy0, -((X * sy0 + Y * cy0) * sp + Z * cp)];
    };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [U ? -DZ : 0, zTop]) {
      const [a, b] = raw(x, y, z);
      (x0 = Math.min(x0, a)), (x1 = Math.max(x1, a)), (y0 = Math.min(y0, b)), (y1 = Math.max(y1, b));
    }
    const ml = 78, mr = 150, mt = 16, mb = 22;
    const k = Math.min((this.w - ml - mr) / (x1 - x0), (this.h - mt - mb) / (y1 - y0));
    const ox = ml + (this.w - ml - mr - (x1 - x0) * k) / 2 - x0 * k, oy = mt + (this.h - mt - mb - (y1 - y0) * k) / 2 - y0 * k;
    const P = (this.P = (x: number, y: number, z: number): [number, number] => {
      const [a, b] = raw(x, y, z);
      return [ox + a * k, oy + b * k];
    });
    const R = G.R, C = G.C, xs = (c: number) => this.colX((c + 0.5) / C);
    const tones = TONES.map((t) => th[t] as string);

    // the value below the floor, as curtains hanging from each row, drawn first so the floor and terrain cover them
    if (U) {
      const ink = th.s2;
      for (let r = 0; r < R; r++) {
        const y = this.rowY(r, R), cur = new Path2D(), line = new Path2D();
        cur.moveTo(...P(xs(0), y, 0));
        for (let c = 0; c <= up; c++) {
          const [sx, sy] = P(xs(c), y, -U.z[r * C + c] * DZ);
          cur.lineTo(sx, sy);
          c ? line.lineTo(sx, sy) : line.moveTo(sx, sy);
        }
        cur.lineTo(...P(xs(up), y, 0));
        cur.closePath();
        g.fillStyle = alpha(th.panel, 0.9);
        g.fill(cur);
        g.fillStyle = alpha(ink, 0.12);
        g.fill(cur);
        g.strokeStyle = alpha(ink, 0.9);
        g.lineWidth = 1;
        g.stroke(line);
      }
      U.zl.forEach((s, i) => {
        if (!s || !i || this.pitch > 1.2) return;
        const [lx, ly] = P(0, 1, (-i / 2) * DZ);
        this.hair(lx - 3, ly, lx, ly, alpha(ink, 0.6), 1);
        this.label(s, lx - 5, ly, alpha(ink, 0.8), 6.5, "right");
      });
      const [nx, ny] = P(0, 1, -DZ);
      this.label(U.name, nx - 5, ny + 10, ink, 7, "right");
      g.strokeStyle = alpha(ink, 0.4);
      g.beginPath();
      g.moveTo(...P(0, 1, 0));
      g.lineTo(...P(0, 1, -DZ));
      g.stroke();
    }

    // floor: the grid as a raster, its outline and the contours at ground level
    const fk = `${terrain.across}|${terrain.rows}|${terrain.height}|${up}|${th.void}|${th.text}`;
    if (this.floor.key !== fk) {
      const cv = this.floor.cv;
      cv.width = C;
      cv.height = R;
      const ig = cv.getContext("2d")!, im = ig.createImageData(C, R), px = im.data, bg = rgb(th.void), tc = tones.map(rgb);
      for (let r = 0; r < R; r++)
        for (let c = 0; c <= up; c++) {
          const i = r * C + c, q = i * 4, t = tc[G.tone[i]], a = G.tone[i] === QUIET ? 0.12 + G.z[i] * 0.3 : 0.35 + 0.65 * G.z[i];
          for (let j = 0; j < 3; j++) px[q + j] = bg[j] + (t[j] - bg[j]) * a;
          px[q + 3] = 255;
        }
      ig.putImageData(im, 0, 0);
      this.floor.key = fk;
    }
    const o = P(MX, 1 - MY, 0), ax = P(1 - MX, 1 - MY, 0), by = P(MX, MY, 0);
    g.save();
    g.globalAlpha = 0.25 + 0.6 * Math.max(0, (this.pitch - 0.3) / 1.2);
    g.transform((ax[0] - o[0]) / C, (ax[1] - o[1]) / C, (by[0] - o[0]) / R, (by[1] - o[1]) / R, o[0], o[1]);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.floor.cv, 0, 0);
    g.restore();
    const rect = (x0: number, y0: number, x1: number, y1: number) => {
      g.beginPath();
      g.moveTo(...P(x0, y0, 0));
      g.lineTo(...P(x1, y0, 0));
      g.lineTo(...P(x1, y1, 0));
      g.lineTo(...P(x0, y1, 0));
      g.closePath();
    };
    g.lineWidth = 1;
    rect(0, 0, 1, 1);
    g.strokeStyle = alpha(th.text, 0.28);
    g.stroke();
    rect(MX, MY, 1 - MX, 1 - MY);
    g.strokeStyle = alpha(th.text, 0.1);
    g.stroke();

    // the far walls: the back wall and a low rim on the left, drawn before the terrain so it stands in front of them
    const wall = (pts: [number, number, number][], a: number) => {
      g.beginPath();
      pts.forEach((q, i) => (i ? g.lineTo(...P(...q)) : g.moveTo(...P(...q))));
      g.closePath();
      g.fillStyle = alpha(th.text, a);
      g.fill();
      g.strokeStyle = alpha(th.text, 0.22);
      g.stroke();
    };
    const RIM = 0.12, BACK = stepX ? 2 : 1;
    wall([[0, 1, 0], [1, 1, 0], [1, 1, BACK], [0, 1, BACK]], 0.018);
    wall([[0, 0, 0], [0, 1, 0], [0, 1, RIM], [0, 0, RIM]], 0.04);
    // a lightly smoothed copy of the heights for the contours, so single cells do not draw rings
    const zs = new Float32Array(R * C);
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
    const levels = [0.22, 0.45, 0.7];
    const segs = levels.map((l) => contours(zs, R, C, up, l));
    g.beginPath();
    for (const ss of segs) for (const [r0, c0, r1, c1] of ss) {
      g.moveTo(...P(xs(c0), this.rowY(r0, R), 0));
      g.lineTo(...P(xs(c1), this.rowY(r1, R), 0));
    }
    g.strokeStyle = alpha(th.text, 0.22);
    g.stroke();

    // across stages, the back wall holds the terrain seen from the front: the highest cell of each column
    if (!stepX) {
      const prof = new Path2D();
      prof.moveTo(...P(xs(0), 1, 0));
      for (let c = 0; c < C; c++) {
        let m = 0;
        for (let r = 0; r < R; r++) m = Math.max(m, G.z[r * C + c]);
        prof.lineTo(...P(xs(c), 1, m));
      }
      prof.lineTo(...P(xs(C - 1), 1, 0));
      g.fillStyle = alpha(th.text, 0.06);
      g.fill(prof);
      g.strokeStyle = alpha(th.text, 0.55);
      g.stroke(prof);
    }

    // the back wall: loss, its forecast and validation points, and grad norm low on the wall
    if (stepX) {
      const steps = d.meta.steps, X = (s: number) => this.colX(s / (steps - 1));
      const lz = (v: number) => this.lossZ(v) * 2;
      const gp = new Path2D(), lp = new Path2D();
      for (let s = 0; s <= run.cursor; s += 4) {
        const [lx, ly] = P(X(s), 1, lz(run.ewma[s]));
        s ? lp.lineTo(lx, ly) : lp.moveTo(lx, ly);
        const [gx, gy] = P(X(s), 1, 0.1 * Math.min(2, d.ranks[0].gnorm[s]));
        s ? gp.lineTo(gx, gy) : gp.moveTo(gx, gy);
      }
      g.strokeStyle = alpha(th.s4, 0.5);
      g.stroke(gp);
      this.line(lp, th.s1, 1.4);
      if (run.fit && run.cursor > 600) {
        const f = run.fit, fp = new Path2D();
        for (let s = run.cursor; s < steps; s += 20) {
          const [fx, fy] = P(X(s), 1, lz(f.a + f.b * Math.pow(s, -f.c)));
          s === run.cursor ? fp.moveTo(fx, fy) : fp.lineTo(fx, fy);
        }
        g.setLineDash([3, 3]);
        g.strokeStyle = alpha(th.s1, 0.5);
        g.stroke(fp);
        g.setLineDash([]);
      }
      for (const e of d.events) {
        if (e.kind !== "eval" || e.step > run.cursor) continue;
        const [vx, vy] = P(X(e.step), 1, lz(e.val!));
        g.fillStyle = hub.isLit(`eval:${e.step}`) ? th.accent : th.s3;
        g.fillRect(vx - 2, vy - 2, 4, 4);
      }
      const [tx, ty] = P(MX, 1, 2);
      this.label("LOSS", tx, ty + 8, alpha(th.text, 0.55), 7);
      const [cx, cy] = P(X(run.cursor), 1, lz(run.ewma[run.cursor]));
      this.label(run.ewma[run.cursor].toFixed(3), cx + 5, cy - 6, th.s1, 8);
    }

    // ridges from the back row to the front, each filled down to the floor so it hides what stands behind it
    if (this.pts.length !== R * C * 2) this.pts = new Float32Array(R * C * 2);
    const fill = th.panel;
    const hov = this.hover ? this.pick(this.hover.x, this.hover.y) : null;
    const lit = (r: number) => r === this.sel || r === hov?.r || (G.id(r) != null && hub.isLit(G.id(r)!));
    for (let r = 0; r < R; r++) {
      const y = this.rowY(r, R), base = new Path2D(), lines = new Map<number, Path2D>();
      const first = P(xs(0), y, 0);
      base.moveTo(first[0], first[1]);
      let px = 0, py = 0;
      for (let c = 0; c < C; c++) {
        const i = r * C + c, zz = c <= up ? G.z[i] : 0;
        const [sx, sy] = P(xs(c), y, zz);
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
        }
        (px = sx), (py = sy);
      }
      const last = P(xs(C - 1), y, 0);
      base.lineTo(last[0], last[1]);
      base.closePath();
      // with a value below the floor, the terrain lets some of it show through
      g.fillStyle = alpha(fill, U ? 0.62 : 0.94);
      g.fill(base);
      // a slowdown stands as bands, data at the bottom, then compute, then network
      if (G.parts) {
        const acc = new Float32Array(up + 1);
        G.parts.forEach((part, j) => {
          const band = new Path2D();
          for (let c = 0; c <= up; c++) {
            const [sx, sy] = P(xs(c), y, Math.min(1, acc[c] + part[r * C + c]));
            c ? band.lineTo(sx, sy) : band.moveTo(sx, sy);
          }
          for (let c = up; c >= 0; c--) {
            band.lineTo(...P(xs(c), y, Math.min(1, acc[c])));
            acc[c] += part[r * C + c];
          }
          band.closePath();
          // compute is the near-white ink, and it would grey over every ridge at the strength of the others
          g.fillStyle = alpha(tones[j], j === 1 ? 0.12 : 0.35);
          g.fill(band);
        });
      }
      g.lineWidth = 1;
      for (const [key, p] of lines) {
        const t = Math.floor(key / 8) - 1, lv = key % 8;
        g.strokeStyle = t < 0 ? alpha(th.text, 0.1) : alpha(tones[t], lv === 1 ? 0.2 : [0, 0, 0.55, 0.8, 1][lv]);
        g.stroke(p);
      }
      if (lit(r)) {
        const p = new Path2D();
        for (let c = 0; c <= up; c++) c ? p.lineTo(this.pts[(r * C + c) * 2], this.pts[(r * C + c) * 2 + 1]) : p.moveTo(this.pts[r * C * 2], this.pts[r * C * 2 + 1]);
        g.lineWidth = 1.6;
        g.strokeStyle = th.accent;
        g.stroke(p);
      }
      // the contours on the strip between this row and the next one forward, lifted to their height
      if (r < R - 1) {
        g.lineWidth = 1;
        segs.forEach((ss, li) => {
          g.strokeStyle = alpha(th.text, 0.3 + li * 0.25);
          g.beginPath();
          for (const [r0, c0, r1, c1] of ss) {
            if (Math.floor(Math.min(r0, r1)) !== r) continue;
            g.moveTo(...P(xs(c0), this.rowY(r0, R), levels[li]));
            g.lineTo(...P(xs(c1), this.rowY(r1, R), levels[li]));
          }
          g.stroke();
        });
      }
    }

    // the hanging profiles again over everything, faint, since the terrain hides most of what lies below the floor
    // from any camera above it
    if (U && this.pitch > 0.35) {
      g.strokeStyle = alpha(th.s2, 0.45);
      g.lineWidth = 1;
      for (let r = 0; r < R; r++) {
        let any = false;
        for (let c = 0; c <= up; c++) if (U.z[r * C + c] > 0.1) any = true;
        if (!any) continue;
        const y = this.rowY(r, R);
        g.beginPath();
        for (let c = 0; c <= up; c++) {
          const [sx, sy] = P(xs(c), y, -U.z[r * C + c] * DZ);
          c ? g.lineTo(sx, sy) : g.moveTo(sx, sy);
        }
        g.stroke();
      }
    }

    // the replay position on the terrain, as a thin profile over the column and a dashed line across the floor
    if (stepX) {
      const xc = xs(up), prof = new Path2D();
      for (let r = 0; r < R; r++) {
        const [sx, sy] = P(xc, this.rowY(r, R), G.z[r * C + up]);
        r ? prof.lineTo(sx, sy) : prof.moveTo(sx, sy);
      }
      g.strokeStyle = alpha(th.accent, 0.6);
      g.lineWidth = 1;
      g.stroke(prof);
      this.hair(...P(xc, 0, 0), ...P(xc, 1, 0), alpha(th.accent, 0.5), 1, [2, 3]);
    }

    // the right wall holds the terrain seen from the side: the current step across every row, or across stages the
    // highest cell of each row. Dotted rays carry the rows on the ledger from the terrain to the wall.
    const side = Array.from({ length: R }, (_, r) => {
      if (stepX) return { z: G.z[r * C + up], c: up };
      let m = 0, mc = 0;
      for (let c = 0; c < C; c++) if (G.z[r * C + c] > m) (m = G.z[r * C + c]), (mc = c);
      return { z: m, c: mc };
    });
    const ink = stepX ? th.accent : th.text;
    wall([[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], 0.035);
    const sp2 = new Path2D();
    sp2.moveTo(...P(1, this.rowY(0, R), 0));
    side.forEach((q, r) => sp2.lineTo(...P(1, this.rowY(r, R), q.z)));
    sp2.lineTo(...P(1, this.rowY(R - 1, R), 0));
    g.fillStyle = alpha(ink, 0.12);
    g.fill(sp2);
    const sl = new Path2D();
    side.forEach((q, r) => (r ? sl.lineTo(...P(1, this.rowY(r, R), q.z)) : sl.moveTo(...P(1, this.rowY(r, R), q.z))));
    g.strokeStyle = ink;
    g.lineWidth = 1.2;
    g.stroke(sl);
    const top = Array.from({ length: R }, (_, r) => r).sort((a, b) => side[b].z - side[a].z).slice(0, 3);
    for (const r of top) {
      if (side[r].z < 0.1) continue;
      const y = this.rowY(r, R);
      this.hair(...P(xs(side[r].c), y, side[r].z), ...P(1, y, side[r].z), alpha(ink, 0.6), 1, [1, 3]);
    }
    const [wx, wy] = P(1, 1, 1);
    this.label(stepX ? `S${run.cursor}` : "MAX OVER STAGES", wx + 6, wy, alpha(ink, 0.8), 7);
    G.zl.forEach((s, i) => {
      if (!s || this.pitch > 1.2) return;
      const [lx, ly] = P(1, 0, i / 2);
      this.hair(lx, ly, lx + 3, ly, alpha(th.text, 0.4), 1);
      this.label(s, lx + 6, ly, alpha(th.text, 0.45), 6.5, "left");
    });
    // the front rim, low enough that the terrain shows over it
    wall([[0, 0, 0], [1, 0, 0], [1, 0, RIM], [0, 0, RIM]], 0.05);

    // axes: steps or stages along the front, rows down the left
    if (stepX) {
      for (let s = 0; s < d.meta.steps; s += 500) {
        const [lx, ly] = P(this.colX(s / (d.meta.steps - 1)), 0, 0);
        if (Math.abs(s - run.cursor) > 150) this.label(String(s), lx, ly + 10, alpha(th.text, 0.45), 7, "center");
      }
      const [cx, cy] = P(xs(up), 0, 0);
      this.label(`S${run.cursor}`, cx, cy + 10, th.accent, 7.5, "center");
    } else {
      for (let c = 0; c < C; c += 4) {
        const [lx, ly] = P(xs(c), 0, 0);
        this.label(`PP${c}`, lx, ly + 10, alpha(th.text, 0.45), 7, "center");
      }
      const [ex, ey] = P(1, 0, 0);
      this.label(`S${run.cursor}`, ex + 8, ey + 10, th.accent, 7.5, "left");
    }
    for (const [r, s] of G.ticks) {
      const [lx, ly] = P(0, this.rowY(r, R), 0);
      this.label(s, lx - 8, ly, lit(r) ? th.accent : alpha(th.text, 0.55), 7, "right");
      const mk = G.id(r) ? hub.mark(G.id(r)!) : null;
      if (mk?.notes.length) {
        const [nx, ny] = P(0, this.rowY(r, R), 0);
        noteTag(g, th, mk.notes.join(" "), nx - 50, ny, mk.sev, "right", lit(r));
      }
    }

    // the ledger: the rows standing highest at the replay position, or across stages the highest cells
    const cells = stepX ? Array.from({ length: R }, (_, r) => r * C + up) : Array.from({ length: R * C }, (_, i) => i);
    const order = cells.sort((a, b) => G.v[b] - G.v[a]).slice(0, 6);
    this.ledger = [];
    const lx0 = this.w - mr + 14;
    this.label(terrain.height === "blame" ? "CRITICAL PATH" : terrain.height === "ratio" ? "FASTEST" : "SLOWEST", lx0, 14, alpha(th.text, 0.5), 7);
    order.forEach((cell, i) => {
      const y = 30 + i * 14, r = Math.floor(cell / C), t = G.tone[cell];
      g.fillStyle = t === QUIET ? alpha(th.text, 0.4) : tones[t];
      g.fillRect(lx0, y - 3, 5, 5);
      const name = stepX ? G.row(r) : `${G.row(r)} · PP ${cell % C}`;
      this.label(name.length > 14 ? name.slice(0, 13) + "…" : name, lx0 + 10, y, lit(r) ? th.accent : alpha(th.text, 0.8), 7);
      this.label(G.fmt(G.v[cell]).replace(" of steps", ""), this.w - 6, y, alpha(th.text, 0.5), 7, "right");
      this.ledger.push({ x0: lx0, y0: y - 7, x1: this.w, y1: y + 7, r });
    });
    const tones3 = terrain.rows === "layer" && stepX ? [] : CAUSE;
    tones3.forEach((s, i) => {
      const y = this.h - 12 - (tones3.length - 1 - i) * 11;
      g.fillStyle = tones[i];
      g.fillRect(lx0, y - 3, 5, 5);
      this.label(s, lx0 + 10, y, alpha(th.text, 0.5), 6.5);
    });
    if (terrain.rows !== "rank" && terrain.rows !== "layer") this.label("4,096 GPU · SYNTHETIC", this.w - 6, this.h - 4 - tones3.length * 11 - 4, alpha(th.text, 0.35), 6.5, "right");

    // hover card
    const h = this.hover, cell = h ? this.pick(h.x, h.y) : null;
    if (!cell) return hideCard(this);
    const i = cell.r * C + cell.c, rc = this.cv.getBoundingClientRect();
    let card: Card;
    const fleetRows = terrain.across === "stage" || (terrain.rows !== "rank" && terrain.rows !== "layer");
    if (fleetRows) {
      card = gpuCard(th, G.who[i], terrain.across === "stage" ? this.col() : cell.c);
      if (terrain.height !== "slow") card.rows.push([terrain.height.toUpperCase(), G.fmt(G.v[i])]);
      if (U) card.rows.push([U.name, U.fmt(U.v[i])]);
    } else {
      card = {
        tone: G.tone[i] === QUIET ? th.text : tones[G.tone[i]],
        chip: G.row(cell.r),
        right: `S${cell.c * EVERY}`,
        title: terrain.rows === "layer" ? "Update / weight norm" : `${CAUSE[G.tone[i]] ?? "Near the median"}`,
        rows: [[terrain.height.toUpperCase(), G.fmt(G.v[i])], ...(U ? [[U.name, U.fmt(U.v[i])] as [string, string]] : [])],
      };
    }
    showCard(this, card, rc.left + h!.x, rc.top + h!.y);
  }
}
