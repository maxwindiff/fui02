import { AxCanvas, alpha, hatchPattern, hideCard, hub, sevTone, showCard, solid, type Theme } from "../ax";
import { endReplay, flyTo, sim, windows } from "./sim";

const JOINTS = ["TURRET", "BOOM", "STICK", "BUCKET"], KEYS = ["swing", "boom", "stick", "bucket"];
/** The integral term's time constant in seconds, and its cap as a share of the torque limit. */
const TI = 4, CAP = 0.3;
/** Frames of history left of the playhead in the strips, and how many of them the phase plot's trail keeps. */
const PAST = 80, TRAIL = 24;

interface Terms { e: Float32Array; v: Float32Array; p: Float32Array; i: Float32Array; d: Float32Array; u: Float32Array }

const cache = new Map<number, Terms[]>();
const limit = (j: number) => sim.doc.machine.tau_max[KEYS[j]];

/**
 * Each joint's controller terms through episode `ep`, in kN·m. The simulator drives every joint with a proportional
 * and a derivative gain, so `p` and `d` rebuild its command from the recorded angles, and `u` is the torque it
 * recorded after the limit. It has no integral gain. `i` is the term a PID with the time constant TI would add,
 * restarted at each pass and capped.
 */
function terms(ep: number): Terms[] {
  let out = cache.get(ep);
  if (out) return out;
  const { kp, kd } = sim.doc.machine, fs = sim.trucks[ep].frames, n = fs.length, dt = sim.doc.dt;
  out = JOINTS.map((_, j) => {
    const t: Terms = { e: new Float32Array(n), v: new Float32Array(n), p: new Float32Array(n), i: new Float32Array(n), d: new Float32Array(n), u: new Float32Array(n) };
    const cap = CAP * limit(j);
    for (let k = 0, sum = 0; k < n; k++) {
      const a = fs[Math.max(0, k - 1)], b = fs[Math.min(n - 1, k + 1)], f = fs[k];
      t.e[k] = f.cmd[j] - f.q[j];
      t.v[k] = (b.q[j] - a.q[j]) / Math.max(dt, b.t - a.t);
      t.p[k] = (kp[j] * t.e[k]) / 1000;
      t.d[k] = (-kd[j] * t.v[k]) / 1000;
      if (k && f.pass !== fs[k - 1].pass) sum = 0;
      sum = Math.max(-cap, Math.min(cap, sum + (t.p[k] * dt) / TI));
      t.i[k] = sum;
      t.u[k] = f.tau[j];
    }
    return t;
  });
  cache.set(ep, out);
  return out;
}

const quant = (a: number[], q: number) => a.sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];

let spans: { e: number; v: number; t: number }[] | null = null;
/** Each joint's axis ranges, wide enough for nearly every sample of every truck. */
function ranges() {
  return (spans ??= JOINTS.map((_, j) => {
    const all = sim.trucks.map((_, ep) => terms(ep)[j]), mag = (k: keyof Terms, q: number) => quant(all.flatMap((t) => Array.from(t[k], Math.abs)), q);
    return { e: mag("e", 0.995) * 1.08, v: mag("v", 0.995) * 1.08, t: Math.max(limit(j) * 1.15, mag("p", 0.98), mag("d", 0.98)) };
  }));
}

/**
 * The joint controllers. Each column plots a joint's error against its speed, with every truck's samples as a faint
 * cloud. Lines of equal torque are straight there, so the torque limits bound a slanted corridor, and a sample
 * outside it ran saturated. Under the plot, the error runs up to the playhead, then the P, I and D terms with the
 * recorded torque over them, and their present values stand as bars at the right.
 */
export class SimControl extends AxCanvas {
  private rev = 0;

  protected setup() {
    this.listen(hub, "change", () => {
      this.rev++;
      this.invalidate();
    });
    this.cv.addEventListener("pointerleave", () => hideCard(this));
    this.cv.addEventListener("click", () => {
      const h = this.nearest();
      if (!h) return;
      endReplay();
      sim.playing = false;
      flyTo(h.f);
    });
  }

  private geom() {
    const gap = 10, cw = (this.w - 3 * gap) / 4, top = 26, foot = 9;
    const room = this.h - top - foot, ph = Math.max(30, room * 0.5), eh = Math.max(12, room * 0.16);
    return { gap, cw, top, ph, ey: top + ph + 6, eh, ty: top + ph + eh + 12, th: Math.max(16, room - ph - eh - 12), X: (j: number) => j * (cw + gap) };
  }

  private at(j: number, e: number, v: number): [number, number] {
    const { cw, top, ph, X } = this.geom(), r = ranges()[j];
    return [X(j) + cw / 2 + (e / r.e) * (cw / 2), top + ph / 2 - (v / r.v) * (ph / 2)];
  }

  /** The column under the pointer and, over its phase plot, this truck's nearest sample within 10 px. */
  private nearest(): { j: number; f: number } | null {
    const m = this.hover, G = this.geom();
    if (!m || !sim.trucks.length || m.y < G.top || m.y > G.top + G.ph) return null;
    const j = Math.min(3, Math.floor(m.x / (G.cw + G.gap))), t = terms(sim.ep)[j];
    let best = 100, f = -1;
    for (let k = 0; k < t.e.length; k++) {
      const [x, y] = this.at(j, t.e[k], t.v[k]), d = (x - m.x) ** 2 + (y - m.y) ** 2;
      if (d < best) (best = d), (f = k);
    }
    return f < 0 ? null : { j, f };
  }

  /** Runs `paint` clipped to the box. */
  private clip(x: number, y: number, w: number, h: number, paint: () => void) {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    paint();
    g.restore();
  }

  /** The parts that hold still: wells, the torque corridor and the cloud of every sample. */
  private ground(th: Theme) {
    const G = this.geom(), { kp, kd } = sim.doc.machine;
    for (let j = 0; j < 4; j++) {
      const x0 = G.X(j), r = ranges()[j], lim = limit(j) * 1000, cx = x0 + G.cw / 2, cy = G.top + G.ph / 2, g = this.g;
      g.fillStyle = alpha(th.text, 0.035);
      g.fillRect(x0, G.top, G.cw, G.ph);
      this.clip(x0, G.top, G.cw, G.ph, () => {
        this.hair(cx, G.top, cx, G.top + G.ph, th.text, 0.16);
        this.hair(x0, cy, x0 + G.cw, cy, th.text, 0.16);
        const iso = (tau: number, v: number) => this.at(j, (tau + kd[j] * v) / kp[j], v);
        for (const s of [-1, 1]) {
          const a = iso(s * lim, -r.v), b = iso(s * lim, r.v), far = s < 0 ? x0 - 4 * G.cw : x0 + 5 * G.cw;
          g.beginPath();
          g.moveTo(...a);
          g.lineTo(...b);
          g.lineTo(far, b[1]);
          g.lineTo(far, a[1]);
          g.closePath();
          g.fillStyle = hatchPattern(g, alpha(th.alert, 0.16), this.dpr);
          g.fill();
          g.beginPath();
          g.moveTo(...a);
          g.lineTo(...b);
          g.strokeStyle = alpha(th.alert, 0.6);
          g.lineWidth = 1;
          g.setLineDash([3, 3]);
          g.stroke();
          g.setLineDash([]);
        }
        // coinciding samples are counted per cell, and a busier cell draws brighter
        const c = 1.5, nx = Math.ceil(G.cw / c), counts = new Map<number, number>();
        sim.trucks.forEach((_, ep) => {
          const t = terms(ep)[j];
          for (let k = 0; k < t.e.length; k++) {
            const [x, y] = this.at(j, t.e[k], t.v[k]), ix = Math.floor((x - x0) / c), iy = Math.floor((y - G.top) / c);
            if (ix < 0 || iy < 0 || ix >= nx || y > G.top + G.ph) continue;
            const key = (iy * nx + ix) * 2 + (Math.abs(t.u[k]) > 0.97 * limit(j) ? 1 : 0);
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
        });
        const paths = Array.from({ length: 12 }, () => new Path2D());
        for (const [key, n] of counts) {
          const cell = key >> 1, b = Math.min(5, Math.floor(Math.log2(n) * 1.2));
          paths[(key & 1) * 6 + b].rect(x0 + (cell % nx) * c, G.top + Math.floor(cell / nx) * c, c, c);
        }
        solid(g, () =>
          paths.forEach((p, k) => {
            g.fillStyle = alpha(k >= 6 ? th.alert : th.s2, 0.3 + 0.14 * (k % 6));
            g.fill(p);
          }),
        );
      });
      g.fillStyle = alpha(th.text, 0.035);
      g.fillRect(x0, G.ey, G.cw, G.eh);
      g.fillRect(x0, G.ty, G.cw, G.th);
    }
    this.label("e", G.X(0) + G.cw - 3, G.top + G.ph / 2 - 5, alpha(th.text, 0.5), 7, "right");
    this.label("ω", G.X(0) + G.cw / 2 + 4, G.top + 6, alpha(th.text, 0.5), 7);
  }

  protected draw(th: Theme) {
    if (!sim.trucks.length) return;
    const g = this.g, G = this.geom(), T = terms(sim.ep), n = T[0].e.length, now = Math.min(n - 1, sim.f), win = windows(hub.inspect), hot = this.nearest();
    this.layer("ground", `${sim.trucks.length}`, () => this.ground(th));
    const bars = 24, sw = G.cw - bars, step = sw / PAST, i0 = Math.max(0, now - PAST);
    for (let j = 0; j < 4; j++) {
      const t = T[j], r = ranges()[j], lim = limit(j), x0 = G.X(j), sat = Math.abs(t.u[now]) > 0.97 * lim;
      this.label(JOINTS[j], x0, 7, sat ? th.alert : th.text, 7.5, "left", 1, false, 600);
      const e = (t.e[now] * 180) / Math.PI;
      this.label(`${e < 0 ? "−" : "+"}${Math.abs(e).toFixed(1)}°`, x0 + G.cw, 7, sat ? th.alert : th.text, 8.5, "right", 0.95);
      this.label(sat ? "SATURATED" : `${Math.round((Math.abs(t.u[now]) / lim) * 100)}% OF LIMIT`, x0, 18, sat ? th.alert : alpha(th.text, 0.5), 6.5);

      this.clip(x0, G.top, G.cw, G.ph, () => {
        if (hub.inspect)
          for (const [t0, t1] of win) {
            const p = new Path2D(), a = Math.round(t0 / sim.doc.dt), b = Math.min(n - 1, Math.round(t1 / sim.doc.dt));
            for (let k = a; k <= b; k++) k === a ? p.moveTo(...this.at(j, t.e[k], t.v[k])) : p.lineTo(...this.at(j, t.e[k], t.v[k]));
            g.strokeStyle = alpha(sevTone(th, hub.inspect.severity), 0.5);
            g.lineWidth = 1;
            g.stroke(p);
          }
        g.lineWidth = 1.25;
        for (let k = Math.max(1, now - TRAIL + 1); k <= now; k++) {
          g.beginPath();
          g.moveTo(...this.at(j, t.e[k - 1], t.v[k - 1]));
          g.lineTo(...this.at(j, t.e[k], t.v[k]));
          g.strokeStyle = alpha(th.accent, 0.1 + 0.9 * (1 - (now - k) / TRAIL) ** 1.5);
          g.stroke();
        }
        g.lineWidth = 1;
      });
      // the head stays on the plot's edge when the state runs past its range
      const [hx, hy] = this.at(j, t.e[now], t.v[now]);
      const px = Math.max(x0 + 3, Math.min(x0 + G.cw - 3, hx)), py = Math.max(G.top + 3, Math.min(G.top + G.ph - 3, hy));
      g.fillStyle = sat ? th.alert : th.accent;
      g.fillRect(px - 2, py - 2, 4, 4);
      if (hot?.j === j) {
        const [mx, my] = this.at(j, t.e[hot.f], t.v[hot.f]);
        g.strokeStyle = th.accent;
        g.strokeRect(mx - 3.5, my - 3.5, 7, 7);
      }

      // the error, a bar per frame from the zero line
      const X = (k: number) => x0 + sw - (now - k) * step, ez = G.ey + G.eh / 2;
      const E = new Path2D(), S = new Path2D();
      for (let k = i0; k <= now; k++) {
        const v = Math.max(-1, Math.min(1, t.e[k] / r.e)) * (G.eh / 2);
        (Math.abs(t.u[k]) > 0.97 * lim ? S : E).rect(X(k) - step, Math.min(ez, ez - v), Math.max(0.6, step * 0.7), Math.max(0.6, Math.abs(v)));
      }
      g.fillStyle = alpha(th.text, 0.65);
      g.fill(E);
      g.fillStyle = th.alert;
      g.fill(S);

      // the terms, with P against D and the torque that remains
      const z = G.ty + G.th / 2, Y = (v: number) => z - Math.max(-1, Math.min(1, v / r.t)) * (G.th / 2 - 1);
      this.hair(x0, z, x0 + G.cw, z, th.text, 0.25);
      for (const s of [-1, 1]) this.hair(x0, Y(s * lim), x0 + sw, Y(s * lim), th.alert, 0.5, [2, 2]);
      const trace = (a: Float32Array, area = false) => {
        const p = new Path2D();
        if (area) p.moveTo(X(i0), z);
        for (let k = i0; k <= now; k++) k === i0 && !area ? p.moveTo(X(k), Y(a[k])) : p.lineTo(X(k), Y(a[k]));
        if (area) p.lineTo(X(now), z);
        return p;
      };
      for (const [a, c] of [[t.p, th.s3], [t.d, th.s4]] as [Float32Array, string][]) {
        g.fillStyle = alpha(c, 0.2);
        g.fill(trace(a, true));
        this.line(trace(a), c, 1, 0.75);
      }
      g.setLineDash([2, 2]);
      this.line(trace(t.i), th.s2, 1, 0.9);
      g.setLineDash([]);
      this.line(trace(t.u), th.s1, 1.25);
      this.hair(x0 + sw, G.ey, x0 + sw, G.ty + G.th, th.accent, 0.8);
      ([["P", t.p, th.s3], ["I", t.i, th.s2], ["D", t.d, th.s4]] as [string, Float32Array, string][]).forEach(([k, a, c], i) => {
        const bx = x0 + sw + 3 + i * 7, y = Y(a[now]);
        g.fillStyle = alpha(c, 0.12);
        g.fillRect(bx, G.ty, 5, G.th);
        // the integral is not part of the recorded torque, so its bar stays an outline
        if (k === "I") (g.strokeStyle = c), g.strokeRect(bx + 0.5, Math.min(z, y), 4, Math.abs(y - z));
        else (g.fillStyle = c), g.fillRect(bx, Math.min(z, y), 5, Math.max(1, Math.abs(y - z)));
        this.label(k, bx + 2.5, G.ty + G.th + 6, c, 6.5, "center", 0.9, true, 600);
      });
      this.label(j ? "" : `−${(PAST * sim.doc.dt).toFixed(0)}s`, x0, G.ty + G.th + 6, alpha(th.text, 0.45), 6.5);
    }
    this.card(th, hot);
  }

  private card(th: Theme, hot: { j: number; f: number } | null) {
    const m = this.hover, G = this.geom();
    if (!m) return hideCard(this);
    const j = Math.max(0, Math.min(3, Math.floor(m.x / (G.cw + G.gap)))), f = hot?.f ?? Math.min(sim.f, sim.trucks[sim.ep].frames.length - 1), t = terms(sim.ep)[j], fr = sim.trucks[sim.ep].frames[f];
    const kn = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(Math.round(v)).toLocaleString("en")} kN·m`, { kp, kd } = sim.doc.machine, rc = this.cv.getBoundingClientRect();
    showCard(this, {
      tone: Math.abs(t.u[f]) > 0.97 * limit(j) ? th.alert : th.text, chip: JOINTS[j], right: `${fr.t.toFixed(1)} s`, title: `${fr.phase[0].toUpperCase()}${fr.phase.slice(1)}${fr.pass >= 0 ? `, pass ${fr.pass + 1}` : ""}`,
      rows: [
        ["ERROR", `${((t.e[f] * 180) / Math.PI).toFixed(2)}°`], ["SPEED", `${((t.v[f] * 180) / Math.PI).toFixed(1)}°/s`],
        ["P", kn(t.p[f])], ["I (ASSUMED)", kn(t.i[f])], ["D", kn(t.d[f])], ["TORQUE", kn(t.u[f])], ["LIMIT", `±${limit(j).toLocaleString("en")} kN·m`],
        ["KP / KD", `${kp[j] / 1e6} / ${kd[j] / 1e6} MN·m`],
      ],
    }, rc.left + m.x, rc.top + m.y);
  }
}
