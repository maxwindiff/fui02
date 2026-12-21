import type { Card, Theme } from "../ax";
import { run } from "./train";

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
