import { AxCanvas, TEXT, alpha, el, fmt, hatchPattern, type Theme, type AxTable, type Column, type Row, hub, within, type Spot, type Finding, type ArtPainter, type AxIssues, type Severity, hideCard, showCard, cornerMark, markRow, noteTag, panelTabs, type Analyzer, type Job, rangeDrag, log10 } from "../ax";

import { artOnly, faded, glyphOnly, lerp, out3, painter, seg, stroke, txt, where } from "./art";

/* data ------------------------------------------------------------------------------------------------------- */

type Slice = [ts: number, dur: number, depth: number, name: number, args: number, ann: number];
interface Thread { tid: number; name: string; slices: Slice[] }
interface RankTrace { rank: number; pid: number; threads: Thread[]; flows: [number, number, number, number][] }
interface TraceFile { meta: { unit: string; steps: [number, number]; host: string; torch: string }; names: string[]; args: Record<string, unknown>[]; ranks: RankTrace[] }

interface Lane { rank: number; thread: number; depth: number; idx: number[]; maxDur: number }
/** An all-reduce as every rank enters it: each rank's arrival, the last arrival that releases it, and its end. */
interface Coll { name: string; arr: number[]; release: number; gate: number; end: number }

export const perf = {
  t: null as TraceFile | null,
  buckets: [] as number[],
  lanes: [] as Lane[],
  self: [] as Float64Array[][],
  span: [0, 1] as [number, number],
  view: [0, 1] as [number, number],
  sel: null as null | { r: number; t: number; i: number },
  ops: [] as OpRow[],
  colls: [] as Coll[],
  /** Per rank: each step's time from data loading to the optimizer's end, its wait in collectives, and how often it gated. */
  ranks: [] as { step: number[]; wait: number[]; gates: number }[],
};

/** Each rank's top-level phases on its main thread, in time order, as start, end and class. */
let phases: [number, number, string][][] = [];

/** The class of the top-level phase rank `r` runs at time `ts`; the gloo threads only ever run collectives. */
function phaseAt(r: number, ts: number) {
  const ps = phases[r];
  let lo = 0, hi = ps.length - 1, best = "other";
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (ps[m][0] <= ts) (best = ts <= ps[m][1] ? ps[m][2] : "other"), (lo = m + 1);
    else hi = m - 1;
  }
  return best;
}

const PHASE_TONE: Record<string, keyof Theme> = { data: "s4", fwd: "s3", bwd: "s1", ar: "s2", opt: "ok", barrier: "alert", other: "s2" };
/** How strongly each op class fills its slice, so matmuls read first and memory shuffles last. */
const CLS_INK: Record<string, number> = { gemm: 0.72, attn: 0.6, norm: 0.48, elem: 0.4, mem: 0.2, other: 0.3 };

/**
 * A slice's ink and fill strength in the trace. A top-level phase takes its phase's tone. An op inside a phase takes
 * the same tone at a strength set by its class, with a small step per op name, so neighbours stay apart and a whole
 * forward pass reads as one hue.
 */
function traceInk(th: Theme, r: number, t: number, s: Slice, name: string, cls: string): [string, number] {
  if (FIXED[cls]) return [th[FIXED[cls]] as string, 0.62];
  if (s[2] === 0 && t === 0 && PHASE_TONE[cls]) return [th[PHASE_TONE[cls]] as string, 0.5];
  const ph = t > 0 ? "ar" : phaseAt(r, s[0]);
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return [th[PHASE_TONE[ph] ?? "s2"] as string, (CLS_INK[cls] ?? 0.5) - ((h >>> 0) % 3) * 0.06];
}

/** The release time of the collective that rank `r` waits in at time `ts`, or null when none holds it there. */
function releaseAt(r: number, ts: number) {
  for (const c of perf.colls) if (c.arr[r] <= ts + 1 && ts < c.end) return c.release;
  return null;
}

interface OpRow extends Row { name: string; calls: number; self: number; total: number; mean: number; share: number; cls: string; hist: number[]; byRank: number[] }

const ID = (r: number, t: number, i: number) => `slice:${r}:${t}:${i}`;

function classOf(name: string): string {
  if (name === "data") return "data";
  if (name === "forward") return "fwd";
  if (name === "backward") return "bwd";
  if (name.startsWith("allreduce:") || name.startsWith("gloo:all_reduce")) return "ar";
  if (name.startsWith("gloo:barrier")) return "barrier";
  if (name.startsWith("Optimizer") || name.includes("foreach") || name.includes("adamw") || name === "optimizer") return "opt";
  if (/addmm|::mm|bmm|linear|AddmmBackward|MmBackward/.test(name)) return "gemm";
  if (/scaled_dot_product|ScaledDotProduct|softmax|Softmax/.test(name)) return "attn";
  if (/layer_norm|LayerNorm|native_layer_norm/.test(name)) return "norm";
  if (/copy_|_to_copy|::to$|empty|as_strided|view|reshape|transpose|contiguous|clone|cat|stack|slice|narrow|select|::t$|detach|unsqueeze|expand|permute/.test(name)) return "mem";
  if (/gelu|add|mul|div|sub|pow|sqrt|exp|neg|GeluBackward|AddBackward|MulBackward/.test(name)) return "elem";
  return "other";
}

/** Each op class's tone in the ops table and the roofline. */
const OP_TONE: Record<string, keyof Theme & string> = { gemm: "s3", attn: "s4", norm: "ok", elem: "s1", mem: "s2", opt: "ok", other: "s2" };

const FIXED: Record<string, keyof Theme> = { data: "s4", ar: "s2", barrier: "alert" };
function prep(t: TraceFile) {
  perf.lanes = [];
  perf.self = [];
  let lo = Infinity, hi = -Infinity;
  t.ranks.forEach((rk, r) => {
    perf.self.push([]);
    rk.threads.forEach((th, ti) => {
      const max = th.slices.reduce((m, s) => Math.max(m, s[2]), 0);
      const lanes: Lane[] = [];
      for (let d = 0; d <= max; d++) lanes.push({ rank: r, thread: ti, depth: d, idx: [], maxDur: 0 });
      const self = new Float64Array(th.slices.length);
      const stack: number[] = [];
      th.slices.forEach((s, i) => {
        lanes[s[2]].idx.push(i);
        lanes[s[2]].maxDur = Math.max(lanes[s[2]].maxDur, s[1]);
        self[i] = s[1];
        while (stack.length && th.slices[stack[stack.length - 1]][2] >= s[2]) stack.pop();
        if (stack.length) self[stack[stack.length - 1]] -= s[1];
        stack.push(i);
        lo = Math.min(lo, s[0]);
        hi = Math.max(hi, s[0] + s[1]);
      });
      perf.self[r].push(self);
      perf.lanes.push(...lanes);
    });
  });
  perf.span = [lo, hi];
  perf.view = [lo, hi];
  phases = t.ranks.map((rk) => rk.threads[0].slices.filter((x) => x[2] === 0 && ["data", "fwd", "bwd", "ar", "opt"].includes(classOf(t.names[x[3]]))).map((x) => [x[0], x[0] + x[1], classOf(t.names[x[3]])] as [number, number, string]));
  // the n-th entry into a bucket's all-reduce on each rank is the same collective, since every rank runs the same steps
  perf.colls = [];
  const seen = new Map<string, number>();
  t.ranks[0].threads[0].slices.forEach((s0) => {
    const name = t.names[s0[3]];
    if (!name.startsWith("allreduce:")) return;
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    const arr: number[] = [], ends: number[] = [];
    for (const rk of t.ranks) {
      const hit = rk.threads[0].slices.filter((x) => t.names[x[3]] === name)[n];
      arr.push(hit ? hit[0] : s0[0]);
      ends.push(hit ? hit[0] + hit[1] : s0[0] + s0[1]);
    }
    const release = Math.max(...arr);
    perf.colls.push({ name, arr, release, gate: arr.indexOf(release), end: Math.max(...ends) });
  });
  perf.ranks = phases.map((ps, r) => {
    // a step runs from its data loading to the end of the last phase before the next step's data loading
    const starts = ps.filter((p) => p[2] === "data").map((p) => p[0]);
    const step = starts.map((a, k) => Math.max(...ps.filter((p) => p[0] >= a && p[0] < (starts[k + 1] ?? Infinity)).map((p) => p[1])) - a);
    const wait = starts.map(() => 0);
    for (const c of perf.colls) {
      const k = ps.filter((p) => p[2] === "data" && p[0] <= c.arr[r]).length - 1;
      if (k >= 0) wait[k] += c.release - c.arr[r];
    }
    return { step, wait, gates: perf.colls.filter((c) => c.gate === r && c.release - Math.min(...c.arr) > 2000).length };
  });
  const agg = new Map<string, OpRow>();
  let all = 0;
  t.ranks.forEach((rk, r) =>
    rk.threads.forEach((th, ti) =>
      th.slices.forEach((s, i) => {
        const name = t.names[s[3]];
        if (s[5]) return;
        const o = agg.get(name) ?? { name, calls: 0, self: 0, total: 0, mean: 0, share: 0, cls: classOf(name), hist: new Array(16).fill(0), byRank: new Array(t.ranks.length).fill(0) };
        o.calls++;
        o.self += Math.max(0, perf.self[r][ti][i]);
        // call durations on a log scale from 1 µs to 100 ms, sixteen bins
        o.hist[Math.max(0, Math.min(15, Math.floor((Math.log10(Math.max(1, s[1])) / 5) * 16)))]++;
        o.byRank[r] += Math.max(0, perf.self[r][ti][i]);
        o.total += s[1];
        agg.set(name, o);
        all += Math.max(0, perf.self[r][ti][i]);
      }),
    ),
  );
  perf.ops = [...agg.values()].map((o) => ({ ...o, mean: o.total / o.calls, share: o.self / all })).sort((a, b) => b.self - a.self);
}

function slice(r: number, t: number, i: number) {
  return perf.t!.ranks[r].threads[t].slices[i];
}

/* modeled compute for shape-carrying ops --------------------------------------------------------------------- */

const M1PRO = { flops: 1.5e12, bw: 200e9, label: "M1 PRO CPU · FP32" };
const H100 = { flops: 67e12, tf32: 495e12, bw: 3.35e12, launch: 4e-6 };

function work(name: string, args: Record<string, unknown> | undefined): { flops: number; bytes: number } | null {
  const dims = (args?.["Input Dims"] as number[][] | undefined) ?? null;
  if (!dims) return null;
  const prod = (a: number[]) => a.reduce((x, y) => x * y, 1);
  if (name === "aten::addmm" && dims[1]?.length === 2 && dims[2]?.length === 2) {
    const [m, k] = dims[1], n = dims[2][1];
    return { flops: 2 * m * n * k, bytes: 4 * (m * k + k * n + m * n) };
  }
  if (name === "aten::mm" && dims[0]?.length === 2 && dims[1]?.length === 2) {
    const [m, k] = dims[0], n = dims[1][1];
    return { flops: 2 * m * n * k, bytes: 4 * (m * k + k * n + m * n) };
  }
  if (name === "aten::bmm" && dims[0]?.length === 3) {
    const [b, m, k] = dims[0], n = dims[1][2];
    return { flops: 2 * b * m * n * k, bytes: 4 * b * (m * k + k * n + m * n) };
  }
  if (name.startsWith("aten::_scaled_dot_product_flash_attention_for_cpu") && dims[0]?.length === 4) {
    const [b, h, t, d] = dims[0];
    const f = 4 * b * h * t * t * d * (name.endsWith("backward") ? 2.5 : 1);
    return { flops: f, bytes: 4 * 4 * prod(dims[0]) };
  }
  return null;
}

/* trace view ------------------------------------------------------------------------------------------------- */

const LANE = 11;
const GAP = 4;
const HEAD = 14;
const LEFT = 64;

/** Returns `ctx`, or a new offscreen context, sized to `cv` and cleared, for the edges that glow. */
function glowLayer(ctx: CanvasRenderingContext2D | null, cv: HTMLCanvasElement, dpr: number) {
  const gl = ctx ?? document.createElement("canvas").getContext("2d")!;
  const c = gl.canvas;
  if (c.width !== cv.width || c.height !== cv.height) (c.width = cv.width), (c.height = cv.height);
  else gl.clearRect(0, 0, c.width, c.height);
  gl.setTransform(dpr, 0, 0, dpr, 0, 0);
  return gl;
}

/** Adds the glow layer back onto `g` blurred at two radii, as a halo around the bright edges. */
function bloom(g: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, dpr: number) {
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "lighter";
  g.filter = `blur(${3 * dpr}px)`;
  g.globalAlpha = 0.7;
  g.drawImage(glow.canvas, 0, 0);
  g.filter = `blur(${10 * dpr}px)`;
  g.globalAlpha = 0.35;
  g.drawImage(glow.canvas, 0, 0);
  g.restore();
}

export class TraceView extends AxCanvas {
  protected textZoom = 1.2 / TEXT;
  /** Height of a labelled lane, sized to its slice labels. */
  private lane = LANE;
  private rows: { lane: Lane | null; y: number; h: number; label?: string; rank?: number; deep?: Lane[]; extra?: Lane[] }[] = [];
  private scrollY0 = 0;
  private drag: { x: number; v: [number, number]; moved: boolean } | null = null;
  private hit: { r: number; t: number; i: number } | null = null;
  private collapsed = new Set<number>();
  private contentH = 0;
  private gl: CanvasRenderingContext2D | null = null;

  protected setup() {
    this.tabIndex = 0;
    this.listen(hub, "change", () => this.invalidate());
    this.listen(this.store, "change", () => (this.layout(), this.invalidate()));
    this.listen(hub, "focus", (e) => this.revealId((e as CustomEvent<string>).detail));
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.006 : 0.004)), this.timeAt(e.offsetX));
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.pan((e.deltaX || e.deltaY) / this.w);
      else {
        const max = Math.max(0, this.contentH - this.h + 8);
        this.scrollY0 = Math.max(0, Math.min(max, this.scrollY0 + e.deltaY));
        this.invalidate();
      }
      // the slices move under a still pointer, so the one it points at changes too
      if (!this.drag) this.point();
    }, { passive: false });
    this.cv.addEventListener("pointerdown", (e) => {
      this.focus({ preventScroll: true });
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, v: [...perf.view] as [number, number], moved: false };
      this.cv.setPointerCapture(e.pointerId);
    });
    // a cancelled press ends the pan without the click a release would make
    this.cv.addEventListener("pointercancel", () => (this.drag = null));
    this.cv.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        if (Math.abs(dx) > 3) this.drag.moved = true;
        const k = (this.drag.v[1] - this.drag.v[0]) / (this.w - LEFT);
        perf.view = this.clampView([this.drag.v[0] - dx * k, this.drag.v[1] - dx * k]);
        this.invalidate();
        this.dispatchEvent(new Event("view"));
        return;
      }
      this.point();
    });
    this.cv.addEventListener("pointerup", (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) {
        const h = this.hitAt(e.offsetX, e.offsetY);
        const row = this.rows.find((r) => r.label && e.offsetY >= r.y && e.offsetY < r.y + r.h);
        if (row && row.rank != null && e.offsetX < LEFT) {
          this.collapsed.has(row.rank) ? this.collapsed.delete(row.rank) : this.collapsed.add(row.rank);
          this.layout();
          this.invalidate();
          return;
        }
        perf.sel = h;
        hub.select(h ? [ID(h.r, h.t, h.i)] : []);
        this.dispatchEvent(new Event("pick"));
      }
    });
    this.cv.addEventListener("pointerleave", () => {
      this.hit = null;
      hub.setHover(null);
      this.invalidate();
    });
    this.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      const mid = (perf.view[0] + perf.view[1]) / 2;
      if (k === "w") this.zoom(0.8, mid);
      else if (k === "s") this.zoom(1.25, mid);
      else if (k === "a") this.pan(-0.1);
      else if (k === "d") this.pan(0.1);
      else if (k === "f" && perf.sel) this.frameSlice(perf.sel);
      else if (k === "0") this.setView(perf.span);
      else return;
      e.preventDefault();
    });
  }

  /** Takes the slice under the pointer as the hovered one. */
  private point() {
    if (!this.hover) return;
    const h = this.hitAt(this.hover.x, this.hover.y), was = this.hit;
    this.hit = h;
    if ((h && (!was || was.i !== h.i || was.t !== h.t || was.r !== h.r)) || (!h && was)) {
      hub.setHover(h ? `op:${perf.t!.names[slice(h.r, h.t, h.i)[3]]}` : null);
    }
    this.invalidate();
  }

  setView(v: [number, number]) {
    perf.view = this.clampView(v);
    this.invalidate();
    this.dispatchEvent(new Event("view"));
  }

  frameSlice(s: { r: number; t: number; i: number }) {
    const x = slice(s.r, s.t, s.i);
    const pad = Math.max(x[1] * 0.6, 20);
    this.setView([x[0] - pad, x[0] + x[1] + pad]);
  }

  private revealId(id: string) {
    if (!id.startsWith("slice:")) return;
    const [r, t, i] = id.slice(6).split(":").map(Number);
    const x = slice(r, t, i);
    if (x[0] < perf.view[0] || x[0] + x[1] > perf.view[1]) this.frameSlice({ r, t, i });
  }

  private clampView([a, b]: [number, number]): [number, number] {
    const [lo, hi] = perf.span;
    const w = Math.min(hi - lo, Math.max(5, b - a));
    a = Math.max(lo, Math.min(hi - w, a));
    return [a, a + w];
  }

  private zoom(k: number, at: number) {
    const [a, b] = perf.view;
    this.setView([at - (at - a) * k, at + (b - at) * k]);
  }

  private pan(f: number) {
    const [a, b] = perf.view;
    const d = (b - a) * f;
    this.setView([a + d, b + d]);
  }

  private x(t: number) {
    const [a, b] = perf.view;
    return LEFT + ((t - a) / (b - a)) * (this.w - LEFT - 4);
  }

  state(): [string, string][] {
    const [a, b] = perf.view, [lo, hi] = perf.span;
    const out: [string, string][] = [
      ["WINDOW", `${fmtTime(a - lo)}–${fmtTime(b - lo)}`],
      ["ZOOM", `${((hi - lo) / Math.max(1e-9, b - a)).toFixed(1)}×`],
      ["SCROLL", `${Math.round(this.scrollY0)} px`],
    ];
    const h = this.hover;
    if (h && h.x >= LEFT) {
      const row = this.rows.find((r) => r.lane && h.y >= r.y - this.scrollY0 && h.y < r.y - this.scrollY0 + r.h)?.lane;
      out.push(["PTR", `${fmtTime(this.timeAt(h.x) - lo)}${row ? ` · R${row.rank} T${row.thread} D${row.depth}` : ""}`]);
    }
    if (perf.sel) out.push(["SEL", perf.t!.names[slice(perf.sel.r, perf.sel.t, perf.sel.i)[3]]]);
    return out;
  }

  private timeAt(px: number) {
    const [a, b] = perf.view;
    return a + ((px - LEFT) / (this.w - LEFT - 4)) * (b - a);
  }

  protected layout() {
    const t = perf.t;
    if (!t) return;
    this.rows = [];
    this.lane = Math.max(LANE, Math.round(this.fs(7.5) * 1.45));
    let y = 18;
    t.ranks.forEach((rk, r) => {
      this.rows.push({ lane: null, y, h: HEAD, label: `R${r}`, rank: r });
      y += HEAD;
      if (this.collapsed.has(r)) {
        y += GAP;
        return;
      }
      // the main thread's lanes past depth 3 hold short leaf ops, so they fold into one strip that shows how busy they are
      const deep: Lane[] = [];
      for (const lane of perf.lanes) {
        if (lane.rank !== r) continue;
        if (lane.thread > 0 && lane.idx.length === 0) continue;
        if (lane.thread === 0 && lane.depth >= 4) {
          deep.push(lane);
          continue;
        }
        if (lane.thread === 1 && deep.length) {
          this.rows.push({ lane: null, y, h: 6, deep: deep.splice(0) });
          y += 6;
        }
        // the gloo threads share a row, since their collectives never overlap in time
        const prev = this.rows[this.rows.length - 1];
        if (lane.thread > 0 && prev.lane && prev.lane.rank === r && prev.lane.thread > 0 && prev.lane.depth === lane.depth) {
          (prev.extra ??= []).push(lane);
          continue;
        }
        this.rows.push({ lane, y, h: this.lane });
        y += this.lane;
      }
      if (deep.length) {
        this.rows.push({ lane: null, y, h: 6, deep });
        y += 6;
      }
      y += GAP;
    });
    this.contentH = y;
  }

  private hitAt(px: number, py: number) {
    if (px < LEFT) return null;
    const row = this.rows.find((r) => r.lane && py >= r.y - this.scrollY0 && py < r.y - this.scrollY0 + r.h);
    if (!row?.lane) return null;
    const tm = this.timeAt(px);
    const tol = ((perf.view[1] - perf.view[0]) / (this.w - LEFT)) * 2;
    for (const lane of [row.lane, ...(row.extra ?? [])]) {
      const th = perf.t!.ranks[lane.rank].threads[lane.thread];
      for (let k = this.first(lane, tm - tol); k < lane.idx.length; k++) {
        const s = th.slices[lane.idx[k]];
        if (s[0] > tm + tol) break;
        if (s[0] - tol <= tm && s[0] + s[1] + tol >= tm) return { r: lane.rank, t: lane.thread, i: lane.idx[k] };
      }
    }
    return null;
  }

  private first(lane: Lane, t: number) {
    const th = perf.t!.ranks[lane.rank].threads[lane.thread];
    let lo = 0, hi = lane.idx.length;
    const target = t - lane.maxDur;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (th.slices[lane.idx[m]][0] < target) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  /** The row that draws rank `r`'s thread `t` at `depth`, including a row that thread shares. */
  private rowOf(r: number, t: number, depth: number) {
    const is = (l: Lane) => l.rank === r && l.thread === t && l.depth === depth;
    return this.rows.find((x) => x.lane && (is(x.lane) || x.extra?.some(is)));
  }

  private anchorOf(id: string) {
    if (!perf.t || !this.isConnected) return null;
    const rc = this.cv.getBoundingClientRect();
    let p: Spot | null = null;
    if (id.startsWith("slice:")) {
      const [r, t, i] = id.slice(6).split(":").map(Number);
      const s = slice(r, t, i);
      const row = this.rowOf(r, t, s[2]);
      if (!row) return null;
      const x0 = Math.max(LEFT, this.x(s[0])), x1 = Math.min(this.w, this.x(s[0] + s[1]));
      if (x1 < LEFT || x0 > this.w) return null;
      p = { x: rc.left + (x0 + x1) / 2, y: rc.top + row.y - this.scrollY0 + row.h / 2, w: Math.max(4, x1 - x0), h: row.h - 1, kind: "row" };
    } else if (id.startsWith("rank:")) {
      const row = this.rows.find((x) => x.label && x.rank === Number(id.slice(5)));
      if (row) p = { x: rc.left + LEFT / 2, y: rc.top + row.y - this.scrollY0 + row.h / 2, w: LEFT - 4, h: row.h - 1, kind: "row" };
    }
    return p && within(this, p) ? p : null;
  }

  protected draw(th: Theme) {
    const t = perf.t;
    if (!t) return;
    if (!this.rows.length) this.layout();
    const g = this.g;
    const [va, vb] = perf.view;
    const span = vb - va;
    const pxPer = (this.w - LEFT - 4) / span;
    const dpr = window.devicePixelRatio || 1;

    const tick = niceStep(span / 8);
    g.save();
    g.beginPath();
    g.rect(LEFT, 0, this.w - LEFT, this.h);
    g.clip();
    for (let k = Math.ceil(va / (tick / 5)) * (tick / 5); k < vb; k += tick / 5) {
      const x = this.x(k);
      this.hair(x, 12, x, 15, th.text, 0.2);
      this.hair(x, 15, x, this.h, th.line, 0.18, [1, 3]);
    }
    for (let k = Math.ceil(va / tick) * tick; k < vb; k += tick) {
      const x = this.x(k);
      this.hair(x, 12, x, this.h, th.line, 0.5);
      this.label(k - perf.span[0] === 0 ? "0" : fmtTime(k - perf.span[0]), x + 3, 6, alpha(th.text, 0.5), 7.5);
    }
    g.restore();

    const lit = new Set<string>();
    for (const id of hub.selection) lit.add(id);
    const hoverOp = hub.hover?.startsWith("op:") ? hub.hover.slice(3) : null;
    const inspect = new Set(hub.inspect?.evidence ?? []);

    const tags: { text: string; sev: Severity; x0: number; x1: number; y: number; h: number; open: boolean }[] = [];
    const glow = (this.gl = glowLayer(this.gl, this.cv, this.dpr));
    for (const row of this.rows) {
      const y = row.y - this.scrollY0;
      if (y > this.h || y + row.h < 14) continue;
      if (row.label) {
        const r = row.rank!;
        const rLit = hub.isLit(`rank:${r}`);
        g.fillStyle = alpha(th.band, 0.55);
        g.fillRect(0, y, LEFT, row.h - 1);
        this.label(`${this.collapsed.has(r) ? "▸" : "▾"} RANK ${r}`, 4, y + row.h / 2, rLit ? th.accent : th.text, 8.5, "left", 1, false, 600);
        this.label(`PID ${t.ranks[r].pid}`, LEFT + 4, y + row.h / 2, alpha(th.text, 0.4), 7.5);
        this.rankGlyphs(th, r, LEFT + 84, y, row.h);
        continue;
      }
      if (row.deep) {
        this.label("d4+", 40, y + row.h / 2, alpha(th.text, 0.3), 6.5);
        const W = Math.max(1, Math.ceil(this.w - LEFT)), cov = new Float32Array(W);
        for (const ln of row.deep) {
          const sl = t.ranks[ln.rank].threads[ln.thread].slices;
          for (let k = this.first(ln, va); k < ln.idx.length; k++) {
            const sx = sl[ln.idx[k]];
            if (sx[0] > vb) break;
            const a0 = this.x(sx[0]) - LEFT, a1 = this.x(sx[0] + sx[1]) - LEFT;
            for (let c = Math.max(0, Math.floor(a0)); c < Math.min(W, Math.ceil(a1)); c++) cov[c] += Math.min(c + 1, a1) - Math.max(c, a0);
          }
        }
        for (let c = 0; c < W; c++) {
          if (cov[c] <= 0.02) continue;
          g.fillStyle = alpha(th.text, Math.min(0.6, 0.08 + cov[c] * 0.22));
          g.fillRect(LEFT + c, y + 1, 1, row.h - 2);
        }
        continue;
      }
      const labels: { text: string; x: number; w: number; color: string }[] = [];
      for (const lane of [row.lane!, ...(row.extra ?? [])]) {
        const tname = t.ranks[lane.rank].threads[lane.thread].name.toUpperCase();
        if (lane.depth === 0 && lane === row.lane) this.label(lane.thread === 0 ? "MAIN" : row.extra ? tname.replace(/\s*\d+$/, "") : tname, 10, y + row.h / 2, alpha(th.text, 0.55), 7.5);
        else if (lane.thread === 0) this.label(`d${lane.depth}`, 40, y + row.h / 2, alpha(th.text, 0.3), 7);
        const slices = t.ranks[lane.rank].threads[lane.thread].slices;
        const start = this.first(lane, va);
        // deeper lanes recede: their fills and edges thin out with depth
        const far = lane.thread === 0 ? [1, 1, 0.8, 0.62][lane.depth] ?? 0.5 : 0.8;
        let mergeX = -1, mergeEnd = -1, mergeCls = "";
        let prevEnd = -1, prevTone = "";
        const flush = () => {
          if (mergeX < 0) return;
          g.fillStyle = alpha(mergeCls, 0.22 * far);
          g.fillRect(mergeX, y + 1, Math.max(1, mergeEnd - mergeX), row.h - 2);
          g.fillStyle = alpha(mergeCls, 0.45 * far);
          g.fillRect(mergeX, y + 1, Math.max(1, mergeEnd - mergeX), 1);
          mergeX = -1;
        };
        for (let k = start; k < lane.idx.length; k++) {
          const i = lane.idx[k];
          const s = slices[i];
          if (s[0] > vb) break;
          if (s[0] + s[1] < va) continue;
          const x0 = Math.max(LEFT, this.x(s[0]));
          const x1 = Math.min(this.w, this.x(s[0] + s[1]));
          const name = t.names[s[3]];
          const cls = classOf(name);
          if (x1 - x0 < 1.2) {
            if (mergeX >= 0 && x0 - mergeEnd < 1) mergeEnd = Math.max(mergeEnd, x1);
            else (flush(), (mergeX = x0), (mergeEnd = x1), (mergeCls = traceInk(th, lane.rank, lane.thread, s, name, cls)[0]));
            continue;
          }
          flush();
          const id = ID(lane.rank, lane.thread, i);
          const on = lit.has(id) || inspect.has(id);
          const opLit = hoverOp === name;
          const [tone, a] = traceInk(th, lane.rank, lane.thread, s, name, cls);
          // edges snap to device pixels so back-to-back slices share an edge with no seam
          const sx0 = Math.round(x0 * dpr) / dpr, sx1 = Math.round(x1 * dpr) / dpr;
          // a collective that waits for a later rank draws its wait as a hatched hairline track and only the transfer
          // after the release as a full bar with a bright top edge
          const rel = cls === "ar" ? releaseAt(lane.rank, s[0]) : null;
          const xr = rel != null && rel - s[0] > 0.5 ? Math.min(sx1, Math.max(sx0, Math.round(this.x(rel) * dpr) / dpr)) : sx0;
          if (xr > sx0 + 1) {
            g.fillStyle = hatchPattern(g, tone, dpr);
            g.fillRect(sx0, y + 2, xr - sx0, row.h - 4);
            this.hair(sx0, y + row.h / 2, xr, y + row.h / 2, tone, 0.7);
            this.hair(sx0, y + 1, sx0, y + row.h - 1, tone, 0.8);
            if (xr - sx0 > 70 && row.h >= this.lane) {
              const wl = `WAIT ${fmtTime(rel! - s[0])}`;
              g.fillStyle = th.void;
              g.fillRect(sx0 + 3, y + 1, wl.length * 4.6 + 6, row.h - 2);
              this.label(wl, sx0 + 6, y + row.h / 2 + 0.5, alpha(th.text, 0.7), 7);
            }
          }
          // a glassy body under a bright top edge; a phase bar keeps only a faint body so its children read through,
          // and the brighter edges also go to the glow layer
          const phase = lane.depth === 0 && lane.thread === 0 && !FIXED[cls];
          const hot = on || opLit;
          const body = phase ? 0.1 : a * 0.42 * far;
          g.fillStyle = alpha(tone, Math.min(1, body + (on ? 0.2 : opLit ? 0.1 : 0)));
          g.fillRect(xr, y + 1, Math.max(1 / dpr, sx1 - xr), row.h - 2);
          const edge = phase || xr > sx0 + 1 ? 1 : Math.min(1, (a + 0.3) * far);
          g.fillStyle = alpha(tone, hot ? 1 : edge);
          g.fillRect(xr, y + 1, Math.max(1 / dpr, sx1 - xr), 1);
          if (phase) {
            g.fillStyle = alpha(tone, 0.5);
            g.fillRect(sx0, y + 1, 1, row.h - 2);
          }
          if (hot || phase || a * far > 0.55) {
            glow.fillStyle = alpha(tone, on ? 0.6 : phase || opLit ? 0.8 : 0.5);
            glow.fillRect(xr, y + 1, Math.max(1, sx1 - xr), on ? row.h - 2 : 1.5);
          }
          if (prevEnd === s[0] && prevTone === tone && sx1 - sx0 >= 3) {
            g.fillStyle = alpha(th.void, 0.45);
            g.fillRect(sx0, y + 1, 1 / dpr, row.h - 2);
          }
          prevEnd = s[0] + s[1];
          prevTone = tone;
          if (on) {
            g.strokeStyle = inspect.has(id) ? (hub.inspect?.severity === "alert" ? th.alert : th.warn) : th.text;
            g.lineWidth = 1;
            g.strokeRect(x0 + 0.5, y + 0.5, x1 - x0 - 1, row.h - 1);
          }
          const mk = hub.mark(id);
          if (mk) {
            cornerMark(g, th, x0, y + 1, Math.max(5, x1 - x0 - 1), mk.sev);
            if (mk.notes.length) tags.push({ text: mk.notes.join(" "), sev: mk.sev, x0, x1, y, h: row.h, open: inspect.has(id) });
          }
          if (x1 - xr > 34 && row.h >= this.lane) {
            const short = name.replace(/^aten::/, "").replace(/^autograd::engine::evaluate_function: /, "⟵ ");
            labels.push({ text: `${short}${x1 - xr > 110 ? "  " + fmtTime(s[1] - (rel != null && xr > sx0 + 1 ? rel - s[0] : 0)) : ""}`, x: xr, w: x1 - xr - 2, color: phase ? alpha(tone, 0.95) : cls === "mem" ? alpha(th.text, 0.6) : th.text });
          }
        }
        flush();
      }
      // the row fades toward its bottom, under the labels
      const fade = g.createLinearGradient(0, y + 2, 0, y + row.h - 1);
      fade.addColorStop(0, alpha(th.void, 0));
      fade.addColorStop(1, alpha(th.void, 0.6));
      g.fillStyle = fade;
      g.fillRect(LEFT, y + 2, this.w - LEFT, row.h - 3);
      for (const lb of labels) {
        g.save();
        g.beginPath();
        g.rect(lb.x, y, lb.w, row.h);
        g.clip();
        this.label(lb.text, lb.x + 3, y + row.h / 2 + 0.5, lb.color, 7.5);
        g.restore();
      }
    }

    this.drawGates(th, glow);
    bloom(g, glow, this.dpr);

    for (const tg of tags) {
      const inside = tg.x1 - tg.x0 > 150;
      noteTag(g, th, tg.text, inside ? tg.x1 - 3 : tg.x1 + 3, tg.y + tg.h / 2, tg.sev, inside ? "right" : "left", tg.open);
    }

    if (perf.sel) this.drawRelations(th, pxPer);

    // under the pointer: a crosshair down the ranks, ticks that thicken near it on the ruler, and a time plate
    const hv = this.hover;
    if (hv && hv.x >= LEFT && !this.drag) {
      this.hair(hv.x, 12, hv.x, this.h, th.text, 0.25);
      const fine = tick / 10;
      for (let k = Math.ceil(this.timeAt(hv.x - 60) / fine) * fine; k < this.timeAt(hv.x + 60); k += fine) {
        const x = this.x(k), near = 1 - Math.abs(x - hv.x) / 60;
        if (near > 0) this.hair(x, 12, x, 12 + 2 + near * 4, th.text, 0.25 + near * 0.6);
      }
      const text = `+${fmtTime(this.timeAt(hv.x) - perf.span[0])}`, pw = text.length * 4.8 + 8;
      const px = Math.min(this.w - pw - 2, hv.x + 1);
      g.fillStyle = th.text;
      g.fillRect(px, 1, pw, 10);
      this.label(text, px + 4, 6, th.void, 7, "left", 1, true, 600);
    }

    if (this.hit && this.hover) {
      const { r, t: ti, i } = this.hit;
      const s = slice(r, ti, i);
      const name = t.names[s[3]];
      const sf = Math.max(0, perf.self[r][ti][i]);
      const a = s[4] >= 0 ? t.args[s[4]] : undefined;
      const wk = work(name, a);
      const rows: [string, string][] = [
        ["SELF", `${fmtTime(sf)} · ${Math.round((sf / Math.max(1e-9, s[1])) * 100)}%`],
        ["START", `+${fmtTime(s[0] - perf.span[0])}`],
      ];
      const dims = (a?.["Input Dims"] as number[][] | undefined)?.filter((d) => d.length);
      if (dims?.length) rows.push(["IN", dims.map((d) => d.join("×")).join("  ").slice(0, 44)]);
      let meter: number | undefined;
      if (wk) {
        const gf = wk.flops / (s[1] * 1e-6) / 1e9;
        rows.push(["WORK", `${fmt(wk.flops / 1e6, 1)} MFLOP · AI ${(wk.flops / wk.bytes).toFixed(1)}`], ["RATE", `${fmt(gf, 1)} GFLOP/S`]);
        meter = (gf * 1e9) / Math.min(M1PRO.flops, (wk.flops / wk.bytes) * M1PRO.bw);
      }
      const thr = t.ranks[r].threads[ti].name.replace(/^thread\s*/i, "T").toUpperCase().slice(0, 8);
      const rc = this.cv.getBoundingClientRect();
      showCard(this, {
        tone: traceInk(th, r, ti, s, name, classOf(name))[0],
        chip: `R${r} · ${thr} · D${s[2]}`,
        right: fmtTime(s[1]),
        title: name.replace("autograd::engine::evaluate_function: ", "⟵ ").slice(0, 52),
        share: sf / Math.max(1e-9, s[1]),
        rows,
        meter,
      }, rc.left + this.hover.x, rc.top + this.hover.y);
    } else hideCard(this);
    if (this.contentH > this.h) {
      const k = this.h / this.contentH;
      const max = this.contentH - this.h + 8;
      g.fillStyle = alpha(th.text, 0.18);
      g.fillRect(this.w - 3, 14 + (this.scrollY0 / max) * (this.h - 14) * (1 - k), 2, (this.h - 14) * k);
    }
  }

  /**
   * Three small charts after a rank's name: its four step times as bars on a shared scale, the share of its steps
   * spent waiting in collectives as a split bar, and a status ring, hollow in the alert tone when the rank gates the
   * others. A short readout closes the row.
   */
  private rankGlyphs(th: Theme, r: number, x: number, y: number, h: number) {
    const g = this.g, st = perf.ranks[r];
    if (!st) return;
    const top = Math.max(...perf.ranks.flatMap((q) => q.step)), cy = y + h / 2, gate = st.gates > 0;
    st.step.forEach((v, k) => {
      const bh = Math.max(1, (v / top) * (h - 4));
      g.fillStyle = alpha(gate ? th.alert : th.text, 0.35 + 0.15 * k);
      g.fillRect(x + k * 4, y + h - 2 - bh, 3, bh);
    });
    const tot = st.step.reduce((u, v) => u + v, 0), wt = st.wait.reduce((u, v) => u + v, 0), share = wt / Math.max(1, tot);
    const bx = x + 22, bw = 40;
    g.fillStyle = alpha(th.text, 0.5);
    g.fillRect(bx, cy - 1.5, bw * (1 - share), 3);
    g.fillStyle = hatchPattern(g, th.s2, this.dpr);
    g.fillRect(bx + bw * (1 - share), cy - 2.5, bw * share, 5);
    this.hair(bx + bw * (1 - share), cy - 3.5, bx + bw * (1 - share), cy + 3.5, th.text, 0.8);
    const rx = bx + bw + 9;
    g.lineWidth = 1;
    g.strokeStyle = gate ? th.alert : alpha(th.text, 0.6);
    g.beginPath();
    g.arc(rx, cy, 3, 0, Math.PI * 2);
    g.stroke();
    if (!gate) {
      g.fillStyle = th.text;
      g.beginPath();
      g.arc(rx, cy, 1.3, 0, Math.PI * 2);
      g.fill();
    }
    const mean = tot / Math.max(1, st.step.length);
    this.label(gate ? `GATES ${st.gates}/${st.step.length} · STEP ${fmtTime(mean)}` : `WAIT ${Math.round(share * 100)}% · STEP ${fmtTime(mean)}`, rx + 7, cy, gate ? th.alert : alpha(th.text, 0.55), 7);
  }

  /**
   * The staircase at each collective that waits: a tick where each rank arrives, a release line down all the ranks
   * at the last arrival, the late rank's lag behind the earliest rank as an accent bar under its main lane, and a tag
   * naming it.
   */
  private drawGates(th: Theme, glow: CanvasRenderingContext2D) {
    const g = this.g, n = perf.t!.ranks.length;
    const mainY = (r: number) => {
      const row = this.rows.find((x) => x.lane && x.lane.rank === r && x.lane.thread === 0 && x.lane.depth === 0);
      return row ? row.y - this.scrollY0 : null;
    };
    const ys = Array.from({ length: n }, (_, r) => mainY(r));
    g.save();
    g.beginPath();
    g.rect(LEFT, 14, this.w - LEFT, this.h - 14);
    g.clip();
    for (const c of perf.colls) {
      const early = Math.min(...c.arr);
      if (c.release - early < 2000 || c.release < perf.view[0] || early > perf.view[1]) continue;
      const xr = this.x(c.release), yTop = ys.find((v) => v != null), yBot = ys[ys.length - 1];
      if (yTop == null) continue;
      this.hair(xr, yTop - 3, xr, (yBot ?? yTop) + this.lane + 1, th.alert, 0.55, [2, 2]);
      // the lag runs from the earliest arrival, as the arrival-skew finding measures it
      const first = Math.min(...c.arr.filter((_, r) => r !== c.gate));
      c.arr.forEach((a, r) => {
        const y = ys[r];
        if (y == null) return;
        const xa = this.x(a);
        g.fillStyle = r === c.gate ? th.alert : alpha(th.text, 0.8);
        g.fillRect(xa - 0.5, y - 2, 1.5, this.lane + 3);
        if (r === c.gate) {
          // the late rank's lag behind the earliest rank, under its main lane
          const x0 = this.x(first);
          g.fillStyle = alpha(th.alert, 0.85);
          g.fillRect(x0, y + this.lane - 2, xr - x0, 2);
          glow.fillStyle = th.alert;
          glow.fillRect(x0, y + this.lane - 2, xr - x0, 2);
          glow.fillRect(xr - 1, y - 2, 2, this.lane + 3);
          g.fillStyle = alpha(th.alert, 0.12);
          g.fillRect(x0, y, xr - x0, this.lane);
        }
      });
      const yg = ys[c.gate];
      if (yg == null) continue;
      const text = `R${c.gate} LATE +${fmtTime(c.release - first)}`;
      g.fillStyle = th.alert;
      g.fillRect(xr + 2, yg - 10, text.length * 4.6 + 8, 9);
      this.label(text, xr + 6, yg - 5.5, th.void, 7, "left", 1, true, 600);
    }
    g.restore();
  }

  /** Flow arrows from the selected slice: forward to backward pairs, and the same collective on the other ranks. */
  private drawRelations(th: Theme, _px: number) {
    const t = perf.t!;
    const g = this.g;
    const sel = perf.sel!;
    const s = slice(sel.r, sel.t, sel.i);
    const name = t.names[s[3]];
    const rowY = (r: number, ti: number, depth: number) => {
      const row = this.rowOf(r, ti, depth);
      return row ? row.y - this.scrollY0 + row.h / 2 : null;
    };
    const y0 = rowY(sel.r, sel.t, s[2]);
    if (y0 == null) return;
    for (const f of t.ranks[sel.r].flows) {
      if (f[0] < s[0] || f[0] > s[0] + s[1] || f[1] !== sel.t) continue;
      const tgt = t.ranks[sel.r].threads[f[3]].slices;
      let best = -1;
      for (let k = 0; k < tgt.length; k++) if (tgt[k][0] <= f[2] && tgt[k][0] + tgt[k][1] >= f[2]) best = k;
      if (best < 0) continue;
      const y1 = rowY(sel.r, f[3], tgt[best][2]);
      if (y1 == null) continue;
      const xa = this.x(f[0]), xb = this.x(f[2]);
      g.strokeStyle = alpha(th.s2, 0.85);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(xa, y0);
      g.bezierCurveTo(xa + 40, y0 - 24, xb - 40, y1 - 24, xb, y1);
      g.stroke();
      g.fillStyle = th.s2;
      g.fillRect(xb - 2, y1 - 2, 4, 4);
    }
    const m = /^allreduce:bucket(\d+)$/.exec(name);
    if (m) {
      for (let r = 0; r < t.ranks.length; r++) {
        if (r === sel.r) continue;
        const main = t.ranks[r].threads[0].slices;
        let best = -1, bd = Infinity;
        main.forEach((x, k) => {
          if (t.names[x[3]] === name && Math.abs(x[0] + x[1] - (s[0] + s[1])) < bd) (bd = Math.abs(x[0] + x[1] - (s[0] + s[1]))), (best = k);
        });
        if (best < 0) continue;
        const o = main[best];
        const y1 = rowY(r, 0, o[2]);
        if (y1 == null) continue;
        const xa = this.x(s[0] + s[1]), xb = this.x(o[0] + o[1]);
        g.setLineDash([2, 2]);
        g.strokeStyle = alpha(th.s2, 0.9);
        g.beginPath();
        g.moveTo(xa, y0);
        g.lineTo(xa, (y0 + y1) / 2);
        g.lineTo(xb, (y0 + y1) / 2);
        g.lineTo(xb, y1);
        g.stroke();
        g.setLineDash([]);
        this.label(`Δ${fmtTime(Math.abs(o[0] - s[0]))} START`, xb + 4, y1 - 7, th.s2, 7.5);
      }
    }
  }
}

function niceStep(x: number) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const k = x / p;
  return (k < 1.5 ? 1 : k < 3.5 ? 2 : k < 7.5 ? 5 : 10) * p;
}

export function fmtTime(us: number) {
  if (us >= 1e6) return `${(us / 1e6).toFixed(2)}s`;
  if (us >= 1000) return `${(us / 1000).toFixed(us >= 1e5 ? 0 : us >= 1e4 ? 1 : 2)}ms`;
  return `${us.toFixed(us >= 100 ? 0 : 1)}µs`;
}

/* overview strip with the visible window --------------------------------------------------------------------- */

export class TraceOverview extends AxCanvas {
  private dens: Float32Array[] = [];
  private brush: [number, number] | null = null;
  private gl: CanvasRenderingContext2D | null = null;
  onView: (v: [number, number]) => void = () => {};

  private get n() {
    return Math.max(1, this.w - LEFT - 4);
  }

  private tAt(x: number) {
    const [lo, hi] = perf.span;
    return lo + ((x - LEFT) / this.n) * (hi - lo);
  }

  private xOf(t: number) {
    const [lo, hi] = perf.span;
    return LEFT + ((t - lo) / (hi - lo)) * this.n;
  }

  /**
   * A drag inside the window moves it, a drag on either edge resizes it, and a drag elsewhere brushes a new range.
   * A click outside the window centers it there.
   */
  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    let v0: [number, number] = [0, 0];
    rangeDrag(this.cv, {
      at: (e) => e.offsetX,
      edges: () => [this.xOf(perf.view[0]), this.xOf(perf.view[1])],
      grab: () => 5,
      start: () => void (v0 = [...perf.view] as [number, number]),
      drag: (mode, x0, x) => {
        const dt = this.tAt(x) - this.tAt(x0);
        const minW = (perf.span[1] - perf.span[0]) * 0.002;
        if (mode === "move") this.onView([v0[0] + dt, v0[1] + dt]);
        else if (mode === "l") this.onView([Math.min(this.tAt(x), v0[1] - minW), v0[1]]);
        else if (mode === "r") this.onView([v0[0], Math.max(this.tAt(x), v0[0] + minW)]);
        else {
          this.brush = [Math.min(x0, x), Math.max(x0, x)];
          this.invalidate();
        }
      },
      end: (mode, _x0, x) => {
        if (mode !== "new") return;
        const b = this.brush;
        this.brush = null;
        if (b && b[1] - b[0] >= 3) this.onView([this.tAt(b[0]), this.tAt(b[1])]);
        else {
          const t = this.tAt(x), w = v0[1] - v0[0];
          this.onView([t - w / 2, t + w / 2]);
        }
        this.invalidate();
      },
      cursors: { l: "ew-resize", r: "ew-resize", move: "grab", new: "crosshair", moving: "grabbing" },
    });
  }

  protected layout() {
    const t = perf.t;
    if (!t) return;
    const n = Math.max(1, this.w - LEFT - 4);
    const [lo, hi] = perf.span;
    this.dens = t.ranks.map((rk) => {
      const d = new Float32Array(n * 6);
      for (const s of rk.threads[0].slices) {
        if (s[2] !== 0 && !(s[2] === 1 && s[5])) continue;
        const cls = classOf(t.names[s[3]]);
        const c = ["data", "fwd", "bwd", "ar", "opt", "other"].indexOf(cls);
        const a = Math.floor(((s[0] - lo) / (hi - lo)) * n), b = Math.ceil(((s[0] + s[1] - lo) / (hi - lo)) * n);
        for (let x = Math.max(0, a); x < Math.min(n, b); x++) d[x * 6 + (c < 0 ? 5 : c)] = 1;
      }
      for (const th of rk.threads.slice(1))
        for (const s of th.slices) {
          if (!t.names[s[3]].startsWith("gloo:barrier")) continue;
          const a = Math.floor(((s[0] - lo) / (hi - lo)) * n), b = Math.ceil(((s[0] + s[1] - lo) / (hi - lo)) * n);
          for (let x = Math.max(0, a); x < Math.min(n, b); x++) d[x * 6 + 5] = 2;
        }
      return d;
    });
  }

  protected draw(th: Theme) {
    const t = perf.t;
    if (!t || !this.dens.length) return;
    const g = this.g;
    const n = this.n;
    const rh = (this.h - 6) / t.ranks.length;
    g.fillStyle = alpha(th.void, 0.55);
    g.fillRect(LEFT - 2, 0, n + 4, this.h - 3);
    // each rank's phases as flat translucent blocks under a soft glow, with the wait inside each collective as a
    // hatched gap and the job's stalls in the alert tone
    const glow = (this.gl = glowLayer(this.gl, this.cv, this.dpr));
    phases.forEach((ps, r) => {
      const y = 1 + r * rh;
      this.label(`R${r}`, 4, y + rh / 2, perf.ranks[r]?.gates ? th.alert : alpha(th.text, 0.5), 7.5);
      for (const [p0, p1, cls] of ps) {
        const tone = th[PHASE_TONE[cls]] as string;
        let x0 = this.xOf(p0);
        const x1 = this.xOf(p1);
        if (cls === "ar") {
          const rel = releaseAt(r, p0);
          if (rel != null && rel - p0 > 500) {
            const xr = this.xOf(rel);
            g.fillStyle = hatchPattern(g, th.s2, this.dpr);
            g.fillRect(x0, y + 2, xr - x0, rh - 3);
            x0 = xr;
          }
        }
        const w = Math.max(1, x1 - x0);
        g.fillStyle = alpha(tone, 0.4);
        g.fillRect(x0, y + 1, w, rh - 1);
        glow.fillStyle = alpha(tone, 0.3);
        glow.fillRect(x0, y + 1, w, rh - 1);
      }
    });
    this.dens.forEach((d, r) => {
      const y = 1 + r * rh;
      let run = -1;
      for (let x = 0; x <= n; x++) {
        const on = x < n && d[x * 6 + 5] === 2;
        if (on && run < 0) run = x;
        if (on || run < 0) continue;
        g.fillStyle = alpha(th.alert, 0.4);
        g.fillRect(LEFT + run, y + 1, x - run, rh - 1);
        glow.fillStyle = alpha(th.alert, 0.3);
        glow.fillRect(LEFT + run, y + 1, x - run, rh - 1);
        run = -1;
      }
    });
    bloom(g, glow, this.dpr);
    phases[0]?.filter((p) => p[2] === "data").forEach((p, k) => {
      const x = this.xOf(p[0]);
      this.hair(x, 0, x, this.h - 3, th.text, 0.5);
      this.label(`S${t.meta.steps[0] + k}`, x + 2, 4, alpha(th.text, 0.7), 6);
    });

    const a = this.xOf(perf.view[0]), b = Math.max(a + 2, this.xOf(perf.view[1]));
    g.fillStyle = alpha(th.void, 0.35);
    g.fillRect(LEFT, 0, Math.max(0, a - LEFT), this.h - 3);
    g.fillRect(b, 0, Math.max(0, LEFT + n - b), this.h - 3);
    g.strokeStyle = th.accent;
    g.lineWidth = 1;
    g.strokeRect(Math.round(a) + 0.5, 0.5, Math.round(b - a) - 1, this.h - 4);
    g.fillStyle = th.accent;
    for (const x of [a, b - 2]) g.fillRect(Math.round(x), (this.h - 3) / 2 - 4, 2, 8);

    if (this.brush) {
      const [x0, x1] = this.brush;
      g.fillStyle = alpha(th.accent, 0.14);
      g.fillRect(x0, 0, x1 - x0, this.h - 3);
      g.setLineDash([2, 2]);
      g.strokeStyle = alpha(th.accent, 0.8);
      g.strokeRect(Math.round(x0) + 0.5, 0.5, Math.round(x1 - x0), this.h - 4);
      g.setLineDash([]);
      this.label(fmtTime(this.tAt(x1) - this.tAt(x0)), x1 + 4, (this.h - 3) / 2, th.accent, 7.5);
    }
    this.hair(0, this.h - 1, this.w, this.h - 1, th.line, 0.9);
  }
}

/* step dial -------------------------------------------------------------------------------------------------- */

/** The window of step `k` across all ranks: the earliest data loading to the latest end. */
function stepWindow(k: number): [number, number] {
  let a = Infinity, b = -Infinity;
  phases.forEach((ps, r) => {
    const d = ps.filter((p) => p[2] === "data")[k];
    if (!d) return;
    a = Math.min(a, d[0]);
    b = Math.max(b, d[0] + (perf.ranks[r]?.step[k] ?? 0));
  });
  return [a, b];
}

/**
 * The step under the middle of the trace's window as a dial, with time running clockwise from the top. Each rank is
 * a band, rank 0 outermost. A band draws its phases as solid arcs, the wait inside a collective as a dashed hairline
 * arc, and the ops under the phases as a ring of radial ticks, longer and brighter for longer ops. A release line
 * crosses the bands where the last rank arrives, and a fan of leaders runs from the late rank's gap to a tag. The
 * step's time sits in the middle over a dim offset copy.
 */
export class StepDial extends AxCanvas {
  private step() {
    const mid = (perf.view[0] + perf.view[1]) / 2, ds = phases[0]?.filter((p) => p[2] === "data") ?? [];
    let k = 0;
    ds.forEach((d, i) => d[0] <= mid && (k = i));
    return k;
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
  }

  protected draw(th: Theme) {
    const t = perf.t;
    if (!t || !phases.length) return;
    const g = this.g, k = this.step(), [a, b] = stepWindow(k), P = Math.max(1, b - a);
    const cx = this.w / 2, cy = this.h / 2 + 2, R = Math.min(this.w * 0.48, this.h / 2 - 14);
    if (R < 30) return;
    const n = t.ranks.length, bw = (R * 0.5) / n;
    const ang = (ts: number) => -Math.PI / 2 + ((ts - a) / P) * Math.PI * 2;
    const arc = (r0: number, t0: number, t1: number) => {
      g.beginPath();
      g.arc(cx, cy, r0, ang(t0), ang(Math.max(t0 + P * 0.002, t1)));
    };
    // the outer scale: a tick per 5 ms, longer per 25 ms, with a label per 50 ms
    for (let ms = 0; ms * 1000 < P; ms += 5) {
      const th0 = ang(a + ms * 1000), long = ms % 25 === 0;
      const r0 = R + 2, r1 = R + (long ? 7 : 4);
      g.strokeStyle = alpha(th.text, long ? 0.6 : 0.25);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(th0) * r0, cy + Math.sin(th0) * r0);
      g.lineTo(cx + Math.cos(th0) * r1, cy + Math.sin(th0) * r1);
      g.stroke();
      if (ms % 50 === 0 && ms) this.label(String(ms), cx + Math.cos(th0) * (R + 13), cy + Math.sin(th0) * (R + 13), alpha(th.text, 0.5), 6.5, "center");
    }
    for (let r = 0; r < n; r++) {
      const ro = R - r * bw, rp = ro - bw * 0.22, rt = ro - bw * 0.5, gate = perf.ranks[r]?.gates > 0;
      // the band's track
      g.strokeStyle = alpha(th.text, 0.06);
      g.lineWidth = bw * 0.3;
      g.beginPath();
      g.arc(cx, cy, rp, 0, Math.PI * 2);
      g.stroke();
      for (const [p0, p1, cls] of phases[r]) {
        if (p1 < a || p0 > b) continue;
        const tone = th[PHASE_TONE[cls]] as string;
        let s0 = p0;
        if (cls === "ar") {
          const rel = releaseAt(r, p0);
          if (rel != null && rel - p0 > 500) {
            g.setLineDash([2, 2]);
            g.strokeStyle = alpha(th.s2, 0.7);
            g.lineWidth = 1;
            arc(rp, p0, rel);
            g.stroke();
            g.setLineDash([]);
            s0 = rel;
          }
        }
        g.strokeStyle = alpha(tone, cls === "data" && gate ? 0.9 : 0.6);
        g.lineWidth = bw * 0.3;
        arc(rp, s0, p1);
        g.stroke();
      }
      // the ops as radial ticks inside the phase arc
      const sl = t.ranks[r].threads[0].slices, ticks = new Map<string, Path2D>();
      for (const s of sl) {
        if (s[2] < 1 || s[2] > 2 || s[0] < a || s[0] > b || s[1] < P / 4000) continue;
        const name = t.names[s[3]], cls = classOf(name), [tone, ink] = traceInk(th, r, 0, s, name, cls);
        const len = Math.min(1, Math.log10(1 + s[1] / 50) / 2.5) * bw * 0.4, th0 = ang(s[0]);
        const key = `${tone}|${Math.round(ink * 10)}`;
        let path = ticks.get(key);
        if (!path) ticks.set(key, (path = new Path2D()));
        path.moveTo(cx + Math.cos(th0) * rt, cy + Math.sin(th0) * rt);
        path.lineTo(cx + Math.cos(th0) * (rt - len), cy + Math.sin(th0) * (rt - len));
      }
      g.lineWidth = 0.6;
      for (const [key, path] of ticks) {
        const [tone, ink] = key.split("|");
        g.strokeStyle = alpha(tone, Number(ink) / 10);
        g.stroke(path);
      }
      this.label(`R${r}`, cx - 4, cy - rp, gate ? th.alert : alpha(th.text, 0.6), 6, "right", 1, true, 600);
    }
    // the release line where the last rank arrives, and a fan from the late rank's gap to its tag
    const c = perf.colls.find((x) => x.arr.some((v) => v >= a && v <= b) && x.release - Math.min(...x.arr) > 2000);
    if (c) {
      const tr = ang(c.release), inner = R - n * bw, gr = R - c.gate * bw - bw * 0.22;
      g.strokeStyle = th.alert;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(tr) * (inner + 2), cy + Math.sin(tr) * (inner + 2));
      g.lineTo(cx + Math.cos(tr) * (R + 8), cy + Math.sin(tr) * (R + 8));
      g.stroke();
      const first = Math.min(...c.arr.filter((_, r) => r !== c.gate));
      g.strokeStyle = th.alert;
      g.lineWidth = 2;
      arc(gr - bw * 0.2, first, c.release);
      g.stroke();
      const tx = cx + R + 18, ty = cy + R * 0.55;
      g.lineWidth = 0.75;
      for (let i = 0; i <= 4; i++) {
        const ta = ang(first + ((c.release - first) * i) / 4);
        g.strokeStyle = alpha(th.alert, 0.25 + i * 0.12);
        g.beginPath();
        g.moveTo(cx + Math.cos(ta) * (gr - bw * 0.2), cy + Math.sin(ta) * (gr - bw * 0.2));
        g.lineTo(tx - 4, ty);
        g.stroke();
      }
      const text = `R${c.gate} LATE +${fmtTime(c.release - first)}`;
      g.fillStyle = th.alert;
      g.fillRect(tx - 4, ty - 5, text.length * 4.6 + 8, 10);
      this.label(text, tx, ty, th.void, 7, "left", 1, true, 600);
    }
    // the step's time in the middle over a dim copy offset behind it
    const big = fmtTime(P);
    this.label(big, cx + 1.5, cy + 1.5, alpha(th.text, 0.18), 12, "center", 1, true, 300);
    this.label(big, cx, cy, th.text, 12, "center", 1, true, 300);
    this.label(`STEP ${t.meta.steps[0] + k}`, cx, cy - 12, alpha(th.text, 0.55), 6, "center");
    const w = perf.ranks.map((q) => q.wait[k] ?? 0).reduce((u, v) => u + v, 0) / n;
    this.label(`WAIT ${fmtTime(w)}`, cx, cy + 11, alpha(th.s2, 0.9), 6, "center");
  }
}

/* roofline --------------------------------------------------------------------------------------------------- */

interface Pt { name: string; shape: string; ai: number; gf: number; n: number; mean: number; flops: number; bytes: number; ids: string[]; durs: number[] }

export class Roofline extends AxCanvas {
  pts: Pt[] = [];
  private pad = { l: 34, r: 10, t: 10, b: 18 };

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!id.startsWith("roof:") || !this.isConnected) return null;
      const p = this.pts.find((x) => `roof:${x.name}:${x.shape}` === id);
      if (!p) return null;
      const rc = this.cv.getBoundingClientRect();
      const q: Spot = { x: rc.left + this.X(p.ai), y: rc.top + this.Y(p.gf), r: 1.6 + Math.min(4, Math.log10(p.n + 1) * 1.4) + 1, kind: "point" };
      return within(this, q) ? q : null;
    });
    this.cv.addEventListener("click", () => {
      const p = this.nearest();
      hub.select(p ? p.ids.slice(0, 1) : []);
      this.dispatchEvent(new CustomEvent("pick", { detail: p ? p.ids[0] : null }));
    });
  }

  /** Arithmetic intensity on a log axis from 10^-0.5 to 10^3 FLOP/byte. */
  private X(ai: number) {
    return log10([-0.5, 3], [this.pad.l, this.w - this.pad.r])(ai);
  }

  /** Throughput on a log axis from 1 to 10^3.5 GFLOP/s. */
  private Y(gf: number) {
    return log10([0, 3.5], [this.h - this.pad.b, this.pad.t])(gf);
  }

  private nearest() {
    if (!this.hover) return null;
    let best: Pt | null = null, bd = 12;
    for (const p of this.pts) {
      const d = Math.hypot(this.X(p.ai) - this.hover.x, this.Y(p.gf) - this.hover.y);
      if (d < bd) (bd = d), (best = p);
    }
    return best;
  }

  protected draw(th: Theme) {
    const g = this.g;
    const L = this.pad.l, R = this.w - this.pad.r, T = this.pad.t, B = this.h - this.pad.b;
    // decades get solid rules, the 2x and 5x steps inside them dotted ones
    for (let e = -1; e <= 3; e++)
      for (const k of [2, 5]) {
        const v = k * 10 ** e;
        const y = this.Y(v), x = this.X(v);
        if (y > T && y < B) this.hair(L, y, R, y, alpha(th.text, 0.1), 1, [1, 3]);
        if (x > L && x < R) this.hair(x, T, x, B, alpha(th.text, 0.1), 1, [1, 3]);
      }
    for (let e = 0; e <= 3; e++) {
      const y = this.Y(10 ** e);
      this.hair(L, y, R, y, alpha(th.text, 0.22), 1);
      this.label(["1G", "10G", "100G", "1T"][e], L - 4, y, alpha(th.text, 0.6), 7.5, "right");
    }
    for (let e = 0; e <= 3; e++) {
      const x = this.X(10 ** e);
      this.hair(x, T, x, B, alpha(th.text, 0.22), 1);
      this.label(String(10 ** e), x, B + 8, alpha(th.text, 0.6), 7.5, "center");
    }
    this.hair(L, B, R, B, alpha(th.text, 0.4), 1);
    this.hair(L, T, L, B, alpha(th.text, 0.4), 1);
    this.label("FLOP/BYTE", R - 2, B - 6, alpha(th.text, 0.45), 7, "right");
    this.label("FLOP/S", L - 30, T - 3, alpha(th.text, 0.35), 7);
    const ridge = M1PRO.flops / M1PRO.bw, peak = M1PRO.flops / 1e9;
    const roofY = (ai: number, k: number) => this.Y(Math.min(peak, (ai * M1PRO.bw) / 1e9) * k);
    const x0 = this.X(0.32), xr = this.X(ridge);
    // the regions under the roof: graded fills that brighten toward the roof, one tint for memory-bound and one for
    // compute-bound intensity
    for (const [xa, xb, tone] of [[x0, xr, th.s2], [xr, R, th.s3]] as [number, number, string][]) {
      const path = new Path2D();
      path.moveTo(xa, B);
      for (let x = xa; x <= xb; x += 2) path.lineTo(x, roofY(10 ** (-0.5 + ((x - L) / (R - L)) * 3.5), 1));
      path.lineTo(xb, B);
      path.closePath();
      const gr = g.createLinearGradient(0, this.Y(peak), 0, B);
      gr.addColorStop(0, alpha(tone, 0.12));
      gr.addColorStop(1, alpha(tone, 0));
      g.fillStyle = gr;
      g.fill(path);
    }
    // the roof and two dimmer roofs under it, at half and a tenth of the peak
    for (const [k, w, a, dash] of [[1, 1.2, 0.85, []], [0.5, 1, 0.4, [3, 2]], [0.1, 1, 0.25, [1, 2]]] as [number, number, number, number[]][]) {
      const roof = new Path2D();
      roof.moveTo(x0, roofY(0.32, k));
      roof.lineTo(xr, roofY(ridge, k));
      roof.lineTo(R, roofY(ridge, k));
      g.setLineDash(dash);
      this.line(roof, th.warn, w, a);
      g.setLineDash([]);
      if (k < 1) this.label(`${k * 100}%`, R - 2, roofY(ridge, k) - 5, alpha(th.warn, a + 0.2), 6.5, "right");
    }
    this.hair(xr, roofY(ridge, 1), xr, B, th.warn, 0.3, [1, 3]);
    this.label(`RIDGE ${ridge.toFixed(1)}`, xr + 3, B - 6, alpha(th.warn, 0.6), 6.5);
    this.label(`${M1PRO.label} 1.5 TF ASSUMED · 200 GB/S`, R - 2, this.Y(peak) + 7, alpha(th.warn, 0.85), 7, "right");
    this.label("P = MIN(π, β·I)", x0 + 4, roofY(0.32, 1) - 8, alpha(th.warn, 0.5), 6.5);
    const ink = (p: Pt) => th[OP_TONE[classOf(p.name)] ?? "s2"] as string;
    // every call as a faint point at its own rate, so each op reads as a cloud whose density counts its calls
    this.blend(() => {
      for (const p of this.pts) {
        g.fillStyle = alpha(ink(p), 0.1);
        const x = this.X(p.ai);
        for (const d of p.durs) {
          const y = this.Y(p.flops / (d * 1e-6) / 1e9);
          g.fillRect(x - 0.75 + ((d * 7919) % 5) - 2, y - 0.75, 1.5, 1.5);
        }
      }
    });
    const hov = this.nearest();
    const total = (p: Pt) => p.mean * p.n;
    const heavy = [...this.pts].sort((u, v) => total(v) - total(u));
    const all = heavy.reduce((u, p) => u + total(p), 0);
    for (const p of this.pts) {
      const x = this.X(p.ai), y = this.Y(p.gf);
      const on = hub.isLit(`roof:${p.name}:${p.shape}`) || p.ids.some((id) => hub.isLit(id));
      // size follows the op's total time, brightness its call count
      const r = 1.5 + Math.log10(1 + total(p) / 1000) * 2.2;
      g.fillStyle = alpha(ink(p), on ? 0.9 : 0.15 + Math.min(0.55, Math.log10(p.n + 1) * 0.22));
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = alpha(ink(p), 0.8);
      g.lineWidth = 0.75;
      g.stroke();
      if (on || p === hov) {
        // a bracket marker: four corners around the point
        const q = r + 4;
        g.strokeStyle = th.text;
        g.lineWidth = 1;
        g.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          g.moveTo(x + sx * q, y + sy * (q - 3));
          g.lineTo(x + sx * q, y + sy * q);
          g.lineTo(x + sx * (q - 3), y + sy * q);
        }
        g.stroke();
      }
    }
    // the five heaviest ops on leaders from a stack of tags in the empty corner above the roof's slope
    heavy.slice(0, 5).forEach((p, i) => {
      const x = this.X(p.ai), y = this.Y(p.gf), ty = T + 12 + i * 10, tx = L + 6;
      const text = `${p.name.replace("aten::", "").replace(/^_scaled_dot_product_flash_attention_for_cpu/, "sdpa")} ${Math.round((total(p) / all) * 100)}%`;
      const ex = tx + text.length * 4.3 + 4;
      g.strokeStyle = alpha(th.text, i ? 0.35 : 0.7);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ex, ty);
      g.lineTo(ex + 5, ty);
      g.stroke();
      g.lineWidth = 0.75;
      g.beginPath();
      g.moveTo(ex + 5, ty);
      g.lineTo(x - (y - ty) * 0.3, ty);
      g.lineTo(x, y);
      g.stroke();
      this.label(text, tx, ty, i ? alpha(th.text, 0.6) : th.text, 6.5);
      if (!i) {
        g.fillStyle = th.alert;
        g.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    });
    this.label(`FIG P4 · ${fmt(this.pts.reduce((u, p) => u + p.n, 0))} CALLS · ${this.pts.length} SHAPES`, L + 4, B - 6, alpha(th.text, 0.35), 6);
    if (hov) {
      const roofAt = Math.min(M1PRO.flops, hov.ai * M1PRO.bw);
      const rc = this.cv.getBoundingClientRect();
      showCard(this, {
        tone: th[OP_TONE[classOf(hov.name)] ?? "s2"] as string,
        chip: `${hov.n}×`,
        right: `${fmtTime(hov.mean)} MEAN`,
        title: hov.name.replace("aten::", ""),
        rows: [
          ["SHAPE", hov.shape.replace(/^\[|\]$/g, "").slice(0, 40)],
          ["RATE", `${fmt(hov.gf, 1)} GFLOP/S`],
          ["AI", `${hov.ai.toFixed(1)} FLOP/B`],
          ["BOUND", hov.ai * M1PRO.bw < M1PRO.flops ? "MEMORY" : "COMPUTE"],
        ],
        meter: (hov.gf * 1e9) / roofAt,
      }, rc.left + this.X(hov.ai), rc.top + this.Y(hov.gf));
    } else hideCard(this);
  }
}

function roofPoints(): Pt[] {
  const t = perf.t!;
  const m = new Map<string, Pt>();
  t.ranks.forEach((rk, r) =>
    rk.threads.forEach((thd, ti) =>
      thd.slices.forEach((s, i) => {
        const name = t.names[s[3]];
        const a = s[4] >= 0 ? t.args[s[4]] : undefined;
        const w = work(name, a);
        if (!w || s[1] < 2) return;
        const shape = JSON.stringify((a!["Input Dims"] as number[][]).filter((x) => x.length)).replace(/"/g, "");
        const k = `${name}|${shape}`;
        const p = m.get(k) ?? { name, shape, ai: w.flops / w.bytes, gf: 0, n: 0, mean: 0, flops: w.flops, bytes: w.bytes, ids: [], durs: [] };
        p.n++;
        p.durs.push(s[1]);
        p.mean += s[1];
        if (p.ids.length < 6) p.ids.push(ID(r, ti, i));
        m.set(k, p);
      }),
    ),
  );
  return [...m.values()].map((p) => ((p.mean /= p.n), (p.gf = p.flops / (p.mean * 1e-6) / 1e9), p));
}

/* analyst jobs ----------------------------------------------------------------------------------------------- */

function perfJobs(roof: Pt[]): Job[] {
  const t = perf.t!;
  const N = t.names;
  const jobs: Job[] = [];
  const short = (n: string) => n.replace("aten::", "");

  jobs.push({
    id: "late", label: "collective arrival skew",
    run: function* () {
      const out: Finding[] = [];
      const per: { r: number; i: number; s: Slice }[][] = t.ranks.map((rk, r) => rk.threads[0].slices.map((s, i) => ({ r, i, s })).filter((x) => N[x.s[3]] === "allreduce:bucket0"));
      const steps = Math.min(...per.map((p) => p.length));
      const late: Record<number, number[]> = {};
      const ev: string[] = [];
      const dataIds: Record<number, string[]> = {};
      for (let k = 0; k < steps; k++) {
        const starts = per.map((p) => p[k].s[0]);
        const lastR = starts.indexOf(Math.max(...starts));
        const others = starts.filter((_, r) => r !== lastR);
        (late[lastR] ??= []).push(Math.max(...starts) - Math.min(...others));
        per.forEach((p, r) => r !== lastR && ev.push(ID(r, 0, p[k].i)));
        const data = t.ranks[lastR].threads[0].slices.findIndex((s) => N[s[3]] === "data" && s[0] < per[lastR][k].s[0] && s[0] > per[lastR][k].s[0] - 4e5);
        if (data >= 0) (dataIds[lastR] ??= []).push(ID(lastR, 0, data));
        yield (k + 1) / steps;
      }
      for (const [r, ds] of Object.entries(late)) {
        if (ds.length < 2) continue;
        const mean = ds.reduce((a, b) => a + b, 0) / ds.length;
        if (mean < 5000) continue;
        const di = dataIds[Number(r)] ?? [];
        const dataDur = di.map((id) => { const [rr, tt, ii] = id.slice(6).split(":").map(Number); return slice(rr, tt, ii)[1]; });
        out.push({
          id: `late:${r}`, art: "late", job: "collective arrival skew", severity: "alert", title: `Rank ${r} gates every all-reduce`, metric: `+${fmtTime(mean)}`, where: `R${r} · bucket 0`,
          facts: [
            ["Arrives last", `${ds.length} of ${steps} steps`],
            ["Lag", `${fmtTime(mean)} after the first rank`],
            ["Before it", dataDur.length ? `data slice, ${fmtTime(dataDur.reduce((a, b) => a + b, 0) / dataDur.length)} mean` : "none found"],
            ["Blocked", `${[0, 1, 2, 3].filter((x) => x !== Number(r)).map((x) => `R${x}`).join(" ")} in gloo:all_reduce`],
          ],
          evidence: [`rank:${r}`, ...di, ...ev.slice(0, 12)], focus: di[0] ?? ev[0],
          notes: Object.fromEntries(di.map((id) => [id, `LATE +${fmtTime(mean)}`])),
        });
      }
      return out;
    },
  });

  jobs.push({
    id: "barrier", label: "barrier stalls",
    run: function* () {
      const out: Finding[] = [];
      const long: { r: number; t: number; i: number; s: Slice }[] = [];
      t.ranks.forEach((rk, r) => rk.threads.forEach((thd, ti) => thd.slices.forEach((s, i) => N[s[3]] === "gloo:barrier" && s[1] > 50000 && long.push({ r, t: ti, i, s }))));
      yield 0.6;
      if (!long.length) return out;
      const a = Math.min(...long.map((x) => x.s[0])), b = Math.max(...long.map((x) => x.s[0] + x.s[1]));
      const r0 = t.ranks[0].threads[0].slices;
      let busy = 0, n = 0;
      r0.forEach((s) => s[2] === 0 && s[0] >= a && s[0] < b && ((busy += s[1]), n++));
      const ranks = [...new Set(long.map((x) => x.r))];
      const ids = long.map((x) => ID(x.r, x.t, x.i));
      out.push({
        id: "barrier", art: "barrier", job: "barrier stalls", severity: "warn", title: "Eval on rank 0 stalls the job", metric: fmtTime(b - a), where: `${ranks.map((r) => `R${r}`).join(" ")} · S1400`,
        facts: [
          ["Waiting", `${ranks.map((r) => `R${r}`).join(" ")} in gloo:barrier`],
          ["Duration", fmtTime(b - a)],
          ["Rank 0", `${n} top-level ops, ${fmtTime(busy)} busy`],
          ["Work", "eval forward + sample generation"],
        ],
        evidence: ids, focus: ids[0], notes: Object.fromEntries(ids.map((id) => [id, "EVAL WAIT"])),
      });
      return out;
    },
  });

  jobs.push({
    id: "hot", label: "self-time ranking",
    run: function* () {
      yield 0.5;
      const top = perf.ops.slice(0, 5);
      const share = top.reduce((a, b) => a + b.share, 0);
      return [{
        id: "hot", art: "hot", job: "self-time ranking", severity: "info", title: "Five ops hold most self time", metric: `${Math.round(share * 100)}%`, where: "Σ 4 ranks",
        facts: top.map((o) => [short(o.name).slice(0, 26), `${Math.round(o.share * 100)}% · ${fmtTime(o.self)}`] as [string, string]),
        evidence: top.map((o) => `op:${o.name}`), notes: Object.fromEntries(top.map((o) => [`op:${o.name}`, "HOT"])),
      }];
    },
  });

  jobs.push({
    id: "tiny", label: "dispatch overhead",
    run: function* () {
      let n = 0, sum = 0, all = 0;
      t.ranks.forEach((rk) => rk.threads[0].slices.forEach((s) => {
        if (s[5]) return;
        all++;
        if (s[1] < 10 && s[2] >= 1) (n++), (sum += s[1]);
      }));
      yield 0.7;
      const names = perf.ops.filter((o) => o.mean < 10 && o.calls > 200).slice(0, 4);
      return [{
        id: "tiny", art: "tiny", job: "dispatch overhead", severity: "info", title: "Many sub-10 µs ops", metric: fmt(n), where: "main threads",
        facts: [
          ["Under 10 µs", `${fmt(n)} of ${fmt(all)} op slices`],
          ["Total", fmtTime(sum)],
          ["Most common", names.map((o) => short(o.name)).join(", ")],
        ],
        evidence: names.map((o) => `op:${o.name}`), notes: Object.fromEntries(names.map((o) => [`op:${o.name}`, "TINY"])),
      }];
    },
  });

  jobs.push({
    id: "bw", label: "all-reduce bandwidth",
    run: function* () {
      const out: Finding[] = [];
      const ds: number[] = [];
      const ids: string[] = [];
      t.ranks.forEach((rk, r) => rk.threads.forEach((thd, ti) => thd.slices.forEach((s, i) => {
        if (N[s[3]] === "gloo:all_reduce" && s[1] < 8000) ds.push(s[1]), ids.push(ID(r, ti, i));
      })));
      yield 0.6;
      ds.sort((a, b) => a - b);
      const med = ds[ds.length >> 1];
      const bytes = (perf.buckets[1] ?? 296640) * 4;
      const n = t.ranks.length;
      const bus = (bytes * 2 * (n - 1)) / n / (med * 1e-6) / 1e9;
      out.push({
        id: "bw", art: "bw", job: "all-reduce bandwidth", severity: "info", title: "Loopback all-reduce bandwidth", metric: `${bus.toFixed(2)} GB/s`, where: "gloo · loopback",
        facts: [
          ["Bucket", `${fmt(bytes / 1e6, 2)} MB`],
          ["Median time", `${fmtTime(med)} with no late rank`],
          ["Bus bandwidth", `${bus.toFixed(2)} GB/s, ring 2(n−1)/n`],
          ["H100 NVLink", `~450 GB/s, ${Math.round(450 / bus)}× (modeled)`],
        ],
        evidence: ids.slice(0, 8),
      });
      return out;
    },
  });

  jobs.push({
    id: "gemm", label: "GEMM efficiency",
    run: function* () {
      const g = roof.filter((p) => !p.name.includes("scaled"));
      yield 0.5;
      if (!g.length) return [];
      const tot = g.reduce((a, p) => a + p.flops * p.n, 0), time = g.reduce((a, p) => a + p.mean * p.n, 0);
      const gf = tot / (time * 1e-6) / 1e9;
      const best = [...g].sort((a, b) => b.gf - a.gf)[0], worst = [...g].sort((a, b) => a.gf - b.gf)[0];
      const h = (tot / Math.max(1, t.ranks.length)) / H100.tf32 + g.reduce((a, p) => a + p.n, 0) / t.ranks.length * H100.launch;
      return [{
        id: "gemm", art: "gemm", job: "GEMM efficiency", severity: "info", title: "GEMMs run at a fraction of roof", metric: `${fmt(gf, 0)} GF/s`, where: "addmm · mm · bmm",
        facts: [
          ["Calls", fmt(g.reduce((a, p) => a + p.n, 0))],
          ["Sustained", `${fmt(gf, 0)} GFLOP/s, ${Math.round((gf * 1e9 / M1PRO.flops) * 100)}% of assumed 1.5 TF`],
          ["Best / worst", `${fmt(best.gf, 0)} / ${fmt(worst.gf, 1)} GFLOP/s`],
          ["H100 TF32", `${fmtTime(h * 1e6)} per rank (modeled)`],
        ],
        evidence: [`roof:${best.name}:${best.shape}`, `roof:${worst.name}:${worst.shape}`],
      }];
    },
  });

  return jobs;
}

/* finding diagrams ------------------------------------------------------------------------------------------- */

const ART_W = 88;

function perfArt(roof: Pt[]): Record<string, ArtPainter> {
  const t = perf.t!, R = t.ranks.length;
  const colls = perf.colls.filter((c) => c.name === "allreduce:bucket0" && c.release - Math.min(...c.arr) > 5000);
  // each rank's mean arrival after the first rank, in ms
  const lag = t.ranks.map((_, r) => colls.reduce((a, c) => a + c.arr[r] - Math.min(...c.arr), 0) / Math.max(1, colls.length) / 1000);
  const hist = new Array(24).fill(0);
  for (const rk of t.ranks) for (const s of rk.threads[0].slices) if (!s[5] && s[2] >= 1) hist[Math.min(23, Math.floor((Math.log10(Math.max(1, s[1])) / 5) * 24))]++;
  const long = t.ranks.map((rk) => rk.threads.flatMap((x) => x.slices).find((s) => t.names[s[3]] === "gloo:barrier" && s[1] > 50000));
  const a0 = Math.min(...long.filter((s) => s).map((s) => s![0])), b0 = Math.max(...long.filter((s) => s).map((s) => s![0] + s![1]));
  const busy = t.ranks[0].threads[0].slices.filter((s) => s[2] === 0 && s[0] >= a0 && s[0] < b0);
  const row = (o: number, i: number) => [lerp(2, 6, o) + i * lerp(5, 11, o), lerp(3, 6, o)] as const;

  return {
    // each rank's arrival at the all-reduce, and the release that the last one sets
    late: painter((g, o, k, th) => {
      const m = Math.max(...lag), gate = lag.indexOf(m), x0 = lerp(1, 18, o), x1 = lerp(60, 140, o), u = out3(seg(k, 0, 0.8));
      lag.forEach((v, r) => {
        const [y, h] = row(o, r), x = x0 + (0.2 + 0.8 * (v / m) * u) * (x1 - x0);
        g.fillStyle = r === gate ? th.alert : alpha(th.text, 0.55);
        g.fillRect(x0, y, x - x0, h);
        if (r !== gate) {
          g.fillStyle = hatchPattern(g, th.alert, 2);
          g.fillRect(x, y, x0 + (0.2 + 0.8 * u) * (x1 - x0) - x, h);
        }
        faded(g, artOnly(o), () => txt(g, th, `R${r}`, 2, y + h / 2 + 0.5, r === gate ? th.alert : alpha(th.text, 0.5)));
      });
      if (k > 0.7) stroke(g, th.text, 1, [x1 + 1, lerp(1, 3, o), x1 + 1, lerp(21, 48, o)]);
      faded(g, glyphOnly(o), () => where(g, th, `R${gate}`, 66, 11, th.alert));
    }, ART_W),

    // rank 0's work during its eval, over the ranks that wait in the barrier
    barrier: painter((g, o, k, th, f) => {
      const x0 = lerp(1, 18, o), x1 = lerp(60, 146, o), X = (v: number) => x0 + Math.min(1, (v - a0) / (b0 - a0)) * (x1 - x0), u = x0 + out3(k) * (x1 - x0);
      for (let r = 0; r < R; r++) {
        const [y, h] = row(o, r);
        g.fillStyle = r ? hatchPattern(g, th.warn, 2) : alpha(th.text, 0.12);
        g.fillRect(x0, y, (r ? u : x1) - x0, h);
        if (r) stroke(g, alpha(th.warn, 0.7), 0.8, [x0, y + h, u, y + h]);
        faded(g, artOnly(o), () => txt(g, th, `R${r}`, 2, y + h / 2 + 0.5, r ? th.warn : alpha(th.text, 0.6)));
      }
      const [y, h] = row(o, 0);
      g.fillStyle = th.text;
      for (const s of busy) if (X(s[0]) < u) g.fillRect(X(s[0]), y, Math.max(0.6, X(s[0] + s[1]) - X(s[0]) - 0.3), h);
      faded(g, glyphOnly(o), () => where(g, th, (f.where ?? "").replace(/ · .*/, "").replace(/^(R\d).*(R\d)$/, "$1-3"), 66, 11, th.warn));
    }, ART_W),

    // the five ops as a share of all self time, in the tones of their classes
    hot: painter((g, o, k, th) => {
      const x0 = lerp(1, 4, o), w = lerp(84, 142, o), y = lerp(6, 8, o), h = lerp(10, 14, o);
      g.fillStyle = alpha(th.text, 0.1);
      g.fillRect(x0, y, w, h);
      let x = x0;
      perf.ops.slice(0, 5).forEach((op, i) => {
        const bw = op.share * w;
        const c = th[OP_TONE[op.cls] ?? "s2"] as string;
        if (k > i / 6) {
          g.fillStyle = alpha(c, 0.75 - i * 0.07);
          g.fillRect(x, y, bw - 1, h);
          g.fillStyle = c;
          g.fillRect(x, y, bw - 1, lerp(1.2, 1.6, o));
        }
        faded(g, artOnly(o), () => {
          const ly = 30 + (i % 3) * 9, lx = i < 3 ? 4 : 78;
          g.fillStyle = c;
          g.fillRect(lx, ly - 2, 4, 4);
          txt(g, th, `${Math.round(op.share * 100)}% ${op.name.replace(/^aten::|^autograd::engine::evaluate_function: /, "").replace(/^_?scaled_dot_product_flash_attention_for_cpu/, "sdpa").slice(0, 9)}`, lx + 7, ly, alpha(th.text, 0.7), 7);
        });
        x += bw;
      });
    }, ART_W),

    // op durations on a log scale, with the ones under 10 µs lit
    tiny: painter((g, o, k, th, f) => {
      const m = Math.max(...hist), x0 = lerp(1, 4, o), w = lerp(60, 142, o) / 24, by = lerp(20, 42, o), hh = lerp(17, 36, o), u = out3(k);
      hist.forEach((n, i) => {
        const lit = (i + 1) / 24 <= 1 / 5 + 1e-6, h = Math.max(0.8, Math.sqrt(n / m) * hh * u);
        g.fillStyle = lit ? th.accent : alpha(th.text, 0.3);
        g.fillRect(x0 + i * w, by - h, w - lerp(0.7, 1.4, o), h);
      });
      const x = x0 + 24 * w * 0.2;
      stroke(g, alpha(th.text, 0.6), 0.8, [x, lerp(2, 4, o), x, by + 1]);
      faded(g, glyphOnly(o), () => txt(g, th, "<10µs", 64, 11, alpha(th.text, 0.6), 8));
      faded(g, artOnly(o), () => ["1µs", "10", "100", "1ms", "10", "100"].forEach((s, i) => txt(g, th, s, x0 + (24 * w * i) / 5, 49, alpha(th.text, 0.5), 7, i === 0 ? "left" : i === 5 ? "right" : "center")));
    }, ART_W),

    // the loopback ring against NVLink on a log scale from 0.1 to 1,000 GB/s
    bw: painter((g, o, k, th, f) => {
      const v = parseFloat(f.metric ?? "0"), x0 = lerp(1, 4, o), x1 = lerp(84, 144, o), y = lerp(13, 26, o), X = (b: number) => x0 + ((Math.log10(b) + 1) / 4) * (x1 - x0);
      stroke(g, alpha(th.text, 0.3), 1, [x0, y + 0.5, x1, y + 0.5]);
      for (let d = 0; d <= 4; d++) for (let j = 1; j < (d < 4 ? 10 : 2); j++) {
        const x = X(10 ** (d - 1) * j);
        stroke(g, alpha(th.text, j === 1 ? 0.55 : 0.25), 0.7, [x, y, x, y + (j === 1 ? 5 : 2.5)]);
      }
      g.fillStyle = th.accent;
      g.fillRect(x0, y - lerp(5, 8, o), (X(v) - x0) * out3(k), lerp(4, 6, o));
      g.setLineDash([2, 2]);
      stroke(g, alpha(th.text, 0.5), 1, [X(v) + 2, y - lerp(3, 5, o), X(450), y - lerp(3, 5, o)]);
      g.setLineDash([]);
      stroke(g, th.s2, 1.6, [X(450), y - lerp(8, 12, o), X(450), y + 1]);
      faded(g, artOnly(o), () => {
        txt(g, th, "LOOPBACK", x0, 9, th.text);
        txt(g, th, "NVLINK", x1, 9, th.s2, 7.5, "right");
        ["0.1", "1", "10", "100", "1T"].forEach((s, i) => txt(g, th, s, x0 + ((x1 - x0) * i) / 4, 41, alpha(th.text, 0.5), 7, i === 0 ? "left" : i === 4 ? "right" : "center"));
      });
    }, ART_W),

    // the matmuls under the roofline
    gemm: painter((g, o, k, th) => {
      const x0 = lerp(1, 4, o), x1 = lerp(84, 144, o), y0 = lerp(2, 5, o), y1 = lerp(20, 47, o);
      const X = (ai: number) => x0 + (Math.log10(ai / 0.5) / Math.log10(400)) * (x1 - x0), Y = (gf: number) => y1 - (Math.log10(Math.max(5, gf) / 5) / Math.log10(400)) * (y1 - y0);
      const ridge = M1PRO.flops / M1PRO.bw;
      stroke(g, th.warn, 1, [X(0.5), Y((M1PRO.bw * 0.5) / 1e9), X(ridge), Y(M1PRO.flops / 1e9), x1, Y(M1PRO.flops / 1e9)]);
      const pts = roof.filter((p) => !p.name.includes("scaled")), n = Math.ceil(pts.length * out3(k));
      g.fillStyle = alpha(th.s3, 0.55);
      for (const p of pts.slice(0, n)) g.fillRect(X(p.ai) - 0.7, Y(p.gf) - 0.7, 1.4, 1.4);
      faded(g, artOnly(o), () => txt(g, th, "1.5 TF ROOF", x0 + 18, y0 + 3, th.warn, 7));
    }, ART_W),
  };
}

/* page ------------------------------------------------------------------------------------------------------- */

export async function loadPerf() {
  if (perf.t) return;
  const [t, tr] = await Promise.all([fetch("./data/trace.json").then((r) => r.json()), fetch("./data/train.json").then((r) => r.json())]);
  perf.t = t;
  perf.buckets = tr.meta.buckets;
  prep(t);
}

export function definePerf() {
  for (const [n, c] of [["pf-trace", TraceView], ["pf-overview", TraceOverview], ["pf-roof", Roofline], ["pf-dial", StepDial]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

export function mountPerf(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const t = perf.t!;
  stage.innerHTML = `
    <ax-split id="pf-left" dir="col" sizes="62,38">
      <ax-panel code="P1" title="Trace" sub="Timeline" id="pf-trace-panel">
        <pf-overview style="flex:0 0 34px"></pf-overview>
        <pf-trace class="fill"></pf-trace>
      </ax-panel>
      <ax-split id="pf-bottom" dir="row" sizes="40,28,32">
        <ax-panel code="P2" title="Ops" sub="Self time" foldable>
          <ax-table id="pf-ops" class="fill"></ax-table>
        </ax-panel>
        <ax-panel code="P3" id="pf-side" stacked></ax-panel>
        <ax-panel code="P4" title="Roofline" sub="Measured" foldable>
          <pf-roof class="fill"></pf-roof>
        </ax-panel>
      </ax-split>
    </ax-split>`;
  const insightsEl = el("div", "pf-insights");
  const issues = document.createElement("ax-issues") as AxIssues;
  issues.style.setProperty("--art-w", `${ART_W}px`);
  insightsEl.append(issues);
  insightsEl.append(rankLedger());
  const detailEl = el("div", "pf-detail");
  detailEl.id = "pf-detail";
  const sideTabs = panelTabs(stage.querySelector<HTMLElement>("#pf-side")!, [
    { key: "insights", label: "Insights", node: insightsEl, count: true },
    { key: "slice", label: "Slice", node: detailEl },
  ]);
  const span = perf.span[1] - perf.span[0];
  ctx.innerHTML = "";
  for (const [k, v] of [["TRACE", `steps ${t.meta.steps[0]}–${t.meta.steps[1] - 1}`], ["SPAN", fmtTime(span)], ["SLICES", fmt(t.ranks.reduce((a, r) => a + r.threads.reduce((b, x) => b + x.slices.length, 0), 0))], ["TORCH", t.meta.torch]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  const view = stage.querySelector("pf-trace") as TraceView;
  const over = stage.querySelector("pf-overview") as TraceOverview;
  const roof = stage.querySelector("pf-roof") as Roofline;
  over.onView = (v) => view.setView(v);
  view.addEventListener("view", () => over.invalidate());
  roof.pts = roofPoints();
  issues.painters = perfArt(roof.pts);

  const table = stage.querySelector("#pf-ops") as AxTable;
  const cols: Column[] = [
    { key: "name", label: "Op", type: "id" },
    { key: "calls", label: "Calls", type: "num" },
    { key: "selfMs", label: "Self", type: "num", decimals: 1, unit: "ms", bar: true },
    { key: "hist", label: "Call time", type: "comb" },
    { key: "ranks", label: "R0–3", type: "dots" },
    { key: "share", label: "Share", type: "seg", warn: 0.6, alert: 0.85 },
  ];
  table.columns = cols;
  const rows = perf.ops.slice(0, 60).map((o) => {
    // each rank's self time in the op against the rank with the most, so a rank that does more of it stands out
    const most = Math.max(1e-9, ...o.byRank);
    return { ...o, name: o.name.replace(/^autograd::engine::evaluate_function: /, "⟵ ").replace(/^aten::/, "").replace(/^_scaled_dot_product_flash_attention_for_cpu/, "sdpa"), full: o.name, selfMs: o.self / 1000, meanUs: o.mean, share: Math.min(1, o.share * 4), ranks: o.byRank.map((v) => (v / most) ** 3) };
  });
  table.rows = rows;
  table.addEventListener("select", (e) => {
    const r = (e as CustomEvent).detail as (typeof rows)[number] | null;
    if (r) hub.select([`op:${r.full}`]);
  });
  table.addEventListener("pointerover", (e) => {
    const tr = (e.target as Element).closest("tr");
    const i = tr ? (tr as HTMLTableRowElement).sectionRowIndex : -1;
    const r = tr && tr.parentElement?.tagName === "TBODY" ? (table as any).view?.[i] : null;
    hub.setHover(r ? `op:${r.full}` : null);
  });
  table.addEventListener("pointerleave", () => hub.setHover(null));
  hub.anchor((id) => {
    if (!id.startsWith("op:")) return null;
    const idx = ((table as any).view as typeof rows | undefined)?.findIndex((r) => r.full === id.slice(3)) ?? -1;
    if (idx < 0) return null;
    const tr = table.querySelectorAll("tbody tr")[idx] as HTMLElement | undefined;
    if (!tr) return null;
    const rc = tr.getBoundingClientRect();
    const p: Spot = { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2, w: rc.width, h: rc.height, kind: "row" };
    return within(table, p) ? p : null;
  });
  table.decorate = (r, tr) => {
    const id = `op:${(r as (typeof rows)[number]).full}`;
    tr.classList.toggle("is-lit", hub.isLit(id));
    const cls = (r as (typeof rows)[number]).cls;
    tr.dataset.cls = cls;
    tr.style.setProperty("--op", `var(--ax-${OP_TONE[cls] ?? "s2"})`);
    markRow(tr, id);
  };
  table.redecorate();
  hub.addEventListener("change", () => table.redecorate(), { signal: hub.signal });

  const detail = stage.querySelector("#pf-detail")!;
  const showDetail = () => {
    detail.replaceChildren();
    const s0 = perf.sel;
    if (!s0) {
      const p = el("div", "pf-empty");
      const top = perf.ops[0];
      p.append(kvRow("TOP OP", top.name.replace("aten::", "")), kvRow("SELF", fmtTime(top.self)), kvRow("OPS", fmt(perf.ops.length)), kvRow("RANKS", String(t.ranks.length)));
      detail.append(p);
      return;
    }
    const s = slice(s0.r, s0.t, s0.i);
    const name = t.names[s[3]];
    const a = s[4] >= 0 ? t.args[s[4]] : undefined;
    const w = work(name, a);
    const head = el("div", "pf-name", name);
    detail.append(head);
    detail.append(
      kvRow("RANK / THREAD", `R${s0.r} · ${t.ranks[s0.r].threads[s0.t].name.toUpperCase()}`),
      kvRow("START", fmtTime(s[0] - perf.span[0])),
      kvRow("DURATION", fmtTime(s[1])),
      kvRow("SELF", fmtTime(Math.max(0, perf.self[s0.r][s0.t][s0.i]))),
      kvRow("DEPTH", String(s[2])),
    );
    if (a?.["Input Dims"]) detail.append(kvRow("INPUT DIMS", JSON.stringify(a["Input Dims"]).replace(/"/g, "")));
    if (a?.["Input type"]) detail.append(kvRow("DTYPE", (a["Input type"] as string[]).filter(Boolean).join(" ")));
    if (w) {
      detail.append(el("div", "pf-sep", "MEASURED · M1 PRO"), kvRow("WORK", `${fmt(w.flops / 1e6, 2)} MFLOP · ${fmt(w.bytes / 1e3, 1)} KB`), kvRow("ACHIEVED", `${fmt(w.flops / (s[1] * 1e-6) / 1e9, 1)} GFLOP/s`), kvRow("INTENSITY", `${(w.flops / w.bytes).toFixed(1)} FLOP/B`));
      const hc = Math.max(w.flops / H100.tf32, w.bytes / H100.bw);
      detail.append(el("div", "pf-sep is-model", "MODELED · H100 SXM TF32"), kvRow("BOUND", w.flops / H100.tf32 > w.bytes / H100.bw ? "compute" : "memory"), kvRow("KERNEL", fmtTime(hc * 1e6)), kvRow("+ LAUNCH", fmtTime((hc + H100.launch) * 1e6)), kvRow("SPEEDUP", `${fmt(s[1] / ((hc + H100.launch) * 1e6), 0)}×`));
    }
    const kids = t.ranks[s0.r].threads[s0.t].slices.filter((x) => x[0] >= s[0] && x[0] + x[1] <= s[0] + s[1] && x[2] === s[2] + 1);
    if (kids.length) {
      detail.append(el("div", "pf-sep", `CHILDREN · ${kids.length}`));
      const agg = new Map<string, number>();
      kids.forEach((k) => agg.set(t.names[k[3]], (agg.get(t.names[k[3]]) ?? 0) + k[1]));
      [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([n, d]) => detail.append(kvRow(n.replace("aten::", "").replace("autograd::engine::evaluate_function: ", "⟵ "), `${fmtTime(d)} · ${Math.round((d / s[1]) * 100)}%`)));
    }
  };
  view.addEventListener("pick", () => {
    showDetail();
    if (perf.sel) sideTabs.select("slice");
  });
  let roofView: { before: [number, number]; framed: [number, number] } | null = null;
  roof.addEventListener("pick", (e) => {
    const id = (e as CustomEvent<string | null>).detail;
    if (!id) {
      perf.sel = null;
      // the view goes back to where it was before the roofline framed a slice, unless it has moved since
      if (roofView && perf.view[0] === roofView.framed[0] && perf.view[1] === roofView.framed[1]) view.setView(roofView.before);
      roofView = null;
      view.invalidate();
      showDetail();
      return;
    }
    const [r, ti, i] = id.slice(6).split(":").map(Number);
    const before = roofView?.before ?? ([...perf.view] as [number, number]);
    perf.sel = { r, t: ti, i };
    view.frameSlice(perf.sel);
    roofView = { before, framed: [...perf.view] as [number, number] };
    showDetail();
    sideTabs.select("slice");
  });
  hub.addEventListener("focus", (e) => {
    const id = (e as CustomEvent<string>).detail;
    if (!id.startsWith("slice:")) return;
    const [r, ti, i] = id.slice(6).split(":").map(Number);
    perf.sel = { r, t: ti, i };
    showDetail();
  }, { signal: hub.signal });
  showDetail();
  const first = t.ranks[0].threads[0].slices.findIndex((s) => t.names[s[3]] === "forward");
  const f = slice(0, 0, first);
  view.setView([f[0] - 2000, f[0] + 260000]);
  analyzer.submit(perfJobs(roof.pts));
}

/** Each rank's mean time per step in each phase, in ms, with its wait for the others. */
function rankLedger() {
  const cols = ["data", "fwd", "bwd", "wait", "ar", "opt"], box = el("div", "ledger pf-ranks");
  const row = (cls: string, cells: string[]) => {
    const r = el("div", `ledger__r ${cls}`);
    r.append(...cells.map((c) => el("span", "", c)));
    box.append(r);
    return r;
  };
  row("ledger__h", ["RANK", ...cols.map((c) => (c === "ar" ? "REDUCE" : c.toUpperCase())), "GATES"]);
  const mean = perf.ranks.map((k, r) => {
    const n = k.step.length, wait = k.wait.reduce((a, b) => a + b, 0) / n / 1000;
    const of = (c: string) => phases[r].filter((p) => p[2] === c).reduce((a, p) => a + p[1] - p[0], 0) / n / 1000;
    return cols.map((c) => (c === "wait" ? wait : c === "ar" ? of(c) - wait : of(c)));
  });
  mean.forEach((v, r) => {
    const e = row("", [`R${r}`, ...v.map((x) => x.toFixed(1)), `${perf.ranks[r].gates}/${perf.ranks[r].step.length}`]);
    v.forEach((x, c) => {
      const rest = mean.filter((_, i) => i !== r).map((m) => m[c]).sort((a, b) => a - b);
      if (x > rest[rest.length - 1] * 1.5 && x > 5) e.children[c + 1].className = "is-hot";
    });
    e.dataset.id = `rank:${r}`;
    e.addEventListener("pointerenter", () => hub.setHover(`rank:${r}`));
    e.addEventListener("pointerleave", () => hub.setHover(null));
  });
  return box;
}

function kvRow(k: string, v: string) {
  const r = el("div", "pf-kv");
  r.append(el("span", "pf-kv__k", k), el("span", "pf-kv__v", v));
  return r;
}
