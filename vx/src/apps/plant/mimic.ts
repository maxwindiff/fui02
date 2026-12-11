import { VxCanvas, hub, alarms, pad, rgba, type Theme } from "../../vx";
import { Iso, box, cyl, sphere, poly, ring, type Solid, type V3 } from "../iso";
import type { Plant } from "./model";

type Medium = "power" | "h2" | "o2" | "lye" | "cw";

interface Eq {
  id: string;
  name: string;
  /** Builds the solids for the current camera. */
  build: (c: Iso) => Solid[];
  /** The point the flag pole rises from. */
  top: V3;
  /** How far above `top` the nameplate sits, in px. */
  lift: number;
  value: (p: Plant) => string;
  /** Whether the equipment is running, for the dim stopped look. */
  running: (p: Plant) => boolean;
}

interface Pipe {
  m: Medium;
  pts: V3[];
  flow: (p: Plant) => number;
}

const STACK_Z = [3.5, 7.5, 11.5, 15.5];
const IDS = ["EL-201", "EL-202", "EL-203", "EL-204"];

export const EQUIPMENT: Eq[] = [
  {
    id: "TR-200", name: "Transformer", top: [4.5, 4.2, 5], lift: 44,
    build: (c) => [box(c, 2, 0, 3, 5, 4, 4, 5), box(c, 2.6, 4, 3.6, 1, 1.4, 1), box(c, 4, 4, 3.6, 1, 1.4, 1), box(c, 5.4, 4, 3.6, 1, 1.4, 1)],
    value: (p) => `${pad(p.power, 2, 1)} MW`, running: () => true,
  },
  {
    id: "RC-200", name: "Rectifier", top: [11, 3, 4.5], lift: 26,
    build: (c) => [box(c, 9, 0, 3, 4, 3, 3, 3)],
    value: (p) => `${pad(p.stacks.reduce((a, s) => a + s.I, 0), 2, 1)} KA`, running: () => true,
  },
  ...IDS.map((id, i): Eq => ({
    id, name: "Electrolyser stack", top: [20, 2.8, STACK_Z[i]], lift: 18 + (3 - i) * 10,
    build: (c) => [box(c, 16.6, 0, STACK_Z[i] - 1.4, 6.8, 0.5, 2.8), cyl(c, [17, 1.7, STACK_Z[i]], [6, 0, 0], 1.15, 6, 14), box(c, 16.6, 0.5, STACK_Z[i] - 1.3, 0.5, 2.5, 2.6), box(c, 22.9, 0.5, STACK_Z[i] - 1.3, 0.5, 2.5, 2.6)],
    value: (p) => {
      const s = p.stacks[i];
      return s.tripped ? "TRIPPED" : `${pad(s.P, 1, 2)} MW ${pad(s.T, 2, 0)}°`;
    },
    running: (p) => !p.stacks[i].tripped && p.stacks[i].P > 0.1,
  })),
  {
    id: "V-210", name: "H2 separator", top: [28, 6.4, 6], lift: 30,
    build: (c) => [cyl(c, [28, 0, 6], [0, 6.2, 0], 1.3, 8, 3), cyl(c, [28, 6.2, 6], [0, 0.6, 0], 0.4, 4)],
    value: (p) => `LVL ${pad(p.sepLvl, 2, 0)}%`, running: () => true,
  },
  {
    id: "V-211", name: "O2 separator", top: [28, 6.4, 13], lift: 20,
    build: (c) => [cyl(c, [28, 0, 13], [0, 6.2, 0], 1.3, 8, 3), cyl(c, [28, 6.2, 13], [0, 0.6, 0], 0.4, 4)],
    value: (p) => `${pad(p.sepP, 2, 1)} BAR`, running: () => true,
  },
  {
    id: "VENT", name: "O2 vent stack", top: [23.5, 13, 20], lift: 10,
    build: (c) => [cyl(c, [23.5, 0, 20], [0, 13, 0], 0.45, 4, 4), box(c, 22.6, 0, 19.1, 1.8, 0.3, 1.8)],
    value: () => "ATM", running: () => true,
  },
  ...(["P-212A", "P-212B"] as const).map((id, i): Eq => ({
    id, name: "Lye pump", top: [31.6, 1.4, 17.2 + i * 2.6], lift: 14 + i * 22,
    build: (c) => [box(c, 30.6, 0, 16.5 + i * 2.6, 2.4, 0.3, 1.4), cyl(c, [30.8, 0.85, 17.2 + i * 2.6], [1.1, 0, 0], 0.5, 6), cyl(c, [31.9, 0.85, 17.2 + i * 2.6], [0.7, 0, 0], 0.32, 4)],
    value: (p) => ((i ? p.lyeB : p.lyeA).run ? `${pad(p.lyeFlow, 3, 0)} M3/H` : (i ? p.lyeB : p.lyeA).tripped ? "TRIP" : "STBY"),
    running: (p) => (i ? p.lyeB : p.lyeA).run,
  })),
  {
    id: "E-213", name: "Lye cooler", top: [34.5, 2.2, 18.5], lift: 40,
    build: (c) => [cyl(c, [34.5, 1.2, 16], [0, 0, 5.2], 0.85, 8, 3), box(c, 33.8, 0, 16.4, 1.4, 0.4, 0.6), box(c, 33.8, 0, 20.2, 1.4, 0.4, 0.6)],
    value: (p) => `${pad(p.lyeT, 2, 1)}° LYE`, running: () => true,
  },
  ...(["P-301A", "P-301B"] as const).map((id, i): Eq => ({
    id, name: "Cooling water pump", top: [40.4, 1.4, 18.8 + i * 2.8], lift: 14 + i * 22,
    build: (c) => [box(c, 39.4, 0, 18.1 + i * 2.8, 2.4, 0.3, 1.4), cyl(c, [39.6, 0.85, 18.8 + i * 2.8], [1.1, 0, 0], 0.5, 6), cyl(c, [40.7, 0.85, 18.8 + i * 2.8], [0.7, 0, 0], 0.32, 4)],
    value: (p) => {
      const m = i ? p.cwB : p.cwA;
      return m.tripped ? "TRIP" : m.run ? `${pad(p.cwFlow, 3, 0)} M3/H` : "STBY";
    },
    running: (p) => (i ? p.cwB : p.cwA).run,
  })),
  {
    id: "CT-301", name: "Cooling tower", top: [48, 8.6, 18], lift: 22,
    build: (c) => [box(c, 44, 0, 14, 8, 7, 8, 7), cyl(c, [48, 7, 18], [0, 1.6, 0], 2.9, 12, 1), box(c, 43.4, 0, 13.4, 9.2, 0.6, 9.2)],
    value: (p) => `${pad(p.cwIn, 2, 1)}° / ${pad(p.cwOut, 2, 1)}°`, running: () => true,
  },
  {
    id: "D-220", name: "Dryers", top: [34.2, 4.8, 5], lift: 30,
    build: (c) => [cyl(c, [33, 0, 5], [0, 4.6, 0], 0.8, 6, 2), cyl(c, [35.4, 0, 5], [0, 4.6, 0], 0.8, 6, 2), box(c, 32, 0, 4, 4.4, 0.3, 2)],
    value: (p) => `ΔP ${pad(p.dryDp, 1, 2)}`, running: () => true,
  },
  {
    id: "K-230", name: "H2 compressor", top: [41.5, 2.6, 4.75], lift: 34,
    build: (c) => [box(c, 39, 0, 3, 5, 0.4, 3.5), box(c, 39.4, 0.4, 3.3, 3.2, 2, 2.9, 4), cyl(c, [43, 1.7, 3.6], [0.5, 0, 0], 1.05, 8), box(c, 43.6, 0.4, 3.9, 1, 1.2, 1.7)],
    value: (p) => `${pad(p.comp.load * 100, 2, 0)}% ${pad(p.comp.Tdis, 3, 0)}°`, running: (p) => p.comp.run,
  },
  ...(["TK-240A", "TK-240B"] as const).map((id, i): Eq => ({
    id, name: "H2 storage sphere", top: [48 + i * 8.6, 8.6, 5], lift: 16,
    build: (c) => {
      const x = 48 + i * 8.6;
      const legs = [0, 1, 2, 3].map((k) => {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        return cyl(c, [x + Math.cos(a) * 2.8, 0, 5 + Math.sin(a) * 2.8], [0, 3.6, 0], 0.16, 0);
      });
      return [...legs, sphere(c, [x, 4.8, 5], 3.8, 5, 8)];
    },
    value: (p) => `${pad(p.tanks[i].P, 3, 0)} BAR`, running: () => true,
  })),
];

const stackOut = (i: number, dy: number): V3[] => [[23, 1.7 + dy, STACK_Z[i]], [24.4, 1.7 + dy, STACK_Z[i]], [24.4 + dy * 0.6, 3 + dy, STACK_Z[i]]];

export const PIPES: Pipe[] = [
  { m: "power", pts: [[7, 2.2, 5], [9, 2.2, 5]], flow: (p) => p.power / 20 },
  { m: "power", pts: [[13, 1.6, 4.5], [14.8, 1.6, 4.5], [14.8, 1.6, 15.5]], flow: (p) => p.power / 20 },
  ...STACK_Z.map((z, i): Pipe => ({ m: "power", pts: [[14.8, 1.6, z], [17, 1.7, z]], flow: (p) => p.stacks[i].P / 5 })),
  ...STACK_Z.map((_, i): Pipe => ({ m: "h2", pts: stackOut(i, 0.6), flow: (p) => p.stacks[i].h2 / 90 })),
  ...STACK_Z.map((_, i): Pipe => ({ m: "o2", pts: stackOut(i, -0.2), flow: (p) => p.stacks[i].h2 / 180 })),
  { m: "h2", pts: [[24.76, 3.6, 3.5], [24.76, 3.6, 6], [26.7, 3.6, 6]], flow: (p) => p.h2 / 350 },
  { m: "h2", pts: [[24.76, 3.6, 15.5], [24.76, 3.6, 6]], flow: (p) => p.h2 / 350 },
  { m: "o2", pts: [[24.28, 2.8, 3.5], [24.28, 2.8, 13], [26.7, 2.8, 13]], flow: (p) => p.h2 / 700 },
  { m: "o2", pts: [[24.28, 2.8, 15.5], [24.28, 2.8, 13]], flow: (p) => p.h2 / 700 },
  { m: "o2", pts: [[28, 6.8, 13], [28, 8, 13], [23.5, 8, 17], [23.5, 8, 20]], flow: (p) => p.h2 / 700 },
  { m: "lye", pts: [[29.3, 0.4, 6], [29.6, 0.4, 6], [29.6, 0.4, 17.2], [30.8, 0.85, 17.2]], flow: (p) => (p.lyeA.run ? p.lyeFlow / 140 : 0) },
  { m: "lye", pts: [[29.3, 0.4, 13], [29.6, 0.4, 13]], flow: (p) => p.lyeFlow / 280 },
  { m: "lye", pts: [[29.6, 0.4, 17.2], [29.6, 0.4, 19.8], [30.8, 0.85, 19.8]], flow: (p) => (p.lyeB.run ? p.lyeFlow / 140 : 0) },
  { m: "lye", pts: [[32.6, 0.85, 17.2], [33.4, 0.85, 17.2], [33.4, 1.2, 16], [34.5, 1.2, 16]], flow: (p) => (p.lyeA.run ? p.lyeFlow / 140 : 0) },
  { m: "lye", pts: [[32.6, 0.85, 19.8], [33.4, 0.85, 19.8], [33.4, 0.85, 17.2]], flow: (p) => (p.lyeB.run ? p.lyeFlow / 140 : 0) },
  { m: "lye", pts: [[34.5, 1.2, 21.2], [34.5, 0.3, 23], [16, 0.3, 23], [16, 0.3, 3.5]], flow: (p) => p.lyeFlow / 140 },
  ...STACK_Z.map((z): Pipe => ({ m: "lye", pts: [[16, 0.3, z], [17, 1.2, z]], flow: (p) => p.lyeFlow / 560 })),
  { m: "cw", pts: [[44, 0.4, 19], [41.8, 0.85, 18.8]], flow: (p) => (p.cwA.run ? p.cwFlow / 900 : 0) },
  { m: "cw", pts: [[44, 0.4, 21.6], [41.8, 0.85, 21.6]], flow: (p) => (p.cwB.run ? p.cwFlow / 900 : 0) },
  { m: "cw", pts: [[39.6, 0.85, 18.8], [37, 0.85, 18.8], [37, 1.2, 17], [35.35, 1.2, 17]], flow: (p) => (p.cwA.run ? p.cwFlow / 900 : 0) },
  { m: "cw", pts: [[39.6, 0.85, 21.6], [37, 0.85, 21.6], [37, 0.85, 18.8]], flow: (p) => (p.cwB.run ? p.cwFlow / 900 : 0) },
  { m: "cw", pts: [[35.35, 1.2, 20.4], [36.2, 1.2, 20.4], [36.2, 7.6, 20.4], [44, 7.6, 18]], flow: (p) => p.cwFlow / 900 },
  { m: "h2", pts: [[28, 6.8, 6], [28, 7.4, 6], [33, 7.4, 6], [33, 4.6, 5]], flow: (p) => p.h2 / 350 },
  { m: "h2", pts: [[33.8, 0.8, 5], [35.4, 0.8, 5]], flow: (p) => p.h2 / 350 },
  { m: "h2", pts: [[35.4, 4.6, 5], [35.4, 5.4, 5], [38.2, 5.4, 5], [38.2, 1.4, 4.75], [39.4, 1.4, 4.75]], flow: (p) => p.h2 / 350 },
  { m: "h2", pts: [[44.6, 1.2, 4.75], [45.4, 1.2, 4.75], [45.4, 1.2, 10.4], [48, 1.2, 10.4]], flow: (p) => p.h2 / 350 },
  { m: "h2", pts: [[48, 1.2, 10.4], [48, 1.2, 8.4]], flow: (p) => (p.comp.target === 0 ? p.h2 / 350 : 0) },
  { m: "h2", pts: [[48, 1.2, 10.4], [56.6, 1.2, 10.4], [56.6, 1.2, 8.4]], flow: (p) => (p.comp.target === 1 ? p.h2 / 350 : 0) },
  { m: "h2", pts: [[52.3, 0.5, 5], [52.3, 0.5, 12.5], [62, 0.5, 12.5]], flow: (p) => p.export / 300 },
];

const TONE: Record<Medium, keyof Theme> = { power: "ink3", h2: "ink2", o2: "ink4", lye: "ink4", cw: "ink2" };
const DASH: Record<Medium, [number, number]> = { power: [1, 5], h2: [3, 7], o2: [2, 8], lye: [5, 6], cw: [7, 5] };

const AREAS: { x0: number; z0: number; x1: number; z1: number; label: string; hz?: boolean }[] = [
  { x0: 0.5, z0: 1.5, x1: 14, z1: 8.5, label: "POWER YARD" },
  { x0: 15, z0: 1, x1: 26.4, z1: 18, label: "STACK HALL  ZONE 2", hz: true },
  { x0: 26.9, z0: 1, x1: 37.6, z1: 24, label: "GAS / LYE" },
  { x0: 38.2, z0: 0.4, x1: 61.4, z1: 13.6, label: "COMPRESSION / STORAGE  ZONE 1", hz: true },
  { x0: 38.2, z0: 14.2, x1: 54.4, z1: 24, label: "UTILITIES" },
];

/** The isometric plant mimic: equipment wireframes, piping with live flow, and flag nameplates. */
export class PlantMimic extends VxCanvas {
  plant: Plant | null = null;
  private cam = Object.assign(new Iso(), { yaw: 0.36, pitch: 0.86 });
  private solids = new Map<string, Solid[]>();
  private camKey = "";
  private drag: { x: number; yaw: number; moved: boolean } | null = null;
  private hot: string | null = null;
  private flow = 0;
  private boxes = new Map<string, [number, number, number, number]>();

  protected setup() {
    const clamp = (y: number) => Math.min(1.1, Math.max(0.15, y));
    this.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, yaw: this.cam.yaw, moved: false };
      this.setPointerCapture(e.pointerId);
    });
    this.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        if (Math.abs(dx) > 3) this.drag.moved = true;
        if (this.drag.moved) {
          this.cam.yaw = clamp(this.drag.yaw - dx * 0.004);
          return;
        }
      }
      const id = this.pick();
      if (id !== this.hot) {
        this.hot = id;
        hub.setHover(id ? `eq:${id}` : null);
      }
    });
    this.addEventListener("pointerup", () => {
      const moved = this.drag?.moved;
      this.drag = null;
      if (!moved) hub.select(this.hot ? `eq:${this.hot}` : null);
    });
    this.addEventListener("pointerleave", () => {
      if (this.hot) hub.setHover(null);
      this.hot = null;
    });
    this.style.cursor = "crosshair";
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      if (!id.startsWith("eq:")) return null;
      const e = EQUIPMENT.find((q) => `eq:${q.id}` === id);
      if (!e || !this.w) return null;
      const r = this.getBoundingClientRect();
      const [x, y] = this.cam.v(e.top);
      return { x: r.left + x, y: r.top + y - e.lift, r: 6 };
    }));
  }

  private pick(): string | null {
    const h = this.hover;
    if (!h) return null;
    let best: string | null = null, area = Infinity;
    for (const [id, [x0, y0, x1, y1]] of this.boxes) {
      if (h.x < x0 - 3 || h.x > x1 + 3 || h.y < y0 - 3 || h.y > y1 + 3) continue;
      const a = (x1 - x0) * (y1 - y0);
      if (a < area) (area = a), (best = id);
    }
    return best;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const p = this.plant;
    const { g, b, w, h } = this;
    if (!p) return;
    const c = this.cam;
    const key = `${w}:${h}:${c.yaw.toFixed(3)}`;
    if (key !== this.camKey) {
      this.camKey = key;
      c.fit([0, 0, 0], [62, 9, 24.5], w, h, 8);
      c.scale *= 1.04;
      c.oy += 10;
      this.solids.clear();
      this.boxes.clear();
      for (const e of EQUIPMENT) {
        const ss = e.build(c);
        this.solids.set(e.id, ss);
        this.boxes.set(e.id, ss.reduce((a, s) => [Math.min(a[0], s.box[0]), Math.min(a[1], s.box[1]), Math.max(a[2], s.box[2]), Math.max(a[3], s.box[3])], [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number]));
      }
    }
    const lit = hub.lit?.slice(3) ?? null;
    const sevs = EQUIPMENT.map((e) => alarms.worst(`eq:${e.id}`)).join("");
    const runs = EQUIPMENT.map((e) => (e.running(p) ? 1 : 0)).join("");
    const reveal = Math.min(1, k * 1.4);
    this.layer(g, "floor", key, (lg) => this.floor(lg, th));
    this.layer(g, "plant", `${key}:${lit}:${sevs}:${runs}:${reveal.toFixed(2)}`, (lg) => this.plantLayer(lg, th, p, lit, reveal));
    this.flow += dt;
    this.heat(g, th, p);
    this.flows(g, th, p, reveal);
    this.sweep(g, th);
    this.motion(b, th, p);
    if (reveal >= 1) this.labels(g, th, p, lit);
  }

  private floor(g: CanvasRenderingContext2D, th: Theme) {
    const c = this.cam;
    g.lineWidth = 1;
    for (let x = 0; x <= 62; x += 2) {
      const major = x % 10 === 0;
      g.strokeStyle = rgba(th.ink, major ? 0.26 : 0.1);
      g.stroke(poly(c, [[x, 0, 0], [x, 0, 24.5]]));
    }
    for (let z = 0; z <= 24; z += 2) {
      const major = z % 10 === 0;
      g.strokeStyle = rgba(th.ink, major ? 0.26 : 0.1);
      g.stroke(poly(c, [[0, 0, z], [62, 0, z]]));
    }
    g.fillStyle = rgba(th.ink, 0.5);
    for (let x = 0; x <= 60; x += 10) for (let z = 0; z <= 20; z += 10) {
      const [px, py] = c.p(x, 0, z);
      g.fillRect(px - 3, py - 0.5, 6, 1);
      g.fillRect(px - 0.5, py - 3, 1, 6);
    }
    for (const a of AREAS) {
      const outline = poly(c, [[a.x0, 0, a.z0], [a.x1, 0, a.z0], [a.x1, 0, a.z1], [a.x0, 0, a.z1], [a.x0, 0, a.z0]]);
      g.setLineDash([6, 4]);
      g.strokeStyle = rgba(a.hz ? th.ink3 : th.ink, 0.45);
      g.stroke(outline);
      g.setLineDash([]);
      if (a.hz) {
        // hazard chevrons along the near edge of a classified zone
        g.fillStyle = rgba(th.ink3, 0.35);
        for (let x = a.x0; x < a.x1 - 0.6; x += 1.2) {
          const q = new Path2D();
          const pts = [[x, a.z1], [x + 0.6, a.z1], [x + 1.0, a.z1 - 0.5], [x + 0.4, a.z1 - 0.5]].map(([u, v]) => c.p(u, 0, v));
          pts.forEach(([px, py], i) => (i ? q.lineTo(px, py) : q.moveTo(px, py)));
          q.closePath();
          g.fill(q);
        }
      }
      this.floorText(g, a.label, a.x0 + 0.5, a.z1 - (a.hz ? 0.9 : 0.5), 0.75, rgba(a.hz ? th.ink3 : th.ink, 0.55));
    }
    for (let x = 0; x <= 60; x += 10) this.floorText(g, `${pad(x, 2)}`, x + 0.2, 25.6, 0.6, rgba(th.ink, 0.4));
    for (let z = 0; z <= 20; z += 10) this.floorText(g, `${String.fromCharCode(65 + z / 10)}`, -1.4, z + 0.2, 0.7, rgba(th.ink, 0.4));
  }

  /** Writes text lying flat on the floor, `size` metres tall, from (x, z). */
  private floorText(g: CanvasRenderingContext2D, s: string, x: number, z: number, size: number, color: string) {
    const c = this.cam;
    const o = c.p(x, 0, z), ex = c.p(x + 1, 0, z), ez = c.p(x, 0, z + 1);
    g.save();
    g.transform(ex[0] - o[0], ex[1] - o[1], ez[0] - o[0], ez[1] - o[1], o[0], o[1]);
    g.font = `600 ${size}px "Barlow Condensed", sans-serif`;
    g.fillStyle = color;
    g.textBaseline = "alphabetic";
    g.fillText(s, 0, 0);
    g.restore();
  }

  private plantLayer(g: CanvasRenderingContext2D, th: Theme, p: Plant, lit: string | null, reveal: number) {
    const c = this.cam;
    const order = EQUIPMENT.map((e) => ({ e, d: c.depth(e.top[0], 0, e.top[2]) })).sort((a, b) => a.d - b.d);
    const n = Math.ceil(order.length * reveal);
    for (const pipe of PIPES) {
      const path = poly(c, pipe.pts);
      g.lineCap = "round";
      g.lineJoin = "round";
      g.strokeStyle = rgba(th[TONE[pipe.m]] as string, 0.1);
      g.lineWidth = pipe.m === "power" ? 2 : 4;
      g.stroke(path);
      g.strokeStyle = rgba(th[TONE[pipe.m]] as string, 0.28);
      g.lineWidth = 1;
      g.stroke(path);
    }
    order.slice(0, n).forEach(({ e }) => {
      const sev = alarms.worst(`eq:${e.id}`);
      const on = e.running(p);
      const color = sev >= 2 ? th.alert : sev === 1 ? th.ink3 : th.ink;
      const hl = lit === e.id;
      // equipment in a normal state recedes, so the selection and anything abnormal read first
      const k = hl || sev ? 1 : lit ? 0.5 : 0.62;
      for (const s of this.solids.get(e.id)!) {
        g.fillStyle = rgba(th.void, 0.88);
        g.fill(s.fill);
        const sh = g.createLinearGradient(0, s.box[1], 0, s.box[3]);
        sh.addColorStop(0, rgba(color, 0.14 * k));
        sh.addColorStop(1, rgba(color, 0.01));
        g.fillStyle = sh;
        g.fill(s.fill);
        if (hl || sev) {
          g.fillStyle = this.hatch(color, "diag", 5);
          g.globalAlpha = hl ? 0.35 : 0.22;
          g.fill(s.fill);
          g.globalAlpha = 1;
        }
        g.strokeStyle = color;
        g.lineWidth = 1;
        g.globalAlpha = th.hidden ? 0.3 : 0.14;
        if (th.hidden) g.setLineDash([2, 3]);
        g.stroke(s.back);
        g.setLineDash([]);
        g.globalAlpha = 1;
        this.stroke(g, s.front, color, hl ? 1.3 : 1, (on ? 0.95 : 0.4) * k, "trace");
      }
    });
  }

  private flows(g: CanvasRenderingContext2D, th: Theme, p: Plant, reveal: number) {
    const c = this.cam;
    g.lineCap = "butt";
    for (const pipe of PIPES) {
      const f = pipe.flow(p) * reveal;
      if (f < 0.02) continue;
      const path = poly(c, pipe.pts);
      const [a, gap] = DASH[pipe.m];
      g.setLineDash([a, gap]);
      g.lineDashOffset = -this.flow * 24 * Math.min(1.6, f);
      const tone = th[TONE[pipe.m]] as string;
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = tone;
      g.globalAlpha = 0.25 * th.glow;
      g.lineWidth = 4;
      g.stroke(path);
      g.globalAlpha = Math.min(1, 0.45 + f * 0.5);
      g.lineWidth = pipe.m === "power" ? 1.6 : 1.4;
      g.stroke(path);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    }
    g.setLineDash([]);
    g.lineDashOffset = 0;
  }

  /** A glow on the floor under each stack that grows with its temperature and load. */
  private heat(g: CanvasRenderingContext2D, th: Theme, p: Plant) {
    const c = this.cam;
    g.save();
    g.globalCompositeOperation = "lighter";
    p.stacks.forEach((s, i) => {
      const k = Math.max(0, (s.T - 50) / 40) * Math.min(1, s.P / 4);
      if (k < 0.02) return;
      const [x, y] = c.p(20, 0, STACK_Z[i]);
      const r = 5 * c.scale;
      g.setTransform(this.dpr, 0, 0, this.dpr * Math.sin(c.pitch), x * this.dpr, y * this.dpr);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, rgba(s.tripped ? th.alert : th.ink, 0.22 * k * th.glow));
      gr.addColorStop(1, rgba(th.ink, 0));
      g.fillStyle = gr;
      g.fillRect(-r, -r, 2 * r, 2 * r);
    });
    g.restore();
  }

  /** A faint scan band that crosses the mimic every ten seconds. */
  private sweep(g: CanvasRenderingContext2D, th: Theme) {
    const ph = (this.flow / 10) % 1;
    const x = -120 + ph * (this.w + 240);
    const gr = g.createLinearGradient(x - 120, 0, x, 0);
    gr.addColorStop(0, rgba(th.ink2, 0));
    gr.addColorStop(1, rgba(th.ink2, 0.05 * th.glow));
    g.fillStyle = gr;
    g.fillRect(x - 120, 0, 120, this.h);
    g.fillStyle = rgba(th.ink2, 0.25);
    g.fillRect(Math.round(x), 0, 1, this.h);
  }

  /** Rotating machinery, liquid levels and alarm rings, drawn on the beam layer so they leave short trails. */
  private motion(b: CanvasRenderingContext2D, th: Theme, p: Plant) {
    const c = this.cam;
    const t = this.flow;
    const fan = new Path2D();
    const a0 = t * (2 + p.fan * 8);
    for (let i = 0; i < 6; i++) {
      const a = a0 + (i / 6) * Math.PI * 2;
      const [x0, y0] = c.p(48, 8.4, 18), [x1, y1] = c.p(48 + Math.cos(a) * 2.6, 8.4, 18 + Math.sin(a) * 2.6);
      fan.moveTo(x0, y0);
      fan.lineTo(x1, y1);
    }
    this.stroke(b, fan, th.ink2, 1, 0.8);
    if (p.comp.run) {
      const fly = new Path2D();
      const ac = t * 9 * p.comp.load;
      for (let i = 0; i < 4; i++) {
        const a = ac + (i / 4) * Math.PI * 2;
        const [x0, y0] = c.p(43.5, 1.7, 3.6), [x1, y1] = c.p(43.5, 1.7 + Math.cos(a) * 0.95, 3.6 + Math.sin(a) * 0.95);
        fly.moveTo(x0, y0);
        fly.lineTo(x1, y1);
      }
      this.stroke(b, fly, th.ink2, 1, 0.8);
    }
    for (const [x, z, lvl] of [[28, 6, p.sepLvl / 100], [28, 13, (p.sepLvl + 3) / 100]]) {
      this.stroke(b, ring(c, x, lvl * 6.2, z, 1.3), th.ink4, 1.2, 0.9);
    }
    p.tanks.forEach((tk, i) => {
      const f = tk.P / 350;
      const y = 4.8 - 3.8 + f * 7.6;
      const rr = Math.sqrt(Math.max(0, 3.8 ** 2 - (y - 4.8) ** 2));
      this.stroke(b, ring(c, 48 + i * 8.6, y, 5, rr), th.ink2, 1.2, 0.85);
    });
    for (const e of EQUIPMENT) {
      const sev = alarms.worst(`eq:${e.id}`);
      if (!sev) continue;
      const bb = this.boxes.get(e.id)!;
      const [cx, , cz] = e.top;
      const r0 = Math.max(1.5, ((bb[2] - bb[0]) / c.scale) * 0.55);
      const ph = (t * 0.7) % 1;
      const color = sev >= 2 ? th.alert : th.ink3;
      this.stroke(b, ring(c, cx, 0, cz, r0 + ph * 2.5), color, 1.2, (1 - ph) * 0.9);
      this.stroke(b, ring(c, cx, 0, cz, r0), color, 1, 0.6);
    }
  }

  private labels(g: CanvasRenderingContext2D, th: Theme, p: Plant, lit: string | null) {
    const c = this.cam;
    for (const e of EQUIPMENT) {
      const [x, y] = c.v(e.top);
      const sev = alarms.worst(`eq:${e.id}`);
      const hl = lit === e.id;
      const color = sev >= 2 ? th.alert : sev === 1 ? th.ink3 : hl ? th.ink4 : th.ink;
      const ty = y - e.lift;
      g.strokeStyle = color;
      g.globalAlpha = hl ? 0.9 : 0.5;
      g.beginPath();
      g.moveTo(Math.round(x) + 0.5, y);
      g.lineTo(Math.round(x) + 0.5, ty);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = color;
      g.fillRect(Math.round(x) - 1.5, y - 1.5, 3, 3);
      g.font = `700 10px "Barlow Condensed", sans-serif`;
      const tw = g.measureText(e.id).width + 8;
      const quiet = e.id.startsWith("EL-") && !sev && !hl;
      const val = quiet ? "" : e.value(p);
      g.font = `500 8.5px "IBM Plex Mono", monospace`;
      const vw = g.measureText(val).width + 8;
      const x0 = Math.round(x) + 0.5;
      const flag = new Path2D();
      flag.moveTo(x0, ty - 6);
      flag.lineTo(x0 + tw + 4, ty - 6);
      flag.lineTo(x0 + tw + 4, ty + 2);
      flag.lineTo(x0 + tw, ty + 6);
      flag.lineTo(x0, ty + 6);
      flag.closePath();
      g.fillStyle = sev || hl ? color : rgba(th.void, 0.9);
      g.fill(flag);
      if (!sev && !hl) this.stroke(g, flag, color, 1, 0.8);
      this.text(g, e.id, x0 + 4, ty + 0.5, sev || hl ? th.void : color, 10, "left", 1, "Barlow Condensed", 700);
      if (val) {
        g.fillStyle = rgba(th.void, 0.75);
        g.fillRect(x0 + tw + 6, ty - 5, vw, 10);
        this.text(g, val, x0 + tw + 10, ty + 0.5, color, 8.5, "left", 0.95);
      }
    }
    if (lit) {
      const bb = this.boxes.get(lit);
      if (bb) {
        const [x0, y0, x1, y1] = bb;
        const e = this.eased("lock");
        const m = 6 + (1 - e) * 14, L = 8;
        const r = new Path2D();
        r.moveTo(x0 - m, y0 - m + L), r.lineTo(x0 - m, y0 - m), r.lineTo(x0 - m + L, y0 - m);
        r.moveTo(x1 + m - L, y0 - m), r.lineTo(x1 + m, y0 - m), r.lineTo(x1 + m, y0 - m + L);
        r.moveTo(x1 + m, y1 + m - L), r.lineTo(x1 + m, y1 + m), r.lineTo(x1 + m - L, y1 + m);
        r.moveTo(x0 - m + L, y1 + m), r.lineTo(x0 - m, y1 + m), r.lineTo(x0 - m, y1 + m - L);
        this.stroke(g, r, th.ink4, 1.5, 1);
        const eq = EQUIPMENT.find((q) => q.id === lit)!;
        this.text(g, eq.name.toUpperCase(), x0 - m, y1 + m + 9, th.ink4, 8.5, "left", 0.9, "IBM Plex Mono", 600);
      }
    }
  }

  /** Restarts the reticle lock when the lit record changes. */
  relock() {
    this.tween("lock", 260);
  }
}
