import { AxCanvas, alpha, hideCard, showCard, type Card, type Theme } from "../ax";
import { run } from "./train";

/*
 * A synthetic fleet of 4096 GPUs training in lockstep, for trying out views of rank timing at scale. Each GPU has a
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
const EVERY = 10;
const PH = ["data", "fwd", "bwd", "ar", "opt"] as const;
const PH_LABEL = ["DATA", "FWD", "BWD", "ALL-RED", "OPTIM"];
const PH_TONE: (keyof Theme)[] = ["s4", "s1", "accent", "s2", "s3"];
/** The phase a GPU is slow in, as each view colours it. */
const CAUSE = ["DATA", "COMPUTE", "NETWORK"];
const CAUSE_TONE: (keyof Theme)[] = ["s4", "s1", "s3"];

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
const cur = () => Math.max(0, Math.min(S - 1, Math.floor(run.cursor / EVERY)));

/** An excess as a level from 0 to 1, where 3% is noise and 13% is full strength. */
const lvl = (e: number) => Math.max(0, Math.min(1, (e - 0.03) / 0.1));

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function gpuCard(th: Theme, g: number, s: number): Card {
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

abstract class FleetView extends AxCanvas {
  protected card(g: number | null) {
    if (g == null || !this.hover) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(this.theme(), g, cur()), rc.left + this.hover.x, rc.top + this.hover.y);
  }

  protected corner(th: Theme, y = 8) {
    this.label("4,096 GPU · SYNTHETIC", this.w - 4, y, alpha(th.text, 0.35), 6.5, "right");
  }
}

/* raster ------------------------------------------------------------------------------------------------------ */

/**
 * One row per GPU in hardware order and one column per sample, like a spike raster. The rows are pooled down to the
 * canvas height by taking the slowest GPU in each row, so a single straggler stays visible among 4096. Each pixel
 * takes the ink of the cause it is slow in.
 */
export class FleetRaster extends FleetView {
  private pad = { l: 26, r: 4, t: 12, b: 13 };
  private pooled: { rows: number; ex: Float32Array; who: Uint16Array } | null = null;
  private img: { cv: HTMLCanvasElement; upto: number; th: Theme | null } = { cv: document.createElement("canvas"), upto: -1, th: null };

  /** Pools the GPUs into `rows` rows for every sample, keeping each row's slowest GPU. */
  private pool(rows: number) {
    if (this.pooled?.rows === rows) return this.pooled;
    const f = getFleet(), ex = new Float32Array(rows * S), who = new Uint16Array(rows * S);
    for (let s = 0; s < S; s++)
      for (let g = 0; g < N; g++) {
        const r = Math.floor((g * rows) / N), i = r * S + s, e = f.ex[s * N + g];
        if (e >= ex[i]) (ex[i] = e), (who[i] = g);
      }
    this.img.upto = -1;
    return (this.pooled = { rows, ex, who });
  }

  private geom() {
    const { l, r, t, b } = this.pad;
    return { x0: l, y0: t, W: this.w - l - r, H: this.h - t - b };
  }

  protected draw(th: Theme) {
    const { x0, y0, W, H } = this.geom();
    if (W < 20 || H < 20) return;
    const g = this.g, f = getFleet(), c = cur();
    const rows = Math.min(N, Math.round(H * this.dpr));
    const p = this.pool(rows);
    const im = this.img;
    if (im.upto !== c || im.th !== th || im.cv.height !== rows) {
      im.cv.width = S;
      im.cv.height = rows;
      const ig = im.cv.getContext("2d")!, data = ig.createImageData(S, rows), px = data.data;
      const bg = rgb(th.void), tx = rgb(th.text), tones = CAUSE_TONE.map((k) => rgb(th[k] as string));
      for (let r = 0; r < rows; r++)
        for (let s = 0; s <= c; s++) {
          const i = r * S + s, v = lvl(p.ex[i]), q = (r * S + s) * 4;
          const tone = v > 0 ? tones[f.cause[s * N + p.who[i]]] : tx;
          const a = v > 0 ? 0.25 + 0.75 * Math.sqrt(v) : 0.07;
          for (let k = 0; k < 3; k++) px[q + k] = bg[k] + (tone[k] - bg[k]) * a;
          px[q + 3] = 255;
        }
      ig.putImageData(data, 0, 0);
      im.upto = c;
      im.th = th;
    }
    g.imageSmoothingEnabled = false;
    g.drawImage(im.cv, 0, 0, c + 1, rows, x0, y0, ((c + 1) / S) * W, H);
    g.imageSmoothingEnabled = true;
    for (let k = 0; k <= 8; k++) {
      const y = y0 + (k / 8) * H;
      this.hair(x0 - 4, y, x0 + W, y, alpha(th.text, k % 8 ? 0.25 : 0.4), 1);
      if (k < 8) this.label(`P${k}`, x0 - 6, y + H / 16, alpha(th.text, 0.6), 7, "right");
    }
    for (let s = 0; s < S * EVERY; s += 1000) this.label(String(s), x0 + (s / EVERY / S) * W, this.h - 4, alpha(th.text, 0.4), 7, "center");
    const cx = x0 + ((c + 0.5) / S) * W;
    this.hair(cx, y0, cx, y0 + H, th.accent, 0.9);
    this.corner(th);
    const h = this.hover;
    if (!h || h.x < x0 || h.x > x0 + W || h.y < y0 || h.y > y0 + H) return this.card(null);
    const s = Math.min(c, Math.floor(((h.x - x0) / W) * S)), r = Math.min(rows - 1, Math.floor(((h.y - y0) / H) * rows));
    this.card(p.who[r * S + s]);
  }
}

/* disc -------------------------------------------------------------------------------------------------------- */

/**
 * The current step as a disc: one spoke per GPU in hardware order, with the step's phases laid outward from the
 * centre in their phase inks. Each phase has a band of fixed width at the median, and a boundary between phases moves
 * out by how much later than the median a GPU reaches it, magnified, so a GPU 10% slower moves a boundary by a quarter
 * of the radius. Every GPU leaves all-reduce together, so a slow GPU pushes its backward band out into all-reduce as a
 * spike, and a stalled loader pushes out every band after data. The ring where compute ends is kept for the last
 * eight samples, fading, so a recurring straggler grows brighter.
 */
export class FleetDisc extends FleetView {
  /** Wedge paths for the current sample and compute-end rings per sample, rebuilt when the sample or size changes. */
  private cache: { key: string; wedges: Path2D[]; rings: Map<number, Path2D> } = { key: "", wedges: [], rings: new Map() };

  protected draw(th: Theme) {
    const f = getFleet(), c = cur(), g = this.g;
    const cx = this.w / 2, cy = this.h / 2 + 2, R = Math.max(10, Math.min(this.w / 2 - 70, this.h / 2 - 22)), r0 = R * 0.3;
    // band edges at the median, as shares of the radius outside the hole
    const share = [0.16, 0.2, 0.3, 0.2, 0.14];
    const base = [r0];
    share.forEach((w, p) => base.push(base[p] + w * (R - r0)));
    const G = 2.5 * (R - r0);
    const med = (s: number) => {
      // the all-reduce ends together on every GPU without a slow link, so GPU 0's end stands for the median
      const o = s * N * 5, end = f.t[o] + f.t[o + 1] + f.t[o + 2] + f.t[o + 3];
      return [0, f.medD[s], f.medD[s] + f.medC[s] / 3, f.medD[s] + f.medC[s], end, end + f.t[o + 4]];
    };
    const edges = (s: number, gg: number, m: number[], out: number[]) => {
      const o = (s * N + gg) * 5;
      let acc = 0;
      out[0] = r0;
      for (let p = 0; p < 5; p++) {
        acc += f.t[o + p];
        out[p + 1] = Math.max(out[p], Math.min(R + 30, base[p + 1] + (G * (acc - m[p + 1])) / f.medC[s]));
      }
    };
    const ang = (gg: number) => (gg / N) * Math.PI * 2 - Math.PI / 2;
    const da = (Math.PI * 2) / N;
    const e = new Array(6).fill(0), m = med(c), key = `${c}|${this.w}|${this.h}`, size = `${this.w}|${this.h}`;
    if (!this.cache.key.endsWith(`|${size}`)) this.cache.rings.clear();
    const fresh = this.cache.key !== key;
    if (fresh) this.cache = { key, wedges: PH.map(() => new Path2D()), rings: this.cache.rings };
    const paths = this.cache.wedges;
    for (let gg = 0; fresh && gg < N; gg++) {
      edges(c, gg, m, e);
      const a0 = ang(gg), a1 = a0 + da * 1.02, cs0 = Math.cos(a0), sn0 = Math.sin(a0), cs1 = Math.cos(a1), sn1 = Math.sin(a1);
      for (let p = 0; p < 5; p++) {
        const ra = e[p], rb = e[p + 1];
        if (rb - ra < 0.05) continue;
        const P = paths[p];
        P.moveTo(cx + cs0 * ra, cy + sn0 * ra);
        P.lineTo(cx + cs0 * rb, cy + sn0 * rb);
        P.lineTo(cx + cs1 * rb, cy + sn1 * rb);
        P.lineTo(cx + cs1 * ra, cy + sn1 * ra);
        P.closePath();
      }
    }
    const strength = [0.8, 0.22, 0.42, 0.12, 0.6];
    paths.forEach((P, p) => {
      g.fillStyle = alpha(th[PH_TONE[p]] as string, strength[p]);
      g.fill(P);
    });
    this.blend(() => {
      g.lineWidth = 1;
      for (let s = Math.max(0, c - 8); s <= c; s++) {
        const age = c - s;
        let ring = this.cache.rings.get(s);
        if (!ring) {
          const ms = med(s);
          ring = new Path2D();
          for (let gg = 0; gg < N; gg++) {
            edges(s, gg, ms, e);
            const a = ang(gg) + da / 2;
            gg ? ring.lineTo(cx + Math.cos(a) * e[3], cy + Math.sin(a) * e[3]) : ring.moveTo(cx + Math.cos(a) * e[3], cy + Math.sin(a) * e[3]);
          }
          ring.closePath();
          this.cache.rings.set(s, ring);
        }
        g.strokeStyle = alpha(th.text, age ? 0.3 * Math.pow(0.72, age) : 0.85);
        g.stroke(ring);
      }
      for (const s of this.cache.rings.keys()) if (s < c - 8 || s > c) this.cache.rings.delete(s);
    });
    // pods and racks around the rim
    g.strokeStyle = alpha(th.text, 0.35);
    g.beginPath();
    for (let k = 0; k < 128; k++) {
      const a = ang(k * 32), big = k % 16 === 0, r1 = R + 32;
      g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.lineTo(cx + Math.cos(a) * (r1 + (big ? 7 : 3)), cy + Math.sin(a) * (r1 + (big ? 7 : 3)));
    }
    g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = ang(k * 512 + 256);
      this.label(`P${k}`, cx + Math.cos(a) * (R + 46), cy + Math.sin(a) * (R + 46), alpha(th.text, 0.6), 7, "center");
    }
    this.label(`S${c * EVERY}`, cx, cy - 4, th.text, 8, "center");
    this.label(`${m[5].toFixed(0)} ms`, cx, cy + 7, alpha(th.text, 0.5), 7, "center");
    PH.forEach((_, p) => {
      const y = 14 + p * 11;
      g.fillStyle = alpha(th[PH_TONE[p]] as string, Math.max(0.5, strength[p]));
      g.fillRect(6, y - 3, 6, 6);
      this.label(PH_LABEL[p], 16, y, alpha(th.text, 0.6), 7);
    });
    this.corner(th);
    const h = this.hover;
    if (!h) return this.card(null);
    const dx = h.x - cx, dy = h.y - cy, d = Math.hypot(dx, dy);
    if (d < r0 || d > R + 40) return this.card(null);
    const a = (Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 4) % (Math.PI * 2);
    const gg = Math.min(N - 1, Math.floor((a / (Math.PI * 2)) * N));
    // snap to the slowest GPU within a few spokes, since one spoke is narrower than a pixel
    let best = gg;
    for (let k = Math.max(0, gg - 6); k <= Math.min(N - 1, gg + 6); k++) if (f.ex[c * N + k] > f.ex[c * N + best]) best = k;
    this.card(best);
  }
}

/* ridges ------------------------------------------------------------------------------------------------------ */

/**
 * The spread of compute time over all GPUs for each of the last 48 samples, as ridges receding in perspective. Each
 * ridge is a histogram on a power scale of count, so a handful of slow GPUs still lifts the tail. GPUs past the 99.9th
 * percentile of the current step are dots in the ink of their cause.
 */
export class FleetRidges extends FleetView {
  private hits: { x: number; y: number; g: number }[] = [];

  protected draw(th: Theme) {
    const f = getFleet(), c = cur(), g = this.g;
    const K = 48, B = 90, lo = -0.06, hi = 0.3;
    const x0 = 34, x1 = this.w - 60, yb = this.h - 16, dy = Math.max(1.5, (this.h - 60) / K);
    const Hh = Math.min(70, this.h * 0.35);
    const W = x1 - x0, dx = W * 0.004;
    const bin = (e: number) => Math.max(0, Math.min(B - 1, Math.floor(((e - lo) / (hi - lo)) * B)));
    const counts = new Float32Array(B);
    for (let k = Math.min(K - 1, c); k >= 0; k--) {
      const s = c - k;
      counts.fill(0);
      for (let gg = 0; gg < N; gg++) {
        const o = (s * N + gg) * 5;
        counts[bin((f.t[o] + f.t[o + 1] + f.t[o + 2] - f.medC[s] - f.medD[s]) / f.medC[s])]++;
      }
      const sc = 1 - k * 0.006, ox = x0 + k * dx, oy = yb - k * dy;
      const X = (b: number) => ox + ((b + 0.5) / B) * W * sc;
      const Y = (n: number) => oy - Math.pow(n / N, 0.4) * Hh * 1.6 * sc;
      const path = new Path2D();
      path.moveTo(X(0), oy);
      for (let b = 0; b < B; b++) path.lineTo(X(b), Y(counts[b]));
      path.lineTo(X(B - 1), oy);
      g.fillStyle = th.panel;
      g.fill(path);
      g.strokeStyle = alpha(th.text, k ? 0.12 + 0.5 * Math.pow(0.95, k) : 0.95);
      g.lineWidth = k ? 1 : 1.4;
      g.stroke(path);
      if (k % 12 === 0) this.label(`S${s * EVERY}`, ox + W * sc + 6, oy - 2, alpha(th.text, k ? 0.35 : 0.7), 7);
    }
    // the slowest GPUs of the current step, stacked as dots above their bin
    const ord = Array.from({ length: N }, (_, i) => i).sort((a, b) => f.ex[c * N + b] - f.ex[c * N + a]);
    const stack = new Map<number, number>();
    this.hits = [];
    for (const gg of ord.slice(0, 5)) {
      const i = c * N + gg;
      if (f.ex[i] < 0.03) break;
      const o = i * 5, e = (f.t[o] + f.t[o + 1] + f.t[o + 2] - f.medC[c] - f.medD[c]) / f.medC[c], b = bin(e);
      const n = stack.get(b) ?? 0;
      stack.set(b, n + 1);
      const x = x0 + ((b + 0.5) / B) * W, y = yb - Hh * 0.25 - n * 7;
      g.fillStyle = th[CAUSE_TONE[f.cause[i]]] as string;
      g.beginPath();
      g.arc(x, y, 2.5, 0, Math.PI * 2);
      g.fill();
      this.label(`G${gg}`, x + 5, y - this.hits.length * 9, alpha(th.text, 0.7), 7);
      this.hits.push({ x, y, g: gg });
    }
    for (const e of [0, 0.1, 0.2, 0.3]) this.label(`+${Math.round(e * 100)}%`, x0 + ((e - lo) / (hi - lo)) * W, this.h - 4, alpha(th.text, 0.45), 7, "center");
    this.label("COMPUTE VS MEDIAN", x0, this.h - 4, alpha(th.text, 0.35), 6.5, "right");
    this.corner(th);
    const h = this.hover, hit = h && this.hits.find((p) => Math.hypot(p.x - h.x, p.y - h.y) < 6);
    this.card(hit ? hit.g : null);
  }
}

/* cube -------------------------------------------------------------------------------------------------------- */

/**
 * The GPUs as voxels in the parallel layout, PP 32 along, DP 16 deep and TP 8 up. A communication group is a line or
 * a plane of the cube, so faults take recognizable forms: a slow pipeline stage is a slab across every replica, a
 * slow node is a column of 8, and a slow rack is a block of 4 stages. Each voxel holds the worst of the last eight
 * samples, so an intermittent fault stays lit. A drag turns and tilts the cube.
 */
export class FleetCube extends FleetView {
  private yaw = 0.55;
  private pitch = 0.42;
  private pts: { x: number; y: number; g: number }[] = [];

  protected setup() {
    let d: { x: number; y: number; yaw: number; pitch: number } | null = null;
    this.cv.addEventListener("pointerdown", (e) => {
      d = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch };
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (!d) return;
      this.yaw = d.yaw + (e.clientX - d.x) * 0.01;
      this.pitch = Math.max(0.05, Math.min(1.3, d.pitch + (e.clientY - d.y) * 0.008));
      this.invalidate();
    });
    this.cv.addEventListener("pointerup", () => (d = null));
    this.cv.style.cursor = "grab";
  }

  protected draw(th: Theme) {
    const f = getFleet(), c = cur(), g = this.g;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const sc = Math.min(this.w / 40, this.h / 26);
    const P = (x: number, y: number, z: number): [number, number, number] => {
      const X = x - 15.5, Y = y - 3.5, Z = z - 7.5;
      const rx = X * cy - Z * sy, rz = X * sy + Z * cy;
      return [this.w / 2 + rx * sc, this.h / 2 + 4 - (Y * cp - rz * sp) * sc, Y * sp + rz * cp];
    };
    // the box and its axes
    const box: [number, number, number][] = [];
    for (const x of [-0.5, 31.5]) for (const y of [-0.5, 7.5]) for (const z of [-0.5, 15.5]) box.push([x, y, z]);
    g.strokeStyle = alpha(th.text, 0.22);
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < 8; i++)
      for (let j = i + 1; j < 8; j++) {
        const a = box[i], b = box[j];
        if ((a[0] !== b[0] ? 1 : 0) + (a[1] !== b[1] ? 1 : 0) + (a[2] !== b[2] ? 1 : 0) !== 1) continue;
        const [ax, ay] = P(...a), [bx, by] = P(...b);
        g.moveTo(ax, ay);
        g.lineTo(bx, by);
      }
    g.stroke();
    const axis = (s: string, x: number, y: number, z: number) => {
      const [lx, ly] = P(x, y, z);
      this.label(s, lx, ly, alpha(th.text, 0.55), 7, "center");
    };
    axis("PP →", 15.5, -2, -2.5);
    axis("DP →", 34, -2, 7.5);
    axis("TP", -2.5, 3.5, -2.5);
    const val = new Float32Array(N), why = new Uint8Array(N);
    for (let s = Math.max(0, c - 7); s <= c; s++)
      for (let gg = 0; gg < N; gg++) if (f.ex[s * N + gg] > val[gg]) (val[gg] = f.ex[s * N + gg]), (why[gg] = f.cause[s * N + gg]);
    this.pts = [];
    const sz = Math.max(1.2, sc * 0.32);
    this.blend(() => {
      g.fillStyle = alpha(th.text, 0.1);
      for (let gg = 0; gg < N; gg++) {
        if (lvl(val[gg]) > 0) continue;
        const [x, y] = P(pp(gg), tp(gg), dp(gg));
        g.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
      for (let gg = 0; gg < N; gg++) {
        const v = lvl(val[gg]);
        if (!v) continue;
        const [x, y] = P(pp(gg), tp(gg), dp(gg));
        g.fillStyle = alpha(th[CAUSE_TONE[why[gg]]] as string, 0.3 + 0.7 * v);
        const s2 = sz * (1 + v * 0.8);
        g.fillRect(x - s2 / 2, y - s2 / 2, s2, s2);
        this.pts.push({ x, y, g: gg });
      }
    });
    CAUSE.forEach((k, i) => {
      const y = 14 + i * 11;
      g.fillStyle = th[CAUSE_TONE[i]] as string;
      g.fillRect(6, y - 3, 6, 6);
      this.label(k, 16, y, alpha(th.text, 0.6), 7);
    });
    this.corner(th);
    const h = this.hover;
    if (!h) return this.card(null);
    let best: { x: number; y: number; g: number } | null = null, bd = 7;
    for (const p of this.pts) {
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (d < bd) (bd = d), (best = p);
    }
    this.card(best ? best.g : null);
  }
}

/* map --------------------------------------------------------------------------------------------------------- */

/**
 * Where GPU `g` sits on the floor plan. A pod is 16 x 32 cells, racks two wide and eight deep, nodes 2 x 2 and GPUs
 * 4 x 2. The pods stand in a row of 8 on a wide plan and in two rows of 4 on a square one.
 */
function cell(g: number, wide: boolean): [number, number] {
  const p = pod(g), r = rack(g) & 15, n = node(g) & 3, k = g & 7;
  const px = wide ? p : p & 3, py = wide ? 0 : p >> 2;
  return [px * 16 + (r & 1) * 8 + (n & 1) * 4 + (k & 3), py * 32 + (r >> 1) * 4 + (n >> 1) * 2 + (k >> 2)];
}

/**
 * The fleet as a floor plan, pods side by side and racks in rows, with slowness treated like weather. Each cell is a
 * GPU in the ink of its cause, and contour lines trace the smoothed slowness, so a throttling rack reads as a storm
 * cell and a flaky node as a flicker. Recent samples count with a decay, so a storm builds and clears over steps.
 */
export class FleetMap extends FleetView {
  private grid: Int16Array | null = null;
  private wide = true;

  protected draw(th: Theme) {
    const f = getFleet(), c = cur(), g = this.g;
    const gap = 3, fit = (gx: number, gy: number) => Math.max(1, Math.min((this.w - 12 - gap * (gx / 16 - 1)) / gx, (this.h - 26 - gap * (gy / 32)) / gy));
    const wide = fit(128, 32) >= fit(64, 64);
    const GX = wide ? 128 : 64, GY = wide ? 32 : 64;
    if (!this.grid || wide !== this.wide) {
      this.wide = wide;
      this.grid = new Int16Array(GX * GY);
      for (let gg = 0; gg < N; gg++) {
        const [x, y] = cell(gg, wide);
        this.grid[y * GX + x] = gg;
      }
    }
    const cs = fit(GX, GY);
    const ox = (this.w - (GX * cs + gap * (GX / 16 - 1))) / 2, oy = 22;
    const X = (x: number) => ox + x * cs + Math.floor(x / 16) * gap;
    const Yc = (y: number) => oy + y * cs + Math.floor(y / 32) * (gap + 12);
    const val = new Float32Array(N), why = new Uint8Array(N);
    for (let s = Math.max(0, c - 7); s <= c; s++) {
      const w = Math.pow(0.8, c - s);
      for (let gg = 0; gg < N; gg++) {
        const e = f.ex[s * N + gg] * w;
        if (e > val[gg]) (val[gg] = e), (why[gg] = f.cause[s * N + gg]);
      }
    }
    for (let gg = 0; gg < N; gg++) {
      const [x, y] = cell(gg, wide), v = lvl(val[gg]);
      g.fillStyle = v ? alpha(th[CAUSE_TONE[why[gg]]] as string, 0.25 + 0.75 * v) : alpha(th.text, 0.07);
      g.fillRect(X(x), Yc(y), Math.max(1, cs - 1), Math.max(1, cs - 1));
    }
    for (let p = 0; p < 8; p++) {
      const [x, y] = cell(p * 512, wide);
      this.label(`P${p}`, X(x), Yc(y) - 7, alpha(th.text, 0.55), 7);
    }
    // contours of the smoothed field, by marching squares on cell centres
    let fld = new Float32Array(GX * GY);
    for (let i = 0; i < GX * GY; i++) fld[i] = val[this.grid[i]];
    for (let pass = 0; pass < 2; pass++) {
      const nx = new Float32Array(GX * GY);
      for (let y = 0; y < GY; y++)
        for (let x = 0; x < GX; x++) {
          let sum = 0, n = 0;
          for (let j = -1; j <= 1; j++)
            for (let i = -1; i <= 1; i++) {
              const xx = x + i, yy = y + j;
              if (xx < 0 || yy < 0 || xx >= GX || yy >= GY) continue;
              sum += fld[yy * GX + xx];
              n++;
            }
          nx[y * GX + x] = sum / n;
        }
      fld = nx;
    }
    const px = (x: number) => X(Math.floor(x)) + (x - Math.floor(x)) * cs + cs / 2, py = (y: number) => Yc(Math.floor(y)) + (y - Math.floor(y)) * cs + cs / 2;
    for (const [lev, a] of [[0.02, 0.35], [0.04, 0.6], [0.07, 0.9]] as const) {
      g.strokeStyle = alpha(th.text, a);
      g.lineWidth = 1;
      g.beginPath();
      for (let y = 0; y < GY - 1; y++)
        for (let x = 0; x < GX - 1; x++) {
          const v0 = fld[y * GX + x], v1 = fld[y * GX + x + 1], v2 = fld[(y + 1) * GX + x + 1], v3 = fld[(y + 1) * GX + x];
          const k = (v0 > lev ? 1 : 0) | (v1 > lev ? 2 : 0) | (v2 > lev ? 4 : 0) | (v3 > lev ? 8 : 0);
          if (k === 0 || k === 15) continue;
          const t = (a: number, b: number) => (lev - a) / (b - a || 1e-9);
          const e = [
            [x + t(v0, v1), y],
            [x + 1, y + t(v1, v2)],
            [x + t(v3, v2), y + 1],
            [x, y + t(v0, v3)],
          ];
          const segs: [number, number][] = ({ 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] } as Record<number, [number, number][]>)[k];
          for (const [a0, b0] of segs) {
            g.moveTo(px(e[a0][0]), py(e[a0][1]));
            g.lineTo(px(e[b0][0]), py(e[b0][1]));
          }
        }
      g.stroke();
    }
    this.corner(th, this.h - 4);
    const h = this.hover;
    if (!h) return this.card(null);
    let x = -1, y = -1;
    for (let k = 0; k < GX; k++) if (h.x >= X(k) && h.x < X(k) + cs) x = k;
    for (let k = 0; k < GY; k++) if (h.y >= Yc(k) && h.y < Yc(k) + cs) y = k;
    this.card(x >= 0 && y >= 0 && y < GY ? this.grid[y * GX + x] : null);
  }
}

/* scatter ----------------------------------------------------------------------------------------------------- */

/**
 * Each GPU placed by how much slower than the median it is in compute (across) and in data loading or on the network
 * (up), on symmetric-log axes, with GPUs slow on the network ringed in their ink. Healthy GPUs form one dense cloud at the origin, and each fault forms its
 * own satellite. The last five samples trail behind each point, adding up, so a GPU that keeps returning to the same
 * place grows brighter than one that passes through once.
 */
export class FleetScatter extends FleetView {
  private pts: { x: number; y: number; g: number }[] = [];

  protected draw(th: Theme) {
    const f = getFleet(), c = cur(), g = this.g;
    const L = 34, R = this.w - 10, T = 14, B = this.h - 16;
    // both axes are symmetric-log around zero, so the healthy cloud spreads into a blob and the faults still fit
    const sl = (e: number) => Math.sign(e) * Math.log1p(Math.abs(e) / 0.004);
    const xr = [sl(-0.04), sl(0.2)], yr = [sl(-0.01), sl(0.4)];
    const X = (e: number) => L + ((Math.min(xr[1], sl(e)) - xr[0]) / (xr[1] - xr[0])) * (R - L);
    const Y = (e: number) => B - ((Math.min(yr[1], sl(e)) - yr[0]) / (yr[1] - yr[0])) * (B - T);
    this.hair(X(0), T, X(0), B, alpha(th.text, 0.3), 1);
    this.hair(L, Y(0), R, Y(0), alpha(th.text, 0.3), 1);
    for (const e of [-0.02, 0.01, 0.03, 0.1]) this.label(`${e > 0 ? "+" : ""}${Math.round(e * 100)}%`, X(e), this.h - 4, alpha(th.text, 0.45), 7, "center");
    for (const e of [0.01, 0.03, 0.1, 0.3]) this.label(`+${Math.round(e * 100)}%`, L - 4, Y(e), alpha(th.text, 0.45), 7, "right");
    this.label("COMPUTE", R, this.h - 4, alpha(th.text, 0.6), 7, "right");
    this.label("DATA · NETWORK", L - 4, T - 6, alpha(th.text, 0.6), 7, "left");
    this.pts = [];
    this.blend(() => {
      for (let s = Math.max(0, c - 4); s <= c; s++) {
        const age = c - s;
        for (let gg = 0; gg < N; gg++) {
          const i = (s * N + gg) * 3, x = X(f.exc[i + 1]), y = Y(Math.max(f.exc[i], f.exc[i + 2])), net = f.exc[i + 2];
          const hot = lvl(f.ex[s * N + gg]) > 0;
          const a = (hot ? 0.8 : 0.08) * Math.pow(0.5, age);
          g.fillStyle = alpha(hot ? (th[CAUSE_TONE[f.cause[s * N + gg]]] as string) : th.text, a);
          g.fillRect(x - 1, y - 1, 2, 2);
          if (net > 0.02) {
            g.strokeStyle = alpha(th[CAUSE_TONE[2]] as string, Math.pow(0.5, age));
            g.beginPath();
            g.arc(x, y, 3 + net * 40, 0, Math.PI * 2);
            g.stroke();
          }
          if (!age && hot) this.pts.push({ x, y, g: gg });
        }
      }
    });
    CAUSE.forEach((k, i) => {
      const y = 14 + i * 11;
      g.fillStyle = th[CAUSE_TONE[i]] as string;
      g.fillRect(this.w - 90, y - 3, 6, 6);
      this.label(k, this.w - 80, y, alpha(th.text, 0.6), 7);
    });
    const h = this.hover;
    if (!h) return this.card(null);
    let best: { x: number; y: number; g: number } | null = null, bd = 6;
    for (const p of this.pts) {
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (d < bd) (bd = d), (best = p);
    }
    this.card(best ? best.g : null);
  }
}
