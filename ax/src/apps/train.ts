import { AxCanvas, alpha, el, fmt, signed, onData, setText, store, ticker, type Theme, hub, within, type Spot, type Finding, hideCard, showCard, type Card, cornerMark, noteTag, panelTabs, sevTone, type Analyzer, type Job, cellAt } from "../ax";
import type { AxStat } from "../ax/type";
import type { AxRings } from "../ax/dense";
import { CAUSE, CAUSE_TONE, EVERY, N, RACKS, S as FS, getFleet, gpuCard, lvl, rackPool, rgb } from "./fleet";

interface RankCols {
  t0: number[]; t1: number[]; data: number[]; fwd: number[]; bwd: number[]; opt: number[];
  loss: number[]; gloss: number[]; gnorm: number[]; lr: number[]; rss: number[]; ar: number[][];
}
interface Ev { step: number; kind: "eval" | "ckpt"; val?: number; dur: number; sample?: string; bytes?: number }
export interface TrainData {
  meta: { world: number; layers: number; dim: number; heads: number; ctx: number; batch: number; steps: number; lr: number; warmup: number; params: number; corpus_bytes: number; corpus_files: number; buckets: number[]; torch: string; threads: number };
  ranks: RankCols[];
  model: { steps: number[]; groups: string[]; g: number[][]; u: number[][]; w: number[][]; act: number[][]; ent: number[][][] };
  events: Ev[];
}

const PHASES = ["data", "fwd", "bwd", "ar", "opt"] as const;
const PHASE_LABEL: Record<string, string> = { data: "DATA", fwd: "FWD", bwd: "BWD", ar: "ALL-RED", opt: "OPTIM" };
const PHASE_NAME: Record<string, string> = { data: "Data loading", fwd: "Forward", bwd: "Backward", ar: "All-reduce", opt: "Optimizer step" };
const PHASE_TONE: Record<string, keyof Theme> = { data: "s4", fwd: "s1", bwd: "accent", ar: "s2", opt: "s3" };

/** Replay state: the run plays back from step 0 so the monitor and the analyst see it arrive. */
export const run = {
  d: null as TrainData | null,
  cursor: 0,
  /** The replay position with its fraction of a step, so the step axis grows every frame instead of every data tick. */
  at: 0,
  playing: true,
  rate: 40,
  ewma: [] as number[],
  step: [] as number[],
  arSum: [] as number[][],
  /** Running sums per rank of step time, all-reduce time and data time, so a column average costs two reads. */
  sums: [] as { tot: Float64Array; wait: Float64Array; dat: Float64Array }[],
  /**
   * Per rank, how much slower it was than the median of the ranks in data loading, compute and the optimizer step,
   * as a share of the median compute, at [s * 3 + cause].
   */
  exc: [] as Float32Array[],
  fit: null as null | { a: number; b: number; c: number; sd: number; from: number },
};

function stepTime(r: RankCols, i: number) {
  return r.t1[i] - r.t0[i];
}

function prep(d: TrainData) {
  const g = d.ranks[0].gloss;
  let e = g[0];
  run.ewma = g.map((v) => (e = e * 0.96 + v * 0.04));
  run.step = d.ranks[0].t0.map((_, i) => Math.max(...d.ranks.map((r) => stepTime(r, i))));
  run.arSum = d.ranks.map((r) => r.ar.map((a) => a.reduce((x, y) => x + y, 0)));
  run.sums = d.ranks.map((rk, r) => {
    const n = rk.t0.length;
    const tot = new Float64Array(n + 1), wait = new Float64Array(n + 1), dat = new Float64Array(n + 1);
    for (let s = 0; s < n; s++) {
      tot[s + 1] = tot[s] + stepTime(rk, s);
      wait[s + 1] = wait[s] + run.arSum[r][s];
      dat[s + 1] = dat[s] + rk.data[s];
    }
    return { tot, wait, dat };
  });
  const n = d.ranks[0].t0.length, W = d.ranks.length;
  run.exc = d.ranks.map(() => new Float32Array(n * 3));
  const mid = (v: number[]) => {
    const q = [...v].sort((x, y) => x - y);
    return q.length & 1 ? q[q.length >> 1] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2;
  };
  for (let s = 0; s < n; s++) {
    const parts = [d.ranks.map((r) => r.data[s]), d.ranks.map((r) => r.fwd[s] + r.bwd[s]), d.ranks.map((r) => r.opt[s])];
    const m = parts.map(mid), mc = m[1] || 1;
    for (let r = 0; r < W; r++) for (let q = 0; q < 3; q++) run.exc[r][s * 3 + q] = (parts[q][r] - m[q]) / mc;
  }
  sortedSteps = [];
}

let sortedSteps: number[] = [];

/** The index of the first value in sorted `a` above `v`. */
function upper(a: number[], v: number) {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The median step time over the first `n` steps. The sorted prefix follows `n` by insertion and removal, since the
 * replay moves it a few steps at a time; a seek far back sorts again.
 */
function stepMedian(n: number) {
  if (sortedSteps.length - n > 64) sortedSteps = run.step.slice(0, n).sort((x, y) => x - y);
  for (let i = sortedSteps.length - 1; i >= n; i--) sortedSteps.splice(upper(sortedSteps, run.step[i]) - 1, 1);
  for (let i = sortedSteps.length; i < n; i++) sortedSteps.splice(upper(sortedSteps, run.step[i]), 0, run.step[i]);
  return sortedSteps.length ? sortedSteps[sortedSteps.length >> 1] : 0;
}

function hoverStep(): number | null {
  const h = hub.hover;
  if (!h?.startsWith("step:")) return null;
  return Number(h.slice(5));
}

/**
 * The step domain of the loss plot and the rank strip: the steps so far, with a 300-step floor, plus a fifth again
 * past the cursor so the forecast has room ahead of it.
 */
function lossDom(n: number) {
  return Math.min(n, Math.max(300, Math.ceil(run.at * 1.2) + 1));
}

const LOSS_MAJOR = [0.8, 1, 1.5, 2, 3];

/* loss, grad norm and learning rate on one shared step axis --------------------------------------------------- */

export class TrainLoss extends AxCanvas {
  private pad = { l: 34, r: 60, t: 8, b: 6 };
  private loupeAt: { x: number; y: number; t: number } | null = null;
  private dwell = 0;
  private lastHover: string | null = null;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    this.whileConnected(() => onData((dt) => {
      if (this.hover) {
        const k = `${Math.round(this.hover.x)}:${Math.round(this.hover.y)}`;
        if (k === this.lastHover) this.dwell += dt;
        else (this.dwell = 0), (this.lastHover = k);
        const want = this.dwell > 0.45 && this.inPlot(this.hover);
        if (want && !this.loupeAt) (this.loupeAt = { ...this.hover, t: 0 }), this.invalidate();
        if (!want && this.loupeAt && this.dwell === 0) (this.loupeAt = null), this.invalidate();
      } else if (this.loupeAt) (this.loupeAt = null), this.invalidate();
    }));
    this.cv.addEventListener("pointermove", () => {
      const s = this.stepAt(this.hover!.x);
      hub.setHover(s == null ? null : `step:${s}`);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const s = this.stepAt(this.hover?.x ?? -1);
      if (s != null) hub.select([`step:${s}`]);
    });
  }

  private get bands() {
    const h = this.h - this.pad.t - this.pad.b;
    const lossH = h * 0.62;
    const gH = h * 0.2;
    const top = this.pad.t;
    return { loss: [top, top + lossH], g: [top + lossH + 8, top + lossH + 8 + gH - 8], lr: [top + lossH + gH + 6, this.h - this.pad.b] } as Record<string, [number, number]>;
  }

  private x(s: number) {
    const dom = lossDom(run.d!.meta.steps);
    return this.pad.l + (s / Math.max(1, dom - 1)) * (this.w - this.pad.l - this.pad.r);
  }

  private stepAt(px: number) {
    const n = run.d?.meta.steps ?? 0;
    if (!n || px < this.pad.l || px > this.w - this.pad.r) return null;
    const s = Math.round(((px - this.pad.l) / (this.w - this.pad.l - this.pad.r)) * (lossDom(n) - 1));
    return Math.min(run.cursor, Math.max(0, s));
  }

  private inPlot(p: { x: number; y: number }) {
    const b = this.bands.loss;
    return p.x > this.pad.l && p.x < this.w - this.pad.r && p.y > b[0] && p.y < b[1];
  }

  private yLoss(v: number) {
    const [t, b] = this.bands.loss;
    const lo = 0.75, hi = 3.2;
    const k = (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
    return b - Math.max(-0.05, Math.min(1.05, k)) * (b - t);
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected) return null;
    const r = this.cv.getBoundingClientRect();
    let p: Spot | null = null;
    if (id.startsWith("step:")) {
      const s = Number(id.slice(5));
      if (s > run.cursor) return null;
      p = { x: r.left + this.x(s), y: r.top + this.yLoss(run.d.ranks[0].gloss[s]) };
    } else if (id.startsWith("gnorm:")) {
      const s = Number(id.slice(6));
      if (s > run.cursor) return null;
      const [t, b] = this.bands.g;
      p = { x: r.left + this.x(s), y: r.top + b - Math.min(1, Math.log1p(Math.max(...run.d.ranks.map((k) => k.gnorm[s]))) / Math.log1p(8)) * (b - t) };
    } else if (id === "forecast" && run.fit) {
      const s = run.d.meta.steps - 1;
      p = { x: r.left + this.x(s), y: r.top + this.yLoss(fitAt(s)) };
    } else if (id.startsWith("eval:")) {
      const s = Number(id.slice(5));
      const e = run.d.events.find((x) => x.kind === "eval" && x.step === s);
      if (!e || s > run.cursor) return null;
      p = { x: r.left + this.x(s), y: r.top + this.yLoss(e.val!) };
    }
    if (p) p.kind = "point";
    return p && within(this, p) ? p : null;
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g;
    const n = d.meta.steps;
    const cur = run.cursor;
    const dom = lossDom(n);
    const B = this.bands;
    const L = this.pad.l, R = this.w - this.pad.r;
    const top = B.loss[0], bot = B.lr[1];
    const cx = this.x(cur);
    const evals = d.events.filter((e) => e.kind === "eval" && e.step <= cur);
    const lastEval = evals.length ? evals[evals.length - 1].step : -1;

    // a faint minor grid under brighter majors; the step numbers sit in gaps cut into the majors between the bands
    const major = [50, 100, 250, 500, 1000].find((m) => m >= dom / 8) ?? 1000;
    for (let s = major / 5; s < dom; s += major / 5) if (s % major) this.hair(this.x(s), top, this.x(s), bot, th.line, 0.3);
    for (const v of [0.9, 1.25, 1.75, 2.5]) this.hair(L, this.yLoss(v), R, this.yLoss(v), th.line, 0.4, [1, 3]);
    for (const v of LOSS_MAJOR) this.hair(L, this.yLoss(v), R, this.yLoss(v), th.line, 0.8);
    const gapY = B.loss[1] + 4;
    for (let s = major; s < dom; s += major) {
      const x = this.x(s);
      if (x > R - 24) {
        this.hair(x, top, x, bot, th.line, 0.9);
        continue;
      }
      this.hair(x, top, x, gapY - 5, th.line, 0.9);
      this.hair(x, gapY + 5, x, bot, th.line, 0.9);
      this.label(String(s), x, gapY, alpha(th.text, 0.5), 7.5, "center");
    }
    this.label("STEP", R + 4, gapY, alpha(th.text, 0.35), 7.5);
    this.label("LOSS", L - 30, B.loss[0] + 2, alpha(th.text, 0.35), 7.5);
    this.label("GRAD", L - 30, B.g[0] + 3, alpha(th.text, 0.35), 7.5);
    this.label("LR", L - 30, B.lr[0] + 3, alpha(th.text, 0.35), 7.5);

    const warm = this.x(d.meta.warmup);
    g.fillStyle = alpha(th.text, 0.03);
    g.fillRect(L, top, warm - L, bot - top);
    this.label("WARMUP", L + 3, top + 6, alpha(th.text, 0.3), 7);

    for (const e of d.events) {
      if (e.step > cur || e.kind !== "ckpt") continue;
      const x = this.x(e.step);
      this.hair(x, top, x, bot, th.s3, 0.35, [1, 2]);
      this.label("CKPT", x + 3, top + 6, alpha(th.s3, 0.6), 7);
    }

    for (const f of hub.findings) {
      if (!f.range || !f.tag || f.range[0] > cur) continue;
      const tone = sevTone(th, f.severity);
      const open = hub.inspect?.id === f.id;
      const x0 = this.x(f.range[0]), x1 = Math.max(x0 + 2, this.x(Math.min(f.range[1], cur)));
      g.fillStyle = alpha(tone, open ? 0.12 : 0.05);
      g.fillRect(x0, top, x1 - x0, bot - top);
      g.fillStyle = alpha(tone, open ? 1 : 0.75);
      g.fillRect(x0, top, x1 - x0, 2);
      noteTag(g, th, f.tag, x0, top + 17, f.severity, "left", open);
    }

    if (cur < dom - 1) {
      g.save();
      g.beginPath();
      g.rect(cx, top, R - cx, bot - top);
      g.clip();
      g.strokeStyle = alpha(th.text, 0.08);
      g.lineWidth = 1;
      g.beginPath();
      for (let hx = cx - (bot - top); hx < R; hx += 6) {
        g.moveTo(hx, bot);
        g.lineTo(hx + (bot - top), top);
      }
      g.stroke();
      g.restore();
      this.label("FORECAST →", R - 4, top + 6, alpha(th.text, 0.5), 7.5, "right");
    }

    // the forecast: a dashed fit through the run, and ahead of the cursor a cone of nested 1σ, 2σ and 3σ outlines
    if (run.fit && cur > 600) {
      const f = run.fit;
      const mid = new Path2D();
      for (let s = f.from, i = 0; s < dom; s += 10, i++) i ? mid.lineTo(this.x(s), this.yLoss(fitAt(s))) : mid.moveTo(this.x(s), this.yLoss(fitAt(s)));
      mid.lineTo(this.x(dom - 1), this.yLoss(fitAt(dom - 1)));
      g.setLineDash([3, 3]);
      this.line(mid, alpha(th.s2, 0.8), 1, 0.7);
      g.setLineDash([]);
      if (cur < dom - 1) {
        const pts: number[] = [];
        for (let s = cur; s < dom - 1; s += 6) pts.push(s);
        pts.push(dom - 1);
        const spread = (s: number) => f.sd * (1 + (s - cur) / 700);
        for (const k of [3, 2, 1]) {
          const band = new Path2D(), up = new Path2D(), dn = new Path2D();
          pts.forEach((s, i) => {
            const x = this.x(s), y = this.yLoss(fitAt(s) + k * spread(s));
            i ? (band.lineTo(x, y), up.lineTo(x, y)) : (band.moveTo(x, y), up.moveTo(x, y));
          });
          for (let i = pts.length - 1; i >= 0; i--) {
            const x = this.x(pts[i]), y = this.yLoss(fitAt(pts[i]) - k * spread(pts[i]));
            band.lineTo(x, y);
            i === pts.length - 1 ? dn.moveTo(x, y) : dn.lineTo(x, y);
          }
          band.closePath();
          g.fillStyle = alpha(th.s2, 0.045);
          g.fill(band);
          g.strokeStyle = th.s2;
          g.globalAlpha = [0, 0.55, 0.3, 0.15][k];
          g.lineWidth = 1 / this.dpr;
          g.stroke(up);
          g.stroke(dn);
          g.globalAlpha = 1;
          const ey = this.yLoss(fitAt(dom - 1) + k * spread(dom - 1));
          this.label(`${k}σ`, R - 3, ey - 4, alpha(th.s2, [0, 0.7, 0.5, 0.35][k]), 6.5, "right");
        }
      }
      if (dom === n) {
        const lit = hub.isLit("forecast");
        const fx = this.x(n - 1), fy = this.yLoss(fitAt(n - 1));
        g.strokeStyle = th.s2;
        g.lineWidth = lit ? 1.5 : 1;
        g.strokeRect(fx - 3, fy - 3, 6, 6);
        this.label(`FIT ${fitAt(n - 1).toFixed(3)}`, fx - 6, fy - 9, th.s2, 8, "right");
      }
    }

    // the four ranks' losses as nested bands, min to max and the middle two, fading toward the newest steps
    const step = Math.max(1, Math.floor(dom / (R - L)));
    const xs: number[] = [], y0: number[] = [], y1: number[] = [], y2: number[] = [], y3: number[] = [];
    const q = new Float64Array(d.ranks.length);
    for (let s = 0; s <= cur; s += step) {
      let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity;
      for (let k = s; k < Math.min(cur + 1, s + step); k++) {
        d.ranks.forEach((rk, i) => (q[i] = rk.loss[k]));
        q.sort();
        a = Math.min(a, q[0]);
        b = Math.min(b, q[1]);
        c = Math.max(c, q[q.length - 2]);
        e = Math.max(e, q[q.length - 1]);
      }
      xs.push(this.x(s));
      y0.push(this.yLoss(a));
      y1.push(this.yLoss(b));
      y2.push(this.yLoss(c));
      y3.push(this.yLoss(e));
    }
    const area = (hi: number[], lo: number[]) => {
      const p = new Path2D();
      xs.forEach((x, i) => (i ? p.lineTo(x, hi[i]) : p.moveTo(x, hi[i])));
      for (let i = xs.length - 1; i >= 0; i--) p.lineTo(xs[i], lo[i] + 0.5);
      p.closePath();
      return p;
    };
    const front = (a: number) => {
      const gr = g.createLinearGradient(cx - 48, 0, cx, 0);
      gr.addColorStop(0, alpha(th.s1, a));
      gr.addColorStop(1, alpha(th.s1, a * 0.15));
      return gr;
    };
    g.fillStyle = front(0.07);
    g.fill(area(y3, y0));
    g.fillStyle = front(0.15);
    g.fill(area(y2, y1));

    // the smoothed loss, drawn heavier from the last eval on
    const pts: number[] = [];
    for (let s = 0; s <= cur; s += step) pts.push(s);
    if (pts[pts.length - 1] !== cur) pts.push(cur);
    const head = lastEval > 0 ? pts.findIndex((s) => s >= lastEval) : pts.length;
    const old = new Path2D(), fresh = new Path2D();
    pts.forEach((s, i) => {
      const x = this.x(s), y = this.yLoss(run.ewma[s]);
      if (i <= head) i ? old.lineTo(x, y) : old.moveTo(x, y);
      if (i >= head) i === head ? fresh.moveTo(x, y) : fresh.lineTo(x, y);
    });
    this.line(old, th.s1, 1.2);
    this.line(fresh, th.s1, 2);

    // evals: a diamond on the curve, a drop line with a heavy foot, and a feed of the latest at the lower left
    for (const e of evals) {
      const x = this.x(e.step), y = this.yLoss(e.val!);
      const on = hub.isLit(`eval:${e.step}`) || e.step === lastEval;
      this.hair(x, y + 4, x, B.loss[1] - 4, th.s3, on ? 0.55 : 0.2);
      g.fillStyle = alpha(th.s3, on ? 0.9 : 0.4);
      g.fillRect(Math.round(x) - 1, B.loss[1] - 4, 2, 4);
      g.fillStyle = hub.isLit(`eval:${e.step}`) ? th.s3 : th.void;
      g.strokeStyle = th.s3;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y - 3.5);
      g.lineTo(x + 3.5, y);
      g.lineTo(x, y + 3.5);
      g.lineTo(x - 3.5, y);
      g.closePath();
      g.fill();
      g.stroke();
    }
    if (evals.length) {
      const feed = evals.slice(-5).reverse();
      const fx = L + 6, rowH = 9, fw = 92;
      const fy = (i: number) => B.loss[1] - 10 - i * rowH;
      g.fillStyle = alpha(th.void, 0.82);
      g.fillRect(fx - 4, fy(feed.length - 1) - 6, fw + 4, (feed.length - 1) * rowH + 13);
      this.hair(fx - 4, fy(feed.length - 1) - 6, fx + 10, fy(feed.length - 1) - 6, th.text, 0.45);
      const lx = this.x(lastEval);
      this.hair(fx + fw, B.loss[1] - 1, lx, B.loss[1] - 1, th.s3, 0.35);
      feed.forEach((e, i) => {
        const prev = evals[evals.length - 2 - i];
        const lit = hub.isLit(`eval:${e.step}`);
        const a = lit ? 1 : i === 0 ? Math.min(1, 0.15 + (cur - e.step) / 30) : 0.62 - i * 0.08;
        const y = fy(i);
        this.label(`S${e.step}`, fx, y, alpha(th.text, 0.55), 7.5, "left", a);
        this.label(e.val!.toFixed(3), fx + 30, y, th.s3, 7.5, "left", a);
        if (prev) this.label(signed(e.val! - prev.val!, 3), fx + fw - 2, y, alpha(th.text, 0.7), 7.5, "right", a);
      });
    }

    const [gt, gb] = B.g;
    const gy = (v: number) => gb - Math.min(1, Math.log1p(v) / Math.log1p(8)) * (gb - gt);
    const env = new Path2D();
    const med = new Path2D();
    env.moveTo(L, gb);
    let lastX = L;
    for (let s = 0; s <= cur; s += step) {
      let hi = 0, sum = 0, k = 0;
      for (let q = s; q < Math.min(cur + 1, s + step); q++) {
        hi = Math.max(hi, ...d.ranks.map((r) => r.gnorm[q]));
        sum += d.ranks[0].gnorm[q];
        k++;
      }
      lastX = this.x(s);
      env.lineTo(lastX, gy(hi));
      s ? med.lineTo(lastX, gy(sum / k)) : med.moveTo(lastX, gy(sum / k));
    }
    env.lineTo(lastX, gb);
    env.closePath();
    g.fillStyle = alpha(th.s4, 0.16);
    g.fill(env);
    this.line(med, alpha(th.s4, 0.85), 1, 0.9);
    const clipY = gy(1);
    this.hair(L, clipY, R, clipY, th.warn, 0.6, [3, 2]);
    this.label("CLIP 1.0", R + 4, clipY, alpha(th.warn, 0.8), 7.5);
    this.hair(L, gb, R, gb, th.line, 0.8);

    const [lt, lb] = B.lr;
    const lr = new Path2D();
    for (let s = 0; s < dom; s += step) {
      const y = lb - (d.ranks[0].lr[Math.min(s, cur)] / d.meta.lr) * (lb - lt);
      const yy = s <= cur ? y : lb - (lrAt(d, s) / d.meta.lr) * (lb - lt);
      s ? lr.lineTo(this.x(s), yy) : lr.moveTo(this.x(s), yy);
    }
    this.line(lr, alpha(th.s3, 0.7), 1, 0.8);
    this.label(d.meta.lr.toExponential(0).toUpperCase(), R + 4, lt + 2, alpha(th.s3, 0.6), 7.5);

    this.hair(cx, top, cx, bot, th.accent, 0.9);
    const vy = this.yLoss(run.ewma[cur]);
    g.fillStyle = th.accent;
    g.fillRect(cx - 2, vy - 2, 4, 4);
    if (R - cx > 6) this.hair(cx + 3, vy, R + 3, vy, th.accent, 0.45, [1, 2]);
    this.ladder(th, vy, cur);

    for (const id of hub.selection) {
      if (!id.startsWith("step:")) continue;
      const s = Number(id.slice(5));
      const x = this.x(s);
      this.hair(x, top, x, bot, th.warn, 0.9, [2, 2]);
    }

    const hs = hoverStep();
    if (hs != null && hs <= cur) {
      const x = this.x(hs);
      this.hair(x, top, x, bot, th.text, 0.45);
      const v = d.ranks[0].gloss[hs];
      const tag = `S${hs}  L ${v.toFixed(3)}  G ${d.ranks[0].gnorm[hs].toFixed(2)}  LR ${d.ranks[0].lr[hs].toExponential(1)}`;
      this.font(8);
      const tw = g.measureText(tag).width + 10;
      const tx = Math.min(R - tw, x + 6);
      g.fillStyle = alpha(th.void, 0.92);
      g.fillRect(tx, top + 1, tw, 12);
      this.label(tag, tx + 5, top + 7, th.text, 8);
    }

    if (this.loupeAt) this.loupe(th);
  }

  /**
   * The loss scale as a ladder in the right margin, with a tick every 0.1, and a plate on it at the smoothed loss.
   * The plate sets the first decimal at full size and the rest at a smaller size, with the step under it.
   */
  private ladder(th: Theme, vy: number, cur: number) {
    const [t, b] = this.bands.loss;
    const X = this.w - this.pad.r + 3;
    const ph = 14, pw = this.pad.r - 6;
    const py = Math.min(b - ph, Math.max(t, vy - ph / 2));
    this.hair(X, t, X, b, th.line, 0.8);
    for (let k = 8; k <= 32; k++) {
      const v = k / 10, y = this.yLoss(v);
      const maj = LOSS_MAJOR.includes(v);
      this.hair(X, y, X + (maj ? 6 : 3), y, th.text, maj ? 0.6 : 0.28);
      if (maj && (y < py - 4 || y > py + ph + 12)) this.label(v.toFixed(v < 1 ? 2 : 1), X + 9, y, alpha(th.text, 0.45), 7.5);
    }
    const g = this.g;
    g.fillStyle = alpha(th.void, 0.92);
    g.fillRect(X + 2, py, pw, ph);
    g.fillStyle = th.accent;
    g.fillRect(X + 2, py, 2, ph);
    this.hair(X + 4, py, X + 2 + pw, py, th.text, 0.3);
    this.hair(X + 4, py + ph, X + 2 + pw, py + ph, th.text, 0.3);
    const s = run.ewma[cur].toFixed(3);
    const cut = s.indexOf(".") + 2;
    this.font(10, true, 600);
    const mw = g.measureText(s.slice(0, cut)).width;
    this.label(s.slice(0, cut), X + 8, py + ph / 2 + 0.5, th.text, 10, "left", 1, true, 600);
    this.label(s.slice(cut), X + 8 + mw, py + ph / 2 + 1.5, alpha(th.text, 0.6), 7);
    this.label(`S${cur}`, X + 2 + pw, py + ph + 5, alpha(th.text, 0.35), 6.5, "right");
  }

  /** A magnified window of raw per-rank losses around the dwell point, at full step resolution. */
  private loupe(th: Theme) {
    const d = run.d!;
    const g = this.g;
    const p = this.loupeAt!;
    const r = 62;
    const cx = Math.min(this.w - r - 6, Math.max(r + 6, p.x));
    const cy = Math.min(this.bands.loss[1] - r + 20, Math.max(r + 4, p.y - r - 14));
    const s0 = this.stepAt(p.x) ?? 0;
    const span = 40;
    const a = Math.max(0, s0 - span), b = Math.min(run.cursor, s0 + span);
    let lo = Infinity, hi = -Infinity;
    for (let s = a; s <= b; s++) for (const rk of d.ranks) (lo = Math.min(lo, rk.loss[s])), (hi = Math.max(hi, rk.loss[s]));
    if (!isFinite(lo)) return;
    const padv = (hi - lo) * 0.1 + 1e-3;
    lo -= padv;
    hi += padv;
    g.save();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = alpha(th.void, 0.94);
    g.fill();
    g.clip();
    const X = (s: number) => cx - r + 8 + ((s - (s0 - span)) / (2 * span)) * (2 * r - 16);
    const Y = (v: number) => cy + r * 0.62 - ((v - lo) / (hi - lo)) * r * 1.24;
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4;
      this.hair(cx - r, Y(v), cx + r, Y(v), th.line, 0.6);
    }
    const tones = [th.s1, th.s2, th.s3, th.s4];
    d.ranks.forEach((rk, ri) => {
      const path = new Path2D();
      for (let s = a; s <= b; s++) s === a ? path.moveTo(X(s), Y(rk.loss[s])) : path.lineTo(X(s), Y(rk.loss[s]));
      this.line(path, tones[ri], 1, 0.85);
    });
    this.hair(X(s0), cy - r, X(s0), cy + r, th.accent, 0.8);
    g.restore();
    g.strokeStyle = alpha(th.accent, 0.8);
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    for (let k = 0; k < 48; k++) {
      const t = (k / 48) * Math.PI * 2;
      const l = k % 6 ? 3 : 6;
      g.beginPath();
      g.moveTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
      g.lineTo(cx + Math.cos(t) * (r + l), cy + Math.sin(t) * (r + l));
      g.strokeStyle = alpha(th.accent, k % 6 ? 0.35 : 0.8);
      g.stroke();
    }
    this.label(`×${Math.round(((this.w - this.pad.l - this.pad.r) / d.meta.steps) ** -1 * ((2 * r - 16) / (2 * span)))}  S${a}–${b}`, cx, cy - r - 10, th.accent, 7.5, "center");
    this.label(`${lo.toFixed(2)}–${hi.toFixed(2)}  ×4 RANKS`, cx, cy + r + 10, alpha(th.text, 0.6), 7.5, "center");
  }
}

function fitAt(s: number) {
  const f = run.fit!;
  return f.a + f.b * Math.pow(s, -f.c);
}

function lrAt(d: TrainData, s: number) {
  const { lr, warmup, steps } = d.meta;
  if (s < warmup) return (lr * (s + 1)) / warmup;
  const k = (s - warmup) / Math.max(1, steps - warmup);
  return lr * (0.1 + 0.9 * 0.5 * (1 + Math.cos(Math.PI * k)));
}

/* the run's ranks over the synthetic fleet's racks, on the loss plot's step axis ---------------------------------- */

const RUN_CAUSE = ["DAT", "CMP", "OPT"];
const RUN_NAME = ["Data", "Compute", "Optimizer"];
const RUN_TONE: (keyof Theme)[] = ["s4", "s1", "s3"];
/** A rank's excess over the other ranks below this share of the median compute is noise and draws nothing. */
const FLOOR = 0.03;
/** The excess past the floor that fills a lane. */
const FULL = 0.3;

/**
 * Two raster sections on the loss plot's margins and step domain, so their steps and cursors line up with it.
 *
 * The top section has a lane per rank of the run. Each column stacks how much slower the rank was than the median of
 * the ranks at those steps, in data loading, compute and the optimizer step, as a share of the median compute. A
 * column takes the most of each over its steps, so a single stalled step still shows. The fill brightens with height,
 * and a column past the lane's top gets a bright cap.
 *
 * The bottom section is the synthetic fleet in pods of 16 racks, one row per rack. A pixel takes the ink of the
 * cause the rack's slowest GPU is slow in, at a strength in proportion to how much slower it is, so a steady 5% straggler
 * stays dimmer than a rack that throttles by 9%. The racks slowest over the last
 * 30 samples get leaders across the room ahead of the cursor to their names in the right margin.
 */
export class RankHeat extends AxCanvas {
  private pad = { l: 34, r: 60, t: 4, b: 14 };
  private img: { cv: HTMLCanvasElement; upto: number; th: Theme | null } = { cv: document.createElement("canvas"), upto: -1, th: null };

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("pointermove", () => {
      const c = this.cellAt(this.hover!);
      hub.setHover(c ? `step:${c.s}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const c = this.cellAt(this.hover!);
      if (c?.r != null) hub.select([`rank:${c.r}`, `step:${c.s}`]);
    });
  }

  private geom() {
    const top = this.pad.t, bot = this.h - this.pad.b, H = bot - top;
    const runH = H * 0.4, lane = runH / run.d!.meta.world;
    const ft = top + runH + 14, gap = 2;
    const rowH = Math.max(0.5, (bot - ft - gap * 7) / RACKS);
    return { L: this.pad.l, R: this.w - this.pad.r, top, bot, lane, ft, gap, rowH, podH: 16 * rowH };
  }

  private podY(p: number) {
    const { ft, gap, podH } = this.geom();
    return ft + p * (podH + gap);
  }

  private rackY(r: number) {
    return this.podY(r >> 4) + (r & 15) * this.geom().rowH;
  }

  private x(s: number) {
    return this.pad.l + (s / Math.max(1, lossDom(run.d!.meta.steps) - 1)) * (this.w - this.pad.l - this.pad.r);
  }

  /** The step under `p`, with the rank lane or the fleet rack it falls in. */
  private cellAt(p: { x: number; y: number }) {
    const d = run.d;
    if (!d || p.x < this.pad.l || p.x > this.w - this.pad.r) return null;
    const s = Math.round(((p.x - this.pad.l) / (this.w - this.pad.l - this.pad.r)) * (lossDom(d.meta.steps) - 1));
    if (s < 0 || s > run.cursor) return null;
    const G = this.geom();
    const r = Math.floor((p.y - G.top) / G.lane);
    if (r >= 0 && r < d.meta.world) return { s, r, rack: null };
    for (let q = 0; q < 8; q++) {
      const y0 = this.podY(q);
      if (p.y >= y0 && p.y < y0 + G.podH) return { s, r: null, rack: q * 16 + Math.min(15, Math.floor((p.y - y0) / G.rowH)) };
    }
    return null;
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected) return null;
    const rc = this.cv.getBoundingClientRect();
    const { top, lane } = this.geom();
    let p: Spot | null = null;
    // a rank's lock holds its label, since the view outlines the rank's lane itself
    if (id.startsWith("rank:")) {
      const r = Number(id.slice(5));
      p = { x: rc.left + this.pad.l / 2, y: rc.top + top + lane * (r + 0.5), w: this.pad.l - 6, h: lane - 2, kind: "row" };
    } else if (id.startsWith("rs:")) {
      const [r, s] = id.slice(3).split(":").map(Number);
      if (s > run.cursor) return null;
      p = { x: rc.left + this.x(s), y: rc.top + top + lane * (r + 0.5), w: 6, h: lane - 4, kind: "cell" };
    }
    return p && within(this, p) ? p : null;
  }

  /** The rank's largest excess over the last 20 steps, as a cause and a share. */
  private recent(r: number) {
    const e = run.exc[r], c = run.cursor;
    let best = 0, k = -1;
    for (let q = 0; q < 3; q++) {
      let sum = 0, n = 0;
      for (let s = Math.max(0, c - 19); s <= c; s++) (sum += e[s * 3 + q]), n++;
      if (sum / n > best) (best = sum / n), (k = q);
    }
    return { k, v: best };
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g;
    const G = this.geom();
    const { L, R, top, bot, lane } = G;
    const dom = lossDom(d.meta.steps);
    const cur = run.cursor;
    const xc = this.x(cur);
    const cols = Math.max(1, Math.floor((R - L) / 2)), cw = (R - L) / cols, per = dom / cols;
    const a = Math.max(0, cur - 50);

    for (let r = 0; r < d.meta.world; r++) {
      const y0 = top + r * lane, base = y0 + lane - 3, hMax = lane - 7;
      const lit = hub.isLit(`rank:${r}`);
      this.label(`R${r}`, 4, y0 + lane * 0.42, lit ? th.accent : alpha(th.text, 0.7), 9, "left", 1, true, 600);
      const rc = this.recent(r);
      this.label(rc.k >= 0 && rc.v > FLOOR ? `${RUN_CAUSE[rc.k]}` : "–", 4, y0 + lane * 0.42 + 9, rc.k >= 0 && rc.v > FLOOR ? (th[RUN_TONE[rc.k]] as string) : alpha(th.text, 0.35), 6.5);
      this.hair(L, base, R, base, th.text, 0.22);
      const y10 = base - ((0.1 - FLOOR) / FULL) * hMax;
      this.hair(L, y10, xc, y10, th.text, 0.1, [1, 3]);
      const fills = RUN_TONE.map((k) => {
        const gr = g.createLinearGradient(0, base, 0, base - hMax);
        gr.addColorStop(0, alpha(th[k] as string, 0.25));
        gr.addColorStop(1, alpha(th[k] as string, 0.95));
        return gr;
      });
      const e = run.exc[r];
      for (let c = 0; c < cols; c++) {
        const s0 = Math.floor(c * per);
        if (s0 > cur) break;
        const s1 = Math.min(cur, Math.max(s0, Math.floor((c + 1) * per) - 1));
        const x = L + c * cw;
        let y = base, over = -1, top3 = 0;
        for (let q = 0; q < 3; q++) {
          let m = 0;
          for (let s = s0; s <= s1; s++) m = Math.max(m, e[s * 3 + q]);
          const v = Math.max(0, m - FLOOR);
          if (v <= 0) continue;
          const h = Math.min(y - (base - hMax), (v / FULL) * hMax);
          if (v > top3) (top3 = v), (over = q);
          g.fillStyle = fills[q];
          g.fillRect(x, y - h, cw + 0.3, h);
          y -= h;
        }
        if (y <= base - hMax + 0.01 && over >= 0) {
          g.fillStyle = th[RUN_TONE[over]] as string;
          g.fillRect(x, base - hMax - 2, cw + 0.3, 1.5);
        }
      }
      if (lit) {
        g.strokeStyle = th.accent;
        g.lineWidth = 1;
        g.strokeRect(L - 0.5, y0 + 0.5, R - L + 1, lane - 1);
      }
      this.glyphs(th, y0, lane, (run.sums[r].wait[cur + 1] - run.sums[r].wait[a]) / (run.sums[r].tot[cur + 1] - run.sums[r].tot[a] || 1), rc, R);
    }
    for (const f of hub.findings) {
      if (!f.range || f.range[0] > cur) continue;
      const open = hub.inspect?.id === f.id;
      for (const id of f.evidence) {
        if (!id.startsWith("rank:")) continue;
        const y0 = top + Number(id.slice(5)) * lane;
        const x0 = this.x(f.range[0]), x1 = Math.max(x0 + 3, this.x(Math.min(f.range[1], cur)));
        g.strokeStyle = alpha(sevTone(th, f.severity), open ? 1 : 0.7);
        g.lineWidth = open ? 1.5 : 1;
        g.strokeRect(x0 - 0.5, y0 + 0.5, x1 - x0 + 1, lane - 1);
      }
    }

    // the section rule, with the fleet's name set into it
    const ry = G.ft - 7;
    const name = "FLEET · 4,096 GPU · 128 RACKS · SYNTHETIC";
    this.font(6.5);
    const nw = g.measureText(name).width;
    this.hair(L, ry, L + 2, ry, th.text, 0.3);
    this.label(name, L + 6, ry, alpha(th.text, 0.45), 6.5);
    this.hair(L + nw + 10, ry, R, ry, th.text, 0.3);
    this.fleet(th, xc, cur);

    const major = [50, 100, 250, 500, 1000].find((m) => m >= dom / 8) ?? 1000;
    for (let s = major / 5; s < dom; s += major / 5) this.hair(this.x(s), bot, this.x(s), bot + (s % major ? 2 : 4), th.text, s % major ? 0.25 : 0.5);
    for (let s = major; s < dom; s += major) if (this.x(s) < R - 16) this.label(String(s), this.x(s), this.h - 5, alpha(th.text, 0.4), 7.5, "center");
    this.hair(xc, top, xc, bot, th.accent, 0.9);
    const hs = hoverStep();
    if (hs != null) this.hair(this.x(hs), top, this.x(hs), bot, th.text, 0.6);
    for (const id of hub.selection)
      if (id.startsWith("step:")) this.hair(this.x(Number(id.slice(5))), top, this.x(Number(id.slice(5))), bot, th.warn, 0.9, [2, 2]);

    const c = this.hover && this.cellAt(this.hover);
    if (!c) return cardAt(this, this.cv, null, null);
    if (c.rack != null) {
      const sm = Math.min(FS - 1, Math.floor(c.s / EVERY));
      return cardAt(this, this.cv, this.hover, gpuCard(th, rackPool().who[c.rack * FS + sm], sm));
    }
    const rk = d.ranks[c.r!], st = stepTime(rk, c.s), ar = run.arSum[c.r!][c.s], e = run.exc[c.r!];
    const k = [0, 1, 2].reduce((u, q) => (e[c.s * 3 + q] > e[c.s * 3 + u] ? q : u), 0);
    cardAt(this, this.cv, this.hover, {
      tone: e[c.s * 3 + k] > FLOOR ? (th[RUN_TONE[k]] as string) : th.s1,
      chip: `R${c.r}`,
      right: `S${c.s}`,
      title: "Step time",
      rows: [
        ["STEP", ms(st)],
        ...RUN_NAME.map((n, q) => [`${n.toUpperCase()} VS RANKS`, pct(e[c.s * 3 + q])] as [string, string]),
        ["ALL-REDUCE", ms(ar)],
      ],
      share: ar / st,
    });
  }

  /** The fleet's racks in pods, from an image cached per sample, and leaders to the slowest racks. */
  private fleet(th: Theme, xc: number, cur: number) {
    const g = this.g, G = this.geom(), f = getFleet(), p = rackPool(), c = Math.min(FS - 1, Math.floor(cur / EVERY));
    const im = this.img;
    if (im.upto !== c || im.th !== th) {
      im.cv.width = FS;
      im.cv.height = RACKS;
      const ig = im.cv.getContext("2d")!, data = ig.createImageData(FS, RACKS), px = data.data;
      const tones = CAUSE_TONE.map((k) => rgb(th[k] as string));
      for (let r = 0; r < RACKS; r++)
        for (let s = 0; s <= c; s++) {
          const i = r * FS + s, v = lvl(p.ex[i]), q = i * 4;
          if (v <= 0) continue;
          const tone = tones[f.cause[s * N + p.who[i]]];
          px[q] = tone[0];
          px[q + 1] = tone[1];
          px[q + 2] = tone[2];
          px[q + 3] = Math.round(255 * (0.12 + 0.88 * v));
        }
      ig.putImageData(data, 0, 0);
      im.upto = c;
      im.th = th;
    }
    const xe = this.x((c + 1) * EVERY);
    g.imageSmoothingEnabled = false;
    for (let q = 0; q < 8; q++) {
      const y0 = this.podY(q);
      g.fillStyle = alpha(th.text, 0.035);
      g.fillRect(G.L, y0, xe - G.L, G.podH);
      g.drawImage(im.cv, 0, q * 16, c + 1, 16, G.L, y0, xe - G.L, G.podH);
      this.label(`P${q}`, G.L - 4, y0 + G.podH / 2, alpha(th.text, 0.5), 7, "right");
    }
    g.imageSmoothingEnabled = true;

    const from = Math.max(0, c - 29);
    const score = Array.from({ length: RACKS }, (_, r) => {
      let sum = 0;
      for (let s = from; s <= c; s++) sum += lvl(p.ex[r * FS + s]);
      return { r, v: sum / (c - from + 1) };
    }).filter((o) => o.v > 0.12).sort((u, v) => v.v - u.v).slice(0, 4).sort((u, v) => u.r - v.r);
    let last = -Infinity;
    for (const o of score) {
      const y = this.rackY(o.r) + G.rowH / 2;
      const ly = Math.min(G.bot - 3, Math.max(y, last + 9));
      last = ly;
      let k = 0, best = -1;
      const n = [0, 0, 0];
      for (let s = from; s <= c; s++) if (lvl(p.ex[o.r * FS + s]) > 0) n[f.cause[s * N + p.who[o.r * FS + s]]]++;
      n.forEach((v, q) => v > best && ((best = v), (k = q)));
      const ink = th[CAUSE_TONE[k]] as string;
      this.hair(xc + 3, y, G.R + 1, y, ink, 0.45, [1, 2]);
      g.strokeStyle = alpha(ink, 0.45);
      g.lineWidth = 1 / this.dpr;
      g.beginPath();
      g.moveTo(G.R + 1, y);
      g.lineTo(G.R + 5, ly);
      g.stroke();
      g.fillStyle = ink;
      g.fillRect(xc + 1, y - 1, 2, 2);
      this.label(`RK${o.r}`, G.R + 7, ly, alpha(th.text, 0.75), 6.5);
      this.label(CAUSE[k].slice(0, 3), this.w - 2, ly, ink, 6.5, "right");
    }
  }

  /** A rank's all-reduce share over the last 50 steps as a dial, and its largest recent excess over the other ranks. */
  private glyphs(th: Theme, y0: number, lane: number, wait: number, rc: { k: number; v: number }, R: number) {
    const g = this.g;
    const cy = y0 + lane * 0.45, cx = R + 12, r = Math.max(3, Math.min(lane * 0.3, 7));
    g.lineWidth = 1;
    g.strokeStyle = alpha(th.text, 0.22);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = alpha(th.s2, 0.9);
    g.beginPath();
    g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, wait / 0.6) * Math.PI * 2);
    g.stroke();
    this.label(`${Math.round(wait * 100)}`, cx, cy, alpha(th.text, 0.6), 6, "center");
    const on = rc.k >= 0 && rc.v > FLOOR;
    this.label(on ? `+${Math.round(rc.v * 100)}%` : "–", this.w - 2, cy, on ? (th[RUN_TONE[rc.k]] as string) : alpha(th.text, 0.35), 7, "right");
  }
}

/** Shows `c` at `hover`, a point on canvas `cv` of view `who`, or takes the card down when `c` is null. */
function cardAt(who: object, cv: HTMLElement, hover: { x: number; y: number } | null, c: Card | null) {
  if (!c || !hover) return hideCard(who);
  const rc = cv.getBoundingClientRect();
  showCard(who, c, rc.left + hover.x, rc.top + hover.y);
}

const ms = (v: number) => `${fmt(v * 1000, 1)} ms`;
const pct = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;

function median(a: number[]) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
}

/* phase breakdown per rank over a window --------------------------------------------------------------------- */

export class PhaseBars extends AxCanvas {
  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("pointermove", () => {
      const h = this.hit();
      hub.setHover(h ? `phase:${h.r}:${h.p}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
  }

  /** The rank and phase under the pointer. */
  private hit() {
    const d = run.d;
    if (!d || !this.hover) return null;
    const { top, rh, L, W } = this.geom();
    const r = Math.floor((this.hover.y - top) / rh);
    if (r < 0 || r >= d.meta.world) return null;
    const all = d.ranks.map((_, i) => this.means(i));
    const total = Math.max(...all.map((m) => Object.values(m).reduce((u, v) => u + v, 0)));
    let x = L;
    for (const p of PHASES) {
      const w = (all[r][p] / total) * W;
      if (this.hover.x >= x && this.hover.x < x + w) return { r, p, m: all[r], all };
      x += w;
    }
    return null;
  }

  window(): [number, number] {
    const r = hub.inspect?.range;
    if (r) return [r[0], Math.min(run.cursor, r[1])];
    const hs = hoverStep();
    const c = hs ?? run.cursor;
    return [Math.max(0, c - 24), Math.min(run.cursor, c)];
  }

  private geom() {
    const d = run.d!;
    const top = 14, rh = (this.h - top - 12) / d.meta.world;
    return { top, rh, L: 26, W: this.w - 26 - 78 };
  }

  private means(r: number) {
    const d = run.d!;
    const [a, b] = this.window();
    const m: Record<string, number> = { data: 0, fwd: 0, bwd: 0, ar: 0, opt: 0 };
    const rk = d.ranks[r];
    for (let s = a; s <= b; s++) {
      m.data += rk.data[s];
      m.fwd += rk.fwd[s];
      m.bwd += rk.bwd[s];
      m.ar += run.arSum[r][s];
      m.opt += rk.opt[s];
    }
    for (const k in m) m[k] /= b - a + 1;
    return m;
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected || !id.startsWith("phase:")) return null;
    const [r, k] = id.slice(6).split(":");
    const { top, rh, L, W } = this.geom();
    const m = this.means(Number(r));
    const total = Math.max(...run.d.ranks.map((_, i) => Object.values(this.means(i)).reduce((a, b) => a + b, 0)));
    let x = L;
    for (const p of PHASES) {
      const w = (m[p] / total) * W;
      if (p === k) {
        const rc = this.cv.getBoundingClientRect();
        const pt: Spot = { x: rc.left + x + w / 2, y: rc.top + top + rh * Number(r) + 2 + rh * 0.31, w: Math.max(4, w - 1), h: rh * 0.62, kind: "row" };
        return within(this, pt) ? pt : null;
      }
      x += w;
    }
    return null;
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g;
    const { top, rh, L, W } = this.geom();
    const [a, b] = this.window();
    this.label(`S${a}–${b}  MEAN/STEP`, 0, 6, alpha(th.text, 0.45), 7.5);
    let x0 = this.w - 4;
    for (const p of [...PHASES].reverse()) {
      this.font(7.5);
      const t = PHASE_LABEL[p];
      const w = g.measureText(t).width;
      x0 -= w;
      this.label(t, x0, 6, toneColor(th, p), 7.5);
      x0 -= 12;
      g.fillStyle = toneColor(th, p);
      g.fillRect(x0 + 4, 4, 5, 5);
      x0 -= 2;
    }
    const all = d.ranks.map((_, r) => this.means(r));
    const total = Math.max(...all.map((m) => Object.values(m).reduce((u, v) => u + v, 0)));
    // the rank furthest above the others in a phase gets an accent tip on that segment, when it is 15% or more above
    const tip: Record<string, number> = {};
    for (const p of PHASES) {
      const mean = all.reduce((u, m) => u + m[p], 0) / all.length;
      let best = -1, k = 1.15;
      all.forEach((m, r) => m[p] / (mean || 1) > k && ((k = m[p] / mean), (best = r)));
      if (best >= 0) tip[p] = best;
    }
    const bh = rh * 0.56;
    all.forEach((m, r) => {
      const y = top + r * rh;
      this.label(`R${r}`, 0, y + 2 + bh / 2, hub.isLit(`rank:${r}`) ? th.accent : alpha(th.text, 0.7), 8.5, "left", 1, true, 600);
      g.fillStyle = alpha(th.text, 0.035);
      g.fillRect(L, y + 2, W, bh);
      let x = L;
      for (const p of PHASES) {
        const w = (m[p] / total) * W;
        const lit = hub.isLit(`phase:${r}:${p}`);
        const ink = toneColor(th, p);
        const gr = g.createLinearGradient(x, 0, x + Math.max(1, w), 0);
        gr.addColorStop(0, alpha(ink, lit ? 0.6 : 0.2));
        gr.addColorStop(1, alpha(ink, lit ? 0.9 : 0.55));
        g.fillStyle = gr;
        g.fillRect(x, y + 2, Math.max(0, w - 1), bh);
        g.fillStyle = ink;
        g.fillRect(x, y + 2, Math.max(0, w - 1), 1.5);
        if (tip[p] === r && w > 4) {
          g.fillStyle = th.accent;
          g.fillRect(x + w - 3, y + 2, 2, bh);
        }
        if (lit) {
          g.strokeStyle = th.text;
          g.strokeRect(x - 0.5, y + 1.5, w, bh + 1);
        }
        x += w;
      }
      // the spread of the rank's step times in the window: min to max, p50 to p95, and a tick at the mean
      const ts: number[] = [];
      for (let s = a; s <= b; s++) ts.push(stepTime(d.ranks[r], s));
      ts.sort((u, v) => u - v);
      const X = (v: number) => L + Math.min(W + 24, (v / total) * W);
      const ry = y + 2 + bh + 4;
      this.hair(X(ts[0]), ry, X(ts[ts.length - 1]), ry, th.text, 0.3);
      g.fillStyle = alpha(th.text, 0.6);
      g.fillRect(X(ts[ts.length >> 1]), ry - 0.5, Math.max(1, X(ts[Math.floor((ts.length - 1) * 0.95)]) - X(ts[ts.length >> 1])), 2);
      const mx = X(Object.values(m).reduce((u, v) => u + v, 0));
      this.hair(mx, ry - 3, mx, ry + 3, th.text, 0.9);
      const sum = Object.values(m).reduce((u, v) => u + v, 0);
      this.label(`${fmt(sum * 1000, 0)}ms`, this.w - 2, y + rh * 0.36, th.text, 8.5, "right");
      this.label(`${Math.round((m.ar / sum) * 100)}% AR`, this.w - 2, y + rh * 0.72, alpha(th.s2, 0.8), 7, "right");
    });
    const h = this.hit();
    if (!h) return cardAt(this, this.cv, null, null);
    const sum = Object.values(h.m).reduce((u, v) => u + v, 0);
    const mean = h.all.reduce((u, m) => u + m[h.p], 0) / h.all.length;
    cardAt(this, this.cv, this.hover, {
      tone: toneColor(th, h.p),
      chip: `R${h.r}`,
      right: `S${a}–${b}`,
      title: PHASE_NAME[h.p],
      share: h.m[h.p] / sum,
      rows: [
        ["MEAN / STEP", ms(h.m[h.p])],
        ["SHARE", `${Math.round((h.m[h.p] / sum) * 100)}%`],
        ["ALL RANKS", ms(mean)],
        ["VS RANKS", pct(h.m[h.p] / mean - 1)],
      ],
    });
  }
}

function toneColor(th: Theme, p: string) {
  return th[PHASE_TONE[p]] as string;
}

/**
 * The update ratio at the replay step as a column of tilted rings beside the history, one ring on each row of it. Each
 * ring's arc covers a log scale from 1e-5 once around to 1e-1.5, in the warn ink above 1e-2, where a layer updates too
 * fast. A tick on every ring marks 1e-3, so the ticks line up into a rule and a layer that has stopped learning falls
 * short of it.
 *
 * Every sample up to the replay step also leaves a short dash along the ring at its own ratio. The ticks add up, so
 * the ring brightens where the layer spent most of the run, and the spread of ticks is the layer's range. Recent
 * samples draw brighter, so the last few form a tail behind the arc's end that shows which way the ratio is moving.
 * The rings overlap like stacked discs and add up where they cross. A drag turns them. Each ring's group is named in
 * the left margin, in its finding's tone when a finding marks it.
 */
const TOWER = (ratio: number) => Math.max(0, Math.min(1, (Math.log10(ratio + 1e-12) + 5) / 3.5));

export class LayerTower extends AxCanvas {
  /** The arcs run counterclockwise from the back right, so the ratios most layers take lie along the near side. */
  private yaw = -0.31;
  private pad = { t: 8, b: 14, l: 52 };
  private dragging = false;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!run.d || !this.isConnected || !id.startsWith("layer:")) return null;
      const r = run.d.model.groups.indexOf(id.slice(6));
      if (r < 0) return null;
      const rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + this.pad.l / 2, y: rc.top + this.yOf(r), w: this.pad.l - 6, h: this.gap() - 1, kind: "row" };
      return within(this, p) ? p : null;
    });
    let d: { x: number; yaw: number } | null = null;
    this.cv.addEventListener("pointerdown", (e) => {
      d = { x: e.clientX, yaw: this.yaw };
      this.dragging = true;
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointerup", () => ((d = null), (this.dragging = false)));
    this.cv.addEventListener("pointermove", (e) => {
      if (d) {
        this.yaw = d.yaw - (e.clientX - d.x) * 0.01;
        this.invalidate();
        return;
      }
      this.invalidate();
      const r = this.rowAt(this.hover!.y);
      hub.setHover(r != null ? `layer:${run.d!.model.groups[r]}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.style.cursor = "grab";
  }

  private gap() {
    return (this.h - this.pad.t - this.pad.b) / run.d!.model.groups.length;
  }

  private yOf(r: number) {
    return this.pad.t + this.gap() * (r + 0.5);
  }

  private rowAt(y: number) {
    const r = Math.floor((y - this.pad.t) / this.gap());
    return r >= 0 && r < run.d!.model.groups.length ? r : null;
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g, m = d.model, groups = m.groups, n = groups.length;
    const last = m.steps.findIndex((s) => s > run.cursor);
    const c = Math.max(0, (last < 0 ? m.steps.length : last) - 1);
    const half = (this.w - this.pad.l) / 2;
    const cx = this.pad.l + half, R = Math.max(8, Math.min(half - 8, 90)), gap = this.gap();
    for (let r = 0; r < n; r++) {
      const name = groups[r], lit = hub.isLit(`layer:${name}`), mk = hub.mark(`layer:${name}`);
      const y = this.yOf(r);
      if (mk) {
        g.fillStyle = sevTone(th, mk.sev);
        g.fillRect(1, y - 3, 2, 6);
      }
      const ink = lit ? th.accent : mk ? sevTone(th, mk.sev) : alpha(th.text, name.endsWith("mlp") ? 0.5 : 0.75);
      this.label(name.toUpperCase(), this.pad.l - 6, y, ink, 7, "right");
      if (name === "wpe" || name.endsWith("mlp")) this.hair(6, y + gap / 2, this.pad.l - 4, y + gap / 2, th.text, 0.15);
    }
    const ry = Math.min(R * 0.3, gap * 0.9);
    // an arc of a ring in two strokes, the far half at 45% of the near half's strength, so the rings read as stacked
    const ell = (y: number, a0: number, a1: number, ink: string, a: number) => {
      const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 72));
      for (const near of [false, true]) {
        g.strokeStyle = alpha(ink, near ? a : a * 0.45);
        g.beginPath();
        let on = false;
        for (let k = 0; k <= steps; k++) {
          const t = this.yaw - (a0 + ((a1 - a0) * k) / steps);
          const x = cx + Math.cos(t) * R, yy = y + Math.sin(t) * ry;
          if (Math.sin(t) >= 0 !== near) {
            on = false;
            continue;
          }
          if (on) g.lineTo(x, yy);
          else g.moveTo(x, yy);
          on = true;
        }
        g.stroke();
      }
    };
    // the spine through the rings and their tracks, adding up where the rings cross
    this.hair(cx, this.yOf(0) - ry, cx, this.yOf(n - 1) + ry, alpha(th.text, 0.2), 1);
    this.blend(() => {
      g.lineWidth = 1;
      for (let r = 0; r < n; r++) ell(this.yOf(r), 0, Math.PI * 2, th.text, 0.16);
      g.lineWidth = 2;
      for (let r = 0; r < n; r++) {
        const ratio = m.u[c][r] / (m.w[c][r] + 1e-9);
        const v = TOWER(ratio);
        if (v > 0.005) ell(this.yOf(r), 0, v * Math.PI * 2, ratio > 1e-2 ? th.warn : th.s1, hub.isLit(`layer:${groups[r]}`) ? 0.85 : 0.5);
      }
      // older samples share a fixed budget of ink, so a ring's history reads the same early and late in the replay
      const base = Math.min(0.3, 6 / (c + 1));
      g.lineWidth = 4;
      for (let r = 0; r < n; r++) {
        const y = this.yOf(r);
        for (let k = 0; k <= c; k++) {
          const ratio = m.u[k][r] / (m.w[k][r] + 1e-9), age = c - k, v = TOWER(ratio) * Math.PI * 2;
          ell(y, v - 0.025, v + 0.025, ratio > 1e-2 ? th.warn : th.text, Math.min(1, base + 0.75 * Math.pow(0.6, age)));
        }
      }
    });
    // the 1e-3 mark on every ring, joined into a rule down the column
    const ta = this.yaw - TOWER(1e-3) * Math.PI * 2, tx = cx + Math.cos(ta) * R, tz = Math.sin(ta) * ry, front = Math.sin(ta) >= 0;
    this.hair(tx, this.yOf(0) + tz, tx, this.yOf(n - 1) + tz, alpha(th.text, front ? 0.6 : 0.3), 1, [2, 2]);
    for (let r = 0; r < n; r++) this.hair(tx - 2.5, this.yOf(r) + tz, tx + 2.5, this.yOf(r) + tz, th.text, front ? 0.9 : 0.45);
    this.label("1e-3", tx, this.h - 5, alpha(th.text, 0.5), 7, "center");
    const r = this.hover && !this.dragging ? this.rowAt(this.hover.y) : null;
    if (r == null) return cardAt(this, this.cv, null, null);
    const ratio = (k: number) => m.u[k][r] / (m.w[k][r] + 1e-9);
    const kv: [string, string][] = [
      ["RATIO", ratio(c).toExponential(2)],
      ["UPDATE", m.u[c][r].toExponential(2)],
      ["WEIGHT", m.w[c][r].toFixed(2)],
    ];
    if (c > 0) kv.push(["VS PREV", pct(ratio(c) / ratio(c - 1) - 1)]);
    cardAt(this, this.cv, this.hover, {
      tone: ratio(c) > 1e-2 ? th.warn : th.s1,
      chip: groups[r].toUpperCase(),
      right: `S${m.steps[c]}`,
      title: "Update / weight norm",
      rows: kv,
    });
  }
}

/* attention entropy per head ------------------------------------------------------------------------------------- */

export class HeadEntropy extends AxCanvas {
  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const h = this.cellAt();
      hub.setHover(h ? `head:${h[0]}:${h[1]}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    hub.anchor((id) => {
      if (!run.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { x0, y0, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + x0 + h * c + c / 2, y: rc.top + y0 + l * c + c / 2, w: c - 2, h: c - 2, kind: "cell" };
      return within(this, p) ? p : null;
    });
  }

  private cellAt(): [number, number] | null {
    if (!run.d || !this.hover) return null;
    const { x0, y0, c, L, H } = this.geom();
    const hit = cellAt({ x: x0, y: y0, cw: c, ch: c, cols: H, rows: L }, this.hover);
    return hit ? [hit.row, hit.col] : null;
  }

  private geom() {
    const d = run.d!;
    const L = d.meta.layers, H = d.meta.heads;
    const c = Math.min((this.w - 30 - (this.w > 300 ? 96 : 0)) / H, (this.h - 22) / L);
    return { x0: 24, y0: 12, c, L, H };
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g;
    const m = d.model;
    let idx = m.steps.findIndex((s) => s > run.cursor) - 1;
    if (idx < 0) idx = m.steps.length - 1;
    const ent = m.ent[idx];
    const { x0, y0, c, L, H } = this.geom();
    const maxE = Math.log(d.meta.ctx);
    this.label(`ENTROPY @S${m.steps[idx]}  NATS / ${maxE.toFixed(1)} MAX`, 0, 5, alpha(th.text, 0.45), 7.5);
    // each cell holds the head's last k × k samples as dots in reading order, the newest at the bottom right
    const k = c >= 15 ? 3 : 1, ds = (c - 3) / k;
    const bx = x0 + H * c + 14, bw = Math.max(20, Math.min(72, this.w - bx - 30)), means = this.w > 300;
    if (means) this.label("LAYER MEAN", bx, y0 - 6, alpha(th.text, 0.35), 6.5);
    for (let l = 0; l < L; l++) {
      this.label(`L${l}`, x0 - 4, y0 + l * c + c / 2, alpha(th.text, 0.6), 7.5, "right");
      for (let h = 0; h < H; h++) {
        const x = x0 + h * c, y = y0 + l * c;
        for (let i = 0; i < k * k; i++) {
          const j = idx - (k * k - 1 - i);
          const dx = x + 1.5 + (i % k) * ds, dy = y + 1.5 + Math.floor(i / k) * ds;
          if (j < 0) {
            g.fillStyle = alpha(th.text, 0.04);
          } else {
            const sharp = 1 - m.ent[j][l][h] / maxE;
            g.fillStyle = alpha(th.s2, (0.06 + sharp * 0.85) * (i === k * k - 1 ? 1 : 0.8));
          }
          g.fillRect(dx, dy, ds - (k > 1 ? 1 : 0), ds - (k > 1 ? 1 : 0));
        }
        if (hub.isLit(`head:${l}:${h}`)) {
          g.strokeStyle = th.text;
          g.strokeRect(x + 0.5, y + 0.5, c - 1, c - 1);
        }
        const mk = hub.mark(`head:${l}:${h}`);
        if (mk) cornerMark(g, th, x + 1, y + 1, c - 2, mk.sev, Math.min(6, c / 3));
      }
      // the layer's mean entropy against the scale's maximum, with a tick where it stood at the previous sample
      if (!means) continue;
      const mean = (q: number) => m.ent[q][l].reduce((u, v) => u + v, 0) / H;
      const my = y0 + l * c + c / 2;
      this.hair(bx, my, bx + bw, my, th.text, 0.2);
      g.fillStyle = alpha(th.s2, 0.7);
      g.fillRect(bx, my - 1.5, (mean(idx) / maxE) * bw, 3);
      if (idx > 0) this.hair(bx + (mean(idx - 1) / maxE) * bw, my - 4, bx + (mean(idx - 1) / maxE) * bw, my + 4, th.text, 0.8);
      this.label(mean(idx).toFixed(2), bx + bw + 4, my, alpha(th.text, 0.55), 7);
    }
    for (let h = 0; h < H; h++) this.label(`H${h}`, x0 + h * c + c / 2, y0 + L * c + 6, alpha(th.text, 0.45), 7, "center");
    const hc = this.cellAt();
    if (!hc) return cardAt(this, this.cv, null, null);
    const [l, h] = hc;
    const e = ent[l][h];
    const rows: [string, string][] = [
      ["ENTROPY", `${e.toFixed(2)} nats`],
      ["OF MAX", `${Math.round((e / maxE) * 100)}%`],
      ["SPREAD", `≈ ${fmt(Math.exp(e), 0)} tokens`],
    ];
    if (idx > 0) rows.push([`VS S${m.steps[idx - 1]}`, `${e - m.ent[idx - 1][l][h] >= 0 ? "+" : ""}${(e - m.ent[idx - 1][l][h]).toFixed(2)}`]);
    cardAt(this, this.cv, this.hover, {
      tone: th.s2,
      chip: `L${l} · H${h}`,
      right: `S${m.steps[idx]}`,
      title: "Attention entropy",
      share: 1 - e / maxE,
      rows,
    });
  }
}

/* analyst jobs over the replayed prefix ----------------------------------------------------------------------- */

export function trainJobs(): Job[] {
  const d = run.d!;
  const cur = run.cursor;
  const W = d.meta.world;
  const jobs: Job[] = [];

  jobs.push({
    id: "skew", label: "rank skew",
    run: function* () {
      const out: Finding[] = [];
      const win = 50;
      const flagged: { r: number; a: number; b: number; data: number; others: number; wait: number }[] = [];
      for (let a = 0; a + win <= cur; a += win) {
        const meds = d.ranks.map((rk) => median(rk.data.slice(a, a + win)));
        const all = [...meds].sort((x, y) => x - y);
        const mid = all[W >> 1];
        meds.forEach((m, r) => {
          if (m > mid * 5 && m - mid > 0.005) {
            const others = d.ranks.filter((_, i) => i !== r).map((_, i) => i);
            const wait = median(others.map((i) => median(run.arSum[i < r ? i : i + 1].slice(a, a + win))));
            const last = flagged[flagged.length - 1];
            if (last && last.r === r && last.b === a) (last.b = a + win), (last.data += m), (last.others += mid), (last.wait += wait);
            else flagged.push({ r, a, b: a + win, data: m, others: mid, wait });
          }
        });
        yield a / cur;
      }
      for (const f of flagged) {
        const n = (f.b - f.a) / win;
        const dm = (f.data / n) * 1000, om = (f.others / n) * 1000, wm = (f.wait / n) * 1000;
        const ids = [`rank:${f.r}`, `phase:${f.r}:data`];
        for (let i = 0; i < W; i++) if (i !== f.r) ids.push(`phase:${i}:ar`);
        for (let s = f.a; s < f.b; s += 100) ids.push(`rs:${f.r}:${s}`);
        out.push({
          id: `skew:${f.r}:${f.a}`, job: "rank skew", severity: "alert",
          title: `Rank ${f.r} data stall`, metric: `+${fmt(dm - om, 1)} ms`, where: `R${f.r} · S${f.a}–${f.b - 1}`,
          facts: [
            ["Data load", `${fmt(dm, 1)} ms/step, others ${fmt(om, 2)} ms`],
            ["Peer wait", `${fmt(wm, 1)} ms/step in all-reduce`],
            ["Steps", `${f.a}–${f.b - 1} (${f.b - f.a})`],
          ],
          evidence: ids, focus: `rank:${f.r}`, range: [f.a, f.b - 1], tag: `R${f.r} DATA STALL`, notes: { [`rank:${f.r}`]: "STALL" },
        });
      }
      return out;
    },
  });

  jobs.push({
    id: "spike", label: "loss spike",
    run: function* () {
      const out: Finding[] = [];
      for (let r = 0; r < W; r++) {
        const L = d.ranks[r].loss;
        for (let s = 200; s <= cur; s++) {
          const ref = run.ewma[s - 1];
          const resid = L[s] - ref;
          if (resid > 1.0) {
            const g = d.ranks[r].gnorm[s];
            const peer = Math.max(...d.ranks.filter((_, i) => i !== r).map((k) => k.loss[s] - ref));
            out.push({
              id: `spike:${r}:${s}`, job: "loss spike", severity: "warn",
              title: `Loss spike on rank ${r}`, metric: L[s].toFixed(2), where: `R${r} · S${s}`,
              facts: [
                ["Loss", `${L[s].toFixed(3)}, running mean ${ref.toFixed(3)}`],
                ["Other ranks", `max ${peer >= 0 ? "+" : ""}${peer.toFixed(3)} from mean`],
                ["Grad norm", `${g.toFixed(1)}, clipped to 1.0`],
              ],
              evidence: [`step:${s}`, `gnorm:${s}`, `rank:${r}`, `rs:${r}:${s}`], focus: `step:${s}`, range: [s, s], tag: `R${r} SPIKE`,
            });
          }
          if (s % 200 === 0) yield (r + s / cur) / W;
        }
      }
      return out;
    },
  });

  jobs.push({
    id: "clip", label: "clip rate",
    run: function* () {
      const g = d.ranks[0].gnorm;
      const win = 100;
      let last = -1;
      for (let a = 0; a + win <= cur; a += win) {
        const k = g.slice(a, a + win).filter((v) => v > 1).length / win;
        if (k > 0.25) last = a + win;
        yield a / cur;
      }
      const total = g.slice(0, cur + 1).filter((v) => v > 1).length;
      if (cur < 300) return [];
      return [{
        id: "clip", job: "clip rate", severity: "info", title: "Clipping ends early", metric: `${fmt((total / (cur + 1)) * 100, 1)}%`, where: last > 0 ? `S0–${last}` : "",
        facts: [
          ["Clipped", `${total} of ${cur + 1} steps`],
          ["Frequent until", last > 0 ? `S${last} (>25% of 100-step window)` : "never"],
          ["Threshold", "grad norm 1.0"],
        ],
        evidence: [`gnorm:${Math.max(0, last - 50)}`, `step:${Math.max(0, last)}`],
      }];
    },
  });

  jobs.push({
    id: "fit", label: "loss forecast",
    run: function* () {
      if (cur < 400) return [];
      const from = d.meta.warmup + 50;
      const xs: number[] = [], ys: number[] = [];
      for (let s = from; s <= cur; s += 5) xs.push(s), ys.push(run.ewma[s]);
      let best = { a: 0, b: 0, c: 0, err: Infinity };
      for (let ci = 0; ci < 40; ci++) {
        const c = 0.15 + ci * 0.03;
        const X = xs.map((s) => Math.pow(s, -c));
        const mx = X.reduce((u, v) => u + v, 0) / X.length, my = ys.reduce((u, v) => u + v, 0) / ys.length;
        let sxy = 0, sxx = 0;
        X.forEach((x, i) => ((sxy += (x - mx) * (ys[i] - my)), (sxx += (x - mx) ** 2)));
        const b = sxy / sxx, a = my - b * mx;
        const err = X.reduce((u, x, i) => u + (a + b * x - ys[i]) ** 2, 0);
        if (err < best.err) best = { a, b, c, err };
        yield ci / 40;
      }
      const resid = xs.map((s, i) => d.ranks[0].gloss[s] - (best.a + best.b * Math.pow(s, -best.c)));
      const sd = Math.sqrt(resid.reduce((u, v) => u + v * v, 0) / resid.length);
      run.fit = { a: best.a, b: best.b, c: best.c, sd, from };
      const end = d.meta.steps - 1;
      const proj = best.a + best.b * Math.pow(end, -best.c);
      const dbl = best.a + best.b * Math.pow(end * 2, -best.c);
      return [{
        id: "fit", job: "loss forecast", severity: "info", title: "Projected final loss", metric: proj.toFixed(3), where: `S${end}`,
        facts: [
          ["Projection", `${proj.toFixed(3)} ± ${(sd * 2).toFixed(3)}`],
          ["At 2× steps", dbl.toFixed(3)],
          ["Fit", `a + b·s^-c, c = ${best.c.toFixed(2)}, floor ${best.a.toFixed(3)}`],
          ["Window", `S${from}–${cur}`],
        ],
        evidence: ["forecast", `step:${cur}`],
      }];
    },
  });

  jobs.push({
    id: "gap", label: "generalization gap",
    run: function* () {
      const evs = d.events.filter((e) => e.kind === "eval" && e.step <= cur && e.step > 0);
      yield 0.5;
      if (evs.length < 3) return [];
      const gaps = evs.map((e) => e.val! - run.ewma[e.step]);
      const k0 = Math.min(2, evs.length - 1);
      const last = gaps[gaps.length - 1], first = gaps[k0];
      const sg = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;
      return [{
        id: "gap", job: "generalization gap", severity: last > 0.12 ? "warn" : "info", title: last > first + 0.03 ? "Validation gap widening" : "Validation tracks train", metric: sg(last), where: `S${evs[evs.length - 1].step}`,
        facts: [
          ["Val − train", `${sg(first)} at S${evs[k0].step}, ${sg(last)} at S${evs[evs.length - 1].step}`],
          ["Epochs", (cur * d.meta.batch * d.meta.ctx * d.meta.world / d.meta.corpus_bytes).toFixed(1)],
          ["Corpus", `${fmt(d.meta.corpus_bytes / 1e6, 1)} MB stdlib source`],
        ],
        evidence: evs.slice(-4).map((e) => `eval:${e.step}`),
      }];
    },
  });

  jobs.push({
    id: "layers", label: "update ratio",
    run: function* () {
      const m = d.model;
      const idx = Math.max(0, m.steps.findIndex((s) => s > cur) - 1);
      const a = Math.max(0, idx - 20);
      const out: Finding[] = [];
      const ratios = m.groups.map((_, gi) => {
        let s = 0;
        for (let i = a; i <= idx; i++) s += m.u[i][gi] / (m.w[i][gi] + 1e-9);
        return s / (idx - a + 1);
      });
      yield 0.6;
      const med = median(ratios);
      const hi = ratios.map((v, i) => [v, i] as const).filter(([v]) => v > med * 2.2).sort((x, y) => y[0] - x[0]);
      const lo = ratios.map((v, i) => [v, i] as const).filter(([v]) => v < med / 2.2).sort((x, y) => x[0] - y[0]);
      const names = (xs: (readonly [number, number])[]) => xs.map(([, i]) => m.groups[i].toUpperCase()).join(", ");
      if (hi.length) out.push({
        id: "layers:hi", job: "update ratio", severity: "info", title: hi.length === 1 ? "1 group updates fast" : `${hi.length} groups update fast`, metric: `${(hi[0][0] / med).toFixed(1)}×`, where: m.groups[hi[0][1]].toUpperCase(),
        facts: [["Groups", names(hi)], ["Median |Δw|/|w|", med.toExponential(1)], ["Window", `last ${(idx - a) * 10} steps`]],
        evidence: hi.map(([, i]) => `layer:${m.groups[i]}`), notes: Object.fromEntries(hi.map(([, i]) => [`layer:${m.groups[i]}`, "FAST"])),
      });
      if (lo.length) out.push({
        id: "layers:lo", job: "update ratio", severity: "info", title: lo.length === 1 ? `${m.groups[lo[0][1]].toUpperCase()} nearly frozen` : `${lo.length} groups nearly frozen`, metric: `${(med / lo[0][0]).toFixed(1)}×`, where: m.groups[lo[0][1]].toUpperCase(),
        facts: [["Groups", names(lo)], ["Median |Δw|/|w|", med.toExponential(1)], ["Window", `last ${(idx - a) * 10} steps`]],
        evidence: lo.map(([, i]) => `layer:${m.groups[i]}`), notes: Object.fromEntries(lo.map(([, i]) => [`layer:${m.groups[i]}`, "SLOW"])),
      });
      return out;
    },
  });

  jobs.push({
    id: "heads", label: "attention sharpness",
    run: function* () {
      const m = d.model;
      const idx = Math.max(0, m.steps.findIndex((s) => s > cur) - 1);
      const e0 = m.ent[1], e1 = m.ent[idx];
      const heads: { l: number; h: number; v: number; dv: number }[] = [];
      e1.forEach((row, l) => row.forEach((v, h) => heads.push({ l, h, v, dv: e0[l][h] - v })));
      yield 0.5;
      heads.sort((a, b) => a.v - b.v);
      const sharp = heads.slice(0, 4);
      if (cur < 200) return [];
      return [{
        id: "heads", job: "attention sharpness", severity: "info", title: "Sharpest attention heads", metric: `${sharp[0].v.toFixed(2)} nats`, where: `L${sharp[0].l}H${sharp[0].h}`,
        facts: [
          ["Heads", sharp.map((x) => `L${x.l}H${x.h} ${x.v.toFixed(2)}`).join(", ")],
          ["Drop since S10", `${sharp[0].dv.toFixed(2)} nats`],
          ["Uniform", `${Math.log(d.meta.ctx).toFixed(2)} nats over ${d.meta.ctx} positions`],
        ],
        evidence: sharp.map((x) => `head:${x.l}:${x.h}`), notes: Object.fromEntries(sharp.map((x) => [`head:${x.l}:${x.h}`, "SHARP"])),
      }];
    },
  });

  jobs.push({
    id: "ckpt", label: "checkpoint cost",
    run: function* () {
      const ck = d.events.filter((e) => e.kind === "ckpt" && e.step <= cur);
      yield 0.5;
      if (!ck.length) return [];
      const med = stepMedian(cur + 1);
      const mean = ck.reduce((u, e) => u + e.dur, 0) / ck.length;
      return [{
        id: "ckpt", job: "checkpoint cost", severity: mean > med * 5 ? "warn" : "info", title: "Checkpoints block all ranks", metric: `${fmt(mean * 1000, 0)} ms`, where: `${ck.length}× · R0`,
        facts: [
          ["Checkpoints", ck.map((e) => `S${e.step}`).join(" ")],
          ["Size", `${fmt((ck[0].bytes ?? 0) / 1e6, 1)} MB`],
          ["Duration", `${fmt(mean * 1000, 0)} ms, ${(mean / med).toFixed(1)}× median step`],
        ],
        evidence: ck.map((e) => `step:${e.step}`),
      }];
    },
  });

  return jobs;
}

/* page -------------------------------------------------------------------------------------------------------- */

export function mountTrain(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  stage.innerHTML = `
    <div class="tr-page">
    <ax-panel variant="bare" class="tr-kpi-panel"><div class="kpis" id="tr-kpis"></div></ax-panel>
    <ax-split id="tr-cols" dir="row" sizes="70,30">
      <ax-split id="tr-left" dir="col" sizes="60,40">
        <ax-panel code="T1" title="Loss" sub="Trajectory" foldable>
          <span slot="meta" id="tr-transport"></span>
          <span slot="fold" class="t5" id="tr-fold-loss"></span>
          <tr-loss></tr-loss>
        </ax-panel>
        <ax-panel code="T2" title="Rank" sub="Timing" foldable>
          <tr-ranks class="fill"></tr-ranks>
        </ax-panel>
      </ax-split>
      <ax-split id="tr-right" dir="col" sizes="36,24,40">
        <ax-panel code="T5" id="tr-side"></ax-panel>
        <ax-panel code="T3" title="Phase" sub="Split" foldable>
          <tr-phases class="fill"></tr-phases>
        </ax-panel>
        <ax-panel code="T4" title="Layers" sub="Entropy · Update" foldable>
          <div class="fill" style="display:flex;min-height:0">
            <tr-heads style="flex:1 1 0;min-width:0"></tr-heads>
            <tr-tower style="flex:0 0 44%;min-width:0"></tr-tower>
          </div>
        </ax-panel>
      </ax-split>
    </ax-split>
    </div>`;
  const side = stage.querySelector<HTMLElement>("#tr-side")!;
  const samplesEl = el("div", "samples");
  samplesEl.id = "tr-samples";
  const alerts = el("div", "tr-alerts");
  const logEl = el("div", "tr-log");
  const LOG = 48;
  const logRows = Array.from({ length: LOG }, (_, i) => {
    const row = el("div", "tr-log__l");
    // the newest line at the bottom shows dim, as a front still arriving, and older lines dim upwards
    row.style.opacity = String(i === LOG - 1 ? 0.35 : Math.max(0.25, 1 - (LOG - 2 - i) * 0.05));
    return row;
  });
  logEl.append(...logRows);
  alerts.append(document.createElement("ax-issues"), logEl);
  panelTabs(side, [
    { key: "alerts", label: "Alerts", node: alerts, count: true },
    { key: "samples", label: "Eval samples", node: samplesEl },
  ]);

  const d = run.d!;
  ctx.innerHTML = "";
  const tr = transport(d);
  ctx.append(
    kv("RUN", `gpt-byte-${d.meta.layers}L`),
    kv("MODEL", `${fmt(d.meta.params / 1e6, 2)}M · d${d.meta.dim} · ${d.meta.heads}H`),
    kv("DP", `${d.meta.world}× gloo · CPU`),
  );
  stage.querySelector("#tr-transport")!.append(tr.root);

  const kpis = stage.querySelector("#tr-kpis")!;
  const stat = (label: string, tip: string, tone?: string) => {
    const s = document.createElement("ax-stat") as AxStat;
    s.setAttribute("size", "m");
    s.setAttribute("label", label);
    s.setAttribute("text", "–");
    s.setAttribute("tip", tip);
    if (tone) s.setAttribute("tone", tone), s.setAttribute("colored", "");
    kpis.append(s);
    return s;
  };
  // four ratios that say how the run is going, as one gauge ahead of the readings
  const rings = document.createElement("ax-rings") as AxRings;
  rings.setAttribute("sub", "RUN");
  kpis.append(rings);
  let peakTok = 0;
  const kStep = stat("Step", `Replay position of ${fmt(d.meta.steps)} steps.`);
  const progFill = el("i");
  kStep.append(el("div", "tr-prog"));
  kStep.lastElementChild!.append(progFill);
  const kLoss = stat("Train loss", "EWMA 0.96 of rank 0 loss, nats per byte.", "s1");
  const kVal = stat("Val loss", "Loss on 64 x 128 B held out.", "s3");
  const kTok = stat("Throughput", "Tokens per second over all ranks, last 50 steps.");
  const kStepT = stat("Step time", "p50 / p95 of the slowest rank, last 50 steps, in ms.");
  const kEta = stat("ETA", "Time left at the current rate.");
  const kG = stat("Grad norm", "Pre-clip gradient norm on rank 0.", "s4");
  for (const k of [kLoss, kVal, kG]) k.setAttribute("split", "");
  const rLoss = rangeBar(kLoss, (a, b) => [a.toFixed(2), b.toFixed(2)]);
  const rTok = rangeBar(kTok, (_, b) => ["0", `PK ${fmt(b, 0)}`]);
  const rStepT = rangeBar(kStepT, (a, b) => [fmt(a * 1000, 0), fmt(b * 1000, 0)]);
  const rG = rangeBar(kG, () => ["0", "2.0"]);
  // each KPI sparkline covers the run so far in up to 60 buckets, one mean per bucket
  const SPARK = 60;
  const series = (c: number, f: (s: number) => number) => {
    const per = Math.max(1, (c + 1) / SPARK);
    const out: number[] = [];
    for (let b = 0; b * per <= c; b++) {
      const s0 = Math.floor(b * per), s1 = Math.min(c, Math.max(s0, Math.floor((b + 1) * per) - 1));
      let sum = 0;
      for (let s = s0; s <= s1; s++) sum += f(s);
      out.push(sum / (s1 - s0 + 1));
    }
    return out;
  };
  const tokRate = (s: number) => (s ? (d.meta.batch * d.meta.ctx * d.meta.world) / Math.max(1e-3, d.ranks[0].t1[s] - d.ranks[0].t1[s - 1]) : 0);

  const samples = stage.querySelector("#tr-samples")!;
  let shownEvals = 0;
  const foldLoss = stage.querySelector("#tr-fold-loss")!;
  let lastScan = -1;

  const update = () => {
    const c = run.cursor;
    const done = c / Math.max(1, d.meta.steps - 1);
    rings.setAttribute("value", `${Math.round(done * 100)}%`);
    kStep.setAttribute("text", fmt(c));
    progFill.style.width = `${done * 100}%`;
    kLoss.setAttribute("text", run.ewma[c].toFixed(3));
    const ev = d.events.filter((e) => e.kind === "eval" && e.step <= c);
    kVal.setAttribute("text", ev.length ? ev[ev.length - 1].val!.toFixed(3) : "–");
    const a = Math.max(0, c - 50);
    const dt = d.ranks[0].t1[c] - d.ranks[0].t0[a];
    const tok = ((c - a + 1) * d.meta.batch * d.meta.ctx * d.meta.world) / Math.max(dt, 1e-3);
    kTok.setAttribute("text", fmt(tok, 0));
    peakTok = c < 2 ? tok : Math.max(peakTok, tok);
    const win = run.step.slice(a, c + 1).sort((x, y) => x - y);
    const p50 = win[win.length >> 1], p95 = win[Math.floor(win.length * 0.95)], gn = d.ranks[0].gnorm[c];
    rings.rings = [
      { value: 1 - done, label: "Left", text: fmt(d.meta.steps - 1 - c) },
      { value: tok / Math.max(1, peakTok), label: "Tok/peak", text: (tok / Math.max(1, peakTok)).toFixed(2) },
      { value: p50 / Math.max(1e-6, p95), label: "p50/p95", text: (p50 / Math.max(1e-6, p95)).toFixed(2) },
      { value: gn, label: "Grad/clip", text: gn.toFixed(2), tone: gn >= 1 ? "warn" : "s4" },
    ];
    kStepT.setAttribute("text", `${fmt(win[win.length >> 1] * 1000, 0)} / ${fmt(win[Math.floor(win.length * 0.95)] * 1000, 0)}`);
    const per = dt / Math.max(1, c - a);
    const left = (d.meta.steps - 1 - c) * per;
    kEta.setAttribute("text", c >= d.meta.steps - 1 ? "DONE" : `${Math.floor(left / 60)}:${String(Math.round(left % 60)).padStart(2, "0")}`);
    kEta.setAttribute("foot", `${fmt(per * 1000, 0)} MS / STEP`);
    kG.setAttribute("text", d.ranks[0].gnorm[c].toFixed(2));
    let wlo = Infinity, whi = -Infinity, rlo = Infinity, rhi = -Infinity, glo = Infinity, ghi = -Infinity;
    for (const rk of d.ranks) {
      for (let s = a; s <= c; s++) (wlo = Math.min(wlo, rk.loss[s])), (whi = Math.max(whi, rk.loss[s]));
      rlo = Math.min(rlo, rk.loss[c]);
      rhi = Math.max(rhi, rk.loss[c]);
      glo = Math.min(glo, rk.gnorm[c]);
      ghi = Math.max(ghi, rk.gnorm[c]);
    }
    rLoss.set(wlo, whi, rlo, rhi, run.ewma[c]);
    rStepT.set(win[0], win[win.length - 1], p50, p95, run.step[c]);
    rTok.set(0, peakTok, 0, tok, tok);
    rG.set(0, 2, glo, ghi, gn, 1);
    const pe = ev[ev.length - 2], le = ev[ev.length - 1];
    if (le) kVal.setAttribute("foot", pe ? `Δ ${signed(le.val! - pe.val!, 3)} · S${le.step}` : `S${le.step}`);
    else kVal.removeAttribute("foot");
    kLoss.data = series(c, (s) => run.ewma[s]);
    kVal.data = ev.map((e) => e.val!);
    kTok.data = series(c, tokRate).slice(1);
    kStepT.data = series(c, (s) => run.step[s]);
    kG.data = series(c, (s) => d.ranks[0].gnorm[s]);
    kEta.data = series(c, (s) => (d.meta.steps - 1 - s) * run.step[s]);
    setText(foldLoss, `S${c} · ${run.ewma[c].toFixed(3)}`);
    if (ev.length !== shownEvals) {
      shownEvals = ev.length;
      samples.replaceChildren(
        ...ev.slice().reverse().map((e) => {
          const row = el("div", "sample");
          row.dataset.id = `eval:${e.step}`;
          const k = el("div", "sample__k");
          k.append(el("b", "", `S${e.step}`), document.createTextNode(`VAL ${e.val!.toFixed(3)}`));
          const t = el("div", "sample__t");
          const seed = e.sample!.slice(0, 48).replace(/\s+/g, " ").trim(), gen = e.sample!.slice(48);
          t.append(el("mark", "", seed.slice(-28) + " "), document.createTextNode(gen.replace(/\n/g, "↵\n").replace(/ {4}/g, "  ")));
          row.append(k, t);
          row.addEventListener("pointerenter", () => hub.setHover(`eval:${e.step}`));
          row.addEventListener("pointerleave", () => hub.setHover(null));
          return row;
        }),
      );
    }
    // the run's log: every tenth step, with evals and checkpoints on their own lines
    const lines: string[] = [];
    for (let s = Math.max(0, c - c % 10 - 10 * LOG); s <= c && lines.length < LOG * 2; s += 10) {
      const rk = d.ranks[0];
      lines.push(`S${String(s).padStart(4, "0")}  LOSS ${rk.gloss[s].toFixed(3)}  GN ${rk.gnorm[s].toFixed(2)}  LR ${rk.lr[s].toExponential(1).toUpperCase()}  ${fmt(run.step[s] * 1000, 0)} MS`);
      for (const e of d.events) {
        if (e.step < s || e.step >= s + 10 || e.step > c) continue;
        lines.push(e.kind === "eval" ? `S${String(e.step).padStart(4, "0")}  EVAL  VAL ${e.val!.toFixed(3)}  ${fmt(e.dur * 1000, 0)} MS` : `S${String(e.step).padStart(4, "0")}  CKPT  ${fmt(e.dur * 1000, 0)} MS  ${e.bytes ? fmt(e.bytes / 1e6, 1) + " MB" : ""}`);
      }
    }
    const tail = lines.slice(-LOG);
    logRows.forEach((row, i) => setText(row, tail[i - (LOG - tail.length)] ?? ""));
    tr.paint();
    const bucket = Math.floor(c / 250);
    if (bucket !== lastScan && (c % 250 > 5 || c === d.meta.steps - 1)) {
      lastScan = bucket;
      analyzer.submit(trainJobs());
    }
    for (const n of stage.querySelectorAll("tr-loss, tr-ranks, tr-phases, tr-tower, tr-heads")) (n as AxCanvas).invalidate();
  };

  hub.anchor((id) => {
    if (!id.startsWith("eval:")) return null;
    const row = samples.querySelector<HTMLElement>(`[data-id="${id}"]`);
    if (!row) return null;
    const r = row.getBoundingClientRect();
    const p: Spot = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, kind: "row" };
    return within(samples, { x: r.left, y: r.top + 8 }) ? p : null;
  });
  hub.addEventListener("change", () => {
    for (const row of samples.querySelectorAll<HTMLElement>(".sample")) row.classList.toggle("is-lit", hub.isLit(row.dataset.id!));
  }, { signal: hub.signal });

  // the cursor advances every frame so the loss plot grows smoothly. The rank strip draws whole steps, so it redraws
  // only when the cursor passes one. Readouts and the slower plots follow on the data clock.
  let acc = 0, moved = false;
  const loss = stage.querySelectorAll<AxCanvas>("tr-loss");
  const ranks = stage.querySelectorAll<AxCanvas>("tr-ranks");
  const stopFrame = ticker.add((dt) => {
    if (!run.playing || !store.s.live || run.cursor >= d.meta.steps - 1) return;
    acc += dt * run.rate;
    const n = Math.floor(acc);
    acc -= n;
    run.cursor = Math.min(d.meta.steps - 1, run.cursor + n);
    run.at = run.cursor >= d.meta.steps - 1 ? run.cursor : run.cursor + acc;
    moved ||= n > 0;
    for (const q of loss) q.invalidate();
    if (n > 0) for (const q of ranks) q.invalidate();
  });
  const stopData = onData(() => {
    if (moved) (moved = false), update();
  });
  const stopBars = ticker.add((dt) => {
    for (const r of [rLoss, rStepT, rTok, rG]) r.tick(dt);
  });
  const stop = () => (stopFrame(), stopData(), stopBars());
  tr.onSeek = (s) => {
    run.cursor = run.at = s;
    acc = 0;
    if (s < 250) hub.resetFindings();
    lastScan = -1;
    update();
  };
  update();
  return () => stop();
}

/**
 * A range under a KPI: a track with end ticks and its bounds printed above them, a filled span inside it, a tick at
 * the current value and an optional mark, such as a clip threshold. `set` takes new values on the data clock, and
 * `tick` eases the drawn values toward them every frame, with a time constant of a quarter second, so the span and
 * the tick glide instead of stepping at 10 Hz. A seek of more than 50 steps jumps straight to the new values.
 */
function rangeBar(host: HTMLElement, text: (a: number, b: number) => [string, string]) {
  const root = el("div", "tr-range");
  const span = el("i"), tick = el("b"), mark = el("u"), lo = el("span", "tr-range__lo"), hi = el("span", "tr-range__hi");
  root.append(span, mark, tick, lo, hi);
  host.append(root);
  let cur: number[] | null = null, want: number[] = [], at: number | undefined, last = -1;
  const paint = () => {
    const [a, b, s0, s1, v] = cur!;
    const [loT, hiT] = text(a, b);
    const pct = (x: number) => Math.max(0, Math.min(100, ((x - a) / (b - a || 1)) * 100));
    span.style.left = `${pct(s0)}%`;
    span.style.width = `${Math.max(0, pct(s1) - pct(s0))}%`;
    tick.style.left = `${pct(v)}%`;
    mark.hidden = at == null;
    if (at != null) mark.style.left = `${pct(at)}%`;
    setText(lo, loT);
    setText(hi, hiT);
  };
  return {
    set(...raw: [number, number, number, number, number, number?]) {
      want = raw.slice(0, 5) as number[];
      at = raw[5];
      const jump = !cur || Math.abs(run.cursor - last) > 50;
      last = run.cursor;
      if (jump) (cur = [...want]), paint();
    },
    tick(dt: number) {
      if (!cur) return;
      const eps = Math.max(1e-9, Math.abs(want[1] - want[0]) * 1e-4);
      if (cur.every((x, i) => Math.abs(want[i] - x) <= eps)) return;
      const k = 1 - Math.exp(-dt / 0.25);
      cur = cur.map((x, i) => x + (want[i] - x) * k);
      paint();
    },
  };
}

function kv(k: string, v: string) {
  const w = el("span", "");
  w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
  return w;
}

function transport(d: TrainData) {
  const root = el("div", "transport");
  const btn = el("span", "transport__btn");
  const scrub = el("div", "transport__scrub");
  const fill = el("div", "transport__fill");
  const head = el("div", "transport__head");
  const marks = el("div", "transport__marks");
  const live = el("span", "transport__live");
  const ev = el("span", "ctx-v");
  for (const e of d.events) {
    if (e.kind !== "ckpt") continue;
    const i = el("i");
    i.style.left = `${(e.step / (d.meta.steps - 1)) * 100}%`;
    marks.append(i);
  }
  scrub.append(marks, fill, head);
  root.append(btn, scrub, live, ev);
  const api = {
    root,
    onSeek: (_s: number) => {},
    paint() {
      const k = run.cursor / (d.meta.steps - 1);
      fill.style.width = `${k * 100}%`;
      head.style.left = `${k * 100}%`;
      btn.innerHTML = run.playing
        ? `<svg viewBox="0 0 8 8"><rect x="1" y="1" width="2" height="6"/><rect x="5" y="1" width="2" height="6"/></svg>`
        : `<svg viewBox="0 0 8 8"><path d="M1 1 L7 4 L1 7Z"/></svg>`;
      const done = run.cursor >= d.meta.steps - 1;
      setText(live, done ? "COMPLETE" : run.playing ? "● LIVE" : "PAUSED");
      live.classList.toggle("is-replay", !run.playing || done);
      setText(ev, `×${run.rate} STEP/S`);
    },
  };
  btn.addEventListener("click", () => {
    run.playing = !run.playing;
    api.paint();
  });
  const seek = (e: PointerEvent) => {
    const r = scrub.getBoundingClientRect();
    const s = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (d.meta.steps - 1));
    api.onSeek(s);
  };
  scrub.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    scrub.setPointerCapture(e.pointerId);
    seek(e);
    const mv = (ev: PointerEvent) => seek(ev);
    scrub.addEventListener("pointermove", mv);
    scrub.addEventListener("lostpointercapture", () => scrub.removeEventListener("pointermove", mv), { once: true });
  });
  return api;
}

export async function loadTrain() {
  if (run.d) return run.d;
  const d = (await (await fetch("./data/train.json")).json()) as TrainData;
  run.d = d;
  prep(d);
  return d;
}

export function defineTrain() {
  const defs: [string, CustomElementConstructor][] = [
    ["tr-loss", TrainLoss], ["tr-ranks", RankHeat], ["tr-phases", PhaseBars], ["tr-tower", LayerTower], ["tr-heads", HeadEntropy],
  ];
  for (const [n, c] of defs) if (!customElements.get(n)) customElements.define(n, c);
}
