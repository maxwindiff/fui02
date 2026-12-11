/*
 * A volcano observatory: twelve three-component seismometers around a stratovolcano, recording at 50 Hz. Earthquakes
 * come in at a rate that follows the volcano's unrest, which rises into a swarm and falls again over an eight-minute
 * cycle. Each quake sends a P wave at 5.5 km/s and an S wave at 3.2 km/s to every station, and each station runs an
 * STA/LTA trigger on its trace. When five or more stations trigger within four seconds, the network declares an event
 * and locates it. One station drops its telemetry now and then.
 */

export const HZ = 50;
export const KEEP = 30 * HZ;
export const VP = 5.5;
export const VS = 3.2;
export const CYCLE = 480;

export function height(x: number, z: number) {
  const r = Math.hypot(x, z);
  const cone = 2.6 * Math.exp(-((r / 7) ** 2)) - 0.9 * Math.exp(-((r / 0.9) ** 2));
  const ridge = 0.25 * Math.sin(x * 0.45 + 1.2) * Math.cos(z * 0.38) + 0.12 * Math.sin(x * 1.3 - z * 0.9);
  return Math.max(0, cone + ridge * Math.exp(-((r / 14) ** 2)) + 0.15);
}

export interface Sta {
  code: string;
  x: number;
  z: number;
  y: number;
  buf: Float32Array;
  /** Index of the next sample to write; the buffer is a ring. */
  head: number;
  sta: number;
  lta: number;
  ratio: number;
  trig: boolean;
  trigAt: number;
  offline: boolean;
  picks: { t: number; kind: "P" | "S" }[];
  gain: number;
}

export interface Quake {
  id: number;
  t0: number;
  x: number;
  z: number;
  depth: number;
  mag: number;
  /** When the network declared it, or null while undeclared. */
  declared: number | null;
  votes: number;
}

export interface Obs {
  t: number;
  stas: Sta[];
  quakes: Quake[];
  unrest: number;
  rsam: number;
  level: 0 | 1 | 2 | 3;
  seq: number;
  nextQuake: number;
  events: { t: number; text: string; state: string }[];
  hist: Map<string, Float32Array>;
  histN: number;
  rnd: () => number;
}

const CODES = ["HDR1", "HDR2", "HDR3", "HDR4", "KOL", "VIK", "SNB", "ASK", "GRF", "BRN", "TJN", "MYR"];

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

export function makeObs(): Obs {
  const r = rng(11);
  const stas: Sta[] = CODES.map((code, i) => {
    const ring = i < 4 ? 2.2 : i < 8 ? 6.5 : 11.5;
    const a = (i % 4) * (Math.PI / 2) + (i < 4 ? 0.4 : i < 8 ? 1.1 : 0.2) + r() * 0.4;
    const x = Math.cos(a) * ring, z = Math.sin(a) * ring;
    return { code, x, z, y: height(x, z), buf: new Float32Array(KEEP), head: 0, sta: 0, lta: 1, ratio: 0, trig: false, trigAt: -99, offline: false, picks: [], gain: 0.8 + r() * 0.4 };
  });
  return { t: 0, stas, quakes: [], unrest: 0.2, rsam: 0, level: 1, seq: 4800, nextQuake: 3, events: [], hist: new Map(), histN: 0, rnd: r };
}

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

export function log(o: Obs, text: string, state = "OK") {
  o.events.push({ t: o.t, text, state });
}

/** Distance in km from a quake to a station, through the ground. */
export const dist = (q: Quake, s: Sta) => {
  const dx = s.x - q.x, dz = s.z - q.z, dy = q.depth + s.y;
  return Math.sqrt(dx * dx + dz * dz + dy * dy);
};

/** Advances the observatory by `dt` seconds, writing every station's samples for the interval. */
export function step(o: Obs, dt: number) {
  const r = o.rnd;
  const n = Math.max(1, Math.round(dt * HZ));
  const ph = (o.t % CYCLE) / CYCLE;
  o.unrest = 0.15 + 0.85 * Math.max(0, Math.sin(ph * Math.PI)) ** 3;
  if (o.t >= o.nextQuake) {
    const big = ph > 0.45 && ph < 0.55 && r() < 0.25;
    const mag = big ? 3.4 + r() * 0.6 : Math.min(3.2, 0.9 - Math.log10(1 - r() * 0.999) * 0.9);
    const q: Quake = { id: ++o.seq, t0: o.t, x: gauss(r) * 1.6, z: gauss(r) * 1.6, depth: 1 + r() * 6 + (big ? 2 : 0), mag, declared: null, votes: 0 };
    o.quakes.push(q);
    if (o.quakes.length > 120) o.quakes.shift();
    o.nextQuake = o.t + (2 + r() * 10) / (0.3 + o.unrest * 1.8);
  }
  // station MYR loses telemetry for 40 s in the quiet part of each cycle
  const myr = o.stas[11];
  const off = ph > 0.8 && ph < 0.8 + 40 / CYCLE;
  if (off !== myr.offline) {
    myr.offline = off;
    log(o, off ? `TELEM   ${myr.code} DROPOUT` : `TELEM   ${myr.code} RESTORED`, off ? "DRFT" : "OK");
  }
  const tremor = 0.04 + o.unrest * 0.12;
  let rs = 0;
  const near: { t0: number; tp: number; ts: number; amp: number; decay: number }[] = [];
  for (const s of o.stas) {
    // the arrivals that reach this station during the step, newest quake first, worked out once per step
    near.length = 0;
    for (let k = o.quakes.length - 1; k >= 0; k--) {
      const q = o.quakes[k];
      const d = dist(q, s);
      const tp = o.t - q.t0 - d / VP;
      if (tp + n / HZ < 0) continue;
      if (tp > 25) break;
      near.push({ t0: q.t0, tp: d / VP, ts: d / VS, amp: (s.gain * 10 ** (q.mag * 0.9)) / d, decay: 1.6 - Math.min(1, q.mag / 4) });
    }
    const site = Math.exp(-Math.sqrt(s.x * s.x + s.z * s.z) / 8);
    for (let i = 0; i < n; i++) {
      const t = o.t + i / HZ;
      let v = 0;
      if (!s.offline) {
        v = gauss(r) * 0.03 + Math.sin(t * 1.3 + s.x) * 0.04 + gauss(r) * tremor * site + Math.sin(t * 2 * Math.PI * 1.8 + s.z) * tremor * 0.6;
        for (const a of near) {
          const tp = t - a.t0 - a.tp, ts = t - a.t0 - a.ts;
          if (tp < 0) continue;
          if (tp > 25) break;
          v += a.amp * 0.35 * Math.exp(-tp * 3) * Math.sin(tp * 2 * Math.PI * 9) * Math.min(1, tp * 40);
          if (ts > 0) v += a.amp * Math.exp(-ts * a.decay) * Math.sin(ts * 2 * Math.PI * 4.5 + gauss(r) * 0.4) * Math.min(1, ts * 20);
        }
      }
      s.buf[s.head] = v;
      s.head = (s.head + 1) % KEEP;
      const a = Math.abs(v);
      s.sta += (a - s.sta) / (0.5 * HZ);
      s.lta += (a - s.lta) / (10 * HZ);
    }
    s.ratio = s.offline ? 0 : s.sta / Math.max(1e-4, s.lta);
    const was = s.trig;
    s.trig = s.trig ? s.ratio > 1.5 : s.ratio > 2.6;
    if (s.trig && !was) {
      s.trigAt = o.t;
      s.picks.push({ t: o.t - 0.15, kind: "P" });
    }
    s.picks = s.picks.filter((p) => o.t - p.t < 30);
    rs += s.sta;
  }
  o.rsam = rs / o.stas.length;
  // the network declares the latest quake once five stations have triggered on it
  for (const q of o.quakes) {
    if (q.declared != null || o.t - q.t0 > 12) continue;
    q.votes = o.stas.filter((s) => !s.offline && s.trigAt >= q.t0 && s.trigAt - q.t0 < 4.5).length;
    if (q.votes >= 5) {
      q.declared = o.t;
      for (const s of o.stas) if (!s.offline && o.t - q.t0 > dist(q, s) / VS) s.picks.push({ t: q.t0 + dist(q, s) / VS, kind: "S" });
      log(o, `EVENT   ${q.id} ML ${q.mag.toFixed(1)} Z ${q.depth.toFixed(1)}KM`, q.mag >= 3 ? "HOLD" : "NOM");
    }
  }
  const level = (o.unrest > 0.75 ? 3 : o.unrest > 0.45 ? 2 : 1) as 1 | 2 | 3;
  const lv = Math.min(level, 2 + (o.quakes.some((q) => q.declared != null && q.mag >= 3.4 && o.t - q.t0 < 60) ? 1 : 0)) as 1 | 2 | 3;
  if (lv !== o.level) {
    log(o, `ALERT   LEVEL ${LEVELS[lv]}`, lv > o.level ? "HOLD" : "NOM");
    o.level = lv;
  }
  o.t += n / HZ;
}

export const LEVELS = ["GREEN", "YELLOW", "ORANGE", "RED"];

export function sample(o: Obs) {
  for (const [k, v] of [["rsam", o.rsam * 100], ["unrest", o.unrest * 100]] as [string, number][]) {
    let h = o.hist.get(k);
    if (!h) o.hist.set(k, (h = new Float32Array(600)));
    if (o.histN >= 600) h.copyWithin(0, 1);
    h[Math.min(o.histN, 599)] = v;
  }
  o.histN = Math.min(600, o.histN + 1);
}

export function series(o: Obs, k: string) {
  return (o.hist.get(k) ?? new Float32Array(0)).subarray(0, o.histN);
}
