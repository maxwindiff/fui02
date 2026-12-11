/*
 * A small dynamic model of a 20 MW alkaline electrolysis plant, stepped at 10 Hz. Power comes in through the
 * transformer and rectifier to four stacks. Lye circulates from the gas separators through the cooler and back, the
 * cooler rejects heat to a cooling-water loop, and hydrogen goes through the dryers and the compressor into two
 * storage spheres. A scripted shift, six minutes long and repeating, plants faults for the operator to deal with:
 *   - 0:30  cooling-water pump P-301A trips, and P-301B starts on auto after a delay
 *   - 1:30  stack EL-203 starts to degrade, and its cell voltage spread grows
 *   - 2:30  hydrogen in EL-203's oxygen rises until the interlock trips the stack
 *   - 3:40  sphere TK-240A fills, and the compressor swings to TK-240B
 *   - 5:00  export demand surges
 * At the end of the shift the faults reset. A tripped stack stays down until the operator resets it.
 */

export const LOOP = 360;
export const HIST = 600;

export interface Stack {
  id: string;
  on: boolean;
  tripped: boolean;
  /** Power in MW, and its target. */
  P: number;
  sp: number;
  V: number;
  I: number;
  T: number;
  /** Hydrogen in oxygen, in percent. */
  hto: number;
  /** Cell voltage spread in mV. */
  dv: number;
  deg: number;
  h2: number;
}

export interface Pump {
  id: string;
  run: boolean;
  tripped: boolean;
  auto: boolean;
  /** Seconds since the pump was asked to start, while it spins up. */
  spin: number;
}

export interface Plant {
  t: number;
  shift: number;
  sp: number;
  stacks: Stack[];
  lyeA: Pump;
  lyeB: Pump;
  lyeFlow: number;
  lyeT: number;
  cwA: Pump;
  cwB: Pump;
  cwFlow: number;
  cwIn: number;
  cwOut: number;
  fan: number;
  sepLvl: number;
  sepP: number;
  dryDp: number;
  comp: { run: boolean; load: number; Pin: number; Pout: number; Tdis: number; target: 0 | 1; auto: boolean };
  tanks: { id: string; P: number }[];
  demand: number;
  export: number;
  h2: number;
  power: number;
  sec: number;
  grid: number;
  hist: Map<string, Float32Array>;
  histN: number;
  events: { t: number; text: string; state: string }[];
  /** While set, the shift script holds off, so a warm-up builds history without faults. */
  quiet: boolean;
}

const pump = (id: string, run: boolean): Pump => ({ id, run, tripped: false, auto: true, spin: run ? 99 : 0 });

export function makePlant(): Plant {
  const stacks: Stack[] = ["EL-201", "EL-202", "EL-203", "EL-204"].map((id) => ({
    id, on: true, tripped: false, P: 4.5, sp: 4.5, V: 430, I: 10.5, T: 72, hto: 0.35, dv: 6, deg: 0, h2: 85,
  }));
  return {
    t: 0,
    shift: 0,
    sp: 18,
    stacks,
    lyeA: pump("P-212A", true),
    lyeB: pump("P-212B", false),
    lyeFlow: 140,
    lyeT: 62,
    cwA: pump("P-301A", true),
    cwB: pump("P-301B", false),
    cwFlow: 900,
    cwIn: 24,
    cwOut: 31,
    fan: 0.7,
    sepLvl: 52,
    sepP: 30,
    dryDp: 0.32,
    comp: { run: true, load: 0.7, Pin: 29, Pout: 210, Tdis: 118, target: 0, auto: true },
    tanks: [{ id: "TK-240A", P: 175 }, { id: "TK-240B", P: 225 }],
    demand: 280,
    export: 280,
    h2: 345,
    power: 18,
    sec: 52,
    grid: 50,
    hist: new Map(),
    histN: 0,
    events: [],
    quiet: false,
  };
}

const TRACKED = ["power", "h2", "sec", "cwFlow", "cwOut", "lyeT", "sepLvl", "TK-240A", "TK-240B", "comp.Tdis", "comp.load", "demand",
  ...["EL-201", "EL-202", "EL-203", "EL-204"].flatMap((s) => [`${s}.P`, `${s}.T`, `${s}.hto`, `${s}.dv`, `${s}.V`])];

const approach = (v: number, target: number, tau: number, dt: number) => v + (target - v) * Math.min(1, dt / tau);
const noise = (t: number, f: number, seed: number) => Math.sin(t * f + seed) * 0.6 + Math.sin(t * f * 2.7 + seed * 3.1) * 0.4;

export function log(p: Plant, text: string, state = "OK") {
  p.events.push({ t: p.t, text, state });
}

function start(p: Plant, m: Pump) {
  if (m.run || m.tripped) return;
  m.run = true;
  m.spin = 0;
  log(p, `START   ${m.id}`);
}

export function stopPump(p: Plant, m: Pump) {
  if (!m.run) return;
  m.run = false;
  m.spin = 0;
  log(p, `STOP    ${m.id}`, "HOLD");
}

export function startPump(p: Plant, m: Pump) {
  start(p, m);
}

export function resetStack(p: Plant, s: Stack) {
  if (!s.tripped || s.hto > 1.0) return false;
  s.tripped = false;
  s.on = true;
  s.P = 0;
  log(p, `RESET   ${s.id}`);
  return true;
}

export function step(p: Plant, dt: number) {
  const t0 = p.shift;
  p.t += dt;
  p.shift = (p.shift + dt) % LOOP;
  const at = (s: number) => !p.quiet && t0 < s && p.shift >= s;
  const sh = p.quiet ? 0 : p.shift;

  if (p.shift < t0 && !p.quiet) {
    p.cwA.tripped = false;
    p.stacks[2].deg = 0;
    p.comp.target = p.tanks[0].P < p.tanks[1].P ? 0 : 1;
    log(p, "SHIFT   HANDOVER", "NOM");
  }
  if (at(30)) {
    p.cwA.tripped = true;
    p.cwA.run = false;
    p.cwA.spin = 0;
    log(p, "TRIP    P-301A OVERLOAD", "TRIP");
  }
  if (sh > 90 && sh < 330) p.stacks[2].deg = Math.min(1, p.stacks[2].deg + dt / 90);

  // the standby pump takes over 5 s after the duty pump stops
  for (const [duty, standby] of [[p.cwA, p.cwB], [p.cwB, p.cwA], [p.lyeA, p.lyeB], [p.lyeB, p.lyeA]] as [Pump, Pump][]) {
    if (!duty.run && !standby.run && standby.auto && !standby.tripped) {
      duty.spin -= dt;
      if (duty.spin < -5) start(p, standby);
    } else if (!duty.run) duty.spin = Math.min(0, duty.spin);
  }
  for (const m of [p.cwA, p.cwB, p.lyeA, p.lyeB]) if (m.run) m.spin += dt;
  const flow = (a: Pump, b: Pump) => Math.min(1, (a.run ? Math.min(1, a.spin / 3) : 0) + (b.run ? Math.min(1, b.spin / 3) : 0));
  p.cwFlow = approach(p.cwFlow, 900 * flow(p.cwA, p.cwB) + noise(p.t, 0.7, 1) * 8, 2.5, dt);
  p.lyeFlow = approach(p.lyeFlow, 140 * flow(p.lyeA, p.lyeB) + noise(p.t, 0.9, 2) * 2, 2, dt);

  const live = p.stacks.filter((s) => s.on && !s.tripped);
  for (const s of p.stacks) {
    s.sp = s.on && !s.tripped ? p.sp / Math.max(1, live.length) : 0;
    s.P = s.tripped ? approach(s.P, 0, 0.6, dt) : approach(s.P, s.sp, 6, dt);
    const load = s.P / 5;
    s.V = s.P > 0.05 ? 395 + 40 * load + s.deg * 26 + noise(p.t, 1.3, s.T) * 0.8 : approach(s.V, 0, 1, dt);
    s.I = s.P > 0.05 ? (s.P * 1000) / s.V : 0;
    s.dv = 5 + s.deg * 38 + Math.abs(noise(p.t, 0.4, s.id.length + s.P)) * 2;
    s.h2 = (s.P * 1000) / (51 + s.deg * 7);
    const cool = p.lyeFlow / 140;
    const lyeIn = p.lyeT;
    s.T = approach(s.T, lyeIn + (s.P > 0.05 ? (14 * load) / Math.max(0.3, cool) : 0) + s.deg * 4, 18, dt);
    const base = 0.3 + 0.25 * Math.max(0, 0.4 - load) + s.deg * 0.2;
    const spike = s.id === "EL-203" && sh > 150 && sh < 330 ? Math.min(2.1, (sh - 150) / 38) : 0;
    s.hto = s.tripped ? approach(s.hto, 0.3, 30, dt) : approach(s.hto, base + spike + noise(p.t, 0.5, 4) * 0.02, 3, dt);
    if (!s.tripped && s.hto >= 2.2) {
      s.tripped = true;
      log(p, `ILK     ${s.id} H2/O2 HH`, "TRIP");
    }
  }
  p.power = p.stacks.reduce((a, s) => a + s.P, 0) / 0.96;
  p.h2 = p.stacks.reduce((a, s) => a + s.h2, 0);
  p.sec = p.h2 > 1 ? (p.power * 1000) / p.h2 : 0;
  const heat = p.stacks.reduce((a, s) => a + s.P * (0.28 + s.deg * 0.08), 0);
  const cwk = p.cwFlow / 900;
  p.fan = approach(p.fan, Math.min(1, 0.35 + heat / 8), 4, dt);
  p.cwIn = approach(p.cwIn, 22 + 4 * (1 - p.fan) + noise(p.t, 0.05, 5) * 0.4, 20, dt);
  p.cwOut = approach(p.cwOut, p.cwIn + Math.min(30, (heat * 1.6) / Math.max(0.05, cwk)), 6, dt);
  p.lyeT = approach(p.lyeT, p.cwIn + 38 + (1 - cwk) * 30, 14, dt);
  p.sepLvl = 52 + noise(p.t, 0.21, 7) * 3 + (1 - p.lyeFlow / 140) * 10;
  p.sepP = 30 + noise(p.t, 0.33, 8) * 0.4;
  p.dryDp = 0.28 + (p.h2 / 400) * 0.08 + Math.max(0, (sh - 240) / 120) * 0.05;

  // the compressor fills the target sphere and swings to the other at 330 bar
  const c = p.comp;
  if (c.auto && p.tanks[c.target].P > 330) {
    c.target = c.target === 0 ? 1 : 0;
    log(p, `SWING   K-230 -> ${p.tanks[c.target].id}`, "NOM");
  }
  c.load = approach(c.load, Math.min(1, p.h2 / 440), 3, dt);
  c.Pin = p.sepP - 1 - p.dryDp;
  c.Pout = p.tanks[c.target].P + 6;
  c.Tdis = approach(c.Tdis, 95 + 40 * c.load + (c.Pout / 350) * 12, 8, dt);
  p.demand = 250 + 50 * Math.sin((p.t / LOOP) * Math.PI * 2) + (sh > 300 && sh < 345 ? 220 : 0);
  let src = c.target === 0 ? 1 : 0;
  if (p.tanks[src].P < 40) src = c.target;
  p.export = p.tanks[src].P > 40 ? p.demand : 0;
  // the spheres are small for their duty, so the swing comes round within a shift: 1 kg raises one by 0.0009 bar
  const k = 3.2 / 3600;
  p.tanks[c.target].P += p.h2 * dt * k;
  p.tanks[src].P = Math.max(0, p.tanks[src].P - p.export * dt * k);
  for (const tk of p.tanks) tk.P = Math.min(352, tk.P);
  p.grid = 50 + noise(p.t, 0.8, 9) * 0.02;
}

export function value(p: Plant, key: string): number {
  if (key === "TK-240A") return p.tanks[0].P;
  if (key === "TK-240B") return p.tanks[1].P;
  const [a, b] = key.split(".");
  if (b) {
    const s = p.stacks.find((x) => x.id === a);
    if (s) return s[b as keyof Stack] as number;
    return (p as any)[a][b];
  }
  return (p as any)[a];
}

/** Appends a sample of every tracked value once a second of plant time. */
export function sample(p: Plant) {
  for (const k of TRACKED) {
    let h = p.hist.get(k);
    if (!h) p.hist.set(k, (h = new Float32Array(HIST)));
    if (p.histN >= HIST) h.copyWithin(0, 1);
    h[Math.min(p.histN, HIST - 1)] = value(p, k);
  }
  p.histN = Math.min(HIST, p.histN + 1);
}

export function series(p: Plant, key: string) {
  return (p.hist.get(key) ?? new Float32Array(0)).subarray(0, p.histN);
}

/** Runs the plant for `secs` seconds before the screen shows it, so the trends start full. */
export function warm(p: Plant, secs: number) {
  let acc = 0;
  p.quiet = true;
  for (let i = 0; i < secs * 10; i++) {
    step(p, 0.1);
    acc += 0.1;
    if (acc >= 1) {
      acc -= 1;
      sample(p);
    }
  }
  p.events = [];
  p.quiet = false;
  p.shift = 0;
  log(p, "SHIFT   HANDOVER", "NOM");
}
