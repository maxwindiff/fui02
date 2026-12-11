import { AxCanvas, alpha, el, fmt, onData, setText, store, ticker, type Theme, hub, within, type Spot, type Finding, hideCard, showCard, type Card, cornerMark, panelTabs, type Analyzer, type Job, cellAt } from "../ax";
import type { AxStat } from "../ax/type";
import type { AxRings } from "../ax/dense";
import { TrainTerrain, terrain, type Rows, type Height, type View, type Across, type Down } from "./hero";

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
    return { top, rh, L: 26, W: this.w - 26 - 52 };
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
    all.forEach((m, r) => {
      const y = top + r * rh;
      this.label(`R${r}`, 0, y + rh * 0.45, hub.isLit(`rank:${r}`) ? th.accent : alpha(th.text, 0.7), 8.5, "left", 1, true, 600);
      let x = L;
      for (const p of PHASES) {
        const w = (m[p] / total) * W;
        const lit = hub.isLit(`phase:${r}:${p}`);
        g.fillStyle = alpha(toneColor(th, p), lit ? 0.85 : 0.42);
        g.fillRect(x, y + 2, Math.max(0, w - 1), rh * 0.62);
        g.fillStyle = toneColor(th, p);
        g.fillRect(x, y + 2, Math.max(0, w - 1), 1.5);
        if (lit) {
          g.strokeStyle = th.text;
          g.strokeRect(x - 0.5, y + 1.5, w, rh * 0.62 + 1);
        }
        x += w;
      }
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

/* attention entropy per head ----------------------------------------------------------------------------- */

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
    const c = Math.min((this.w - 30) / H, (this.h - 22) / L);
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
    for (let l = 0; l < L; l++) {
      this.label(`L${l}`, x0 - 4, y0 + l * c + c / 2, alpha(th.text, 0.6), 7.5, "right");
      for (let h = 0; h < H; h++) {
        const v = ent[l][h] / maxE;
        const sharp = 1 - v;
        const x = x0 + h * c, y = y0 + l * c;
        g.fillStyle = alpha(th.s2, 0.06 + sharp * 0.85);
        g.fillRect(x + 1, y + 1, c - 2, c - 2);
        if (hub.isLit(`head:${l}:${h}`)) {
          g.strokeStyle = th.text;
          g.strokeRect(x + 0.5, y + 0.5, c - 1, c - 1);
        }
        const mk = hub.mark(`head:${l}:${h}`);
        if (mk) cornerMark(g, th, x + 1, y + 1, c - 2, mk.sev, Math.min(6, c / 3));
        if (c > 18) this.label(ent[l][h].toFixed(1), x + c / 2, y + c / 2, sharp > 0.55 ? th.void : alpha(th.text, 0.6), 7, "center");
      }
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
    <ax-split id="tr-main" dir="row" sizes="71,29">
      <ax-panel code="T1" title="Run" sub="Terrain" id="tr-hero" foldable>
        <span slot="meta" id="tr-transport"></span>
        <span slot="fold" class="t5" id="tr-fold-loss"></span>
        <div class="terrain-ctl">
          <ax-segment id="tt-across" label="Across" options="step=Step,stage=Stage"></ax-segment>
          <ax-segment id="tt-rows" label="Rows" options="gpu=GPU,stage=Stage,replica=Replica,rank=Rank,layer=Layer"></ax-segment>
          <ax-segment id="tt-height" label="Up" options="slow=Slow,blame=Blame,data=Data,compute=Compute,network=Network,ratio=Update"></ax-segment>
          <ax-segment id="tt-down" label="Down" options="off=Off,blame=Blame,spread=Spread,grad=Grad"></ax-segment>
          <ax-segment id="tt-view" label="View" options="front=Front,iso=Iso,top=Top"></ax-segment>
        </div>
        <tr-terrain class="fill"></tr-terrain>
      </ax-panel>
      <div class="col">
        <ax-panel code="T2" id="tr-side" class="fill"></ax-panel>
        <ax-panel code="T3" title="Phase" sub="Split" foldable style="flex:0 0 28%">
          <tr-phases class="fill"></tr-phases>
        </ax-panel>
        <ax-panel code="T4" title="Head" sub="Entropy" foldable style="flex:0 0 30%">
          <tr-heads class="fill"></tr-heads>
        </ax-panel>
      </div>
    </ax-split>
    </div>`;
  const side = stage.querySelector<HTMLElement>("#tr-side")!;
  const samplesEl = el("div", "samples");
  samplesEl.id = "tr-samples";
  panelTabs(side, [
    { key: "alerts", label: "Alerts", node: document.createElement("ax-issues"), count: true },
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

  const hero = stage.querySelector("tr-terrain") as TrainTerrain;
  const keys = ["across", "rows", "height", "down", "view"] as const;
  const segs = Object.fromEntries(keys.map((k) => [k, stage.querySelector<HTMLElement & { value: string }>(`#tt-${k}`)!]));
  const syncSegs = () => {
    for (const k of keys) segs[k].value = terrain[k];
  };
  /**
   * Applies a choice and moves the other axes to the nearest combination with data behind it. Update ratio and
   * gradient norm exist only for layers, spread only for groups of fleet GPUs, and blame for everything but layers.
   */
  const choose = (k: "across" | "rows" | "height" | "down", v: string) => {
    const t = terrain;
    if (k === "across") t.across = v as Across;
    if (k === "rows") (t.rows = v as Rows), (t.across = "step");
    if (k === "height") t.height = v as Height;
    if (k === "down") t.down = v as Down;
    if (k === "height" && v === "ratio") t.rows = "layer";
    if (k === "height" && v !== "ratio" && t.rows === "layer") t.rows = "gpu";
    if (k === "down" && v === "grad") t.rows = "layer";
    if (k === "down" && (v === "blame" || v === "spread") && t.rows === "layer") t.rows = "gpu";
    if (k === "down" && v === "spread" && t.rows === "rank") t.rows = "gpu";
    if (k !== "across" && (t.rows === "layer" || t.rows === "rank")) t.across = "step";
    if (t.across === "stage") t.rows = "replica";
    if (t.rows === "layer") t.height = "ratio";
    else if (t.height === "ratio") t.height = "slow";
    if (t.down === "grad" && t.rows !== "layer") t.down = "off";
    if (t.down === "blame" && t.rows === "layer") t.down = "off";
    if (t.down === "spread" && (t.rows === "layer" || t.rows === "rank")) t.down = "off";
    hero.refresh();
    syncSegs();
  };
  for (const k of ["across", "rows", "height", "down"] as const) segs[k].addEventListener("change", () => choose(k, segs[k].value));
  segs.view.addEventListener("change", () => hero.setView(segs.view.value as View));
  syncSegs();
  // opening a finding about layers or ranks turns the terrain to show those rows
  let opened: string | null = null;
  hub.addEventListener("change", () => {
    const f = hub.inspect;
    if ((f?.id ?? null) === opened) return;
    opened = f?.id ?? null;
    if (!f) return;
    if (f.evidence.some((e) => e.startsWith("layer:")) && terrain.rows !== "layer") choose("rows", "layer");
    else if (f.evidence.some((e) => e.startsWith("rank:") || e.startsWith("rs:")) && terrain.rows !== "rank") choose("rows", "rank");
  }, { signal: hub.signal });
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
    kG.setAttribute("text", d.ranks[0].gnorm[c].toFixed(2));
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
    tr.paint();
    const bucket = Math.floor(c / 250);
    if (bucket !== lastScan && (c % 250 > 5 || c === d.meta.steps - 1)) {
      lastScan = bucket;
      analyzer.submit(trainJobs());
    }
    for (const n of stage.querySelectorAll("tr-terrain, tr-phases, tr-heads")) (n as AxCanvas).invalidate();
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

  // the cursor advances every frame; the readouts and the views follow on the data clock
  let acc = 0, moved = false;
  const stopFrame = ticker.add((dt) => {
    if (!run.playing || !store.s.live || run.cursor >= d.meta.steps - 1) return;
    acc += dt * run.rate;
    const n = Math.floor(acc);
    acc -= n;
    run.cursor = Math.min(d.meta.steps - 1, run.cursor + n);
    run.at = run.cursor >= d.meta.steps - 1 ? run.cursor : run.cursor + acc;
    moved ||= n > 0;
  });
  const stopData = onData(() => {
    if (moved) (moved = false), update();
  });
  const stop = () => (stopFrame(), stopData());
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
    ["tr-terrain", TrainTerrain], ["tr-phases", PhaseBars], ["tr-heads", HeadEntropy],
  ];
  for (const [n, c] of defs) if (!customElements.get(n)) customElements.define(n, c);
}
