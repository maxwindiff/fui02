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

/* racks over steps -------------------------------------------------------------------------------------------- */

const POD_GAP = 6;
/** The height a ridge rises at full strength, over about a dozen of the ridges behind it. */
const AMP = 16;
/** Device pixels per sample in the cached ridge image. */
const K = 4;
/** A ridge's rise, from 0 at 4% over the fleet median to 1 at 14%, so a 5% stage shows as a ripple. */
const rise = (e: number) => Math.max(0, Math.min(1, (e - 0.04) / 0.1));

/**
 * The fleet's racks as a ridgeline over the loss plot's step axis, in pods of 16 racks. Each rack's ridge rises with
 * how much slower its slowest GPU is than the fleet median, and a ridge in front hides the ones behind it, so a flat
 * pod reads as fine hairlines and a straggler as a peak. The ridge takes the ink of the cause, brighter where it rises
 * higher, and compute and network excess are smoothed over five samples. The ridges draw once per sample into an image in sample space, which the view stretches onto the step
 * axis, since the axis grows a little every frame.
 */
export class FleetRidges extends AxCanvas {
  private pad = { l: 34, r: 60, t: 4, b: 14 };
  private img = { cv: document.createElement("canvas"), key: "" };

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

  private geom() {
    const top = this.pad.t + AMP, bot = this.h - this.pad.b;
    return { L: this.pad.l, R: this.w - this.pad.r, top, bot, sp: Math.max(0.5, (bot - top - 7 * POD_GAP) / RACKS) };
  }

  /** The baseline of rack `r`'s ridge. */
  private base(r: number) {
    const G = this.geom();
    return G.top + (r >> 4) * POD_GAP + (r + 1) * G.sp;
  }

  private x(step: number) {
    return this.pad.l + (step / Math.max(1, lossDom(run.d!.meta.steps) - 1)) * (this.w - this.pad.l - this.pad.r);
  }

  private hit() {
    const h = this.hover, G = this.geom();
    if (!h || h.x < G.L || h.x > G.R || h.y < this.pad.t || h.y > G.bot) return null;
    let r = 0;
    while (r < RACKS - 1 && this.base(r) < h.y) r++;
    const s = Math.round(((h.x - G.L) / (G.R - G.L)) * (lossDom(run.d!.meta.steps) - 1) / EVERY);
    return { r, s: Math.max(0, Math.min(cur(), s)) };
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected || !id.startsWith("rack:")) return null;
    const r = Number(id.slice(5)), rc = this.cv.getBoundingClientRect();
    const p: Spot = { x: rc.left + this.pad.l - 2, y: rc.top + this.base(r), kind: "point" };
    return within(this, p) ? p : null;
  }

  private paint(th: Theme, c: number) {
    const G = this.geom(), dpr = this.dpr, H = Math.ceil((G.bot - this.pad.t + 2) * dpr);
    const key = `${c}|${H}|${G.sp}|${th.text}|${th.void}`;
    if (this.img.key === key) return;
    this.img.key = key;
    const cv = this.img.cv;
    cv.width = (c + 1) * K;
    cv.height = H;
    const g = cv.getContext("2d")!, f = getFleet(), p = rackPool();
    const X = (s: number) => s * K + K / 2, Y = (y: number) => (y - this.pad.t) * dpr;
    const tones = CAUSE_TONE.map((k) => th[k] as string);
    g.lineJoin = "round";
    for (let r = 0; r < RACKS; r++) {
      const b = this.base(r), ys = new Float32Array(c + 1), vs = new Float32Array(c + 1);
      // compute and network excess draws as the median of five samples, so a steady straggler reads as a smooth
      // plateau, while a data stall, which holds up single samples, draws raw
      for (let s = 0; s <= c; s++) {
        const raw = p.ex[r * S + s];
        let v = raw;
        if (f.cause[s * N + p.who[r * S + s]] !== 0) {
          const w: number[] = [];
          for (let t = Math.max(0, s - 2); t <= Math.min(c, s + 2); t++) w.push(p.ex[r * S + t]);
          v = w.sort((x, y) => x - y)[w.length >> 1];
        }
        vs[s] = rise(v);
        ys[s] = Y(b - vs[s] * AMP);
      }
      const ridge = new Path2D();
      ridge.moveTo(0, ys[0]);
      for (let s = 0; s <= c; s++) ridge.lineTo(X(s), ys[s]);
      ridge.lineTo(cv.width, ys[c]);
      const body = new Path2D(ridge);
      body.lineTo(cv.width, Y(b) + dpr);
      body.lineTo(0, Y(b) + dpr);
      body.closePath();
      g.fillStyle = th.void;
      g.fill(body);
      g.strokeStyle = alpha(th.text, 0.1);
      g.lineWidth = dpr * 0.75;
      g.stroke(ridge);
      // the risen stretches again in the cause's ink, bucketed by an eighth of full strength, so brightness and weight
      // climb with the rise and a ripple stays nearly as faint as a flat ridge
      const seg = new Map<number, Path2D>();
      for (let s = 1; s <= c; s++) {
        const v = Math.max(vs[s], vs[s - 1]);
        if (v <= 0) continue;
        const at = vs[s] >= vs[s - 1] ? s : s - 1;
        const k = f.cause[at * N + p.who[r * S + at]] * 8 + Math.min(7, Math.floor(v * 8));
        let q = seg.get(k);
        if (!q) seg.set(k, (q = new Path2D()));
        q.moveTo(X(s - 1), ys[s - 1]);
        q.lineTo(X(s), ys[s]);
      }
      for (const [k, q] of seg) {
        const v = ((k & 7) + 0.5) / 8;
        g.strokeStyle = alpha(tones[k >> 3], 0.1 + 0.9 * v ** 1.5);
        g.lineWidth = dpr * (0.75 + 0.75 * v);
        g.stroke(q);
      }
    }
  }

  protected draw(th: Theme) {
    const d = run.d;
    if (!d) return;
    const g = this.g, G = this.geom(), c = cur(), p = rackPool();
    const dom = lossDom(d.meta.steps);
    g.fillStyle = th.void;
    for (let q = 0; q < 8; q++) {
      const y0 = this.base(q * 16) - G.sp - (q ? 2 : AMP), y1 = this.base(q * 16 + 15) + 2;
      g.fillRect(G.L, y0, G.R - G.L, y1 - y0);
    }
    this.paint(th, c);
    const xe = this.x((c + 1) * EVERY);
    g.drawImage(this.img.cv, 0, 0, this.img.cv.width, this.img.cv.height, G.L, this.pad.t, xe - G.L, this.img.cv.height / this.dpr);

    for (let q = 0; q < 8; q++) {
      const y0 = this.base(q * 16) - G.sp, y1 = this.base(q * 16 + 15);
      const lit = hub.isLit(`pod:${q}`);
      this.label(`P${q}`, G.L - 6, (y0 + y1) / 2, lit ? th.accent : alpha(th.text, 0.55), 7.5, "right", 1, true, 600);
      this.hair(G.L - 3, y0, G.L - 3, y1, lit ? th.accent : th.text, lit ? 0.9 : 0.25);
    }

    // findings: a bracket along the rack's baseline over the finding's range
    for (const f of hub.findings) {
      const open = hub.inspect?.id === f.id;
      for (const id of f.evidence) {
        if (!id.startsWith("rack:")) continue;
        const y = this.base(Number(id.slice(5))) + 1;
        const x0 = this.x(f.range?.[0] ?? 0), x1 = this.x(Math.min(f.range?.[1] ?? c * EVERY, c * EVERY));
        const ink = sevTone(th, f.severity);
        this.hair(x0, y, x1, y, ink, open ? 1 : 0.45);
        this.hair(x0, y - 2, x0, y + 2, ink, open ? 1 : 0.45);
      }
    }
    for (let r = 0; r < RACKS; r++) {
      if (!hub.isLit(`rack:${r}`)) continue;
      const y = this.base(r);
      this.hair(G.L, y, xe, y, th.accent, 0.8);
      g.fillStyle = th.accent;
      g.fillRect(G.L - 3, y - 2, 2, 4);
    }

    // leaders across the room ahead of the cursor, to the racks a finding marks or the slowest of the last 30 samples
    const xc = this.x(cur() * EVERY + EVERY / 2), from = Math.max(0, c - 29), f = getFleet();
    const score = Array.from({ length: RACKS }, (_, r) => {
      let sum = 0;
      for (let s = from; s <= c; s++) sum += lvl(p.ex[r * S + s]);
      return { r, v: sum / (c - from + 1) + (hub.mark(`rack:${r}`) ? 1 : 0) };
    }).filter((o) => o.v > 0.12).sort((u, v) => v.v - u.v).slice(0, 5).sort((u, v) => u.r - v.r);
    let last = -Infinity;
    for (const o of score) {
      const y = this.base(o.r) - rise(p.ex[o.r * S + c]) * AMP;
      const ly = Math.min(G.bot - 3, Math.max(y, last + 9));
      last = ly;
      const n = [0, 0, 0];
      for (let s = from; s <= c; s++) if (lvl(p.ex[o.r * S + s]) > 0) n[f.cause[s * N + p.who[o.r * S + s]]]++;
      const k = n.indexOf(Math.max(...n));
      const mk = hub.mark(`rack:${o.r}`);
      const ink = th[CAUSE_TONE[k]] as string;
      this.hair(xc + 3, y, G.R + 1, y, ink, 0.45, [1, 2]);
      g.strokeStyle = alpha(ink, 0.5);
      g.lineWidth = 1 / this.dpr;
      g.beginPath();
      g.moveTo(G.R + 1, y);
      g.lineTo(G.R + 5, ly);
      g.stroke();
      g.fillStyle = ink;
      g.fillRect(xc, y - 1.5, 3, 3);
      this.label(`RK${o.r}`, G.R + 7, ly, hub.isLit(`rack:${o.r}`) ? th.accent : alpha(th.text, 0.75), 6.5);
      this.label(mk?.notes[0] ?? CAUSE[k].slice(0, 3), this.w - 2, ly, mk ? sevTone(th, mk.sev) : ink, 6.5, "right");
    }

    const major = [50, 100, 250, 500, 1000].find((m) => m >= dom / 8) ?? 1000;
    for (let s = major / 5; s < dom; s += major / 5) this.hair(this.x(s), G.bot, this.x(s), G.bot + (s % major ? 2 : 4), th.text, s % major ? 0.25 : 0.5);
    for (let s = major; s < dom; s += major) if (this.x(s) < G.R - 16) this.label(String(s), this.x(s), this.h - 5, alpha(th.text, 0.4), 7.5, "center");
    this.label("4,096 GPU · SYNTHETIC", G.R, this.h - 5, alpha(th.text, 0.3), 6.5, "right");
    this.hair(this.x(run.cursor), this.pad.t, this.x(run.cursor), G.bot, th.accent, 0.9);
    const hs = hoverStep();
    if (hs != null) this.hair(this.x(hs), this.pad.t, this.x(hs), G.bot, th.text, 0.6);

    const h = this.hit();
    if (!h) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, p.who[h.r * S + h.s], h.s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}

/* phases per pod ---------------------------------------------------------------------------------------------- */

const PH_INK: (keyof Theme)[] = ["s4", "s1", "accent", "s2", "s3"];

/**
 * The step's phases for every GPU, as one skyline per pod. A pod's 512 GPUs sort by where their compute ends, left
 * to right, and pool into pixel columns. Down each column the phases run in order, each with a band of fixed height
 * at the fleet's median, and a boundary between two phases moves down by how much later than the median the column's
 * GPUs reach it, magnified, so a few percent of compute shows as a slope and a stalled loader as a cliff. The step is
 * the one under the pointer in the loss plot, or else the replay position.
 */
export class FleetPhases extends AxCanvas {
  private cache: { key: string; cols: { b: Float32Array; g: number; ex: number; k: number }[][]; med: Float32Array; pos: Int16Array } = {
    key: "", cols: [], med: new Float32Array(5), pos: new Int16Array(N),
  };

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !id.startsWith("pod:")) return null;
      const q = Number(id.slice(4)), G = this.geom(), rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + G.x0(q) + G.pw / 2, y: rc.top + G.bot + 8, w: G.pw, h: 10, kind: "row" };
      return within(this, p) ? p : null;
    });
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
    const L = 44, R = this.w - 4, top = 14, bot = this.h - 22, gap = 6;
    const pw = (R - L - 7 * gap) / 8;
    return { L, R, top, bot, gap, pw, bt: (bot - top) / 5.6, x0: (q: number) => L + q * (pw + gap) };
  }

  /** Each pod's GPUs sorted by compute end and pooled into columns, with the fleet's median boundaries. */
  private columns(s: number) {
    const G = this.geom(), cols = Math.max(4, Math.floor(G.pw));
    const key = `${s}|${cols}`;
    if (this.cache.key === key) return this.cache;
    const f = getFleet(), ends = new Float32Array(N * 5);
    for (let g = 0; g < N; g++) {
      let acc = 0;
      for (let k = 0; k < 5; k++) (acc += f.t[(s * N + g) * 5 + k]), (ends[g * 5 + k] = acc);
    }
    const med5 = new Float32Array(5);
    for (let k = 0; k < 5; k++) {
      const v = new Float32Array(N);
      for (let g = 0; g < N; g++) v[g] = ends[g * 5 + k];
      med5[k] = med(v);
    }
    const out: { b: Float32Array; g: number; ex: number; k: number }[][] = [];
    for (let q = 0; q < 8; q++) {
      const idx = Array.from({ length: 512 }, (_, i) => q * 512 + i).sort((a, b) => ends[a * 5 + 2] - ends[b * 5 + 2]);
      idx.forEach((g, i) => (this.cache.pos[g] = i));
      out.push(Array.from({ length: cols }, (_, j) => {
        const a = Math.floor((j * 512) / cols), e = Math.max(a + 1, Math.floor(((j + 1) * 512) / cols));
        const b = new Float32Array(5);
        let ex = 0, k = 0, worst = idx[a];
        for (let i = a; i < e; i++) {
          const g = idx[i];
          for (let p = 0; p < 5; p++) b[p] += ends[g * 5 + p] / (e - a);
          if (f.ex[s * N + g] > ex) (ex = f.ex[s * N + g]), (k = f.cause[s * N + g]), (worst = g);
        }
        return { b, g: worst, ex, k };
      }));
    }
    Object.assign(this.cache, { key, cols: out, med: med5 });
    return this.cache;
  }

  private hit() {
    const h = this.hover, G = this.geom();
    if (!h || h.y < G.top || h.y > G.bot + 14) return null;
    for (let q = 0; q < 8; q++) {
      const x0 = G.x0(q);
      if (h.x >= x0 && h.x < x0 + G.pw) {
        const cs = this.columns(this.sample()).cols[q];
        return cs[Math.min(cs.length - 1, Math.floor(((h.x - x0) / G.pw) * cs.length))];
      }
    }
    return null;
  }

  protected draw(th: Theme) {
    if (!run.d) return;
    const g = this.g, G = this.geom(), s = this.sample(), f = getFleet();
    const { cols, med: m, pos } = this.columns(s);
    // a boundary's offset from the median, at a band and a fifth per 10% of the median compute
    const mag = (G.bt * 1.2) / (0.1 * f.medC[s]);
    const yOf = (k: number, v: number) => Math.min(G.bot + 6, Math.max(G.top, G.top + (k + 1) * G.bt + (v - m[k]) * mag));
    const fills = PH_INK.map((k, i) => {
      const gr = g.createLinearGradient(0, G.top + i * G.bt, 0, G.top + (i + 1) * G.bt);
      const lo = [0.1, 0.03, 0.1, 0.05, 0.08][i], hi = [0.38, 0.14, 0.34, 0.26, 0.34][i];
      gr.addColorStop(0, alpha(th[k] as string, lo));
      gr.addColorStop(1, alpha(th[k] as string, hi));
      return gr;
    });
    this.label(`S${s * EVERY}`, 0, 5, alpha(th.text, 0.6), 7.5);
    this.label("4,096 GPU · SYNTHETIC", this.w - 4, 5, alpha(th.text, 0.3), 6.5, "right");
    PH_LABEL.forEach((t, k) => this.label(t, G.L - 6, G.top + (k + 0.5) * G.bt, alpha(th[PH_INK[k]] as string, 0.85), 6.5, "right"));
    for (let k = 0; k < 5; k++) this.hair(G.L - 2, G.top + (k + 1) * G.bt, G.R, G.top + (k + 1) * G.bt, th.text, 0.14, [1, 2]);

    for (let q = 0; q < 8; q++) {
      const x0 = G.x0(q), cw = G.pw / cols[q].length;
      let worst = cols[q][0];
      const sky = new Path2D();
      cols[q].forEach((col, j) => {
        const x = x0 + j * cw;
        let y = G.top;
        for (let k = 0; k < 5; k++) {
          const y1 = yOf(k, col.b[k]);
          g.fillStyle = fills[k];
          g.fillRect(x, y, cw + 0.3, Math.max(0, y1 - y));
          y = y1;
        }
        const ye = yOf(2, col.b[2]);
        j ? sky.lineTo(x + cw / 2, ye) : sky.moveTo(x + cw / 2, ye);
        if (col.ex > worst.ex) worst = col;
      });
      // the compute-end skyline in bright ink, with the slowest twentieth of the pod in the accent
      g.lineWidth = 1.5;
      g.strokeStyle = alpha(th.text, 0.95);
      g.stroke(sky);
      const tail = Math.floor(cols[q].length * 0.95);
      const tp = new Path2D();
      for (let j = tail; j < cols[q].length; j++) {
        const x = x0 + (j + 0.5) * cw, y = yOf(2, cols[q][j].b[2]);
        j === tail ? tp.moveTo(x, y) : tp.lineTo(x, y);
      }
      g.lineWidth = 2;
      g.strokeStyle = th.accent;
      g.stroke(tp);

      for (const p of [0.5, 0.95]) this.hair(x0 + p * G.pw, G.bot + 2, x0 + p * G.pw, G.bot + 5, th.text, 0.45);
      const lit = hub.isLit(`pod:${q}`);
      this.label(`P${q}`, x0, G.bot + 12, lit ? th.accent : alpha(th.text, 0.7), 7.5, "left", 1, true, 600);
      const on = worst.ex > 0.03;
      this.label(on ? `+${(worst.ex * 100).toFixed(1)}` : "–", x0 + G.pw, G.bot + 12, on ? (th[CAUSE_TONE[worst.k]] as string) : alpha(th.text, 0.35), 7, "right");
      for (let r = q * 16; r < q * 16 + 16; r++) {
        if (!hub.isLit(`rack:${r}`)) continue;
        g.fillStyle = th.accent;
        for (let i = 0; i < 32; i++) g.fillRect(x0 + (pos[r * 32 + i] / 512) * G.pw, G.bot + 1, 1, 4);
      }
    }
    const h = this.hit();
    if (!h) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, h.g, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}
