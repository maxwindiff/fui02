/*
 * A ground station in northern Scandinavia with one 13 m S-band antenna, tracking six satellites on circular orbits.
 * Time runs 20 times faster than the clock on the wall, so an orbit takes under five minutes and a pass about half a
 * minute. Each step the model propagates the orbits, points the antenna at the satellite it is assigned to, and
 * works out the link: range, Doppler shift, signal to noise and the receiver's lock chain. A few faults recur:
 *   - near-overhead passes outrun the antenna's azimuth rate, and the pointing error grows
 *   - a radar near 2.21 GHz interferes for a few minutes every so often
 *   - low passes drop frame sync near the horizon
 */

export const SPEEDUP = 20;
export const R = 6371;
const MU = 398600;
const WE = (2 * Math.PI) / 86164;
export const D2R = Math.PI / 180;

export const STATION = { name: "KESTREL RIDGE", lat: 67.9 * D2R, lon: 21.1 * D2R };
export const MASK = 5 * D2R;

export interface Sat {
  id: string;
  inc: number;
  raan: number;
  alt: number;
  phase: number;
  period: number;
  tone: string;
  /** Downlink rate in Mbit/s. */
  rate: number;
}

const mk = (id: string, inc: number, raan: number, alt: number, phase: number, tone: string, rate: number): Sat => {
  const a = R + alt;
  return { id, inc: inc * D2R, raan: raan * D2R, alt, phase: phase * D2R, period: 2 * Math.PI * Math.sqrt(a ** 3 / MU), tone, rate };
};

export const SATS: Sat[] = [
  mk("KESTREL-1", 97.6, 10, 550, 0, "ink2", 150),
  mk("KESTREL-2", 97.6, 40, 550, 120, "ink2", 150),
  mk("KESTREL-3", 97.6, 70, 550, 240, "ink2", 150),
  mk("ARGUS-7", 53, 200, 610, 60, "ink3", 40),
  mk("TERN-2", 98.4, 320, 810, 300, "ink4", 85),
  mk("SKUA-B", 86.4, 150, 720, 200, "ink", 20),
];

export type V = [number, number, number];

/** Earth-fixed position in km of satellite `s` at time `t` in seconds. */
export function ecef(s: Sat, t: number): V {
  const a = R + s.alt;
  const u = s.phase + (2 * Math.PI * t) / s.period;
  const cO = Math.cos(s.raan), sO = Math.sin(s.raan), ci = Math.cos(s.inc), si = Math.sin(s.inc);
  const x = a * (cO * Math.cos(u) - sO * Math.sin(u) * ci);
  const y = a * (sO * Math.cos(u) + cO * Math.sin(u) * ci);
  const z = a * Math.sin(u) * si;
  const th = WE * t;
  return [x * Math.cos(th) + y * Math.sin(th), -x * Math.sin(th) + y * Math.cos(th), z];
}

export function geo(lat: number, lon: number, r = R): V {
  return [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
}

const ST = geo(STATION.lat, STATION.lon);
const UP: V = [Math.cos(STATION.lat) * Math.cos(STATION.lon), Math.cos(STATION.lat) * Math.sin(STATION.lon), Math.sin(STATION.lat)];
const EAST: V = [-Math.sin(STATION.lon), Math.cos(STATION.lon), 0];
const NORTH: V = [-Math.sin(STATION.lat) * Math.cos(STATION.lon), -Math.sin(STATION.lat) * Math.sin(STATION.lon), Math.cos(STATION.lat)];

/** Azimuth and elevation in radians and range in km of satellite `s` from the station at time `t`. */
export function look(s: Sat, t: number) {
  const p = ecef(s, t);
  const d: V = [p[0] - ST[0], p[1] - ST[1], p[2] - ST[2]];
  const rng = Math.hypot(d[0], d[1], d[2]);
  const up = (d[0] * UP[0] + d[1] * UP[1] + d[2] * UP[2]) / rng;
  const e = d[0] * EAST[0] + d[1] * EAST[1] + d[2] * EAST[2];
  const n = d[0] * NORTH[0] + d[1] * NORTH[1] + d[2] * NORTH[2];
  return { az: (Math.atan2(e, n) + 2 * Math.PI) % (2 * Math.PI), el: Math.asin(up), rng };
}

export interface Pass {
  sat: Sat;
  aos: number;
  los: number;
  tca: number;
  maxEl: number;
  /** Whether the antenna takes the pass, or it loses to an overlapping one with a higher elevation. */
  taken: boolean;
}

/** Passes above the mask from `t0` for `span` seconds, with the antenna given to the highest pass where two overlap. */
export function passes(t0: number, span: number): Pass[] {
  const out: Pass[] = [];
  for (const s of SATS) {
    let cur: Pass | null = null;
    for (let t = t0; t < t0 + span; t += 20) {
      const { el } = look(s, t);
      if (el > MASK) {
        if (!cur) cur = { sat: s, aos: t, los: t, tca: t, maxEl: el, taken: true };
        cur.los = t;
        if (el > cur.maxEl) (cur.maxEl = el), (cur.tca = t);
      } else if (cur) {
        out.push(cur);
        cur = null;
      }
    }
    if (cur) out.push(cur);
  }
  out.sort((a, b) => a.aos - b.aos);
  for (let i = 0; i < out.length; i++)
    for (let j = 0; j < i; j++) {
      const a = out[j], b = out[i];
      if (!a.taken || !b.taken || b.aos > a.los + 60) continue;
      if (a.maxEl >= b.maxEl) b.taken = false;
      else a.taken = false;
    }
  return out;
}

export interface Cmd {
  id: number;
  text: string;
  state: "QUEUED" | "SENT" | "ACK" | "NAK";
  at: number;
}

export interface Station {
  t: number;
  plan: Pass[];
  planAt: number;
  pass: Pass | null;
  /** Antenna pointing and its error from the target, in radians. */
  az: number;
  el: number;
  err: number;
  target: { az: number; el: number; rng: number } | null;
  snr: number;
  doppler: number;
  rangeRate: number;
  locks: { carrier: boolean; bit: boolean; frame: boolean };
  interference: number;
  volume: number;
  done: number;
  cmds: Cmd[];
  cmdSeq: number;
  events: { t: number; text: string; state: string }[];
  hist: Map<string, Float32Array>;
  histN: number;
}

export const HIST = 400;
const TRACKED = ["snr", "doppler", "el", "err"];

export function makeStation(t0: number): Station {
  return {
    t: t0, plan: [], planAt: -1e9, pass: null, az: 0, el: Math.PI / 2, err: 0, target: null, snr: 0, doppler: 0, rangeRate: 0,
    locks: { carrier: false, bit: false, frame: false }, interference: 0, volume: 41.2, done: 3, cmds: [], cmdSeq: 100,
    events: [], hist: new Map(), histN: 0,
  };
}

const CMDS = ["TIME SYNC", "UPLOAD EPHEM", "SET MODE SCIENCE", "PAYLOAD ON", "TLM DUMP 0x3F", "MEM CHECK", "WHEEL DESAT", "SET MODE IDLE"];

export function log(st: Station, text: string, state = "OK") {
  st.events.push({ t: st.t, text, state });
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Advances the station by `dt` seconds of wall time. */
export function step(st: Station, dt: number) {
  const ds = dt * SPEEDUP;
  st.t += ds;
  if (st.t - st.planAt > 1800) {
    st.plan = passes(st.t - 1800, 4 * 3600);
    st.planAt = st.t;
  }
  const now = st.plan.find((p) => p.taken && p.aos - 60 <= st.t && p.los >= st.t) ?? null;
  if (now !== st.pass) {
    if (st.pass) {
      log(st, `LOS     ${st.pass.sat.id}`, "NOM");
      st.done++;
    }
    st.pass = now;
    if (now) {
      log(st, `AOS     ${now.sat.id} MAX ${Math.round(now.maxEl / D2R)}°`, "NOM");
      st.cmds = CMDS.slice(0, 4 + (st.cmdSeq % 4)).map((text, i) => ({ id: st.cmdSeq + i, text, state: "QUEUED", at: 0 }));
      st.cmdSeq += 10;
    }
  }
  // the antenna slews at 3°/s in azimuth and 2°/s in elevation of station time, and parks at zenith between passes
  st.target = now ? look(now.sat, st.t) : null;
  const goal = st.target && st.target.el > -2 * D2R ? st.target : { az: st.az, el: Math.PI / 2 };
  const daz = wrap(goal.az - st.az), del = goal.el - st.el;
  st.az = (st.az + Math.sign(daz) * Math.min(Math.abs(daz), 3 * D2R * ds) + 2 * Math.PI) % (2 * Math.PI);
  st.el += Math.sign(del) * Math.min(Math.abs(del), 2 * D2R * ds);
  const left = wrap(goal.az - st.az);
  st.err = st.target ? Math.acos(Math.min(1, Math.sin(st.el) * Math.sin(goal.el) + Math.cos(st.el) * Math.cos(goal.el) * Math.cos(left))) : 0;
  // interference from a radar about 22 minutes in every two hours
  const ph = (st.t % 7200) / 60;
  st.interference = ph > 40 && ph < 62 ? Math.min(1, Math.min(ph - 40, 62 - ph) / 3) : 0;
  if (st.target && st.target.el > MASK) {
    const r0 = st.target.rng;
    const r1 = look(now!.sat, st.t + 1).rng;
    st.rangeRate = r1 - r0;
    st.doppler = (-st.rangeRate / 299792) * 2215e6;
    const pointing = Math.max(0, 1 - (st.err / D2R / 1.2) ** 2);
    st.snr = Math.max(-3, 14 - 20 * Math.log10(r0 / 600) * 0.9 - (1 - pointing) * 12 - st.interference * 7 + Math.sin(st.t * 0.7) * 0.4);
  } else {
    st.snr = -3;
    st.doppler = 0;
    st.rangeRate = 0;
  }
  const was = { ...st.locks };
  st.locks.carrier = st.snr > 2;
  st.locks.bit = st.snr > 4;
  st.locks.frame = st.snr > 5.5;
  if (now && was.frame && !st.locks.frame) log(st, `SYNC    ${now.sat.id} FRAME LOST`, "DRFT");
  if (now && !was.frame && st.locks.frame) log(st, `SYNC    ${now.sat.id} FRAME LOCK`);
  if (st.locks.frame && now) st.volume += (now.sat.rate * ds) / 8 / 1024;
  if (st.locks.frame) {
    const q = st.cmds.find((c) => c.state === "QUEUED" || c.state === "SENT" || c.state === "NAK");
    if (q) {
      q.at += ds;
      if (q.state === "QUEUED" && q.at > 8) (q.state = "SENT"), (q.at = 0), log(st, `TX      ${q.text}`);
      else if (q.state === "SENT" && q.at > 12) {
        q.state = (q.id * 7) % 11 === 3 ? "NAK" : "ACK";
        q.at = 0;
        log(st, `${q.state.padEnd(7)} ${q.text}`, q.state === "NAK" ? "RTRY" : "OK");
      } else if (q.state === "NAK" && q.at > 10) (q.state = "QUEUED"), (q.id += 1), (q.at = 0);
    }
  }
}

export function value(st: Station, k: string) {
  if (k === "el") return st.target ? Math.max(0, st.target.el / D2R) : 0;
  if (k === "err") return st.err / D2R;
  if (k === "doppler") return st.doppler / 1000;
  return (st as any)[k] as number;
}

export function sample(st: Station) {
  for (const k of TRACKED) {
    let h = st.hist.get(k);
    if (!h) st.hist.set(k, (h = new Float32Array(HIST)));
    if (st.histN >= HIST) h.copyWithin(0, 1);
    h[Math.min(st.histN, HIST - 1)] = value(st, k);
  }
  st.histN = Math.min(HIST, st.histN + 1);
}

export function series(st: Station, k: string) {
  return (st.hist.get(k) ?? new Float32Array(0)).subarray(0, st.histN);
}
