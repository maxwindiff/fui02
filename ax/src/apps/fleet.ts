import { AxCanvas, alpha, hideCard, hub, reducedMotion, sevTone, showCard, within, type Card, type Finding, type Job, type Spot, type Theme } from "../ax";
import { hoverStep, hubChanged, run } from "./train";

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
  const q = Float32Array.from(a).sort();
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

/** The excess a fault rule reads over the last 30 samples, for the block of GPUs its finding names, and its threshold. */
export function faultSeries(id: string): { v: number[]; min: number } {
  const [kind, k] = id.split(":"), i = Number(k), c = cur();
  const at = (s: number) => (kind === "stall" ? blockMax(s, i * 8, 8, 0) : kind === "link" ? blockMed(s, i * 8, 8, 2) : blockMed(s, i * 32, 32, 1));
  return { v: Array.from({ length: 30 }, (_, j) => (c - 29 + j >= 0 ? at(c - 29 + j) : 0)), min: kind === "stall" ? 0.06 : 0.03 };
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
            id: `throttle:${r}`, art: "recent", job: "fleet stragglers", severity: "warn", title: `Rack ${r} throttles`,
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
            id: `stall:${nd}`, art: "recent", job: "fleet stragglers", severity: "alert", title: `Node ${nd} data loader stalls`,
            metric: `${stall} of ${n}`, where: `RK${rk} · P${rk >> 4}`,
            facts: [["Stalled samples", `${stall} of the last ${n}`], ["Since", `S${on * EVERY}`], ["Blocks", "all 4,096 GPUs in all-reduce"]],
            evidence: ids([rk]), focus: `rack:${rk}`, range: [on * EVERY, c * EVERY], notes: { [`rack:${rk}`]: "STALL" },
          });
        }
        if (slow > n / 2) {
          let on = c;
          while (on > 0 && [1, 2, 3].some((k) => on - k >= 0 && blockMed(on - k, nd * 8, 8, 2) > 0.03)) on--;
          out.push({
            id: `link:${nd}`, art: "recent", job: "fleet stragglers", severity: "warn", title: `Node ${nd} has a slow link`,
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
            id: `stage:${k}`, art: "stage", job: "fleet stragglers", severity: "info", title: `Pipeline stage ${k} runs heavy`,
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

const hash = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * A view's easing clock. The view calls `begin()` at the top of each draw and passes every shown value through
 * `to()`, which moves it part of the way toward its target, then calls `end()`, which asks for another frame until
 * the values settle.
 */
class Fade {
  private last = 0;
  private k = 1;
  private moving = false;
  constructor(private view: AxCanvas, private tau = 0.2) {}

  begin() {
    const now = performance.now(), dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1;
    this.last = now;
    this.k = reducedMotion.matches ? 1 : 1 - Math.exp(-dt / this.tau);
    this.moving = false;
  }

  to(v: number, t: number) {
    const nv = v + (t - v) * this.k;
    if (Math.abs(t - nv) < 0.004) return t;
    this.moving = true;
    return nv;
  }

  get busy() {
    return this.moving;
  }

  end() {
    if (this.moving) requestAnimationFrame(() => this.view.invalidate());
  }
}

/* the fleet floor --------------------------------------------------------------------------------------------- */

let shown: Float32Array | null = null;

/**
 * Each rack's excess for the tags. Compute and network excess take the median of five samples, so a steady
 * straggler reads as a plateau instead of noise, and a data stall, which holds up single samples, stays raw.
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

/** How many samples a straggling GPU's afterimage lasts. */
const TRAIL = 12;

/**
 * The fleet's 4096 GPUs laid out as the floor: a column per rack, its 32 GPUs from top to bottom in its four nodes,
 * and the racks in their eight pods. A healthy GPU is a dot in its cell's corner, brighter the later it runs. A
 * straggler fills its cell with a mark for its cause: a box when compute runs slow, a cross when the data loader
 * stalls and a slash when the link is slow. The mark brightens with the excess, and an outline lingers for a few
 * samples after it clears, so a flaky GPU reads as a flicker in place. Under the floor, each rack's column runs on
 * as its slowest GPU over the last 30 samples, newest at the top. The step is the one under the pointer in the loss
 * plot, or else the replay position.
 */
export class FleetFloor extends AxCanvas {
  private pad = { l: 26, r: 8, t: 22, b: 16 };
  /** The height of the history under the floor, a pixel row per sample with the newest at the top. */
  private wf = 30;
  private fade = new Fade(this);
  /** Each GPU's shown mark strength, its cause, and its dot brightness, all easing toward the sample's values. */
  private lvS = new Float32Array(N);
  private ckS = new Uint8Array(N);
  private dotS = new Float32Array(N);
  private tagS = new Map<number, { a: number; ink: string; note: string; lit: boolean }>();
  private bed: { key: string; p: Path2D } | null = null;
  private fieldBusy = true;
  private fieldSeq = 0;

  protected setup() {
    const changed = hubChanged(["rack:", "pod:"], true);
    this.listen(hub, "change", () => changed() && this.invalidate());
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("pointermove", () => {
      const g = this.hit();
      hub.setHover(g != null ? `rack:${rack(g)}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const g = this.hit();
      if (g != null) hub.select([`rack:${rack(g)}`]);
    });
  }

  private sample() {
    const hs = hoverStep();
    return Math.max(0, Math.min(cur(), Math.floor((hs ?? run.cursor) / EVERY)));
  }

  /** Cell sizes and positions: racks across with a gap between pods, GPUs down with a gap between nodes. */
  private geom() {
    const L = this.pad.l, R = this.w - this.pad.r, top = this.pad.t, bot = this.h - this.pad.b - this.wf - 4;
    const pg = 5, ng = 3, cw = (R - L - 7 * pg) / RACKS, ch = (bot - top - 3 * ng) / 32;
    const cx = (r: number) => L + r * cw + (r >> 4) * pg, cy = (i: number) => top + i * ch + (i >> 3) * ng;
    return { L, R, top, bot, pg, ng, cw, ch, cx, cy, wt: bot + 4, wb: bot + 4 + this.wf };
  }

  private hit() {
    const h = this.hover, G = this.geom();
    if (!h || h.x < G.L || h.x > G.R || h.y < G.top || h.y > G.bot) return null;
    let r = 0, i = 0;
    while (r < RACKS - 1 && G.cx(r + 1) <= h.x) r++;
    while (i < 31 && G.cy(i + 1) <= h.y) i++;
    return r * 32 + i;
  }

  private anchorOf(id: string) {
    if (!run.d || !this.isConnected) return null;
    const rc = this.cv.getBoundingClientRect(), G = this.geom();
    let p: Spot | null = null;
    if (id.startsWith("rack:")) {
      const r = Number(id.slice(5)), x = G.cx(r);
      p = { x: rc.left + x + G.cw / 2, y: rc.top + (G.top + G.wb) / 2, w: G.cw + 2, h: G.wb - G.top + 2, kind: "cell" };
    } else if (id.startsWith("pod:")) {
      const q = Number(id.slice(4)), x0 = G.cx(q * 16), x1 = G.cx(q * 16 + 15) + G.cw;
      p = { x: rc.left + (x0 + x1) / 2, y: rc.top + this.h - 6, w: x1 - x0, h: 10, kind: "row" };
    }
    return p && within(this, p) ? p : null;
  }

  protected draw(th: Theme) {
    if (!run.d) return;
    const g = this.g, G = this.geom(), s = this.sample(), f = getFleet(), ex = shownEx();
    const tones = CAUSE_TONE.map((k) => th[k] as string);
    const w = Math.max(1, G.cw - 1), hgt = Math.max(1, G.ch - 1), dot = Math.max(1, Math.min(w, hgt) * 0.32);

    // pod and node frames: a faint floor under each pod, a tick at each node's first row
    for (let q = 0; q < 8; q++) {
      const x0 = G.cx(q * 16) - 1, x1 = G.cx(q * 16 + 15) + G.cw;
      g.fillStyle = alpha(th.void, 0.55);
      g.fillRect(x0, G.top - 1, x1 - x0, G.bot - G.top + 2);
      g.fillRect(x0, G.wt, x1 - x0, G.wb - G.wt);
      const lit = hub.isLit(`pod:${q}`), ya = G.wb + 4;
      this.hair(x0, ya, x1, ya, lit ? th.accent : th.text, lit ? 1 : 0.25);
      this.hair(x0, ya - 2, x0, ya + 2, th.text, 0.4);
      this.label(`P${q}`, x0, this.h - 4, lit ? th.accent : alpha(th.text, 0.6), 7, "left", 1, true, 600);
      for (let r = q * 16 + 4; r < q * 16 + 16; r += 4) this.hair(G.cx(r), ya - 1, G.cx(r), ya + 1, th.text, 0.25);
    }
    for (let n = 0; n < 4; n++) {
      const y0 = G.cy(n * 8), y1 = G.cy(n * 8 + 7) + G.ch;
      this.hair(G.L - 4, y0, G.L - 4, y1 - 1, th.text, 0.3);
      this.label(`N${n}`, G.L - 7, (y0 + y1) / 2, alpha(th.text, 0.45), 6.5, "right");
    }

    this.label("−30", G.L - 7, G.wb - 3, alpha(th.text, 0.35), 6, "right");
    this.label("NOW", G.L - 7, G.wt + 3, alpha(th.text, 0.45), 6, "right");

    // the history and the cells depend only on the sample, so they keep a layer and repaint while marks ease
    this.fade.begin();
    this.layer("field", this.fieldBusy ? `${s}:${++this.fieldSeq}` : `${s}`, () => {
      const g = this.g;
      // the history: each rack's slowest GPU over the last samples, newest at the top and fading with age
      const hist = new Map<number, Path2D>();
      const p = rackPool(), rows = Math.min(this.wf, s + 1), rh = 1;
      for (let r = 0; r < RACKS; r++)
        for (let t = 0; t < rows; t++) {
          const e = p.ex[r * S + s - t], lv = Math.min(1, Math.max(0, (e - 0.03) / 0.1));
          const k = lv > 0.05 ? f.cause[(s - t) * N + p.who[r * S + s - t]] : 3, b = Math.min(3, Math.floor(lv * 4)), age = Math.min(2, Math.floor((t / this.wf) * 3));
          const key = (k * 4 + b) * 3 + age;
          let path = hist.get(key);
          if (!path) hist.set(key, (path = new Path2D()));
          path.rect(G.cx(r), G.wt + t * rh, Math.max(1, G.cw - 1), rh);
        }
      for (const [key, path] of hist) {
        const age = key % 3, kb = (key - age) / 3, k = kb >> 2, b = kb & 3, fade = [1, 0.7, 0.45][age];
        g.fillStyle = k === 3 ? alpha(th.text, 0.09 * fade) : alpha(tones[k], (0.5 + 0.166 * b) * fade);
        g.fill(path);
      }

      // the cells, each over a faint square so the lattice stays whole where nothing runs late
      const bk = `${this.w}x${this.h}`;
      if (this.bed?.key !== bk) {
        const p = new Path2D();
        for (let r = 0; r < RACKS; r++) for (let i = 0; i < 32; i++) p.rect(G.cx(r) + 0.5, G.cy(i) + 0.5, Math.max(1, G.cw - 1), Math.max(1, G.ch - 1));
        this.bed = { key: bk, p };
      }
      g.fillStyle = alpha(th.text, 0.1);
      g.fill(this.bed.p);
      // marks and dots ease toward the sample's values, so a straggler fades in and out instead of blinking
      const box = new Map<number, Path2D>(), cross = new Map<number, Path2D>(), slash = new Map<number, Path2D>();
      const ghosts = new Path2D(), dots = Array.from({ length: 6 }, () => new Path2D());
      let wg = 0;
      for (let gi = 0; gi < N; gi++) {
        const r = gi >> 5, x = G.cx(r) + 0.5, y = G.cy(gi & 31) + 0.5, i = s * N + gi, e = f.ex[i];
        if (e > f.ex[s * N + wg]) wg = gi;
        const want = e > 0.025 ? Math.max(0.05, Math.min(1, (e - 0.025) / 0.1)) : 0;
        if (want > 0) this.ckS[gi] = f.cause[i];
        const lvs = (this.lvS[gi] = this.fade.to(this.lvS[gi], want));
        const dv = f.exc[i * 3 + 1], dw = want > 0 ? 0 : Math.max(0, Math.min(1, (dv + 0.015) / 0.04));
        const ds = (this.dotS[gi] = this.fade.to(this.dotS[gi], dw));
        if (lvs < 0.5) dots[Math.min(5, Math.floor(ds * (1 - lvs * 2) * 6))].rect(x, y, dot, dot);
        if (lvs > 0.01) {
          const lv = Math.min(7, Math.floor(lvs * 8)), k = this.ckS[gi], key = k * 8 + lv;
          const into = k === 0 ? cross : k === 1 ? box : slash;
          let path = into.get(key);
          if (!path) into.set(key, (path = new Path2D()));
          if (k === 1) path.rect(x, y, w, hgt);
          else if (k === 0) {
            path.moveTo(x, y);
            path.lineTo(x + w, y + hgt);
            path.moveTo(x + w, y);
            path.lineTo(x, y + hgt);
          } else {
            path.moveTo(x, y + hgt);
            path.lineTo(x + w, y);
          }
        }
        if (want > 0) continue;
        let tr = 0;
        for (let t = 1; t <= TRAIL && s - t >= 0; t++) tr = Math.max(tr, f.ex[(s - t) * N + gi] > 0.03 ? 1 - t / (TRAIL + 1) : 0);
        if (tr > 0.25 && lvs < 0.3) ghosts.rect(x + 0.5, y + 0.5, w - 1, hgt - 1);
      }
      dots.forEach((path, b) => {
        g.fillStyle = alpha(th.text, 0.5 + b * 0.1);
        g.fill(path);
      });
      g.strokeStyle = alpha(th.text, 0.22);
      g.lineWidth = 0.75;
      g.stroke(ghosts);
      // a mark's ink follows its strength bucket, and the weakest buckets thin out further so a fading mark dissolves
      const thin = (b: number) => Math.min(1, (b + 0.5) / 1.5);
      for (const [key, path] of box) {
        g.fillStyle = alpha(tones[key >> 3], (0.5 + 0.5 * ((key & 7) / 7) ** 0.6) * thin(key & 7));
        g.fill(path);
      }
      g.lineWidth = Math.max(1, w * 0.22);
      g.lineCap = "round";
      for (const m of [cross, slash])
        for (const [key, path] of m) {
          g.strokeStyle = alpha(tones[key >> 3], (0.6 + 0.4 * ((key & 7) / 7) ** 0.6) * thin(key & 7));
          g.stroke(path);
        }
      g.lineCap = "butt";
      if (f.ex[s * N + wg] > 0.03) {
        g.fillStyle = th.accent;
        g.fillRect(G.cx(wg >> 5) + G.cw / 2 - 1.5, G.cy(wg & 31) - 3.5, 3, 2);
      }
      this.fieldBusy = this.fade.busy;
    });

    // a rack lit elsewhere gets an outline down its column
    for (let r = 0; r < RACKS; r++) {
      if (!hub.isLit(`rack:${r}`)) continue;
      g.strokeStyle = th.accent;
      g.lineWidth = 1;
      g.strokeRect(G.cx(r) - 0.5, G.top - 1.5, G.cw + 1, G.wb - G.top + 3);
    }

    // findings: each marked rack's name above its column, in two rows so neighbours clear each other. A tag fades
    // in when a finding names the rack and fades out after the finding goes.
    const want = new Map<number, { ink: string; note: string; lit: boolean }>();
    for (const fd of hub.findings) {
      const open = hub.inspect?.id === fd.id;
      if (fd.severity === "info" && !open) continue;
      for (const id of fd.evidence)
        if (id.startsWith("rack:") && !want.has(Number(id.slice(5))) && want.size < 8)
          want.set(Number(id.slice(5)), { ink: sevTone(th, fd.severity), note: fd.notes?.[id] ?? "", lit: open || hub.isLit(id) });
    }
    for (const [r, t] of want) if (!this.tagS.has(r)) this.tagS.set(r, { a: 0, ...t });
    for (const [r, t] of this.tagS) {
      const on = want.get(r);
      if (on) Object.assign(t, on);
      t.a = this.fade.to(t.a, on ? 1 : 0);
      if (!on && t.a === 0) this.tagS.delete(r);
    }
    const end = [-Infinity, -Infinity];
    for (const [r, t] of [...this.tagS].sort((a, b) => a[0] - b[0])) {
      const xm = G.cx(r) + G.cw / 2, text = `RK${r} ${t.note} +${(ex[r * S + s] * 100).toFixed(1)}`;
      const tw = text.length * 4.4 + 6, row = end[0] < xm - 2 ? 0 : end[1] < xm - 2 ? 1 : 0;
      end[row] = xm + tw;
      const y = row ? 6 : 14, ink = alpha(t.ink, (t.lit ? 1 : 0.8) * t.a);
      this.hair(xm, y + 3, xm, G.top - 2, t.ink, (t.lit ? 1 : 0.6) * t.a);
      g.fillStyle = ink;
      g.fillRect(xm - 1, y - 1, 2, 2);
      this.label(text, xm + 4, y, ink, 6.5);
    }
    this.fade.end();
    this.label(`S${s * EVERY}`, this.w - this.pad.r, 6, alpha(th.text, 0.6), 7, "right");
    this.label("4,096 GPU · SYNTHETIC", this.w - this.pad.r, 14, alpha(th.text, 0.5), 6, "right");

    const gh = this.hit();
    if (gh == null) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, gh, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}

/* phase spectra ----------------------------------------------------------------------------------------------- */

const PH_INK: (keyof Theme)[] = ["s4", "s1", "accent", "s2", "s3"];
/**
 * A spike's strength along row `k` at column `x`: smooth value noise over 10-pixel cells mixed with noise per column,
 * so the comb fades in and out in irregular patches instead of at one even strength.
 */
function shimmer(k: number, x: number) {
  const u = x / 10, i = Math.floor(u), t = u - i, e = t * t * (3 - 2 * t);
  const smooth = hash(k * 1000 + i) * (1 - e) + hash(k * 1000 + i + 1) * e;
  return 0.05 + 0.95 * Math.pow(0.8 * smooth + 0.2 * hash(k * 7919 + x), 2.2);
}

/** The shimmer steps a spectrum's spikes are grouped into. */
const LEVELS = 12;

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
  /** Recent samples' counts, so the pointer can sweep back and forth over the loss plot without recounting. */
  private cache = new Map<string, { n: Float32Array; med: Float32Array; worst: Int32Array; dev: Float32Array }>();
  private fade = new Fade(this, 0.18);
  /** The counts as drawn, easing toward the sample's, so the combs morph from step to step. */
  private nS = new Float32Array(0);
  /** Each phase's slowest-GPU tag, which slides to the new slowest GPU and fades out when none runs late. */
  private tags = Array.from({ length: 5 }, () => ({ g: 0, dv: 0, ci: 0, a: 0 }));
  private sh: Uint8Array[] = [];

  /** Each column's shimmer in row `k`, as one of `LEVELS` steps. */
  private shimmerRow(k: number, cols: number) {
    let r = this.sh[k];
    if (r?.length !== cols) {
      r = this.sh[k] = new Uint8Array(cols);
      for (let x = 0; x < cols; x++) r[x] = Math.min(LEVELS - 1, Math.floor(shimmer(k, x) * LEVELS));
    }
    return r;
  }

  protected setup() {
    const changed = hubChanged(["rack:", "pod:"], true);
    this.listen(hub, "change", () => changed() && this.invalidate());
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
    const hit = this.cache.get(key);
    if (hit) return { ...hit, cols: W };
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
    if (this.cache.size >= 64) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { n, med: med5, worst, dev });
    return { n, med: med5, worst, dev, cols: W };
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
    const { n: raw, worst, dev, cols } = this.counts(s);
    this.fade.begin();
    if (this.nS.length !== raw.length) this.nS = raw.slice();
    const n = this.nS;
    for (let i = 0; i < n.length; i++) n[i] = this.fade.to(n[i], raw[i]);
    this.tags.forEach((t, k) => {
      const w = worst[k], dv = dev[w * 5 + k], on = dv > 0.03;
      if (on) {
        t.dv = t.a ? this.fade.to(t.dv, dv) : dv;
        t.g = w;
        t.ci = f.cause[s * N + w];
      }
      t.a = this.fade.to(t.a, on ? 1 : 0);
    });
    this.label(`S${s * EVERY}`, 0, 5, alpha(th.text, 0.6), 7.5);
    this.label("4,096 GPU · SYNTHETIC", this.w - 4, 5, alpha(th.text, 0.5), 6.5, "right");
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
      // spikes go into one path per pod and shimmer level, so a row costs a few dozen fills
      const sh = this.shimmerRow(k, cols);
      this.blend(() => {
        for (let q = 0; q < 8; q++) {
          const row = (q * 5 + k) * cols, lit = hub.isLit(`pod:${q}`);
          const lv: (Path2D | null)[] = Array(LEVELS).fill(null);
          for (let x = 0; x < cols; x++) {
            const c = n[row + x];
            if (c < 0.05) continue;
            const hh = Math.sqrt(c / top) * h;
            env[x] = Math.max(env[x], hh);
            (lv[sh[x]] ??= new Path2D()).rect(G.L + x, b - hh, 0.8, hh);
          }
          g.fillStyle = lit ? alpha(th.accent, 0.5) : fade;
          lv.forEach((path, i) => {
            if (!path) return;
            g.globalAlpha = (i + 0.5) / LEVELS;
            g.fill(path);
          });
          g.globalAlpha = 1;
        }
      });
      g.fillStyle = alpha(ink, 0.9);
      for (let x = 0; x < cols; x++) if (env[x] > h * 0.75) g.fillRect(G.L + x, b - env[x] - 0.5, 0.8, 1);
      // the envelope's outline as a faint hairline, broken where no GPU falls
      const outline = new Path2D();
      let on = false;
      for (let x = 0; x < cols; x++) {
        if (env[x] < 0.3) {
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
      const t = this.tags[k];
      if (t.a > 0) {
        const x = G.xd(t.dv), tone = t.dv > 0.08 ? alpha(th[CAUSE_TONE[t.ci]] as string, t.a) : alpha(th.text, 0.7 * t.a);
        this.hair(x, b - h, x, b, tone, 0.8);
        g.fillStyle = alpha(th.accent, t.a);
        g.fillRect(x - 1.5, b - h - 1.5, 3, 3);
        this.label(`P${t.g >> 9} RK${rack(t.g)} +${(t.dv * 100).toFixed(1)}`, x - 4, b - h + 1, tone, 6.5, "right");
      }
      // a rack lit elsewhere marks its 32 GPUs along the row
      for (let r = 0; r < RACKS; r++) {
        if (!hub.isLit(`rack:${r}`)) continue;
        g.fillStyle = th.accent;
        for (let i = 0; i < 32; i++) g.fillRect(G.xd(dev[(r * 32 + i) * 5 + k]) - 0.5, b - 3, 1, 4);
      }
    }
    this.fade.end();
    const h = this.hit();
    if (!h) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, h.g, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }
}
