import { AxCanvas, alpha, hideCard, hub, sevTone, showCard, within, type Card, type Finding, type Job, type Spot, type Theme } from "../ax";
import { hoverStep, lossDom, run } from "./train";

/*
 * A synthetic fleet of 4096 GPUs training in lockstep, which the rank view shows under the run's own four ranks to
 * try out rank timing at scale. Each GPU has a
 * place in the hardware and a place in the parallel layout:
 *   - hardware: 8 GPUs to a node, 4 nodes to a rack, 16 racks to a pod, 8 pods
 *   - parallel: TP 8 inside a node, PP 32 across consecutive nodes, DP 16 across the 32-node blocks
 * The generator plants four faults, and every view should make each of them findable:
 *   - rack 37 throttles from step 1200, and its compute slows by up to 9%
 *   - node 205 has a flaky data loader from step 600, which stalls on about one step in six
 *   - pipeline stage 9 does 8% more backward work on every replica
 *   - node 402 has a slow network link from step 1800, which stretches its all-reduce on most steps
 */

export const N = 4096;
export const S = 300;
export const EVERY = 10;
const PH = ["data", "fwd", "bwd", "ar", "opt"] as const;
const PH_LABEL = ["DATA", "FWD", "BWD", "ALL-RED", "OPTIM"];
/** The phase a GPU is slow in, as each view colours it. */
export const CAUSE = ["DATA", "COMPUTE", "NETWORK"];
export const CAUSE_TONE: (keyof Theme)[] = ["s4", "s1", "s2"];

const node = (g: number) => g >> 3, rack = (g: number) => g >> 5, pod = (g: number) => g >> 9;
const tp = (g: number) => g & 7, pp = (g: number) => (g >> 3) & 31, dp = (g: number) => g >> 8;

interface Fleet {
  /** Phase times in ms at [(s * N + g) * 5 + phase]. */
  t: Float32Array;
  /** Median compute (forward and backward) and median data time per sample, and the step's base all-reduce. */
  medC: Float32Array;
  medD: Float32Array;
  comm: Float32Array;
  /** How much slower than the median each GPU is per sample, as a share of the median compute, in each cause. */
  ex: Float32Array;
  /** The excess in each cause at [(s * N + g) * 3 + cause]. */
  exc: Float32Array;
  cause: Uint8Array;
}

let fleet: Fleet | null = null;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds the fleet's timings once; about 1.2M GPU-steps, so it runs on first use instead of at load. */
export function getFleet(): Fleet {
  if (fleet) return fleet;
  const r = rng(7);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const t = new Float32Array(N * S * 5), medC = new Float32Array(S), medD = new Float32Array(S), comm = new Float32Array(S);
  const ex = new Float32Array(N * S), exc = new Float32Array(N * S * 3), cause = new Uint8Array(N * S);
  const off = Float32Array.from({ length: N }, () => 1 + 0.006 * gauss());
  const c = new Float32Array(N), link = new Float32Array(N), pick = new Float32Array(512);
  for (let s = 0; s < S; s++) {
    const step = s * EVERY;
    comm[s] = 25 * (1 + 0.03 * gauss());
    const opt = 12 * (s % 50 === 49 ? 6 : 1);
    let maxC = 0;
    for (let g = 0; g < N; g++) {
      let data = 8 * (1 + 0.06 * Math.abs(gauss()));
      if (node(g) === 205 && step >= 600 && r() < 0.17) data *= 4 + 4 * r();
      let k = off[g] * (1 + 0.008 * gauss());
      if (rack(g) === 37 && step >= 1200) k *= 1 + 0.09 * Math.min(1, (step - 1200) / 1000);
      const fwd = 62 * k, bwd = 124 * k * (pp(g) === 9 ? 1.08 : 1);
      link[g] = node(g) === 402 && step >= 1800 && r() < 0.7 ? comm[s] * (0.3 + 0.5 * r()) : 0;
      const o = (s * N + g) * 5;
      t[o] = data;
      t[o + 1] = fwd;
      t[o + 2] = bwd;
      t[o + 4] = opt * (1 + 0.02 * gauss());
      c[g] = data + fwd + bwd;
      maxC = Math.max(maxC, c[g]);
    }
    for (let i = 0; i < 512; i++) pick[i] = t[(s * N + i * 8 + (i & 7)) * 5 + 1] + t[(s * N + i * 8 + (i & 7)) * 5 + 2];
    medC[s] = pick.sort()[256];
    for (let i = 0; i < 512; i++) pick[i] = t[(s * N + i * 8 + (i & 7)) * 5];
    medD[s] = pick.sort()[256];
    for (let g = 0; g < N; g++) {
      const o = (s * N + g) * 5, i = s * N + g;
      // a GPU waits in all-reduce for the slowest GPU, then for the transfer, which its own slow link stretches
      t[o + 3] = maxC - c[g] + comm[s] + link[g];
      const e0 = (t[o] - medD[s]) / medC[s], e1 = (t[o + 1] + t[o + 2] - medC[s]) / medC[s], e2 = link[g] / medC[s];
      exc[i * 3] = e0;
      exc[i * 3 + 1] = e1;
      exc[i * 3 + 2] = e2;
      const k = e0 >= e1 && e0 >= e2 ? 0 : e1 >= e2 ? 1 : 2;
      cause[i] = k;
      ex[i] = Math.max(0, [e0, e1, e2][k]);
    }
  }
  fleet = { t, medC, medD, comm, ex, exc, cause };
  return fleet;
}

/** The fleet sample at the Train replay position. */
export const cur = () => Math.max(0, Math.min(S - 1, Math.floor(run.cursor / EVERY)));

/** An excess as a level from 0 to 1, where 3% is noise and 13% is full strength. */
export const lvl = (e: number) => Math.max(0, Math.min(1, (e - 0.03) / 0.1));

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

export function gpuCard(th: Theme, g: number, s: number): Card {
  const f = getFleet(), i = s * N + g, o = i * 5, k = f.cause[i];
  return {
    tone: f.ex[i] > 0.02 ? (th[CAUSE_TONE[k]] as string) : th.text,
    chip: `GPU ${g}`,
    right: `S${s * EVERY}`,
    title: `Pod ${pod(g)} · rack ${rack(g)} · node ${node(g)}`,
    rows: [
      ["PARALLEL", `DP ${dp(g)} · PP ${pp(g)} · TP ${tp(g)}`],
      ...PH.map((_, p) => [PH_LABEL[p], `${f.t[o + p].toFixed(1)} ms`] as [string, string]),
      ["SLOWER", f.ex[i] > 0.005 ? `+${(f.ex[i] * 100).toFixed(1)}% ${CAUSE[k]}` : "–"],
    ],
  };
}

export const RACKS = N >> 5;

let racks: { ex: Float32Array; who: Uint16Array } | null = null;

/** Each rack's slowest GPU per sample and its excess, at [r * S + s], so a single straggler stays visible. */
export function rackPool() {
  if (racks) return racks;
  const f = getFleet(), ex = new Float32Array(RACKS * S), who = new Uint16Array(RACKS * S);
  for (let s = 0; s < S; s++)
    for (let g = 0; g < N; g++) {
      const i = rack(g) * S + s, e = f.ex[s * N + g];
      if (e >= ex[i]) (ex[i] = e), (who[i] = g);
    }
  return (racks = { ex, who });
}

/* fault rules ------------------------------------------------------------------------------------------------- */

const med = (a: Float32Array | number[]) => {
  const q = Array.from(a).sort((x, y) => x - y);
  return q[q.length >> 1];
};

/** The largest of cause `k`'s excess over a block of `n` GPUs from `g0` at sample `s`. */
function blockMax(s: number, g0: number, n: number, k: number) {
  const f = getFleet();
  let m = -Infinity;
  for (let i = 0; i < n; i++) m = Math.max(m, f.exc[(s * N + g0 + i) * 3 + k]);
  return m;
}

/** The median over a block of `n` GPUs from `g0` of cause `k`'s excess at sample `s`. */
function blockMed(s: number, g0: number, n: number, k: number) {
  const f = getFleet(), v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = f.exc[(s * N + g0 + i) * 3 + k];
  return med(v);
}

/**
 * The fleet's faults up to the replay sample, from the last 30 samples. A throttling rack slows all 32 of its GPUs,
 * so a rack's median compute excess finds it while one heavy pipeline stage, a single node per rack, does not. A
 * slow link stretches most of a node's eight GPUs, so the rule takes the node's median for it. A stalling loader
 * holds up one GPU at a time, so that rule takes the node's largest data excess. A heavy stage shows in the median
 * over the stage's 128 GPUs.
 */
export function fleetJob(): Job {
  return {
    id: "fleet", label: "fleet stragglers",
    run: function* () {
      const out: Finding[] = [];
      const c = cur(), a = Math.max(0, c - 29), n = c - a + 1;
      const ids = (racks: number[]) => [...racks.map((r) => `rack:${r}`), ...[...new Set(racks.map((r) => r >> 4))].map((q) => `pod:${q}`)];
      for (let r = 0; r < RACKS; r++) {
        let sum = 0;
        for (let s = a; s <= c; s++) sum += blockMed(s, r * 32, 32, 1);
        if (sum / n > 0.03) {
          let on = c;
          while (on > 0 && blockMed(on - 1, r * 32, 32, 1) > 0.01) on--;
          out.push({
            id: `throttle:${r}`, job: "fleet stragglers", severity: "warn", title: `Rack ${r} throttles`,
            metric: `+${((sum / n) * 100).toFixed(1)}%`, where: `RK${r} · P${r >> 4}`,
            facts: [["Compute", `+${((sum / n) * 100).toFixed(1)}% over the fleet median, all 32 GPUs`], ["Since", `S${on * EVERY}`]],
            evidence: ids([r]), focus: `rack:${r}`, range: [on * EVERY, c * EVERY], notes: { [`rack:${r}`]: "HOT" },
          });
        }
        if (r % 16 === 15) yield (r / RACKS) * 0.6;
      }
      for (let nd = 0; nd < N >> 3; nd++) {
        let stall = 0, slow = 0, link = 0;
        for (let s = a; s <= c; s++) {
          const dm = blockMax(s, nd * 8, 8, 0), lm = blockMed(s, nd * 8, 8, 2);
          if (dm > 0.06) stall++;
          if (lm > 0.03) (slow++, (link += lm));
        }
        const rk = nd >> 2;
        if (stall >= 3) {
          let on = 0;
          while (on < c && blockMax(on, nd * 8, 8, 0) <= 0.06) on++;
          out.push({
            id: `stall:${nd}`, job: "fleet stragglers", severity: "alert", title: `Node ${nd} data loader stalls`,
            metric: `${stall} of ${n}`, where: `RK${rk} · P${rk >> 4}`,
            facts: [["Stalled samples", `${stall} of the last ${n}`], ["Since", `S${on * EVERY}`], ["Blocks", "all 4,096 GPUs in all-reduce"]],
            evidence: ids([rk]), focus: `rack:${rk}`, range: [on * EVERY, c * EVERY], notes: { [`rack:${rk}`]: "STALL" },
          });
        }
        if (slow > n / 2) {
          let on = c;
          while (on > 0 && [1, 2, 3].some((k) => on - k >= 0 && blockMed(on - k, nd * 8, 8, 2) > 0.03)) on--;
          out.push({
            id: `link:${nd}`, job: "fleet stragglers", severity: "warn", title: `Node ${nd} has a slow link`,
            metric: `+${((link / slow) * 100).toFixed(1)}%`, where: `RK${rk} · P${rk >> 4}`,
            facts: [["All-reduce", `+${((link / slow) * 100).toFixed(1)}% of compute on ${slow} of ${n} samples`], ["Since", `S${on * EVERY}`]],
            evidence: ids([rk]), focus: `rack:${rk}`, range: [on * EVERY, c * EVERY], notes: { [`rack:${rk}`]: "LINK" },
          });
        }
        if (nd % 64 === 63) yield 0.6 + (nd / (N >> 3)) * 0.3;
      }
      for (let k = 0; k < 32; k++) {
        let sum = 0;
        for (let s = a; s <= c; s += 3) {
          const f = getFleet(), v = new Float32Array(128);
          for (let j = 0; j < 128; j++) v[j] = f.exc[(s * N + (j >> 3) * 256 + k * 8 + (j & 7)) * 3 + 1];
          sum += med(v);
        }
        const m = sum / Math.ceil(n / 3);
        if (m > 0.03) {
          const racks = Array.from({ length: 16 }, (_, j) => (j * 256 + k * 8) >> 5);
          out.push({
            id: `stage:${k}`, job: "fleet stragglers", severity: "info", title: `Pipeline stage ${k} runs heavy`,
            metric: `+${(m * 100).toFixed(1)}%`, where: `PP ${k} · 16 replicas`,
            facts: [["Compute", `+${(m * 100).toFixed(1)}% on every replica of the stage`], ["Racks", `${racks.length}, one node each`]],
            evidence: ids(racks), focus: `rack:${racks[0]}`, notes: Object.fromEntries(racks.map((r) => [`rack:${r}`, `PP${k}`])),
          });
        }
      }
      yield 1;
      return out;
    },
  };
}

/* pods over steps --------------------------------------------------------------------------------------------- */

const QS = [0.5, 0.75, 0.9] as const;
/** A rack's excess as a height in its pod's lane, filling the lane at 15%, steep near zero so the healthy bulk has body. */
const rise = (e: number) => Math.pow(Math.max(0, Math.min(1, e / 0.15)), 0.6);

let shown: Float32Array | null = null;

/**
 * Each rack's excess as the pod lanes draw it. Compute and network excess take the median of five samples, so a
 * steady straggler reads as a plateau instead of noise, and a data stall, which holds up single samples, stays raw.
 */
function shownEx() {
  if (shown) return shown;
  const f = getFleet(), p = rackPool(), out = new Float32Array(RACKS * S), w: number[] = [];
  for (let r = 0; r < RACKS; r++)
    for (let s = 0; s < S; s++) {
      const i = r * S + s;
      if (f.cause[s * N + p.who[i]] === 0) {
        out[i] = p.ex[i];
        continue;
      }
      w.length = 0;
      for (let t = Math.max(0, s - 2); t <= Math.min(S - 1, s + 2); t++) w.push(p.ex[r * S + t]);
      out[i] = w.sort((x, y) => x - y)[w.length >> 1];
    }
  return (shown = out);
}

/**
 * The fleet's pods as eight lanes on the loss plot's step axis. Each lane is a fan of the pod's 16 racks at every
 * sample: nested bands from the floor to the median rack, to the 12th, to the 14th and up to the slowest, each band
 * fainter than the one inside it, so the pod's bulk reads as a solid ground and a straggler as a thin flare above it.
 * The slowest rack's edge takes the ink of its cause, with a dim copy offset behind it, and the bands fade over the
 * newest samples. A dim reflection of the fan hangs under each lane's baseline. The right margin holds the pod's 16 racks at the cursor as cells, and the room ahead of the cursor
 * holds the names of the racks findings mark.
 */
export class FleetPods extends AxCanvas {
  private pad = { l: 34, r: 60, t: 4, b: 14 };

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("pointermove", () => {
      const h = this.hit();
      hub.setHover(h ? `rack:${h.r}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const h = this.hit();
      if (h) hub.select([`rack:${h.r}`]);
    });
  }

  /** Each pod's share of the height, eased toward `want` so lanes grow and shrink instead of jumping. */
  private wt = new Float32Array(8).fill(1);
  private want = new Float32Array(8).fill(1);

  private geom() {
    const top = this.pad.t, bot = this.h - this.pad.b, gap = 4;
    const sum = this.wt.reduce((u, v) => u + v, 0), unit = (bot - top - 7 * gap) / sum;
    const y0 = new Float32Array(9);
    for (let q = 0; q < 8; q++) y0[q + 1] = y0[q] + this.wt[q] * unit + gap;
    const lhOf = (q: number) => this.wt[q] * unit;
    return { L: this.pad.l, R: this.w - this.pad.r, top, bot, gap, lhOf, base: (q: number) => top + y0[q] + lhOf(q) };
  }

  /**
   * A pod's lane grows with how far its slowest rack runs above the typical pod's over the last 30 samples, up to
   * four times a quiet pod's height, so a pod in trouble takes the room and the quiet pods pack into thin ribbons.
   */
  private weigh(c: number) {
    const ex = shownEx(), a = Math.max(0, c - 29), mx = new Float32Array(8);
    for (let q = 0; q < 8; q++) {
      let sum = 0;
      for (let s = a; s <= c; s++) {
        let m = 0;
        for (let i = 0; i < 16; i++) m = Math.max(m, ex[(q * 16 + i) * S + s]);
        sum += m;
      }
      mx[q] = sum / (c - a + 1);
    }
    const typ = med(mx);
    for (let q = 0; q < 8; q++) this.want[q] = 1 + 3 * Math.max(0, Math.min(1, (mx[q] - typ) / 0.06));
    let moving = false;
    for (let q = 0; q < 8; q++) {
      const dv = this.want[q] - this.wt[q];
      if (Math.abs(dv) > 0.005) (this.wt[q] += dv * 0.15), (moving = true);
      else this.wt[q] = this.want[q];
    }
    if (moving) requestAnimationFrame(() => this.invalidate());
  }

  private x(step: number) {
    return this.pad.l + (step / Math.max(1, lossDom(run.d!.meta.steps) - 1)) * (this.w - this.pad.l - this.pad.r);
  }

  /** The cell of rack `r` in the right margin. */
  private cell(r: number) {
    const G = this.geom(), cw = (this.pad.r - 8) / 16;
    const lh = G.lhOf(r >> 4);
    return { x: G.R + 6 + (r & 15) * cw, y: G.base(r >> 4) - lh + 2, w: cw - 0.6, h: lh - 4 };
  }

  /** The rack under the pointer: a cell in the margin, or else the pod's slowest rack at the sample. */
  private hit() {
    const h = this.hover, G = this.geom();
    if (!h) return null;
    let q = 0;
    while (q < 7 && h.y > G.base(q) + G.gap / 2) q++;
    if (h.y < G.top || h.y > G.bot) return null;
    if (h.x > G.R + 4) {
      const i = Math.floor((h.x - G.R - 6) / ((this.pad.r - 8) / 16));
      return i >= 0 && i < 16 ? { r: q * 16 + i, s: cur() } : null;
    }
    if (h.x < G.L) return null;
    const s = Math.max(0, Math.min(cur(), Math.floor((((h.x - G.L) / (G.R - G.L)) * (lossDom(run.d!.meta.steps) - 1)) / EVERY)));
    const p = rackPool();
    let r = q * 16;
    for (let i = q * 16; i < q * 16 + 16; i++) if (p.ex[i * S + s] > p.ex[r * S + s]) r = i;
    return { r, s };
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected) return null;
    const rc = this.cv.getBoundingClientRect(), G = this.geom();
    let p: Spot | null = null;
    if (id.startsWith("rack:")) {
      const c = this.cell(Number(id.slice(5)));
      p = { x: rc.left + c.x + c.w / 2, y: rc.top + c.y + c.h / 2, w: c.w + 2, h: c.h + 2, kind: "cell" };
    } else if (id.startsWith("pod:")) {
      const q = Number(id.slice(4));
      p = { x: rc.left + G.L / 2, y: rc.top + G.base(q) - G.lhOf(q) / 2, w: G.L - 6, h: G.lhOf(q), kind: "row" };
    }
    return p && within(this, p) ? p : null;
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    this.weigh(cur());
    const g = this.g, G = this.geom(), c = cur(), f = getFleet(), p = rackPool(), ex = shownEx();
    const dom = lossDom(d.meta.steps), xc = this.x(run.cursor);
    const X = (s: number) => this.x(s * EVERY + EVERY / 2);
    const tones = CAUSE_TONE.map((k) => th[k] as string);
    const front = (ink: string, a: number) => {
      const gr = g.createLinearGradient(xc - 60, 0, xc, 0);
      gr.addColorStop(0, alpha(ink, a));
      gr.addColorStop(1, alpha(ink, a * 0.25));
      return gr;
    };
    const v = new Float32Array(16);
    for (let q = 0; q < 8; q++) {
      const lh = G.lhOf(q), b = G.base(q) - lh * 0.38, Y = (e: number) => b - rise(e) * lh * 0.58;
      g.fillStyle = alpha(th.void, 0.7);
      g.fillRect(G.L, G.base(q) - lh, G.R - G.L, lh);
      this.hair(G.L, b, G.R, b, th.text, 0.25);
      for (const e of [0.05, 0.1]) this.hair(G.L, Y(e), xc, Y(e), th.text, e === 0.1 ? 0.12 : 0.07, [1, 3]);
      // the fan: the pod's racks sorted at each sample, cut at the median, the 12th, the 14th and the slowest
      const cut: Float32Array[] = [0, 1, 2, 3].map(() => new Float32Array(c + 1));
      const top = new Int32Array(c + 1);
      for (let s = 0; s <= c; s++) {
        let w = 0;
        for (let i = 0; i < 16; i++) (v[i] = ex[(q * 16 + i) * S + s]), v[i] > v[w] && (w = i);
        top[s] = q * 16 + w;
        const o = Array.from(v).sort((x, y) => x - y);
        QS.forEach((k, j) => (cut[j][s] = o[Math.min(15, Math.round(k * 15))]));
        cut[3][s] = o[15];
      }
      const band = (hi: Float32Array, lo: Float32Array | null) => {
        const path = new Path2D();
        for (let s = 0; s <= c; s++) s ? path.lineTo(X(s), Y(hi[s])) : path.moveTo(G.L, Y(hi[s]));
        path.lineTo(X(c), Y(hi[c]));
        for (let s = c; s >= 0; s--) path.lineTo(s ? X(s) : G.L, lo ? Y(lo[s]) : b);
        path.closePath();
        return path;
      };
      const fan = () => {
        const ink = th.text;
        [0.06, 0.12, 0.2, 0.3].forEach((a, j) => {
          g.fillStyle = front(ink, a);
          g.fill(band(j === 3 ? cut[0] : cut[3 - j], j === 3 ? null : cut[2 - j]));
        });
        // the flare from the 14th rack to the slowest, filled in its cause's ink where the slowest pulls clear
        for (let s = 0; s <= c; s++) {
          const lv = rise(cut[3][s]), gapv = lv - rise(cut[2][s]);
          if (gapv < 0.08 || lv < 0.55) continue;
          const k = f.cause[s * N + p.who[top[s] * S + s]];
          g.fillStyle = alpha(tones[k], 0.12 + 0.45 * Math.min(1, gapv * 2));
          const x0 = s ? X(s - 0.5) : G.L, x1 = X(s + 0.5);
          g.fillRect(x0, Y(cut[3][s]), x1 - x0 + 0.3, Y(cut[2][s]) - Y(cut[3][s]));
        }
        // the slowest rack's edge in its cause's ink, over a dim copy a step up and to the right
        const edge = new Path2D();
        for (let s = 0; s <= c; s++) s ? edge.lineTo(X(s), Y(cut[3][s])) : edge.moveTo(G.L, Y(cut[3][s]));
        g.save();
        g.translate(1.5, -1.5);
        g.strokeStyle = alpha(th.text, 0.12);
        g.lineWidth = 1;
        g.stroke(edge);
        g.restore();
        const seg = new Map<number, Path2D>();
        for (let s = 1; s <= c; s++) {
          const lv = rise(Math.max(cut[3][s], cut[3][s - 1]));
          const k = f.cause[s * N + p.who[top[s] * S + s]] * 4 + Math.min(3, Math.floor(lv * 4));
          let path = seg.get(k);
          if (!path) seg.set(k, (path = new Path2D()));
          path.moveTo(X(s - 1), Y(cut[3][s - 1]));
          path.lineTo(X(s), Y(cut[3][s]));
        }
        for (const [k, path] of seg) {
          g.strokeStyle = alpha(tones[k >> 2], 0.3 + 0.23 * (k & 3));
          g.lineWidth = 0.8 + 0.4 * (k & 3);
          g.stroke(path);
        }
      };
      fan();
      // a dim reflection of the fan under the lane's baseline, at 70% of its height
      g.save();
      g.globalAlpha = 0.35;
      g.translate(0, b);
      g.scale(1, -0.7);
      g.translate(0, -b);
      fan();
      g.restore();
      // a rack lit elsewhere draws its own line over the fan
      for (let r = q * 16; r < q * 16 + 16; r++) {
        if (!hub.isLit(`rack:${r}`)) continue;
        const own = new Path2D();
        for (let s = 0; s <= c; s++) s ? own.lineTo(X(s), Y(ex[r * S + s])) : own.moveTo(G.L, Y(ex[r * S]));
        g.strokeStyle = th.accent;
        g.lineWidth = 1.25;
        g.stroke(own);
      }
      // the pod's slowest sample in the last 30, as an accent dot with its value
      let pk = Math.max(0, c - 29);
      for (let s = pk; s <= c; s++) if (cut[3][s] > cut[3][pk]) pk = s;
      if (rise(cut[3][pk]) > 0.35 && lh > 22) {
        g.fillStyle = th.accent;
        g.fillRect(X(pk) - 1.5, Y(cut[3][pk]) - 1.5, 3, 3);
        this.label(`+${(cut[3][pk] * 100).toFixed(1)}`, X(pk) - 4, Y(cut[3][pk]) - 1, alpha(th.text, 0.8), 6.5, "right");
      }
      const lit = hub.isLit(`pod:${q}`);
      const ly = lh > 22 ? G.base(q) - lh * 0.62 : G.base(q) - lh / 2;
      this.label(`P${q}`, 4, ly, lit ? th.accent : alpha(th.text, 0.75), 8, "left", 1, true, 600);
      const now = cut[3][c], k = f.cause[c * N + p.who[top[c] * S + c]];
      if (lh > 22) this.label(rise(now) > 0.2 ? `+${(now * 100).toFixed(0)}%` : "–", 4, ly + 8, rise(now) > 0.2 ? tones[k] : alpha(th.text, 0.35), 6.5);
      // the pod's racks at the cursor
      for (let i = 0; i < 16; i++) {
        const r = q * 16 + i, cl = this.cell(r), e = ex[r * S + c], lv = rise(e);
        g.fillStyle = lv > 0.05 ? alpha(tones[f.cause[c * N + p.who[r * S + c]]], 0.15 + 0.85 * lv) : alpha(th.text, 0.06);
        g.fillRect(cl.x, cl.y, cl.w, cl.h);
        if (hub.isLit(`rack:${r}`)) {
          g.strokeStyle = th.accent;
          g.lineWidth = 1;
          g.strokeRect(cl.x - 0.5, cl.y - 0.5, cl.w + 1, cl.h + 1);
        }
      }
    }

    // findings: the rack's name ahead of the cursor in its pod's lane, over a bracket of the finding's range
    const tags = new Map<number, number>();
    for (const fd of hub.findings) {
      const open = hub.inspect?.id === fd.id, ink = sevTone(th, fd.severity);
      // a finding at info, such as the heavy stage in every pod, tags its racks only while it is open
      if (fd.severity === "info" && !open) continue;
      for (const id of fd.evidence) {
        if (!id.startsWith("rack:")) continue;
        const r = Number(id.slice(5)), q = r >> 4, n = tags.get(q) ?? 0;
        if (n >= 2) continue;
        tags.set(q, n + 1);
        const y = G.base(q) - G.lhOf(q) + 5 + n * 8;
        const x0 = this.x(fd.range?.[0] ?? 0);
        this.hair(x0, G.base(q) + 1.5, xc, G.base(q) + 1.5, ink, open ? 1 : 0.5);
        g.fillStyle = ink;
        g.fillRect(xc + 3, y - 2.5, 2, 5);
        this.label(`RK${r} ${fd.notes?.[id] ?? ""}`, xc + 8, y, open || hub.isLit(id) ? ink : alpha(ink, 0.8), 6.5);
      }
    }

    const major = [50, 100, 250, 500, 1000].find((m) => m >= dom / 8) ?? 1000;
    for (let s = major / 5; s < dom; s += major / 5) this.hair(this.x(s), G.bot, this.x(s), G.bot + (s % major ? 2 : 4), th.text, s % major ? 0.25 : 0.5);
    for (let s = major; s < dom; s += major) if (this.x(s) < G.R - 16) this.label(String(s), this.x(s), this.h - 5, alpha(th.text, 0.4), 7.5, "center");
    this.label("4,096 GPU · SYNTHETIC", G.R + 2, this.h - 5, alpha(th.text, 0.3), 6, "left");
    this.hair(xc, G.top, xc, G.bot, th.accent, 0.9);
    const hs = hoverStep();
    if (hs != null) this.hair(this.x(hs), G.top, this.x(hs), G.bot, th.text, 0.6);

    const h = this.hit();
    if (!h) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, p.who[h.r * S + h.s], h.s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}

/* phase spectra ----------------------------------------------------------------------------------------------- */

const PH_INK: (keyof Theme)[] = ["s4", "s1", "accent", "s2", "s3"];
const hash = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * A spike's strength along row `k` at column `x`: smooth value noise over 10-pixel cells mixed with noise per column,
 * so the comb fades in and out in irregular patches instead of at one even strength.
 */
function shimmer(k: number, x: number) {
  const u = x / 10, i = Math.floor(u), t = u - i, e = t * t * (3 - 2 * t);
  const smooth = hash(k * 1000 + i) * (1 - e) + hash(k * 1000 + i + 1) * e;
  return 0.05 + 0.95 * Math.pow(0.8 * smooth + 0.2 * hash(k * 7919 + x), 2.2);
}

/** How far a phase runs from the fleet median, as a share of the median compute, at the edges of the spectrum. */
const SPAN = 0.4;

/**
 * The step's phases as spectra, one row per phase. Along a row, each GPU sits at how much longer or shorter than the
 * fleet median its phase took, on a square-root scale so the tails spread out, and the height is the square root of
 * the GPU count. The eight pods draw as overlapping combs of thin spikes that add up where they agree, so the common
 * core reads bright and a pod that strays stays faint off to the side. Each row's slowest GPU gets a tag with its pod and
 * rack. The step is the one under the pointer in the loss plot, or else the replay position.
 */
export class FleetSpectra extends AxCanvas {
  private cache: { key: string; n: Float32Array; med: Float32Array; worst: Int32Array; dev: Float32Array } | null = null;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const h = this.hit();
      hub.setHover(h ? `rack:${rack(h.g)}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
  }

  private sample() {
    const hs = hoverStep();
    return Math.max(0, Math.min(cur(), Math.floor((hs ?? run.cursor) / EVERY)));
  }

  private geom() {
    const L = 44, R = this.w - 8, top = 12, bot = this.h - 14, rh = (bot - top) / 5;
    const W = R - L, cx = L + W * 0.28;
    // the scale's two sides: the earlier side gets 28% of the width and the later side the rest
    const xd = (v: number) => (v < 0 ? cx - Math.sqrt(Math.min(1, -v / SPAN)) * (cx - L) : cx + Math.sqrt(Math.min(1, v / SPAN)) * (R - cx));
    return { L, R, top, bot, rh, cx, W, xd };
  }

  /** Counts per pod, phase and pixel column, the fleet medians, and each phase's slowest GPU, for sample `s`. */
  private counts(s: number) {
    const G = this.geom(), W = Math.max(8, Math.floor(G.W));
    const key = `${s}|${W}|${G.L}`;
    if (this.cache?.key === key) return { ...this.cache, cols: W };
    const f = getFleet(), med5 = new Float32Array(5), n = new Float32Array(8 * 5 * W), worst = new Int32Array(5), dev = new Float32Array(N * 5);
    for (let k = 0; k < 5; k++) {
      const v = new Float32Array(N);
      for (let g = 0; g < N; g++) v[g] = f.t[(s * N + g) * 5 + k];
      med5[k] = med(v);
    }
    const mc = f.medC[s];
    for (let g = 0; g < N; g++)
      for (let k = 0; k < 5; k++) {
        const dv = (f.t[(s * N + g) * 5 + k] - med5[k]) / mc;
        dev[g * 5 + k] = dv;
        if (dv > dev[worst[k] * 5 + k]) worst[k] = g;
        const col = Math.max(0, Math.min(W - 1, Math.round(G.xd(dv) - G.L)));
        n[((g >> 9) * 5 + k) * W + col]++;
      }
    this.cache = { key, n, med: med5, worst, dev };
    return { ...this.cache, cols: W };
  }

  private hit() {
    const h = this.hover, G = this.geom();
    if (!h || h.x < G.L || h.x > G.R || h.y < G.top || h.y > G.bot) return null;
    const k = Math.min(4, Math.floor((h.y - G.top) / G.rh));
    const { dev } = this.counts(this.sample());
    let best = 0, bd = Infinity;
    for (let g = 0; g < N; g++) {
      const dx = Math.abs(G.xd(dev[g * 5 + k]) - h.x);
      if (dx < bd) (bd = dx), (best = g);
    }
    return bd < 6 ? { g: best, k } : null;
  }

  protected draw(th: Theme) {
    if (!run.d) return;
    const g = this.g, G = this.geom(), s = this.sample(), f = getFleet();
    const { n, worst, dev, cols } = this.counts(s);
    this.label(`S${s * EVERY}`, 0, 5, alpha(th.text, 0.6), 7.5);
    this.label("4,096 GPU · SYNTHETIC", this.w - 4, 5, alpha(th.text, 0.3), 6.5, "right");
    // the scale: the median, and ticks at 5, 10 and 20% either side
    for (const t of [-0.1, -0.05, 0, 0.05, 0.1, 0.2, 0.4]) {
      const x = G.xd(t);
      this.hair(x, G.top, x, G.bot, th.text, t === 0 ? 0.35 : 0.08, t === 0 ? [] : [1, 3]);
      this.label(t === 0 ? "MED" : `${t > 0 ? "+" : "−"}${Math.abs(t * 100)}`, x, this.h - 5, alpha(th.text, t === 0 ? 0.6 : 0.4), 6.5, "center");
    }
    for (let k = 0; k < 5; k++) {
      const b = G.top + (k + 1) * G.rh - 2, h = G.rh - 5, ink = th[PH_INK[k]] as string;
      this.hair(G.L, b, G.R, b, th.text, 0.2);
      this.label(PH_LABEL[k], G.L - 6, b - h * 0.4, alpha(ink, 0.9), 6.5, "right");
      // each pod as a comb of one-pixel spikes, square-root in count, so the core peaks sharply and the tails thin
      // out. A spike fades toward its tip and the pods add up where they agree, so the shared core burns bright and a
      // pod off on its own stays faint. The spikes' strength also varies in patches along the row, and spikes past 75%
      // of the row get a bright cap.
      let top = 1;
      for (let q = 0; q < 8; q++) for (let x = 0; x < cols; x++) top = Math.max(top, n[(q * 5 + k) * cols + x]);
      const fade = g.createLinearGradient(0, b, 0, b - h);
      fade.addColorStop(0, alpha(ink, 0.4));
      fade.addColorStop(0.45, alpha(ink, 0.15));
      fade.addColorStop(1, alpha(ink, 0.03));
      const env = new Float32Array(cols);
      this.blend(() => {
        for (let q = 0; q < 8; q++) {
          const row = (q * 5 + k) * cols, lit = hub.isLit(`pod:${q}`);
          g.fillStyle = lit ? alpha(th.accent, 0.5) : fade;
          for (let x = 0; x < cols; x++) {
            const c = n[row + x];
            if (!c) continue;
            const hh = Math.sqrt(c / top) * h;
            env[x] = Math.max(env[x], hh);
            g.globalAlpha = shimmer(k, x);
            g.fillRect(G.L + x, b - hh, 0.8, hh);
          }
          g.globalAlpha = 1;
        }
      });
      g.fillStyle = alpha(ink, 0.9);
      for (let x = 0; x < cols; x++) if (env[x] > h * 0.75) g.fillRect(G.L + x, b - env[x] - 0.5, 0.8, 1);
      // the envelope's outline as a faint hairline, broken where no GPU falls
      const outline = new Path2D();
      let on = false;
      for (let x = 0; x < cols; x++) {
        if (!env[x]) {
          on = false;
          continue;
        }
        on ? outline.lineTo(G.L + x + 0.4, b - env[x]) : outline.moveTo(G.L + x + 0.4, b - env[x]);
        on = true;
      }
      g.strokeStyle = alpha(ink, 0.22);
      g.lineWidth = 0.6;
      g.stroke(outline);
      // the slowest GPU in the phase: a drop from the baseline with its pod and rack
      const w = worst[k], dv = dev[w * 5 + k];
      if (dv > 0.03) {
        const x = G.xd(dv), ci = f.cause[s * N + w];
        const tone = dv > 0.08 ? (th[CAUSE_TONE[ci]] as string) : alpha(th.text, 0.7);
        this.hair(x, b - h, x, b, tone, 0.8);
        g.fillStyle = th.accent;
        g.fillRect(x - 1.5, b - h - 1.5, 3, 3);
        this.label(`P${w >> 9} RK${rack(w)} +${(dv * 100).toFixed(1)}`, x - 4, b - h + 1, tone, 6.5, "right");
      }
      // a rack lit elsewhere marks its 32 GPUs along the row
      for (let r = 0; r < RACKS; r++) {
        if (!hub.isLit(`rack:${r}`)) continue;
        g.fillStyle = th.accent;
        for (let i = 0; i < 32; i++) g.fillRect(G.xd(dev[(r * 32 + i) * 5 + k]) - 0.5, b - 3, 1, 4);
      }
    }
    const h = this.hit();
    if (!h) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, h.g, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}
