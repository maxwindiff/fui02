import { AxCanvas, AxView3D, alpha, el, fmt, setText, store, ticker, type Theme } from "../ax";
import type { AxTable, Column } from "../ax";
import { hub, within } from "./hub";
import { markRow, noteTag, panelTabs, type Analyzer, type Job } from "./issues";

interface Box { i: number; x: number; y: number; yaw: number; h: number; m: number; mu: number; c: string }
interface Ev { t: number; kind: string; phase?: string; box: number | null; z?: number }
interface Frame { t: number; phase: string; box: number | null; pose: number[][]; q: number[]; qd: number[]; tau: number[]; cmd: number[]; tcp: number[]; grip: number; contacts: [string, string, number, number, number[]][] }
interface Geom { body: string; type: string; size: number[]; pos: number[]; quat: number[]; rgba: number[] }
interface Episode { seed: number; boxes: Box[]; events: Ev[]; outcome: { box: number; in_bin: boolean; pos: number[] }[]; geoms: Geom[]; bodies: string[]; static: number[][]; joints: string[]; ranges: number[][]; dt: number; frames: Frame[] }

export const sim = { eps: [] as Episode[], mujoco: "", ep: 0, f: 0, playing: true, speed: 1 };
const E = () => sim.eps[sim.ep];
const F = () => E().frames[Math.min(sim.f, E().frames.length - 1)];
const PHASES = ["approach", "descend", "grasp", "lift", "transfer", "lower", "release", "retreat", "home", "skip"];
const BIN = [0.42, -0.36, 0.4];
const REACH = 0.625;
const TAU_MAX = 120;

function refresh() {
  for (const n of document.querySelectorAll("sm-scene, sm-time, sm-joints")) (n as AxCanvas).invalidate();
  document.dispatchEvent(new Event("sm-frame"));
}

/* quaternion helpers (MuJoCo order w, x, y, z) */
function rot(q: number[], v: number[]) {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/* 3d scene --------------------------------------------------------------------------------------------------- */

export class SimScene extends AxView3D {
  protected setup3d() {
    this.spin = 0;
    this.yaw = -0.9;
    this.pitch = 0.5;
    this.dist = 4.5;
    this.zoom = 1.9;
    this.setAttribute("still", "");
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !sim.eps.length) return null;
      const rc = this.cv.getBoundingClientRect();
      let w: number[] | null = null;
      if (id.startsWith("box:")) {
        const [ep, b] = id.slice(4).split(":").map(Number);
        if (ep !== sim.ep) return null;
        const bi = E().bodies.indexOf(`box${b}`) - 4;
        w = F().pose[bi]?.slice(0, 3) ?? null;
      } else if (id === "tcp") w = F().tcp;
      if (!w) return null;
      this.cam();
      this.P(w);
      const p = { x: rc.left + this.px, y: rc.top + this.py };
      return within(this, p) ? p : null;
    });
  }

  private cam() {
    this.camera(0.9);
  }

  /** Projects a MuJoCo z-up point around the workspace center. */
  private P(v: number[]) {
    this.pr(v[0] - 0.35, v[2] - 0.5, -(v[1] - 0.02));
  }

  private bodyPose(name: string): number[] | null {
    const e = E();
    const i = e.bodies.indexOf(name);
    if (i < 0) return null;
    return i < 4 ? e.static[i] : F().pose[i - 4];
  }

  /** Opacity multiplier from depth, so far geometry recedes when the depth setting is on. */
  private fade(pz: number) {
    return store.s.sceneDepth ? Math.max(0.3, Math.min(1, 0.62 + pz * 0.55)) : 1;
  }

  /** The state of a box at the current frame, and the color the state setting gives it. */
  private boxState(th: Theme, b: Box, p: number[]): [string, string] {
    const e = E(), fr = F();
    const past = (kind: string) => e.events.some((v) => v.kind === kind && v.box === b.i && v.t <= fr.t);
    if (Math.abs(p[0] - BIN[0]) < 0.09 && Math.abs(p[1] - BIN[1]) < 0.09 && p[2] < 0.5) return ["placed", th.ok];
    if (fr.box === b.i && ["lift", "transfer", "lower"].includes(fr.phase) && p[2] > 0.43) return ["held", th.accent];
    if (past("slip")) return ["slipped", th.alert];
    if (past("unreachable")) return ["unreachable", th.warn];
    return ["pending", th.s2];
  }

  protected draw(th: Theme) {
    if (!sim.eps.length) return;
    const g = this.g;
    const e = E(), fr = F();
    const S = store.s;
    this.cam();
    if (S.sceneFloor) this.floor(th);
    else this.grid(th);

    type G = { gm: Geom; pos: number[]; q: number[]; z: number };
    const geoms: G[] = [];
    for (const gm of e.geoms) {
      if (gm.type === "plane") continue;
      const bp = this.bodyPose(gm.body);
      if (!bp) continue;
      const c = rot(bp.slice(3), gm.pos);
      const pos = [bp[0] + c[0], bp[1] + c[1], bp[2] + c[2]];
      this.P(pos);
      geoms.push({ gm, pos, q: qmul(bp.slice(3), gm.quat), z: this.pz });
    }
    const fixture = (x: G) => x.gm.body === "table" || x.gm.body === "bin";
    for (const x of geoms.filter(fixture).sort((a, b) => a.z - b.z)) {
      if (S.sceneGlass) this.boxFaces(th, x.gm, x.pos, x.q, th.text, { face: 0.045, top: 0.08, edge: 0.3, rim: 0.6, hatch: x.gm.body === "table" });
      else this.geom(th, x.gm, x.pos, x.q, th.text, x.gm.body === "table" ? 0.25 : 0.75, false);
    }
    if (S.sceneFloor) this.rings(th);
    else this.reachRing(th);
    if (S.sceneShadow) this.shadows(th);

    for (const x of geoms.filter((x) => !fixture(x)).sort((a, b) => a.z - b.z)) {
      const isBox = x.gm.body.startsWith("box");
      if (isBox) {
        const b = e.boxes[Number(x.gm.body.slice(3))];
        const lit = hub.isLit(`box:${sim.ep}:${b.i}`);
        const tone = lit ? th.accent : S.sceneState ? this.boxState(th, b, x.pos)[1] : rgb(x.gm.rgba);
        this.boxFaces(th, x.gm, x.pos, x.q, tone, { face: 0.14, top: 0.24, edge: lit ? 1 : 0.9, rim: 1, width: lit ? 1.6 : 1 });
      } else if (S.sceneShell && x.gm.type !== "box") this.shell(th, x.gm, x.pos, x.q);
      else if (S.sceneShell) this.boxFaces(th, x.gm, x.pos, x.q, th.s1, { face: 0.1, top: 0.16, edge: 0.7, rim: 0.9 });
      else this.geom(th, x.gm, x.pos, x.q, th.s1, 0.75, false);
    }
    if (S.sceneShell) this.skeleton(th);

    // tool point trail and current point
    const a = Math.max(0, sim.f - 150);
    g.lineWidth = 1.2;
    for (let k = a + 1; k <= sim.f; k++) {
      this.P(e.frames[k - 1].tcp);
      const x0 = this.px, y0 = this.py;
      this.P(e.frames[k].tcp);
      g.strokeStyle = alpha(th.s2, 0.15 + 0.7 * ((k - a) / (sim.f - a + 1)));
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(this.px, this.py);
      g.stroke();
    }
    this.P(fr.tcp);
    g.strokeStyle = th.s2;
    g.lineWidth = 1;
    g.strokeRect(this.px - 3.5, this.py - 3.5, 7, 7);

    for (const [b1, b2, n, fz, p] of fr.contacts) {
      if (b1 === "world") continue;
      const finger = b1.startsWith("finger") || b2.startsWith("finger");
      if (finger && S.sceneCones) continue;
      this.P(p);
      const x0 = this.px, y0 = this.py;
      this.P([p[0], p[1], p[2] + Math.min(0.12, fz / 120)]);
      g.strokeStyle = finger ? th.warn : alpha(th.text, 0.5);
      g.lineWidth = finger ? 1.5 : 1;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(this.px, this.py);
      g.stroke();
      g.fillStyle = finger ? th.warn : alpha(th.text, 0.6);
      g.fillRect(x0 - 1.5, y0 - 1.5, 3, 3);
      if (finger && fz > 2) this.label(`${fz.toFixed(1)} N ×${n}`, this.px + 4, this.py, th.warn, 7.5);
    }
    if (S.sceneCones) this.cones(th);

    e.boxes.forEach((b) => {
      const bi = e.bodies.indexOf(`box${b.i}`) - 4;
      const p = fr.pose[bi];
      this.P([p[0], p[1], p[2] + 0.05]);
      const lit = hub.isLit(`box:${sim.ep}:${b.i}`);
      const [state, tone] = this.boxState(th, b, p);
      const head = `B${b.i} μ${b.mu.toFixed(2)} ${fmt(b.m * 1000)}g`;
      this.label(S.sceneState ? `${head} · ${state.toUpperCase()}` : head, this.px + 6, this.py, lit ? th.accent : S.sceneState ? tone : alpha(rgb(e.geoms.find((x) => x.body === `box${b.i}`)!.rgba), 0.9), 7.5);
      const mk = hub.mark(`box:${sim.ep}:${b.i}`);
      if (mk?.notes.length && (state !== "pending" || !S.sceneState)) noteTag(this.g, th, mk.notes.join(" "), this.px + 6, this.py + 11, mk.sev, "left", lit);
    });
    this.hud(th, `EP ${String(e.seed).padStart(2, "0")} · T ${fr.t.toFixed(2)}s · ${fr.phase.toUpperCase()}${fr.box != null ? ` B${fr.box}` : ""}`);
    this.label(`TCP ${fr.tcp.map((v) => v.toFixed(3)).join("  ")}   GRIP ${(fr.grip * 1000).toFixed(1)} mm`, 6, 20, th.s2, 7.5, "left", 0.85);
  }

  private grid(th: Theme) {
    const g = this.g;
    for (let k = -6; k <= 6; k++) {
      const a = k * 0.1;
      this.P([a + 0.35, -0.6, 0]);
      const x0 = this.px, y0 = this.py;
      this.P([a + 0.35, 0.6, 0]);
      g.strokeStyle = alpha(th.line, k % 5 ? 0.35 : 0.7);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(this.px, this.py);
      g.stroke();
      this.P([-0.25, a, 0]);
      const x1 = this.px, y1 = this.py;
      this.P([0.95, a, 0]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(this.px, this.py);
      g.stroke();
    }
  }

  private reachRing(th: Theme) {
    const g = this.g;
    g.beginPath();
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      this.P([Math.cos(a) * REACH, Math.sin(a) * REACH, 0.401]);
      k ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
    }
    g.setLineDash([3, 4]);
    g.strokeStyle = alpha(th.warn, hub.isLit("reach") ? 0.9 : 0.4);
    g.lineWidth = 1;
    g.stroke();
    g.setLineDash([]);
    if (hub.isLit("reach")) {
      this.P([REACH * 0.7, -REACH * 0.7, 0.401]);
      this.label(`REACH ${REACH.toFixed(3)} m`, this.px + 4, this.py, th.warn, 8);
    }
  }

  /** A dot field on the floor that thins out with distance from the base and from the camera. */
  private floor(th: Theme) {
    const g = this.g;
    for (let x = -0.65; x <= 1.3; x += 0.05)
      for (let y = -0.9; y <= 0.9; y += 0.05) {
        const r = Math.hypot(x, y);
        const k = Math.max(0, 1 - r / 1.35);
        if (k <= 0) continue;
        this.P([x, y, 0]);
        g.fillStyle = alpha(th.text, 0.32 * k * k * this.fade(this.pz));
        const sz = Math.max(0.8, this.ps * 0.004);
        g.fillRect(this.px - sz / 2, this.py - sz / 2, sz, sz);
      }
  }

  /** Range rings around the base at table height, with the reach limit as a hatched band. */
  private rings(th: Theme) {
    const g = this.g;
    const Z = 0.401;
    const circle = (r: number) => {
      g.beginPath();
      for (let k = 0; k <= 72; k++) {
        const a = (k / 72) * Math.PI * 2;
        this.P([Math.cos(a) * r, Math.sin(a) * r, Z]);
        k ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
      }
    };
    g.lineWidth = 1;
    for (const r of [0.2, 0.3, 0.4, 0.5]) {
      circle(r);
      g.strokeStyle = alpha(th.text, r === 0.5 ? 0.22 : 0.12);
      g.stroke();
      this.P([Math.cos(-2.0) * r, Math.sin(-2.0) * r, Z]);
      this.label(`${r.toFixed(1)}`, this.px + 3, this.py, th.text, 7, "left", 0.4);
    }
    for (let d = 0; d < 360; d += 10) {
      const a = (d * Math.PI) / 180;
      this.P([Math.cos(a) * 0.5, Math.sin(a) * 0.5, Z]);
      const x0 = this.px, y0 = this.py;
      this.P([Math.cos(a) * (d % 30 ? 0.515 : 0.53), Math.sin(a) * (d % 30 ? 0.515 : 0.53), Z]);
      g.strokeStyle = alpha(th.text, 0.25);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(this.px, this.py);
      g.stroke();
    }
    const lit = hub.isLit("reach");
    g.strokeStyle = alpha(th.warn, lit ? 0.5 : 0.22);
    g.beginPath();
    for (let d = 0; d < 360; d += 3) {
      const a = (d * Math.PI) / 180;
      const r1 = REACH + (d % 15 ? 0.022 : 0.045);
      this.P([Math.cos(a) * REACH, Math.sin(a) * REACH, Z]);
      g.moveTo(this.px, this.py);
      this.P([Math.cos(a) * r1, Math.sin(a) * r1, Z]);
      g.lineTo(this.px, this.py);
    }
    g.stroke();
    circle(REACH);
    g.strokeStyle = alpha(th.warn, lit ? 1 : 0.6);
    g.lineWidth = lit ? 1.5 : 1;
    g.stroke();
    g.lineWidth = 1;
    this.P([Math.cos(-2.35) * REACH, Math.sin(-2.35) * REACH, Z]);
    this.label(`REACH ${REACH.toFixed(3)} m`, this.px + 4, this.py, th.warn, 7.5, "left", lit ? 1 : 0.7);
  }

  /** The height of the surface under a point: the bin floor, the table top or the floor. */
  private support(x: number, y: number) {
    if (Math.abs(x - BIN[0]) < 0.09 && Math.abs(y - BIN[1]) < 0.09) return 0.411;
    if (Math.abs(x - 0.5) < 0.32 && Math.abs(y) < 0.55) return 0.401;
    return 0.001;
  }

  /** Footprints of the boxes on the surface below them, and a drop line from the tool point with its height. */
  private shadows(th: Theme) {
    const g = this.g;
    const e = E(), fr = F();
    for (const b of e.boxes) {
      const p = fr.pose[e.bodies.indexOf(`box${b.i}`) - 4];
      const z = this.support(p[0], p[1]);
      const h = p[2] - z;
      g.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, j], k) => {
        const r = rot(p.slice(3), [i * b.h * 1.1, j * b.h * 1.1, 0]);
        this.P([p[0] + r[0], p[1] + r[1], z]);
        k ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
      });
      g.closePath();
      g.fillStyle = alpha(th.void, Math.max(0.15, 0.55 - h * 2));
      g.fill();
      g.strokeStyle = alpha(this.boxState(th, b, p)[1], 0.3);
      g.lineWidth = 1;
      g.stroke();
    }
    const t = fr.tcp;
    const z = this.support(t[0], t[1]);
    this.P(t);
    const x0 = this.px, y0 = this.py;
    this.P([t[0], t[1], z]);
    g.setLineDash([2, 3]);
    g.strokeStyle = alpha(th.s2, 0.55);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(this.px, this.py);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      this.P([t[0] + Math.cos(a) * 0.025, t[1] + Math.sin(a) * 0.025, z]);
      k ? g.lineTo(this.px, this.py) : g.moveTo(this.px, this.py);
    }
    g.stroke();
    this.P([t[0], t[1], (t[2] + z) / 2]);
    this.label(`Δz ${(t[2] - z).toFixed(3)}`, this.px - 5, this.py, th.s2, 7, "right", 0.75);
  }

  /**
   * Draws a box geom face by face. Faces toward the camera get a translucent fill, with a brighter top face, and
   * their edges are solid. Edges between two faces turned away are dashed and dim when the hidden-line setting is on.
   */
  private boxFaces(th: Theme, gm: Geom, pos: number[], q: number[], color: string, o: { face: number; top: number; edge: number; rim: number; hatch?: boolean; width?: number }) {
    const g = this.g;
    const [sx, sy, sz] = gm.size;
    const c: number[][] = [];
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) {
      const r = rot(q, [i * sx, j * sy, k * sz]);
      this.P([pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]]);
      c.push([this.px, this.py, this.pz]);
    }
    this.P(pos);
    const cz = this.pz;
    const f = this.fade(cz);
    const faces = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    const front = faces.map((fc) => fc.reduce((a, i) => a + c[i][2], 0) / 4 > cz + 1e-4);
    const topIdx = (() => {
      let best = 4, by = Infinity;
      for (const fi of [4, 5]) {
        const y = faces[fi].reduce((a, i) => a + c[i][1], 0) / 4;
        if (y < by) (by = y), (best = fi);
      }
      return best;
    })();
    const path = (fc: number[]) => {
      g.beginPath();
      fc.forEach((i, k) => (k ? g.lineTo(c[i][0], c[i][1]) : g.moveTo(c[i][0], c[i][1])));
      g.closePath();
    };
    faces.forEach((fc, fi) => {
      if (!front[fi]) return;
      path(fc);
      g.fillStyle = alpha(color, (fi === topIdx ? o.top : o.face) * f);
      g.fill();
      if (o.hatch && fi === topIdx) {
        g.save();
        g.clip();
        g.strokeStyle = alpha(color, 0.07 * f);
        g.lineWidth = 1;
        g.beginPath();
        const xs = fc.map((i) => c[i][0]), ys = fc.map((i) => c[i][1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        for (let x = x0 - (y1 - y0); x < x1; x += 6) {
          g.moveTo(x, y1);
          g.lineTo(x + (y1 - y0), y0);
        }
        g.stroke();
        g.restore();
      }
    });
    const edges: [number, number, number, number][] = [];
    faces.forEach((fc, fi) => fc.forEach((a, k) => {
      const b = fc[(k + 1) % 4];
      const key = a < b ? [a, b] : [b, a];
      const ex = edges.find((x) => x[0] === key[0] && x[1] === key[1]);
      if (ex) ex[3] = fi;
      else edges.push([key[0], key[1], fi, -1]);
    }));
    g.lineWidth = o.width ?? 1;
    for (const [a, b, f1, f2] of edges) {
      const vis = front[f1] || (f2 >= 0 && front[f2]);
      const rim = f1 === topIdx || f2 === topIdx;
      if (!vis && store.s.sceneHidden) {
        g.setLineDash([2, 3]);
        g.strokeStyle = alpha(color, 0.18 * f);
      } else g.strokeStyle = alpha(color, (rim ? o.rim : o.edge) * f);
      g.beginPath();
      g.moveTo(c[a][0], c[a][1]);
      g.lineTo(c[b][0], c[b][1]);
      g.stroke();
      g.setLineDash([]);
    }
  }

  /** An arm link as a translucent shell: a silhouette with bright edges and a fill that is clear in the middle. */
  private shell(th: Theme, gm: Geom, pos: number[], q: number[]) {
    const g = this.g;
    const r = gm.size[0], hl = gm.size[1];
    const end = (k: number) => {
      const v = rot(q, [0, 0, k * hl]);
      this.P([pos[0] + v[0], pos[1] + v[1], pos[2] + v[2]]);
      return [this.px, this.py, this.pz];
    };
    const p0 = end(-1), p1 = end(1);
    this.P(pos);
    const rp = Math.max(2, r * this.ps);
    const f = this.fade(this.pz);
    let dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy * rp, ny = dx * rp;
    const ang = Math.atan2(dy, dx);
    g.beginPath();
    g.moveTo(p0[0] + nx, p0[1] + ny);
    g.lineTo(p1[0] + nx, p1[1] + ny);
    g.arc(p1[0], p1[1], rp, ang + Math.PI / 2, ang - Math.PI / 2, true);
    g.lineTo(p0[0] - nx, p0[1] - ny);
    g.arc(p0[0], p0[1], rp, ang - Math.PI / 2, ang + Math.PI / 2, true);
    g.closePath();
    const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
    const grad = g.createLinearGradient(mx + nx, my + ny, mx - nx, my - ny);
    grad.addColorStop(0, alpha(th.s1, 0.3 * f));
    grad.addColorStop(0.3, alpha(th.s1, 0.05 * f));
    grad.addColorStop(0.7, alpha(th.s1, 0.05 * f));
    grad.addColorStop(1, alpha(th.s1, 0.3 * f));
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = alpha(th.s1, 0.75 * f);
    g.lineWidth = 1;
    g.stroke();
  }

  /** The kinematic chain inside the shells: body origins joined by a line, with a marker at each joint. */
  private skeleton(th: Theme) {
    const g = this.g;
    const e = E(), fr = F();
    const pts = [e.static[3], ...["link1", "link2", "link3", "link4", "hand"].map((n) => fr.pose[e.bodies.indexOf(n) - 4])].map((p) => p.slice(0, 3));
    pts.push(fr.tcp);
    const xy = pts.map((p) => (this.P(p), [this.px, this.py]));
    g.strokeStyle = alpha(th.accent, 0.9);
    g.lineWidth = 1.4;
    g.beginPath();
    xy.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.lineWidth = 1;
    xy.slice(1, 6).forEach(([x, y], k) => {
      g.fillStyle = th.void;
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = th.accent;
      g.stroke();
      this.label(`J${k + 1}`, x + 5, y - 5, th.accent, 7, "left", 0.6);
    });
  }

  /**
   * Friction cones at the finger contacts while a box is held. Each cone opens along the closing direction with
   * half-angle atan(μ), using the fingers' 1.2 since MuJoCo takes the larger friction of the two geoms. The arrow
   * shows the force each finger needs: its measured normal force plus half the box weight along the vertical.
   * An arrow near the cone wall is a hold close to slipping.
   */
  private cones(th: Theme) {
    const g = this.g;
    const e = E(), fr = F();
    const hand = fr.pose[e.bodies.indexOf("hand") - 4];
    const yAxis = rot(hand.slice(3), [0, 1, 0]);
    for (const [b1, b2, , fz, p] of fr.contacts) {
      const finger = b1.startsWith("finger") ? b1 : b2.startsWith("finger") ? b2 : null;
      const other = finger === b1 ? b2 : b1;
      if (!finger || !other.startsWith("box") || fz < 0.5) continue;
      const b = e.boxes[Number(other.slice(3))];
      const mu = Math.max(b.mu, 1.2);
      const sgn = finger === "finger_l" ? -1 : 1;
      const ax = yAxis.map((v) => v * sgn);
      const up = [0, 0, 1];
      const side = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]];
      const L = 0.05, R = L * Math.tan(Math.atan(mu));
      const at = (s: number, u: number, w: number) => [p[0] + ax[0] * s + up[0] * u + side[0] * w, p[1] + ax[1] * s + up[1] * u + side[1] * w, p[2] + ax[2] * s + up[2] * u + side[2] * w];
      this.P(p);
      const apx = this.px, apy = this.py;
      const ring: number[][] = [];
      for (let k = 0; k <= 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        this.P(at(L, Math.cos(t) * R, Math.sin(t) * R));
        ring.push([this.px, this.py]);
      }
      const ratio = (b.m * 9.81) / 2 / fz;
      const tone = ratio > mu ? th.alert : ratio > mu * 0.7 ? th.warn : th.ok;
      g.fillStyle = alpha(tone, 0.07);
      g.beginPath();
      g.moveTo(apx, apy);
      ring.forEach(([x, y]) => g.lineTo(x, y));
      g.closePath();
      g.fill();
      g.strokeStyle = alpha(tone, 0.45);
      g.lineWidth = 1;
      g.beginPath();
      ring.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      for (const k of [0, 6, 12, 18]) {
        g.moveTo(apx, apy);
        g.lineTo(ring[k][0], ring[k][1]);
      }
      g.stroke();
      const n = Math.hypot(1, ratio);
      this.P(at(L * 0.95 / n, (L * 0.95 * ratio) / n, 0));
      g.strokeStyle = tone;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(apx, apy);
      g.lineTo(this.px, this.py);
      g.stroke();
      g.fillStyle = tone;
      g.fillRect(this.px - 1.5, this.py - 1.5, 3, 3);
      if (finger === "finger_l") this.label(`μ ${mu.toFixed(2)} · Ft/Fn ${ratio.toFixed(2)} · ${fz.toFixed(1)} N`, this.px + 5, this.py, tone, 7);
    }
  }

  private geom(th: Theme, gm: Geom, pos: number[], q: number[], color: string, a: number, lit: boolean) {
    const g = this.g;
    const W = (v: number[]) => {
      const r = rot(q, v);
      this.P([pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]]);
      return [this.px, this.py];
    };
    g.strokeStyle = alpha(lit ? th.accent : color, a);
    g.lineWidth = lit ? 1.6 : 1;
    if (gm.type === "box") {
      const [sx, sy, sz] = gm.size;
      const c = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => W([i * sx, j * sy, k * sz]))));
      const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      g.fillStyle = alpha(color, a * 0.12);
      g.beginPath();
      g.moveTo(c[1][0], c[1][1]);
      g.lineTo(c[3][0], c[3][1]);
      g.lineTo(c[7][0], c[7][1]);
      g.lineTo(c[5][0], c[5][1]);
      g.closePath();
      g.fill();
      g.beginPath();
      for (const [i, j] of edges) {
        g.moveTo(c[i][0], c[i][1]);
        g.lineTo(c[j][0], c[j][1]);
      }
      g.stroke();
    } else if (gm.type === "capsule" || gm.type === "cylinder") {
      const r = gm.size[0], hl = gm.size[1];
      const p0 = W([0, 0, -hl]), p1 = W([0, 0, hl]);
      this.P(pos);
      const rp = r * this.ps;
      g.lineCap = "round";
      g.lineWidth = Math.max(1, rp * 2);
      g.strokeStyle = alpha(color, 0.16);
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.lineTo(p1[0], p1[1]);
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = alpha(color, a);
      for (const k of [-1, 1]) {
        const ring: number[][] = [];
        for (let s = 0; s <= 16; s++) {
          const t = (s / 16) * Math.PI * 2;
          ring.push(W([Math.cos(t) * r, Math.sin(t) * r, k * hl]));
        }
        g.beginPath();
        ring.forEach((p, s) => (s ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
        g.stroke();
      }
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.lineTo(p1[0], p1[1]);
      g.stroke();
      g.lineCap = "butt";
    }
  }

  protected step() {
    if (!sim.playing) return;
    const n = E().frames.length;
    sim.f = Math.min(n - 1, sim.f + Math.max(1, Math.round(sim.speed * 1.666)));
    if (sim.f >= n - 1) sim.playing = false;
    refresh();
  }
}

function qmul(a: number[], b: number[]) {
  const [aw, ax, ay, az] = a, [bw, bx, by, bz] = b;
  return [aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw];
}

function rgb(c: number[]) {
  const h = (v: number) => Math.round(Math.min(1, v) * 255).toString(16).padStart(2, "0");
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

/* timeline: phases, events, contacts, grip ------------------------------------------------------------------ */

export class SimTime extends AxCanvas {
  private L = 70;

  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !sim.eps.length || !id.startsWith("ev:")) return null;
      const [ep, k] = id.slice(3).split(":").map(Number);
      if (ep !== sim.ep) return null;
      const ev = E().events[k];
      if (!ev) return null;
      const rc = this.cv.getBoundingClientRect();
      const p = { x: rc.left + this.x(ev.t), y: rc.top + 24 };
      return within(this, p) ? p : null;
    });
    const seek = (e: PointerEvent) => {
      const t = ((e.offsetX - this.L) / (this.w - this.L - 6)) * this.dur();
      sim.f = Math.max(0, Math.min(E().frames.length - 1, Math.round(t / E().dt)));
      sim.playing = false;
      refresh();
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.offsetX < this.L) return;
      this.cv.setPointerCapture(e.pointerId);
      seek(e);
      const mv = (ev: PointerEvent) => seek(ev);
      this.cv.addEventListener("pointermove", mv);
      this.cv.addEventListener("pointerup", () => this.cv.removeEventListener("pointermove", mv), { once: true });
    });
  }

  private dur() {
    return E().frames[E().frames.length - 1].t;
  }

  private x(t: number) {
    return this.L + (t / this.dur()) * (this.w - this.L - 6);
  }

  /** The faint background and outline of a track row. */
  private track(th: Theme, y: number, h: number) {
    const g = this.g;
    const x0 = this.L, w = this.w - this.L - 6;
    g.fillStyle = alpha(th.text, 0.03);
    g.fillRect(x0, y, w, h);
    g.strokeStyle = alpha(th.text, 0.07);
    g.lineWidth = 1;
    g.strokeRect(x0 + 0.5, y + 0.5, w - 1, h - 1);
  }

  protected draw(th: Theme) {
    if (!sim.eps.length) return;
    const g = this.g;
    const e = E();
    const tones: Record<string, string> = { approach: th.s1, descend: th.s1, grasp: th.warn, lift: th.ok, transfer: th.s2, lower: th.s2, release: th.s4, retreat: th.s3, home: th.s3, skip: th.alert };
    this.label("PHASE", 2, 8, alpha(th.text, 0.5), 7.5);
    this.track(th, 2, 12);
    let cur = e.frames[0].phase, start = 0;
    const segs: [string, number, number, number | null][] = [];
    e.frames.forEach((f, i) => {
      if (f.phase !== cur || i === e.frames.length - 1) {
        segs.push([cur, e.frames[start].t, f.t, e.frames[start].box]);
        cur = f.phase;
        start = i;
      }
    });
    for (const [ph, a, b, box] of segs) {
      const x0 = this.x(a), x1 = this.x(b);
      g.fillStyle = alpha(tones[ph] ?? th.text, 0.35);
      g.fillRect(x0, 3, Math.max(1, x1 - x0 - 1), 10);
      if (x1 - x0 > 34) this.label(`${ph.toUpperCase()}${box != null ? ` ${box}` : ""}`, x0 + 3, 8, th.text, 7);
    }
    this.label("EVENTS", 2, 24, alpha(th.text, 0.5), 7.5);
    this.track(th, 17, 15);
    e.events.forEach((ev, k) => {
      if (ev.kind === "phase") return;
      const x = this.x(ev.t);
      const bad = ev.kind === "slip" || ev.kind === "unreachable" || ev.kind === "drop";
      const lit = hub.isLit(`ev:${sim.ep}:${k}`);
      g.fillStyle = bad ? th.alert : th.ok;
      g.beginPath();
      g.moveTo(x, 18);
      g.lineTo(x + 4, 24);
      g.lineTo(x, 30);
      g.lineTo(x - 4, 24);
      g.fill();
      if (lit) {
        g.strokeStyle = th.text;
        g.strokeRect(x - 6, 16, 12, 16);
      }
      this.label(`${ev.kind.toUpperCase().replace("_", " ")} ${ev.box ?? ""}`, x + 6, 24, bad ? th.alert : alpha(th.ok, 0.8), 7);
    });
    const pairs = new Map<string, number>();
    for (const f of e.frames) for (const c of f.contacts) if (c[0] !== "world" && (c[0].startsWith("finger") || c[1].startsWith("finger") || c[0] === "bin" || c[1] === "bin")) pairs.set(`${c[0]}·${c[1]}`, 0);
    const keys = [...pairs.keys()].sort().slice(0, 8);
    const top = 38, rh = Math.max(7, Math.min(11, (this.h - top - 30) / Math.max(1, keys.length)));
    keys.forEach((k, r) => {
      const y = top + r * rh;
      this.label(k.replace(/finger_/g, "F").replace("box", "B").toUpperCase(), 2, y + rh / 2, alpha(th.text, 0.55), 7);
      this.track(th, y, rh - 1);
      for (let i = 0; i < e.frames.length; i++) {
        const c = e.frames[i].contacts.find((x) => `${x[0]}·${x[1]}` === k);
        if (!c) continue;
        g.fillStyle = alpha(k.includes("finger") ? th.warn : th.s3, 0.15 + Math.min(0.85, c[3] / 15));
        g.fillRect(this.x(e.frames[i].t), y + 1, Math.max(1, this.x(e.dt) - this.L + 0.3), rh - 2);
      }
    });
    const gy = top + keys.length * rh + 6, gh = this.h - gy - 4;
    this.label("GRIP", 2, gy + gh / 2, alpha(th.text, 0.55), 7.5);
    this.track(th, gy - 2, gh + 4);
    const p = new Path2D();
    e.frames.forEach((f, i) => {
      const y = gy + gh - (f.grip / 0.1) * gh;
      i ? p.lineTo(this.x(f.t), y) : p.moveTo(this.x(f.t), y);
    });
    this.line(p, th.s4, 1, 0.9);
    const x = this.x(F().t);
    this.hair(x, 0, x, this.h, th.accent, 1);
    this.label(`${F().t.toFixed(2)}s`, x + 3, this.h - 6, th.accent, 7.5);
  }
}

/* joint tracking and torques -------------------------------------------------------------------------------- */

export class SimJoints extends AxCanvas {
  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !sim.eps.length || !id.startsWith("tau:")) return null;
      const [ep, j, f] = id.slice(4).split(":").map(Number);
      if (ep !== sim.ep) return null;
      const rc = this.cv.getBoundingClientRect();
      const { L, W, rh } = this.geom();
      const p = { x: rc.left + L + (f / (E().frames.length - 1)) * W, y: rc.top + j * rh + rh * 0.78 };
      return within(this, p) ? p : null;
    });
  }

  private geom() {
    return { L: 30, W: this.w - 30 - 4, rh: this.h / 5 };
  }

  protected draw(th: Theme) {
    if (!sim.eps.length) return;
    const g = this.g;
    const e = E();
    const { L, W, rh } = this.geom();
    const n = e.frames.length;
    const X = (i: number) => L + (i / (n - 1)) * W;
    for (let j = 0; j < 5; j++) {
      const y0 = j * rh;
      const qh = rh * 0.58, th0 = y0 + qh + 2, tauH = rh - qh - 6;
      const [lo, hi] = e.ranges[j];
      let mn = Infinity, mx = -Infinity;
      for (const f of e.frames) (mn = Math.min(mn, f.q[j], f.cmd[j])), (mx = Math.max(mx, f.q[j], f.cmd[j]));
      const pad = (mx - mn) * 0.1 + 0.02;
      mn -= pad;
      mx += pad;
      const Y = (v: number) => y0 + 3 + (1 - (v - mn) / (mx - mn)) * (qh - 4);
      this.label(`J${j + 1}`, 2, y0 + 8, th.text, 8.5, "left", 1, true, 600);
      this.label(`${lo.toFixed(1)}…${hi.toFixed(1)}`, 2, y0 + 18, alpha(th.text, 0.35), 6.5);
      this.hair(L, y0 + qh, L + W, y0 + qh, th.line, 0.6);
      const qp = new Path2D(), cp = new Path2D(), err = new Path2D();
      e.frames.forEach((f, i) => {
        i ? qp.lineTo(X(i), Y(f.q[j])) : qp.moveTo(X(i), Y(f.q[j]));
        i ? cp.lineTo(X(i), Y(f.cmd[j])) : cp.moveTo(X(i), Y(f.cmd[j]));
        err.moveTo(X(i), Y(f.q[j]));
        err.lineTo(X(i), Y(f.cmd[j]));
      });
      g.strokeStyle = alpha(th.alert, 0.35);
      g.stroke(err);
      g.setLineDash([2, 2]);
      this.line(cp, alpha(th.text, 0.6), 1, 0.8);
      g.setLineDash([]);
      this.line(qp, th.s1, 1.2, 0.95);
      const tp = new Path2D();
      const TY = (v: number) => th0 + tauH / 2 - (v / TAU_MAX) * (tauH / 2);
      g.fillStyle = alpha(th.alert, 0.06);
      g.fillRect(L, th0, W, 2);
      g.fillRect(L, th0 + tauH - 2, W, 2);
      e.frames.forEach((f, i) => (i ? tp.lineTo(X(i), TY(f.tau[j])) : tp.moveTo(X(i), TY(f.tau[j]))));
      this.line(tp, alpha(th.s4, 0.8), 1, 0.85);
      e.frames.forEach((f, i) => {
        if (Math.abs(f.tau[j]) >= TAU_MAX - 1) {
          g.fillStyle = th.alert;
          g.fillRect(X(i) - 0.5, f.tau[j] > 0 ? th0 : th0 + tauH - 2, 1.5, 2);
        }
      });
      this.label(`τ ±${TAU_MAX}`, L + W - 2, th0 + 4, alpha(th.s4, 0.6), 6.5, "right");
    }
    const x = X(sim.f);
    this.hair(x, 0, x, this.h, th.accent, 1);
    const f = F();
    for (let j = 0; j < 5; j++) this.label(`${f.q[j].toFixed(3)} · ${f.tau[j].toFixed(0)}N·m`, Math.min(x + 4, L + W - 70), j * rh + 8, th.accent, 7);
  }
}

/* analyst ---------------------------------------------------------------------------------------------------- */

function simJobs(): Job[] {
  const eps = sim.eps;
  const jobs: Job[] = [];
  const boxesWith = (kind: string) => eps.flatMap((e, ei) => e.events.map((ev, k) => ({ ev, k, ei, e })).filter((x) => x.ev.kind === kind).map((x) => ({ ...x, b: x.e.boxes[x.ev.box!] })));
  const epName = (i: number) => `EP ${String(eps[i].seed).padStart(2, "0")}`;

  jobs.push({
    id: "outcome", label: "outcome census",
    run: function* () {
      let ok = 0, tot = 0;
      for (const e of eps) for (const o of e.outcome) (tot++, o.in_bin && ok++);
      yield 0.5;
      const fails = eps.map((e, i) => [i, e.outcome.filter((o) => !o.in_bin).length] as const).filter(([, n]) => n);
      return [{
        id: "outcome", job: "outcome census", severity: ok / tot < 0.8 ? "warn" : "info", title: `${ok} of ${tot} boxes placed`, metric: `${Math.round((ok / tot) * 100)}%`, where: `${eps.length} episodes`,
        facts: [
          ["Short", fails.map(([i, n]) => `${epName(i)} −${n}`).join(", ")],
          ["Unreachable", String(boxesWith("unreachable").length)],
          ["Slipped", String(boxesWith("slip").length)],
        ],
        evidence: fails.map(([i]) => `ep:${i}`),
      }];
    },
  });

  jobs.push({
    id: "reach", label: "reach audit",
    run: function* () {
      const un = boxesWith("unreachable");
      yield 0.6;
      if (!un.length) return [];
      const rs = un.map((u) => Math.hypot(u.b.x, u.b.y));
      const okR = eps.flatMap((e) => e.boxes.filter((b) => !e.events.some((v) => v.kind === "unreachable" && v.box === b.i)).map((b) => Math.hypot(b.x, b.y)));
      return [{
        id: "reach", job: "reach audit", severity: "warn", title: `${un.length} boxes outside reach`, metric: `>${Math.min(...rs).toFixed(3)} m`, where: [...new Set(un.map((u) => epName(u.ei)))].join(" "),
        facts: [
          ["Skipped at", `${rs.map((r) => r.toFixed(3)).join(", ")} m`],
          ["Farthest reached", `${Math.max(...okR).toFixed(3)} m`],
          ["IK limit", `~${REACH} m at table height`],
        ],
        evidence: ["reach", ...un.map((u) => `ep:${u.ei}`), ...un.map((u) => `box:${u.ei}:${u.b.i}`)],
        notes: Object.fromEntries([...un.map((u) => [`ep:${u.ei}`, "REACH"]), ...un.map((u) => [`box:${u.ei}:${u.b.i}`, "OUT OF REACH"])]),
      }];
    },
  });

  jobs.push({
    id: "slip", label: "slip attribution",
    run: function* () {
      const slip = boxesWith("slip").map((x) => x.b), held = boxesWith("grasp_ok").map((x) => x.b);
      yield 0.5;
      if (!slip.length) return [];
      const feats: [string, (b: Box) => number, string][] = [["friction μ", (b) => b.mu, ""], ["mass", (b) => b.m * 1000, " g"], ["half-size", (b) => b.h * 1000, " mm"], ["yaw", (b) => Math.abs(((b.yaw + Math.PI / 4) % (Math.PI / 2)) - Math.PI / 4), " rad"]];
      const stat = (xs: number[]) => {
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        return { m, sd: Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)) };
      };
      const eff = feats.map(([n, f, u]) => {
        const a = stat(slip.map(f)), b = stat(held.map(f));
        return { n, u, a, b, d: (a.m - b.m) / Math.sqrt((a.sd ** 2 + b.sd ** 2) / 2 || 1) };
      }).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      yield 0.9;
      const top = eff[0];
      const sl = boxesWith("slip");
      return [{
        id: "slip", job: "slip attribution", severity: "alert", title: `Slips track ${top.n}`, metric: `d = ${top.d.toFixed(1)}`, where: [...new Set(sl.map((x) => epName(x.ei)))].join(" "),
        facts: [
          ["Slipped", `${slip.length} of ${slip.length + held.length} grasps, during lift`],
          [top.n, `${top.a.m.toFixed(2)}${top.u} slipped, ${top.b.m.toFixed(2)}${top.u} held`],
          ["Next factor", `${eff[1].n}, d = ${eff[1].d.toFixed(1)}`],
          ["Sample", `n = ${slip.length}, too few to separate factors`],
        ],
        evidence: sl.flatMap((x) => [`ep:${x.ei}`, `box:${x.ei}:${x.b.i}`, `ev:${x.ei}:${x.k}`]),
        notes: Object.fromEntries(sl.flatMap((x) => [[`ep:${x.ei}`, "SLIP"], [`box:${x.ei}:${x.b.i}`, "SLIPPED"]])),
      }];
    },
  });

  jobs.push({
    id: "sat", label: "torque saturation",
    run: function* () {
      const cnt = new Map<string, number>();
      let first: string | null = null;
      for (const [ei, e] of eps.entries()) {
        e.frames.forEach((f, fi) => f.tau.slice(0, 5).forEach((v, j) => {
          if (Math.abs(v) < TAU_MAX - 1) return;
          const k = `J${j + 1} ${f.phase}`;
          cnt.set(k, (cnt.get(k) ?? 0) + 1);
          if (!first && ei === sim.ep) first = `tau:${ei}:${j}:${fi}`;
        }));
        yield (ei + 1) / eps.length;
      }
      const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (!top.length) return [];
      const ms = (n: number) => `${fmt(n * 20)} ms`;
      return [{
        id: "sat", job: "torque saturation", severity: "warn", title: `${top[0][0].split(" ")[0]} hits its torque limit`, metric: ms(top[0][1]), where: "all episodes",
        facts: [...top.map(([k, n]) => [k, `${ms(n)} at ±${TAU_MAX} N·m`] as [string, string])],
        evidence: first ? [first] : [],
      }];
    },
  });

  jobs.push({
    id: "grip", label: "grip margin",
    run: function* () {
      const rows: { ei: number; b: Box; F: number; margin: number }[] = [];
      for (const [ei, e] of eps.entries()) {
        for (const b of e.boxes) {
          const fs = e.frames.filter((f) => f.phase === "lift" && f.box === b.i).flatMap((f) => f.contacts.filter((c) => (c[0].startsWith("finger") || c[1].startsWith("finger")) && (c[0] === `box${b.i}` || c[1] === `box${b.i}`)).map((c) => c[3]));
          if (!fs.length) continue;
          const F = fs.reduce((a, v) => a + v, 0) / fs.length;
          rows.push({ ei, b, F, margin: (Math.max(b.mu, 1.2) * 2 * F) / (b.m * 9.81) });
        }
        yield (ei + 1) / eps.length;
      }
      rows.sort((a, b) => a.margin - b.margin);
      const low = rows.slice(0, 3);
      if (!low.length) return [];
      return [{
        id: "grip", job: "grip margin", severity: low[0].margin < 2 ? "warn" : "info", title: "Lowest grip margins", metric: `${low[0].margin.toFixed(1)}×`, where: [...new Set(low.map((r) => epName(r.ei)))].join(" "),
        facts: [
          ...low.map((r) => [`${epName(r.ei)} B${r.b.i}`, `${r.F.toFixed(1)} N, ${fmt(r.b.m * 1000)} g, ${r.margin.toFixed(1)}× weight`] as [string, string]),
          ["Margin", "μ·2F / m·g during lift, μ = max(box, finger 1.2)"],
        ],
        evidence: low.flatMap((r) => [`ep:${r.ei}`, `box:${r.ei}:${r.b.i}`]),
        notes: Object.fromEntries(low.flatMap((r) => [[`ep:${r.ei}`, "GRIP"], [`box:${r.ei}:${r.b.i}`, `GRIP ${r.margin.toFixed(1)}×`]])),
      }];
    },
  });

  return jobs;
}

/* page ------------------------------------------------------------------------------------------------------- */

interface Packed { n: number; cols: Record<string, { s: number; w: number; d: number[] }>; runs: [number, string, number | null][]; contacts: (0 | number[])[] }

/** Rebuild per-frame records from the delta-encoded columns that `pack` in datagen/sim.py writes. */
function unpack(p: Packed, bodies: string[]): Frame[] {
  const col = (k: string) => {
    const { s, w, d } = p.cols[k];
    const out = Array.from({ length: p.n }, () => new Array<number>(w));
    for (let j = 0; j < w; j++) for (let i = 0, v = 0; i < p.n; i++) out[i][j] = (v += d[j * p.n + i]) / s;
    return out;
  };
  const [t, pose, q, qd, tau, cmd, tcp, grip] = ["t", "pose", "q", "qd", "tau", "cmd", "tcp", "grip"].map(col);
  let run = 0;
  let contacts: Frame["contacts"] = [];
  return t.map(([tt], i) => {
    while (run + 1 < p.runs.length && p.runs[run + 1][0] <= i) run++;
    const c = p.contacts[i];
    if (c !== 0) {
      contacts = [];
      for (let k = 0; k < c.length; k += 7) contacts.push([bodies[c[k]], bodies[c[k + 1]], c[k + 2], c[k + 3], c.slice(k + 4, k + 7)]);
    }
    const ps: number[][] = [];
    for (let k = 0; k < pose[i].length; k += 7) ps.push(pose[i].slice(k, k + 7));
    return { t: tt, phase: p.runs[run][1], box: p.runs[run][2], pose: ps, q: q[i], qd: qd[i], tau: tau[i], cmd: cmd[i], tcp: tcp[i], grip: grip[i][0], contacts };
  });
}

export async function loadSim() {
  if (sim.eps.length) return;
  const d = await (await fetch("./data/sim.json")).json();
  sim.eps = d.episodes.map((e: Omit<Episode, "frames"> & { frames: Packed }) => ({ ...e, frames: unpack(e.frames, e.bodies) }));
  sim.mujoco = d.mujoco;
}

export function defineSim() {
  for (const [n, c] of [["sm-scene", SimScene], ["sm-time", SimTime], ["sm-joints", SimJoints]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

export function mountSim(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  stage.innerHTML = `
    <ax-split id="sm-left" dir="col" sizes="66,34">
      <ax-split id="sm-top" dir="row" sizes="62,38">
        <ax-panel code="S1" title="Scene" sub="Replay">
          <div slot="meta" class="transport" id="sm-tr"></div>
          <sm-scene class="fill"></sm-scene>
        </ax-panel>
        <ax-panel code="S2" title="Joints" sub="Tracking" foldable>
          <sm-joints class="fill"></sm-joints>
        </ax-panel>
      </ax-split>
      <ax-split id="sm-bot2" dir="row" sizes="55,45">
        <ax-panel code="S3" title="Timeline" sub="Phases + contacts" foldable>
          <sm-time class="fill"></sm-time>
        </ax-panel>
        <ax-panel code="S4" id="sm-side" stacked></ax-panel>
      </ax-split>
    </ax-split>`;
  const epsTable = document.createElement("ax-table");
  epsTable.id = "sm-eps";
  epsTable.className = "fill";
  panelTabs(stage.querySelector<HTMLElement>("#sm-side")!, [
    { key: "episodes", label: "Episodes", node: epsTable },
    { key: "issues", label: "Issues", node: document.createElement("ax-issues"), count: true },
  ], "issues");
  const tot = sim.eps.reduce((a, e) => a + e.outcome.length, 0), ok = sim.eps.reduce((a, e) => a + e.outcome.filter((o) => o.in_bin).length, 0);
  ctx.innerHTML = "";
  for (const [k, v] of [["CELL", "5-DOF arm · parallel gripper"], ["EPISODES", String(sim.eps.length)], ["PLACED", `${ok}/${tot}`], ["ENGINE", `MuJoCo ${sim.mujoco}`]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  const tr = stage.querySelector("#sm-tr")!;
  const btn = el("span", "transport__btn");
  const tlabel = el("span", "ctx-v");
  const sp = el("span", "transport__btn");
  sp.style.width = "26px";
  sp.style.font = "600 8px var(--ax-m)";
  tr.append(btn, sp, tlabel);
  const paintTr = () => {
    btn.innerHTML = sim.playing ? `<svg viewBox="0 0 8 8"><rect x="1" y="1" width="2" height="6"/><rect x="5" y="1" width="2" height="6"/></svg>` : `<svg viewBox="0 0 8 8"><path d="M1 1 L7 4 L1 7Z"/></svg>`;
    setText(sp, `${sim.speed}×`);
    setText(tlabel, `${F().t.toFixed(2)} / ${E().frames[E().frames.length - 1].t.toFixed(2)} s`);
  };
  btn.addEventListener("click", () => {
    if (sim.f >= E().frames.length - 1) sim.f = 0;
    sim.playing = !sim.playing;
    paintTr();
  });
  sp.addEventListener("click", () => {
    sim.speed = sim.speed === 1 ? 2 : sim.speed === 2 ? 0.5 : 1;
    paintTr();
  });
  document.addEventListener("sm-frame", paintTr);

  const table = stage.querySelector("#sm-eps") as AxTable;
  const cols: Column[] = [
    { key: "seed", label: "Ep", type: "id" },
    { key: "status", label: "Result", type: "status" },
    { key: "placed", label: "Placed", type: "seg", warn: 0.5, alert: 2 },
    { key: "slip", label: "Slip", type: "num" },
    { key: "unreach", label: "Reach", type: "num" },
    { key: "mu", label: "μ min", type: "num", decimals: 2 },
    { key: "mass", label: "Max g", type: "num" },
    { key: "dur", label: "Dur", type: "num", decimals: 1, unit: "s" },
  ];
  table.columns = cols;
  const rows = sim.eps.map((e, i) => {
    const placed = e.outcome.filter((o) => o.in_bin).length;
    return {
      i, seed: `EP ${String(e.seed).padStart(2, "0")}`, status: placed === e.outcome.length ? "ok:PASS" : placed === 0 ? "alert:FAIL" : `warn:${placed}/${e.outcome.length}`,
      placed: placed / e.outcome.length, slip: e.events.filter((v) => v.kind === "slip").length, unreach: e.events.filter((v) => v.kind === "unreachable").length,
      mu: Math.min(...e.boxes.map((b) => b.mu)), mass: Math.max(...e.boxes.map((b) => b.m)) * 1000, dur: e.frames[e.frames.length - 1].t,
    };
  });
  table.rows = rows;
  table.addEventListener("select", (ev) => {
    const r = (ev as CustomEvent).detail as (typeof rows)[number] | null;
    if (!r) return;
    sim.ep = r.i;
    sim.f = 0;
    sim.playing = true;
    refresh();
  });
  hub.addEventListener("focus", (ev) => {
    const id = (ev as CustomEvent<string>).detail;
    if (!id.startsWith("ep:")) return;
    const i = Number(id.slice(3));
    if (i !== sim.ep) {
      sim.ep = i;
      sim.f = 0;
      sim.playing = true;
      refresh();
    }
  });
  hub.anchor((id) => {
    if (!id.startsWith("ep:")) return null;
    const i = Number(id.slice(3));
    const idx = ((table as any).view as typeof rows).findIndex((r) => r.i === i);
    const trEl = table.querySelectorAll("tbody tr")[idx] as HTMLElement | undefined;
    if (!trEl) return null;
    const b = trEl.getBoundingClientRect();
    const p = { x: b.left + 4, y: b.top + b.height / 2 };
    return within(table, p) ? p : null;
  });
  table.decorate = (r, trEl) => {
    const i = (r as (typeof rows)[number]).i;
    trEl.classList.toggle("is-lit", hub.isLit(`ep:${i}`) || i === sim.ep);
    markRow(trEl, `ep:${i}`);
  };
  hub.addEventListener("change", () => table.redecorate());
  const first = sim.eps.findIndex((e) => e.events.some((v) => v.kind === "slip"));
  sim.ep = Math.max(0, first);
  sim.f = 0;
  sim.playing = true;
  paintTr();
  refresh();
  queueMicrotask(() => hub.select([]));
  analyzer.submit(simJobs());
  const stop = ticker.add(() => {});
  return () => stop();
}

void PHASES;
void BIN;
