import { AxCanvas, alpha, capture, ambientLoop, ease, el, every, fmt, keys, pad, revealEase, seeded, toneColor, walk, type Listener, type ListenOpts, type Theme } from "./core";
import { hub } from "./hub";
import { heatColor } from "./meters";
import { decode } from "./motion";
import { cellAt, linear, niceTicks, rangeDrag, tickText } from "./scale";

/**
 * A lit band at (x, y, w, h): a faint wash with a 2px bar in the text ink on its left edge. While a ripple's one-shot
 * mark runs (`k` from 0 to 1), an outline grows 6px out from the band and fades.
 */
function litBand(g: CanvasRenderingContext2D, th: Theme, x: number, y: number, w: number, h: number, k: number | null) {
  x = Math.round(x);
  y = Math.round(y);
  w = Math.round(w);
  h = Math.round(h);
  g.fillStyle = alpha(th.text, 0.08);
  g.fillRect(x, y, w, h);
  g.fillStyle = th.text;
  g.fillRect(x, y, 2, h);
  if (k != null && k > 0) {
    const d = Math.round(6 * ease(k));
    g.strokeStyle = th.text;
    g.lineWidth = 1;
    g.globalAlpha = 0.7 * (1 - k);
    g.strokeRect(x - 0.5 - d, y - 0.5 - d, w + 1 + 2 * d, h + 1 + 2 * d);
    g.globalAlpha = 1;
  }
}

/**
 * Shared hover readout. It rewrites only when the hovered index changes. A hover plays as a chain: the view lights
 * the mark under the pointer at once, a short leader extends from the pointer toward the chip after 80 ms, and then
 * the chip appears and its values decode. Moving to another mark while the chip shows writes the new values
 * plainly, so a sweep does not flash scrambled digits. Leaving reverses the chain within 150 ms.
 */
class Chip {
  el = el("div", "ax-chip");
  private lead = el("i", "ax-chip__lead");
  private key = "";
  private timer = 0;

  constructor(host: HTMLElement) {
    host.append(this.el, this.lead);
  }

  show(key: string, x: number, y: number, w: number, build: (root: HTMLElement) => void) {
    const fresh = !this.el.classList.contains("is-on");
    if (key !== this.key) {
      this.key = key;
      this.el.replaceChildren();
      build(this.el);
      clearTimeout(this.timer);
      if (fresh) {
        const vals = [...this.el.querySelectorAll<HTMLElement>("b")].map((b) => [b, b.textContent ?? ""] as const);
        // a chip that is just appearing decodes its values once it shows
        this.timer = window.setTimeout(() => {
          if (this.key === key) for (const [b, t] of vals) (b.textContent = ""), decode(b, t, "0123456789");
        }, 150);
      }
    }
    this.el.classList.add("is-on");
    this.lead.classList.add("is-on");
    const cw = this.el.offsetWidth;
    const flip = x + 14 + cw > w;
    const left = flip ? x - 14 - cw : x + 14;
    this.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(y)}px)`;
    this.lead.classList.toggle("is-flip", flip);
    this.lead.style.translate = `${Math.round(flip ? x - 14 : x + 2)}px ${Math.round(y + 10)}px`;
  }

  hide() {
    if (!this.key) return;
    this.key = "";
    clearTimeout(this.timer);
    this.el.classList.remove("is-on");
    this.lead.classList.remove("is-on");
  }

  static row(root: HTMLElement, color: string, label: string, value: string) {
    const r = el("div", "ax-chip__r");
    const i = el("i");
    i.style.background = color;
    r.append(i, el("span", "", label), el("b", "", value));
    root.append(r);
  }
}

export interface LineData {
  /** One array of samples per line, all of the same length. */
  series: number[][];
  labels?: string[];
  /** Palette tones per line, such as `s1` or `warn`. */
  tones?: string[];
}

/** Fires `data` after every change to the plotted samples. */
export interface AxLine {
  addEventListener(type: "data", fn: Listener<AxLine, Event>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxLine, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * Multi-series line plot over sample index. Set `data`, or `push()` one sample per series to scroll the plot.
 * Attributes:
 * - `tones` ("s1,s2,s3") and `labels`, for data that does not name its own
 * - `min` / `max` to fix the y range, `threshold` for a dashed alert line
 * - `hatch` to fill under the first series, `strip` for a heat strip of the first series under the axis
 * - `xstep` for the sample spacing of x ticks, `tags` for end-value tags, `live` for pen heads on the newest samples
 * - `sample` to plot `series` random walks of `points` samples from `seed`. With `live` too, a new sample arrives
 *   every `period` seconds.
 */
export class AxLine extends AxCanvas {
  series: number[][] = [];
  labels: string[] = [];
  tones: string[] = [];
  window: [number, number] = [0, 1];
  private chip!: Chip;
  private stop2: (() => void) | null = null;
  /** How many samples right of its place the trace was drawn when the last slide began. */
  private off = 0;
  /** The values drawn when the last `data` change began, while the plot moves to the new ones. */
  private from: number[][] | null = null;
  private yFrom: [number, number] | null = null;
  private yTo: [number, number] | null = null;
  private ghostData: { values: number[]; label?: string } | null = null;
  /** The plot box and y range of the last draw, for `toClient()`. */
  private geo: { x: number; y: number; w: number; h: number; lo: number; hi: number } | null = null;

  protected setup() {
    this.tones = this.str("tones", "s1,s2,s3,s4").split(",");
    this.labels = this.str("labels", "CH 01,CH 02,CH 03,CH 04").split(",");
    if (this.hasAttribute("sample")) {
      const n = this.num("series", 3), pts = this.num("points", 160), seed = this.num("seed", 4);
      const rough = this.num("rough", 0.08);
      this.series = Array.from({ length: n }, (_, i) => walk(pts, seed + i * 17, 0.5 + (i - 1) * 0.08, 0.2, rough + i * 0.015));
    }
    this.chip = new Chip(this);
  }

  get data(): LineData {
    return { series: this.series, labels: this.labels, tones: this.tones };
  }

  set data(d: LineData) {
    const old = this.shown();
    this.series = d.series;
    if (d.labels) this.labels = d.labels;
    if (d.tones) this.tones = d.tones;
    // a new dataset with as many series and samples morphs from the values on screen
    const same = old.length === d.series.length && old.every((s, i) => s.length === d.series[i].length && s.length > 1);
    this.from = same ? old : null;
    this.off = 0;
    if (same) this.tween("data", 350);
    this.changed();
  }

  /**
   * Appends `values`, one per series, and drops each series' oldest sample. The trace slides left by one sample
   * while the pen head at the right edge draws the newest segment.
   */
  push(values: number[]) {
    this.off = Math.min(3, this.slid() + 1);
    this.from = null;
    this.series.forEach((s, i) => {
      s.push(values[i]);
      s.shift();
    });
    this.tween("slide", 180);
    this.changed();
  }

  /**
   * A faint trace drawn across the plot's window under the series, such as the trend of a record that another view
   * links to, with an optional label. When a ripple reaches the plot, the trace draws on from the left.
   */
  get ghost() {
    return this.ghostData;
  }

  set ghost(g: { values: number[]; label?: string } | null) {
    this.ghostData = g && g.values.length > 1 ? g : null;
    this.invalidate();
  }

  /** The viewport point at fraction `fx` across the plot's window and value `v`, or null before the first draw. */
  toClient(fx: number, v: number) {
    const G = this.geo;
    if (!G) return null;
    const r = this.cv.getBoundingClientRect();
    return { x: r.left + G.x + fx * G.w, y: r.top + G.y + G.h - ((v - G.lo) / (G.hi - G.lo)) * G.h };
  }

  /** How many samples right of its place the trace is drawn now. */
  private slid() {
    return this.off * (1 - this.eased("slide"));
  }

  /** The values as drawn now, partway through a `data` change or equal to the data. */
  private shown(): number[][] {
    const F = this.from, e = this.eased("data");
    if (!F || e >= 1) return this.series;
    return this.series.map((s, si) => s.map((v, i) => F[si][i] + (v - F[si][i]) * e));
  }

  /**
   * The y range for data spanning `lo` to `hi`, rounded out to tick steps. The current range stays while the data
   * fills most of it, so the axis rescales only now and then, and then glides to the new range.
   */
  private yRange(lo: number, hi: number, ticks: number): [number, number] {
    const cur = this.yTo;
    if (cur && lo >= cur[0] && hi <= cur[1] && hi - lo >= (cur[1] - cur[0]) * 0.55) return this.yNow();
    const pad = (hi - lo) * 0.12 || 0.1;
    const t = niceTicks(lo - pad, hi + pad, ticks * 2);
    const step = t[1] - t[0] || pad;
    const next: [number, number] = [Math.floor((lo - pad) / step) * step, Math.ceil((hi + pad) / step) * step];
    if (cur && next[0] === cur[0] && next[1] === cur[1]) return this.yNow();
    this.yFrom = cur ? this.yNow() : next;
    this.yTo = next;
    if (cur) this.tween("y", 400);
    return this.yNow();
  }

  private yNow(): [number, number] {
    const a = this.yFrom!, b = this.yTo!, e = this.eased("y");
    return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
  }

  private changed() {
    this.invalidate();
    this.dispatchEvent(new Event("data"));
  }

  protected describe() {
    const n = this.series[0]?.length ?? 0;
    if (!n) return "Line plot, no data";
    const last = this.series.map((s, i) => `${this.labels[i] ?? `series ${i + 1}`} ${s[n - 1].toFixed(2)}`);
    return `Line plot of ${this.series.length} series over ${n} samples. Latest: ${last.join(", ")}`;
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const r = seeded(this.num("seed", 4) + 99);
    const vel = this.series.map(() => 0);
    this.stop2 = every(this.num("period", 0.5), () => {
      this.push(
        this.series.map((s, i) => {
          const last = s[s.length - 1];
          vel[i] = vel[i] * 0.8 + (r() - 0.5) * (0.09 + i * 0.02);
          let nv = last + vel[i] + (0.5 + (i - 1) * 0.08 - last) * 0.05;
          if (nv > 0.97 || nv < 0.03) (vel[i] = -vel[i]), (nv = last + vel[i]);
          return nv;
        }),
      );
    });
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  setWindow(a: number, b: number) {
    this.window = [a, b];
    this.invalidate();
  }

  private drawGhost(th: Theme, P: { x: number; y: number; w: number; h: number }, Y: (v: number) => number) {
    const gd = this.ghost!;
    const g = this.g;
    const v = gd.values;
    // a ripple draws the trace on from the left with a white pen point at its head
    const k = this.since(hub.reached(this), 420, "ghost");
    const e = k == null ? 1 : ease(k);
    const last = (v.length - 1) * e;
    const at = (i: number) => ({ x: P.x + (i / (v.length - 1)) * P.w, y: Y(v[Math.floor(i)] + (v[Math.min(v.length - 1, Math.floor(i) + 1)] - v[Math.floor(i)]) * (i % 1)) });
    const p = new Path2D();
    for (let i = 0; i <= Math.floor(last); i++) (i ? p.lineTo : p.moveTo).call(p, at(i).x, at(i).y);
    const head = at(last);
    p.lineTo(head.x, head.y);
    g.setLineDash([4, 2]);
    g.lineWidth = 1.25;
    g.strokeStyle = th.text;
    g.globalAlpha = 0.7;
    g.stroke(p);
    g.setLineDash([]);
    g.globalAlpha = 1;
    if (k != null && k < 1) {
      g.fillStyle = th.text;
      g.fillRect(head.x - 2, head.y - 2, 4, 4);
    }
    if (k == null && gd.label) {
      const y0 = at(0).y;
      const ly = y0 < P.y + 14 ? y0 + 9 : y0 - 8;
      g.font = `600 ${this.fs(7.5)}px ${th.mono}`;
      const w = g.measureText(gd.label).width + 6;
      g.fillStyle = alpha(th.void, 0.8);
      g.fillRect(P.x + 2, ly - 5.5, w, 11);
      g.fillStyle = th.text;
      g.textBaseline = "middle";
      g.textAlign = "left";
      g.fillText(gd.label, P.x + 5, ly + 0.5);
    }
  }

  protected arrive = "own" as const;

  protected draw(th: Theme) {
    const g = this.g;
    const strip = this.hasAttribute("strip");
    // on arrival the plot draws on from the left behind a pen head
    const ar = this.arrival();
    const re = ar == null ? 1 : revealEase(ar, this.store.s);
    const right = this.hasAttribute("tags") ? 40 : 6;
    const P = { x: 30, y: 6, w: this.w - 30 - right, h: this.h - 6 - 16 - (strip ? 12 : 0) };
    const S = this.shown();
    if (P.w < 10 || P.h < 10 || !S.length || S[0].length < 2) return;
    const n = S[0].length;
    const i0 = Math.floor(this.window[0] * (n - 1)), i1 = Math.max(i0 + 2, Math.ceil(this.window[1] * (n - 1)));
    let lo = this.num("min", NaN), hi = this.num("max", NaN);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = Infinity;
      hi = -Infinity;
      for (const s of S) for (let i = i0; i <= i1; i++) (lo = Math.min(lo, s[i])), (hi = Math.max(hi, s[i]));
      [lo, hi] = this.yRange(lo, hi, Math.max(2, Math.round(P.h / 34)));
    }
    const X = linear([i0, i1], [P.x, P.x + P.w]);
    const Y = (v: number) => P.y + P.h - ((v - lo) / (hi - lo)) * P.h;
    this.geo = { ...P, lo, hi };
    const ra = 0.25 + th.rules * 0.5;
    // the axes stay put while the samples slide under them, so sample i draws at X(i + off)
    const off = this.slid();
    const j0 = Math.max(0, Math.floor(i0 - off));
    // the value under the right edge, between the last two samples while a new one slides in
    const at = (s: number[], k: number) => {
      const a = Math.max(0, Math.floor(k)), b = Math.min(n - 1, a + 1);
      return s[a] + (s[b] - s[a]) * (k - a);
    };

    const yt = niceTicks(lo, hi, Math.max(2, Math.round(P.h / 34)));
    const ystep = yt[1] - yt[0] || 1;
    for (const v of yt) {
      const y = Math.round(Y(v));
      if (y < P.y - 1 || y > P.y + P.h + 1) continue;
      this.hair(P.x, y, P.x + P.w, y, th.line, ra * 0.9);
      this.label(tickText(v, ystep), P.x - 5, y, th.text, 8, "right", 0.66);
    }
    const xstep = this.num("xstep", 8);
    for (let i = Math.ceil(i0 / xstep) * xstep; i <= i1; i += xstep) {
      const x = X(i);
      const major = i % (xstep * 4) === 0;
      this.hair(x, P.y, x, P.y + P.h, th.line, major ? ra : ra * 0.45);
      this.hair(x, P.y + P.h, x, P.y + P.h + 3, th.text, 0.35);
      this.label(pad(i, 3), x, P.y + P.h + 9, th.text, 8, "center", major ? 0.8 : 0.66);
    }
    this.hair(P.x, P.y, P.x, P.y + P.h, th.text, 0.25);
    this.hair(P.x, P.y + P.h, P.x + P.w, P.y + P.h, th.text, 0.25);

    g.save();
    g.beginPath();
    g.rect(P.x, P.y - 4, P.w * re, P.h + 8);
    g.clip();
    S.forEach((s, si) => {
      const color = toneColor(this.tones[si] || "s1", th);
      const p = new Path2D();
      for (let i = j0; i <= i1; i++) (i === j0 ? p.moveTo : p.lineTo).call(p, X(i + off), Y(s[i]));
      if (th.hatch !== "off" && (this.hasAttribute("hatch") || th.hatch === "all" || (si === 0 && th.hatch === "first"))) {
        const area = new Path2D(p);
        area.lineTo(X(i1 + off), P.y + P.h);
        area.lineTo(X(j0 + off), P.y + P.h);
        area.closePath();
        // print palettes screen the area in halftone instead of hatching it
        if (th.print) g.fillStyle = alpha(color, si === 0 ? 0.3 : 0.15);
        else {
          g.fillStyle = hatchPattern(g, color, this.dpr);
          g.globalAlpha = si === 0 ? 0.5 : 0.26;
        }
        g.fill(area);
        g.globalAlpha = 1;
      }
      this.line(p, color, si === 0 ? 1.4 : 1.15);
    });
    if (this.ghostData) this.drawGhost(th, P, Y);
    g.restore();

    // live heads: the newest sample of each series as a pen point, so an arriving sample reads as the pen moving
    if (re >= 1 && this.store.s.heads && this.hasAttribute("live") && this.store.s.live && i1 === n - 1) {
      S.forEach((s, si) => {
        const x = X(i1), y = Y(at(s, i1 - off));
        g.fillStyle = alpha(th.void, 0.9);
        g.fillRect(x - 3.5, y - 3.5, 7, 7);
        g.fillStyle = si === 0 ? th.text : toneColor(this.tones[si] || "s1", th);
        g.fillRect(x - 2, y - 2, 4, 4);
      });
    }

    const thr = this.num("threshold", NaN);
    if (Number.isFinite(thr) && thr > lo && thr < hi) {
      const y = Math.round(Y(thr));
      this.hair(P.x, y, P.x + P.w, y, th.alert, 0.8, [3, 3]);
      this.label(`THR ${thr.toFixed(2)}`, P.x + 4, y - 6, th.alert, 7.5, "left", 0.9, false, 600);
    }

    if (strip) {
      const sy = P.y + P.h + 19, sh = 6;
      const s = S[0];
      const cw = P.w / (i1 - i0 + 1);
      g.save();
      g.beginPath();
      g.rect(P.x, sy, P.w * re, sh);
      g.clip();
      for (let i = j0; i <= i1; i++) {
        g.fillStyle = heatColor(s[i], this.tones[0]);
        g.fillRect(P.x + (i - i0 + off) * cw, sy, Math.max(1, cw - 1), sh);
      }
      g.restore();
    }

    if (re >= 1 && this.hasAttribute("tags")) {
      // the tag rides with its pen head and shows the sample nearest the right edge, so its number changes once
      const k = Math.max(0, Math.round(i1 - off));
      const tags = S.map((s, si) => ({ y: Y(at(s, i1 - off)), v: s[k], c: toneColor(this.tones[si] || "s1", th) })).sort((a, b) => a.y - b.y);
      for (let k = 1; k < tags.length; k++) tags[k].y = Math.max(tags[k].y, tags[k - 1].y + 12);
      for (const t of tags) {
        const y = Math.round(t.y);
        g.fillStyle = t.c;
        g.fillRect(P.x + P.w + 3, y - 4, 2, 8);
        this.label(t.v.toFixed(2), P.x + P.w + 8, y, t.c, 8.5, "left", 1);
      }
    }

    // the plot and its furniture stop at the reveal edge, where a pen head rides the first series
    if (re < 1) {
      const x = P.x + P.w * re, k = Math.max(0, Math.min(n - 1, i0 + re * (i1 - i0) - off));
      g.clearRect(x, 0, this.w - x + 1, this.h);
      const y = Y(at(S[0], k));
      g.fillStyle = alpha(th.void, 0.9);
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      g.fillStyle = th.text;
      g.fillRect(x - 2, y - 2, 4, 4);
    }

    const h = this.hover;
    if (h && h.x >= P.x && h.x <= P.x + P.w && h.y >= P.y && h.y <= P.y + P.h) {
      const i = Math.max(0, Math.min(n - 1, Math.round(i0 + ((h.x - P.x) / P.w) * (i1 - i0) - off)));
      const x = X(i + off);
      this.hair(x, P.y, x, P.y + P.h, th.text, 0.6);
      S.forEach((s, si) => {
        const c = toneColor(this.tones[si] || "s1", th);
        g.fillStyle = th.void;
        g.fillRect(x - 3, Y(s[i]) - 3, 6, 6);
        g.strokeStyle = c;
        g.lineWidth = 1.5;
        g.strokeRect(x - 2.5, Y(s[i]) - 2.5, 5, 5);
      });
      const lx = Math.round(x);
      g.fillStyle = th.text;
      g.fillRect(lx - 12, P.y + P.h + 1, 24, 11);
      this.label(pad(i, 3), lx, P.y + P.h + 6.5, th.void, 8, "center", 1, true, 700);
      this.chip.show(`${i}:${this.series[0][i]}`, h.x, h.y - 10, this.w, (root) => {
        root.append(el("div", "ax-chip__h", `T ${pad(i, 3)}`));
        this.series.forEach((s, si) => Chip.row(root, toneColor(this.tones[si] || "s1", th), this.labels[si] || `S${si + 1}`, s[i].toFixed(3)));
      });
    } else this.chip.hide();
  }
}

const hatchCache = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

/** A 7px diagonal hatch in `color`, drawn once per context, color and pixel ratio and cached as a pattern. */
export function hatchPattern(g: CanvasRenderingContext2D, color: string, dpr: number): CanvasPattern | string {
  let m = hatchCache.get(g);
  if (!m) hatchCache.set(g, (m = new Map()));
  const key = `${color}:${dpr}`;
  const hit = m.get(key);
  if (hit) return hit;
  const s = Math.round(7 * dpr);
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const x = c.getContext("2d")!;
  x.strokeStyle = alpha(color, 0.34);
  x.lineWidth = Math.max(1, dpr * 0.75);
  x.beginPath();
  x.moveTo(-1, s + 1);
  x.lineTo(s + 1, -1);
  x.moveTo(-1, 1);
  x.lineTo(1, -1);
  x.moveTo(s - 1, s + 1);
  x.lineTo(s + 1, s - 1);
  x.stroke();
  const p = g.createPattern(c, "repeat");
  if (!p) return color;
  p.setTransform(new DOMMatrix().scale(1 / dpr));
  m.set(key, p);
  return p;
}

/** Fires `brush` with the window as two 0-1 fractions while the brush moves. */
export interface AxTrack {
  addEventListener(type: "brush", fn: Listener<AxTrack, CustomEvent<[number, number]>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxTrack, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * Overview track with a brush window. `for` names an `ax-line` by id; the track draws its first series and sets
 * that plot's window while the brush is dragged.
 */
export class AxTrack extends AxCanvas {
  private a = 0.55;
  private b = 1;
  private target: AxLine | null = null;

  protected setup() {
    this.a = this.num("from", 0.55);
    this.b = this.num("to", 1);
    let grab = 0;
    rangeDrag(this.cv, {
      at: (e) => {
        const r = this.cv.getBoundingClientRect();
        return Math.min(1, Math.max(0, (e.clientX - r.left - 4) / (r.width - 8)));
      },
      edges: () => [this.a, this.b],
      grab: () => 6 / this.w,
      // a press outside the window centers the window there and then moves it
      start: (mode, x) => {
        if (mode === "new") {
          const span = this.b - this.a;
          this.a = Math.max(0, Math.min(1 - span, x - span / 2));
          this.b = this.a + span;
        }
        grab = x - this.a;
        this.push();
        return mode === "new" ? "move" : mode;
      },
      drag: (mode, _x0, x) => {
        if (mode === "l") this.a = Math.min(x, this.b - 0.04);
        else if (mode === "r") this.b = Math.max(x, this.a + 0.04);
        else {
          const span = this.b - this.a;
          this.a = Math.max(0, Math.min(1 - span, x - grab));
          this.b = this.a + span;
        }
        this.push();
      },
      cursors: { l: "ew-resize", r: "ew-resize", move: "grab", new: "grab" },
      prevent: true,
    });
    // arrows move the window and shift-arrows move its right edge
    const nudge = (d: number) => (e: KeyboardEvent) => {
      if (e.shiftKey) this.b = Math.min(1, Math.max(this.a + 0.04, this.b + d));
      else {
        const span = this.b - this.a;
        this.a = Math.max(0, Math.min(1 - span, this.a + d));
        this.b = this.a + span;
      }
      this.push();
    };
    keys(this, { ArrowLeft: nudge(-0.02), ArrowRight: nudge(0.02) });
  }

  protected describe() {
    return `Overview, window from ${Math.round(this.a * 100)}% to ${Math.round(this.b * 100)}%`;
  }

  protected connected() {
    super.connected();
    requestAnimationFrame(() => {
      this.target = document.getElementById(this.str("for")) as AxLine | null;
      this.target?.addEventListener("data", () => this.invalidate());
      this.push();
    });
  }

  private push() {
    this.target?.setWindow(this.a, this.b);
    this.invalidate();
    this.dispatchEvent(new CustomEvent("brush", { detail: [this.a, this.b], bubbles: true }));
  }

  protected draw(th: Theme) {
    const s = this.target?.series[0];
    if (!s) return;
    const g = this.g;
    const x0 = 4, w = this.w - 8, h = this.h;
    const n = s.length;
    const X = (i: number) => x0 + (i / (n - 1)) * w;
    const Y = (v: number) => h - 3 - v * (h - 8);
    const p = new Path2D();
    s.forEach((v, i) => (i ? p.lineTo(X(i), Y(v)) : p.moveTo(X(i), Y(v))));
    const area = new Path2D(p);
    area.lineTo(X(n - 1), h);
    area.lineTo(x0, h);
    g.fillStyle = alpha(th.s1, 0.1);
    g.fill(area);
    this.line(p, alpha(th.s1, 0.7), 1, 1);
    for (let i = 0; i < n; i += 8) this.hair(X(i), h - 3, X(i), h, th.text, 0.3);
    const ax = x0 + this.a * w, bx = x0 + this.b * w;
    g.fillStyle = alpha(th.void, 0.62);
    g.fillRect(0, 0, ax, h);
    g.fillRect(bx, 0, this.w - bx, h);
    g.fillStyle = alpha(th.accent, 0.08);
    g.fillRect(ax, 0, bx - ax, h);
    this.hair(ax, 0, bx, 0, th.accent, 0.9);
    this.hair(ax, h - 1, bx, h - 1, th.accent, 0.9);
    for (const x of [ax, bx]) {
      g.fillStyle = th.accent;
      g.fillRect(x - 1.5, 0, 3, h);
      g.fillStyle = th.void;
      g.fillRect(x - 0.5, h / 2 - 4, 1, 8);
    }
    this.label(`${pad(Math.round(this.a * (n - 1)), 3)}–${pad(Math.round(this.b * (n - 1)), 3)}`, bx - 6, 8, th.accent, 8, "right", 1);
  }
}

/**
 * A histogram drawn as stacks of 2px segments, from `data`: one 0-1 height per bin. A new `data` of the same length
 * moves each bin to its new height, and a growing bin lights its new segments bottom-up with a white leading edge.
 * Hover reads one bin. Attributes:
 * - `tone`, and `measure` for the hover label
 * - `step` and `every` to number the bins, `prefix` to label them as names instead of ranges
 * - `sample` for `bins` bins of a two-peak distribution from `seed`. With `live`, the peaks wander and trade mass.
 */
export class AxBars extends AxCanvas {
  values: number[] = [];
  private chip!: Chip;
  private stop2: (() => void) | null = null;
  /** The heights drawn when the last change began. */
  private from: number[] | null = null;
  /** The peak marker's bin when the last change began, fractional while it slides. */
  private peakFrom = -1;
  /** Peak centers, widths and heights of the sample distribution, and a slow noise per bin. */
  private mix = { m: [0, 0], w: [0.012, 0.02], a: [0.85, 0.55], noise: [] as number[] };

  protected setup() {
    if (this.hasAttribute("sample")) {
      const n = this.num("bins", 32);
      const r = seeded(this.num("seed", 21));
      this.mix.m = [0.3 + r() * 0.15, 0.62 + r() * 0.15];
      this.mix.noise = Array.from({ length: n }, () => r() * 0.08);
      this.values = this.mixture();
    }
    this.chip = new Chip(this);
  }

  private mixture() {
    const { m, w, a, noise } = this.mix;
    const n = noise.length;
    return noise.map((z, i) => {
      const x = i / (n - 1);
      return Math.max(0.03, Math.min(1, Math.exp(-((x - m[0]) ** 2) / w[0]) * a[0] + Math.exp(-((x - m[1]) ** 2) / w[1]) * a[1] + z));
    });
  }

  get data(): number[] {
    return this.values;
  }

  set data(values: number[]) {
    const old = this.shown();
    this.peakFrom = this.values.length ? this.peakAt() : -1;
    this.values = values;
    this.from = old.length === values.length ? old.slice() : null;
    if (this.from) this.tween("data", 250);
    else this.invalidate();
  }

  /** Where the peak marker is drawn now: on the highest bin, or sliding toward it from the last peak. */
  private peakAt() {
    const to = this.values.indexOf(Math.max(...this.values));
    if (this.peakFrom < 0) return to;
    return this.peakFrom + (to - this.peakFrom) * this.eased("data");
  }

  /** The heights as drawn now. */
  private shown(): number[] {
    const F = this.from, e = this.eased("data");
    if (!F || e >= 1) return this.values;
    return this.values.map((v, i) => F[i] + (v - F[i]) * e);
  }

  protected describe() {
    if (!this.values.length) return "Histogram, no data";
    const peak = this.values.indexOf(Math.max(...this.values));
    return `Histogram of ${this.values.length} bins, highest at bin ${peak + 1}`;
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    // the peaks walk and trade height, so the whole distribution drifts instead of one bin at a time
    const walk = (v: number, step: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v + (Math.random() - 0.5) * step));
    this.stop2 = every(1.4, () => {
      const x = this.mix;
      x.m = [walk(x.m[0], 0.06, 0.2, 0.48), walk(x.m[1], 0.06, 0.55, 0.85)];
      x.w = [walk(x.w[0], 0.004, 0.006, 0.02), walk(x.w[1], 0.005, 0.01, 0.03)];
      const t = walk(x.a[0], 0.16, 0.5, 0.95);
      x.a = [t, Math.min(0.9, Math.max(0.35, 1.4 - t))];
      x.noise = x.noise.map((z) => z * 0.7 + Math.random() * 0.024);
      this.data = this.mixture();
    }, 0.3);
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  protected arrive = "own" as const;

  protected draw(th: Theme) {
    const g = this.g;
    const P = { x: 26, y: 6, w: this.w - 30, h: this.h - 22 };
    // on arrival the bins rise one after another from the left, each over 60% of the reveal
    const ar = this.arrival();
    const n = this.values.length;
    const V = ar == null ? this.shown() : this.shown().map((v, i) => v * revealEase((ar - (0.4 * i) / Math.max(1, n - 1)) / 0.6, this.store.s));
    const color = toneColor(this.str("tone", "s1"), th);
    const ra = 0.25 + th.rules * 0.5;
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      const y = P.y + P.h - v * P.h;
      this.hair(P.x, y, P.x + P.w, y, th.line, v === 0 ? 1 : ra * 0.8);
      this.label(String(Math.round(v * 100)), P.x - 5, y, th.text, 8, "right", 0.66);
    }
    const cw = P.w / n;
    const bw = Math.max(1, Math.floor(cw - Math.max(1, cw * 0.25)));
    const hi = this.hover && this.hover.x > P.x && this.hover.x < P.x + P.w ? Math.floor((this.hover.x - P.x) / cw) : -1;
    const F = this.progress("data") < 1 ? this.from : null;
    const step = this.num("step", 4), every = this.num("every", 4);
    V.forEach((v, i) => {
      const x = Math.round(P.x + i * cw + (cw - bw) / 2);
      const segs = Math.floor((v * P.h) / 3);
      // segments above the old level light white at the leading edge while the bin grows
      const lead = F ? Math.max(Math.floor((F[i] * P.h) / 3), segs - 2) : segs;
      g.fillStyle = i === hi ? th.text : color;
      g.globalAlpha = i === hi ? 1 : th.fill === "graded" ? 0.3 + 0.6 * v : 0.85;
      for (let s = 0; s < Math.min(segs, lead); s++) g.fillRect(x, P.y + P.h - (s + 1) * 3 + 1, bw, 2);
      g.globalAlpha = 1;
      if (lead < segs) {
        g.fillStyle = th.text;
        for (let s = lead; s < segs; s++) g.fillRect(x, P.y + P.h - (s + 1) * 3 + 1, bw, 2);
      }
      if (segs > 0) {
        g.fillStyle = i === hi ? th.text : color;
        g.fillRect(x, P.y + P.h - segs * 3 - 2, bw, 1.5);
      }
      if (i % every === 0) this.label((this.str("prefix") || "") + pad(i * step, step === 1 ? 2 : 3), x + bw / 2, this.h - 7, th.text, 8, "center", 0.66);
    });
    // the axes stop just past the newest rising bin
    if (ar != null) {
      const x = Math.round(P.x + Math.min(1, ar / 0.4) * P.w + cw);
      g.clearRect(x, 0, this.w - x + 1, this.h);
    }
    // the peak marker slides from the old peak bin to the new one, riding the tops of the bins it passes
    if (n && ar == null) {
      const pk = this.peakAt();
      const a = Math.floor(pk), b = Math.min(n - 1, a + 1);
      const v = V[a] + (V[b] - V[a]) * (pk - a);
      const x = Math.round(P.x + pk * cw + (cw - bw) / 2), y = P.y + P.h - Math.floor((v * P.h) / 3) * 3 - 2;
      g.fillStyle = th.s4;
      g.fillRect(x, y, bw, 1.5);
      g.fillRect(x + Math.floor(bw / 2), y - 5, 1, 4);
    }
    if (hi >= 0 && this.hover) {
      this.chip.show(String(hi), this.hover.x, this.hover.y - 10, this.w, (root) => {
        root.append(el("div", "ax-chip__h", this.hasAttribute("prefix") ? `${this.str("prefix")}${pad(hi * step, 2)}` : `BIN ${pad(hi * step, 3)}\u2013${pad(hi * step + step - 1, 3)}`));
        Chip.row(root, color, this.str("measure", "Count").toUpperCase(), this.hasAttribute("measure") ? this.values[hi].toFixed(3) : fmt(this.values[hi] * 4096));
      });
    } else this.chip.hide();
  }
}

/**
 * A grid of cell values that morphs from the values drawn last to new data. `start()` snapshots the cells as they
 * stand at progress `e` of the running morph, so a change during a morph retargets from there instead of from the old
 * data. The caller keeps the clock and passes the morph's progress to `at()` on each frame. With `map`, values are
 * interpolated after the mapping, such as a square root that lifts small weights.
 */
export class CellMorph {
  private from: Float32Array | null = null;
  private to: number[][] = [];
  private cols = 0;

  constructor(private map: (v: number) => number = (v) => v) {}

  /** Starts a morph from `prev` to `next`. A change of shape, or `cut`, lands on `next` at once. */
  start(prev: number[][], next: number[][], e: number, cut = false) {
    const R = next.length, C = next[0]?.length ?? 0;
    let snap: Float32Array | null = null;
    if (!cut && R && prev.length === R && prev[0]?.length === C) {
      snap = new Float32Array(R * C);
      const mid = this.from && this.to === prev;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) snap[r * C + c] = mid ? this.at(r, c, e) : this.map(prev[r][c]);
    }
    this.from = snap;
    this.to = next;
    this.cols = C;
  }

  /** Drops the starting values, once the morph has ended or the data has changed in place. */
  settle() {
    this.from = null;
  }

  /** The mapped value of cell (`r`, `c`) at progress `e` from 0 to 1. */
  at(r: number, c: number, e: number) {
    const v = this.map(this.to[r][c]);
    if (!this.from || e >= 1) return v;
    const f = this.from[r * this.cols + c];
    return f + (v - f) * e;
  }
}

export interface HeatData {
  /** Rows of 0-1 values, all of the same length. */
  cells: number[][];
  rows?: string[];
}

/**
 * A row x column matrix of 0-1 values with labelled axes, from `data`. Replacing `data` with a matrix of the same shape
 * morphs every cell from where it stands to its new value over 180 ms. `push()` rolls in a new column: the field
 * slides left by one column, and the new column arrives lifted toward the text ink and steps down to its values.
 * Attributes:
 * - `tone`, and `labels` for the row names when the data has none
 * - `sample` for `rows` x `cols` waves from `seed`, rolling in a new column every `period` seconds with `live`
 */
export class AxHeat extends AxCanvas {
  cells: number[][] = [];
  rowLabels: string[] = [];
  private litRows: number[] = [];
  private chip!: Chip;
  private stop2: (() => void) | null = null;
  private t = 0;
  /** How many columns right of its place the field was drawn when the last slide began. */
  private off = 0;
  /** The column dropped by the last push, drawn at the left edge while the field slides. */
  private gone: number[] = [];
  private morph = new CellMorph();

  protected setup() {
    const rows = this.num("rows", 8), cols = this.num("cols", 24);
    this.rowLabels = this.hasAttribute("labels") ? this.str("labels").split(",") : Array.from({ length: rows }, (_, i) => `CH ${pad(i + 1, 2)}`);
    if (this.hasAttribute("sample")) {
      const r = seeded(this.num("seed", 5));
      const ph = Array.from({ length: rows }, () => r() * 6);
      this.cells = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => this.sample(x, y, ph[y], r())));
      this.t = cols;
    }
    this.chip = new Chip(this);
  }

  get data(): HeatData {
    return { cells: this.cells, rows: this.rowLabels };
  }

  set data(d: HeatData) {
    this.morph.start(this.cells, d.cells, revealEase(this.progress("morph"), this.store.s));
    this.cells = d.cells;
    if (d.rows) this.rowLabels = d.rows;
    this.tween("morph", 180);
  }

  /** Rows drawn lit, with an outline and a full-strength label, such as the rows of records hovered elsewhere. */
  get lit() {
    return this.litRows;
  }

  set lit(rows: number[]) {
    this.litRows = rows;
    this.invalidate();
  }

  private box() {
    return { x: 38, y: 2, w: this.w - 40, h: this.h - 16 };
  }

  /** The viewport point at the left edge of row `y`'s cells, and the row's height `h`. */
  rowPoint(y: number) {
    const P = this.box(), r = this.cv.getBoundingClientRect(), h = P.h / Math.max(1, this.cells.length);
    return { x: r.left + P.x, y: r.top + P.y + (y + 0.5) * h, h };
  }

  /** Appends `column`, one value per row, and drops the oldest column. */
  push(column: number[]) {
    this.off = Math.min(2, this.off * (1 - this.eased("slide")) + 1);
    this.gone = this.cells.map((row) => row[0]);
    this.morph.settle();
    this.cells.forEach((row, y) => {
      row.shift();
      row.push(column[y]);
    });
    this.tween("slide", 220);
    this.tween("arrive", 360);
  }

  protected describe() {
    if (!this.cells.length) return "Heat map, no data";
    let best = [0, 0];
    this.cells.forEach((row, y) => row.forEach((v, x) => v > this.cells[best[0]][best[1]] && (best = [y, x])));
    const [y, x] = best;
    return `Heat map of ${this.cells.length} rows by ${this.cells[0].length} columns, highest ${this.cells[y][x].toFixed(2)} in ${this.rowLabels[y] ?? `row ${y + 1}`} column ${x + 1}`;
  }

  private sample(x: number, y: number, ph: number, n: number) {
    const v = 0.45 + 0.3 * Math.sin(x / 3.1 + ph) * Math.cos(y / 2.3 + x / 9) + (n - 0.5) * 0.35;
    return Math.max(0, Math.min(1, v));
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop2 = every(this.num("period", 1.5), () => {
      this.t++;
      this.push(this.cells.map((_, y) => this.sample(this.t, y, y * 0.7, Math.random())));
    });
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  protected draw(th: Theme) {
    const g = this.g;
    if (!this.cells.length || !this.cells[0].length) return;
    const rows = this.cells.length, cols = this.cells[0].length;
    const P = this.box();
    const cw = P.w / cols, ch = P.h / rows;
    const tone = this.str("tone", "s1");
    const hit = cellAt({ x: P.x, y: P.y, cw, ch, cols, rows }, this.hover);
    const hx = hit?.col ?? -1, hy = hit?.row ?? -1;
    // the field slides by whole pixels so the 1px gaps between cells stay even
    const dx = Math.round(this.off * (1 - this.eased("slide")) * cw);
    // the newest column arrives lifted toward the text ink and steps down to its values in three steps
    const lift = 1 - Math.floor(this.progress("arrive") * 3) / 3;
    // on arrival the columns land one after another from the left
    const ar = this.arrival();
    const m = revealEase(this.progress("morph"), this.store.s);
    if (m >= 1) this.morph.settle();
    g.save();
    g.beginPath();
    g.rect(P.x, P.y, P.w, P.h);
    g.clip();
    for (let y = 0; y < rows; y++) {
      for (let x = dx > 0 ? -1 : 0; x < cols; x++) {
        const v = x < 0 ? this.gone[y] ?? 0 : m < 1 ? this.morph.at(y, x, m) : this.cells[y][x];
        // cell edges are rounded separately so every gap is exactly 1px wide
        const cx = Math.round(P.x + x * cw) + dx, cy = Math.round(P.y + y * ch);
        const w = Math.max(1, Math.round(P.x + (x + 1) * cw) + dx - cx - 1), h = Math.max(1, Math.round(P.y + (y + 1) * ch) - cy - 1);
        const q = ar == null ? 1 : (ar - (0.8 * Math.max(0, x)) / cols - (0.06 * y) / rows) / 0.2;
        if (q <= 0) continue;
        g.fillStyle = heatColor(v, tone);
        g.fillRect(cx, cy, w, h);
        // a landing column is lifted toward the text ink, as a pushed column is
        const up = q < 1 ? 1 : x === cols - 1 ? lift : 0;
        if (up > 0) {
          g.fillStyle = alpha(th.text, 0.3 * up);
          g.fillRect(cx, cy, w, h);
        }
        if (q < 1) continue;
        if (v < 0.2) {
          g.fillStyle = alpha(th.text, 0.18);
          g.fillRect(cx + w / 2 - 0.75, cy + h / 2 - 0.75, 1.5, 1.5);
        }
      }
    }
    g.restore();
    const k = this.litRows.length ? this.since(hub.reached(this), 260) : null;
    for (const y of this.litRows) if (y < rows) litBand(g, th, P.x - 1, Math.round(P.y + y * ch) - 1, P.w + 1, Math.round(P.y + (y + 1) * ch) - Math.round(P.y + y * ch), k);
    for (let y = 0; y < rows; y++) this.label(this.rowLabels[y] || "", P.x - 6, P.y + (y + 0.5) * ch, th.text, 8, "right", y === hy || this.litRows.includes(y) ? 1 : 0.55, false, 600);
    const every_ = cols > 30 ? 6 : 4;
    for (let x = 0; x < cols; x += every_) this.label(pad(x, 2), P.x + (x + 0.5) * cw, this.h - 6, th.text, 8, "center", x === hx ? 1 : 0.45);
    if (hit && this.hover) {
      g.strokeStyle = th.text;
      g.lineWidth = 1;
      const x0 = Math.round(P.x + hx * cw), y0 = Math.round(P.y + hy * ch);
      const x1 = Math.round(P.x + (hx + 1) * cw), y1 = Math.round(P.y + (hy + 1) * ch);
      g.strokeRect(x0 - 0.5, y0 - 0.5, x1 - x0, y1 - y0);
      g.fillStyle = alpha(th.text, 0.06);
      g.fillRect(P.x, y0, P.w, y1 - y0 - 1);
      g.fillRect(x0, P.y, x1 - x0 - 1, P.h);
      const v = this.cells[hy][hx];
      this.chip.show(`${hx}:${hy}:${v}`, this.hover.x, this.hover.y - 10, this.w, (root) => {
        root.append(el("div", "ax-chip__h", `${this.rowLabels[hy]} · T${pad(hx, 2)}`));
        Chip.row(root, heatColor(v, tone), "LOAD", v.toFixed(3));
      });
    } else this.chip.hide();
  }
}

export interface ScatterPoint {
  /** Position on 0-1 axes. */
  x: number;
  y: number;
  /** Cluster index into the cluster names. */
  c: number;
}

export interface ScatterData {
  points: ScatterPoint[];
  clusters?: string[];
}

/** Fires `brush` with the number of points inside the brush and the total after each change. */
export interface AxScatter {
  addEventListener(type: "brush", fn: Listener<AxScatter, CustomEvent<{ n: number; total: number }>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxScatter, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * Clustered scatter on 0-1 axes with a drag brush, from `data`. Each cluster gets a centroid cross and a callout.
 * `sample` draws `points` points in three clusters from `seed`. With `live` too, a point arrives from its cluster's
 * centroid every second and a half, drawing a short trace behind it, while an old one falls back into its centroid.
 */
export class AxScatter extends AxCanvas {
  pts: ScatterPoint[] = [];
  clusters = ["CL-A", "CL-B", "CL-C"];
  private box: [number, number, number, number] | null = null;
  private chip!: Chip;
  private stop2: (() => void) | null = null;
  private born: ScatterPoint | null = null;
  /** Bumped whenever the point set changes, so the layer of resting points repaints. */
  private ver = 0;
  private dying: ScatterPoint | null = null;
  /** Centroid, count and right edge per cluster, cached until the points change. */
  private stats: { mx: number; my: number; n: number; edge: number }[] | null = null;
  private centers: [number, number, number][] = [];
  private rnd = seeded(1);

  get data(): ScatterData {
    return { points: this.pts, clusters: this.clusters };
  }

  protected describe() {
    const counts = this.clusters.map((c, i) => `${c} ${this.pts.filter((p) => p.c === i).length}`);
    return `Scatter plot of ${this.pts.length} points. ${counts.join(", ")}`;
  }

  set data(d: ScatterData) {
    this.pts = d.points;
    this.clusters = d.clusters ?? Array.from({ length: Math.max(0, ...d.points.map((p) => p.c + 1)) }, (_, i) => `CL-${String.fromCharCode(65 + i)}`);
    this.box = null;
    this.born = this.dying = null;
    this.stats = null;
    this.ver++;
    this.invalidate();
  }

  protected setup() {
    if (this.hasAttribute("sample")) {
      this.rnd = seeded(this.num("seed", 8));
      const n = this.num("points", 900);
      this.centers = [
        [0.3, 0.62, 0.09],
        [0.62, 0.36, 0.07],
        [0.72, 0.72, 0.05],
      ];
      for (let i = 0; i < n; i++) this.pts.push(this.draw1(i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0));
    }
    this.chip = new Chip(this);
    let start: [number, number] | null = null;
    const at = (e: PointerEvent): [number, number] => {
      const r = this.cv.getBoundingClientRect();
      const P = this.area();
      return [Math.min(1, Math.max(0, (e.clientX - r.left - P.x) / P.w)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top - P.y) / P.h))];
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      start = at(e);
      this.box = null;
      capture(this.cv, e.pointerId);
      this.invalidate();
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (!start) return;
      const p = at(e);
      this.box = [Math.min(start[0], p[0]), Math.min(start[1], p[1]), Math.max(start[0], p[0]), Math.max(start[1], p[1])];
      this.invalidate();
      this.emit();
    });
    const end = () => {
      if (start && this.box && this.box[2] - this.box[0] < 0.01) this.box = null;
      start = null;
      this.invalidate();
      this.emit();
    };
    this.cv.addEventListener("pointerup", end);
    this.cv.addEventListener("lostpointercapture", end);
    this.cv.style.cursor = "crosshair";
  }

  /** A sample point of cluster `c`. */
  private draw1(c: number): ScatterPoint {
    const r = this.rnd;
    const gauss = () => (r() + r() + r() - 1.5) / 1.5;
    const [cx, cy, s] = this.centers[c];
    return { x: Math.min(1, Math.max(0, cx + gauss() * s * 2)), y: Math.min(1, Math.max(0, cy + gauss() * s * 2.4)), c };
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const total = this.pts.length;
    this.stop2 = every(1.5, () => {
      const r = Math.random;
      this.born = this.draw1(r() < 0.15 ? 2 : r() < 0.35 ? 1 : 0);
      this.pts.push(this.born);
      this.tween("born", 600);
      if (this.pts.length > total || r() < 0.5) {
        const i = (r() * this.pts.length) | 0;
        if (this.pts[i] !== this.born) {
          this.dying = this.pts[i];
          this.pts.splice(i, 1);
          this.tween("dying", 320);
        }
      }
      this.stats = null;
      this.ver++;
    }, 0.3);
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  private inBox(p: { x: number; y: number }) {
    const b = this.box;
    return !b || (p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3]);
  }

  private emit() {
    const n = this.box ? this.pts.filter((p) => this.inBox(p)).length : this.pts.length;
    this.dispatchEvent(new CustomEvent("brush", { detail: { n, total: this.pts.length }, bubbles: true }));
  }

  private area() {
    return { x: 28, y: 6, w: this.w - 46, h: this.h - 22 };
  }

  private cluster() {
    if (this.stats) return this.stats;
    const st = this.clusters.map(() => ({ mx: 0, my: 0, n: 0, edge: 0 }));
    for (const p of this.pts) {
      const c = st[p.c];
      if (!c) continue;
      c.mx += p.x;
      c.my += p.y;
      c.n++;
      c.edge = Math.max(c.edge, p.x);
    }
    for (const c of st) if (c.n) (c.mx /= c.n), (c.my /= c.n);
    return (this.stats = st);
  }

  protected draw(th: Theme) {
    const g = this.g;
    const P = this.area();
    this.layer("grid", `${P.w}:${P.h}`, () => {
      const ra = 0.25 + th.rules * 0.5;
      for (const v of [0, 0.25, 0.5, 0.75, 1]) {
        const y = P.y + P.h - v * P.h, x = P.x + v * P.w;
        this.hair(P.x, y, P.x + P.w, y, th.line, v === 0 ? 1 : ra * 0.7);
        this.hair(x, P.y, x, P.y + P.h, th.line, v === 0 ? 1 : ra * 0.7);
        this.label(v.toFixed(2), P.x - 5, y, th.text, 8, "right", 0.66);
        this.label(v.toFixed(2), x, this.h - 7, th.text, 8, "center", 0.66);
      }
    });
    const tones = [th.s1, th.s2, th.s4, th.s3];
    const st = this.cluster();
    const flying = this.progress("born") < 1 ? this.born : null;
    // the resting points live in a layer, so an arrival redraws one moving mark over a copy of the rest. Points are
    // drawn one ink at a time, so the fill style changes a handful of times per paint.
    this.layer("pts", `${this.ver}:${!flying}:${this.box}:${P.w}:${P.h}`, () => {
      const g = this.g;
      for (let c = -1; c < this.clusters.length; c++) {
        g.fillStyle = c < 0 ? th.text : tones[c % tones.length];
        g.globalAlpha = c < 0 ? 0.14 : 0.85;
        for (const p of this.pts) {
          if (p === flying) continue;
          const on = this.inBox(p);
          if (c < 0 ? on : !on || p.c !== c) continue;
          g.fillRect(Math.round(P.x + p.x * P.w) - 1, Math.round(P.y + (1 - p.y) * P.h) - 1, 2, 2);
        }
      }
      g.globalAlpha = 1;
    });
    // an arriving point eases out from its centroid as a 4px mark in its cluster's ink, inside a ring of the same ink
    // that closes in on it, and settles to the resting size as the ring fades. A void outline keeps both apart from a
    // dense cluster of the same ink. A leaving point shrinks back into its centroid.
    const fly = (p: ScatterPoint | null, k: number, out: boolean) => {
      const c = p && st[p.c];
      if (!p || !c || k >= 1) return;
      const e = ease(k, this.store.s);
      const f = out ? e : 1 - e;
      const cx = P.x + c.mx * P.w, cy = P.y + (1 - c.my) * P.h;
      const x = P.x + (c.mx + (p.x - c.mx) * f) * P.w, y = P.y + (1 - (c.my + (p.y - c.my) * f)) * P.h;
      const tone = tones[p.c % tones.length];
      const rx = Math.round(x), ry = Math.round(y);
      if (out) {
        g.strokeStyle = alpha(tone, 0.7 * (1 - k));
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(cx + (x - cx) * 0.35, cy + (y - cy) * 0.35);
        g.lineTo(x, y);
        g.stroke();
        const r = 9 - 4.5 * e, a = k < 0.7 ? 1 : (1 - k) / 0.3;
        g.beginPath();
        g.arc(rx, ry, r, 0, Math.PI * 2);
        g.strokeStyle = alpha(th.void, 0.9 * a);
        g.lineWidth = 3.5;
        g.stroke();
        g.strokeStyle = alpha(tone, a);
        g.lineWidth = 1.5;
        g.stroke();
      }
      const sz = out ? (k < 0.7 ? 4 : 3) : 2 - e;
      if (out) {
        g.fillStyle = alpha(th.void, 0.9);
        g.fillRect(Math.round(x - sz / 2) - 1, Math.round(y - sz / 2) - 1, sz + 2, sz + 2);
      }
      g.fillStyle = tone;
      g.fillRect(Math.round(x - sz / 2), Math.round(y - sz / 2), sz, sz);
    };
    fly(flying, this.progress("born"), true);
    fly(this.dying, this.progress("dying"), false);
    for (let c = 0; c < this.clusters.length; c++) {
      const { mx, my, n, edge } = st[c];
      if (!n) continue;
      const tone = tones[c % tones.length];
      const x = Math.round(P.x + mx * P.w) + 0.5, y = Math.round(P.y + (1 - my) * P.h) + 0.5;
      this.hair(x - 10, y, x + 10, y, th.text, 0.9);
      this.hair(x, y - 10, x, y + 10, th.text, 0.9);
      g.strokeStyle = tone;
      g.lineWidth = 1;
      g.strokeRect(x - 4, y - 4, 8, 8);
      const lx = Math.min(P.x + P.w - 70, P.x + edge * P.w + 14);
      this.hair(x + 4, y, lx, y, tone, 0.6, [2, 2]);
      g.fillStyle = alpha(th.void, 0.88);
      g.fillRect(lx, y - 14, 66, 26);
      g.fillStyle = tone;
      g.fillRect(lx, y - 14, 2, 26);
      this.label(`${this.clusters[c]} \u00B7 ${n}`, lx + 6, y - 7, tone, 8, "left", 1, false, 600);
      this.label(`${mx.toFixed(2)}, ${my.toFixed(2)}`, lx + 6, y + 4, th.text, 7.5, "left", 0.7);
    }
    if (this.box) {
      const [a, b, c, d] = this.box;
      const x = P.x + a * P.w, y = P.y + (1 - d) * P.h, w = (c - a) * P.w, h = (d - b) * P.h;
      g.fillStyle = alpha(th.accent, 0.06);
      g.fillRect(x, y, w, h);
      g.strokeStyle = th.accent;
      g.lineWidth = 1;
      g.setLineDash([3, 2]);
      g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
      g.setLineDash([]);
      const n = this.pts.filter((p) => this.inBox(p)).length;
      this.label(`SEL ${fmt(n)}`, x + 3, y - 6, th.accent, 8, "left", 1, true, 700);
    }
    const h = this.hover;
    if (h && h.x > P.x && h.x < P.x + P.w && h.y > P.y && h.y < P.y + P.h) {
      this.hair(h.x, P.y, h.x, P.y + P.h, th.text, 0.3, [2, 2]);
      this.hair(P.x, h.y, P.x + P.w, h.y, th.text, 0.3, [2, 2]);
      const vx = (h.x - P.x) / P.w, vy = 1 - (h.y - P.y) / P.h;
      g.fillStyle = th.text;
      g.fillRect(h.x - 14, P.y + P.h + 1, 28, 11);
      this.label(vx.toFixed(2), h.x, P.y + P.h + 6.5, th.void, 8, "center", 1, true, 700);
      g.fillRect(0, h.y - 5.5, P.x - 1, 11);
      this.label(vy.toFixed(2), P.x - 4, h.y, th.void, 8, "right", 1, true, 700);
    }
    this.chip.hide();
  }
}

export interface StripData {
  /** Rows of 0-1 intensities, all of the same length. Values above 0.8 draw as peaks. */
  rows: number[][];
  labels?: string[];
}

/**
 * Track rows of per-sample intensity, as in a reconstruction weight view, from `data`. Click a row to select it and
 * click anywhere to move the playhead, which is also the `head` property. `select` picks the first selected row,
 * and `sample` draws `rows` x `points` intensities from `seed`; with `live` too, the playhead advances by one sample
 * per `period` seconds.
 */
export class AxStrip extends AxCanvas {
  rows: number[][] = [];
  labels: string[] = [];
  private litRows: number[] = [];
  private sel = 2;
  private at = 69;
  private stop2: (() => void) | null = null;

  get data(): StripData {
    return { rows: this.rows, labels: this.labels };
  }

  set data(d: StripData) {
    this.rows = d.rows;
    if (d.labels) this.labels = d.labels;
    this.sel = Math.min(this.sel, Math.max(0, d.rows.length - 1));
    this.invalidate();
  }

  protected describe() {
    if (!this.rows.length) return "Track strip, no data";
    return `${this.rows.length} tracks of ${this.rows[0].length} samples, playhead at ${this.at}, ${this.labels[this.sel] ?? `track ${this.sel + 1}`} selected`;
  }

  /** Tracks drawn lit, with an outline and a full-strength label, such as the tracks of records hovered elsewhere. */
  get lit() {
    return this.litRows;
  }

  set lit(rows: number[]) {
    this.litRows = rows;
    this.invalidate();
  }

  /** The viewport point at the left edge of track `y`'s samples, and the track's height `h`. */
  trackPoint(y: number) {
    const P = this.area(), r = this.cv.getBoundingClientRect(), h = P.h / Math.max(1, this.rows.length);
    return { x: r.left + P.x, y: r.top + P.y + (y + 0.5) * h, h };
  }

  /** The playhead's sample index. */
  get head() {
    return this.at;
  }

  set head(i: number) {
    this.at = i;
    this.invalidate();
  }

  protected setup() {
    if (this.hasAttribute("sample")) {
      const n = this.num("rows", 4), pts = this.num("points", 96);
      const r = seeded(this.num("seed", 12));
      this.rows = Array.from({ length: n }, () => Array.from({ length: pts }, () => (r() < 0.07 ? 0.85 + r() * 0.15 : 0.15 + r() * 0.45)));
    }
    this.sel = Math.min(Math.max(0, this.rows.length - 1), this.num("select", 2));
    if (this.hasAttribute("labels")) this.labels = this.str("labels").split(",");
    // up and down select a track, left and right move the playhead
    const step = (dr: number, dh: number) => () => {
      if (!this.rows.length) return;
      this.sel = Math.max(0, Math.min(this.rows.length - 1, this.sel + dr));
      this.at = Math.max(0, Math.min(this.rows[0].length - 1, this.at + dh));
      this.invalidate();
    };
    keys(this, { ArrowUp: step(-1, 0), ArrowDown: step(1, 0), ArrowLeft: step(0, -1), ArrowRight: step(0, 1) });
    this.cv.addEventListener("pointerdown", (e) => {
      if (!this.rows.length) return;
      const pts = this.rows[0].length;
      const r = this.cv.getBoundingClientRect();
      const P = this.area();
      const y = e.clientY - r.top, x = e.clientX - r.left;
      const rh = P.h / this.rows.length;
      if (y > P.y && y < P.y + P.h) this.sel = Math.floor((y - P.y) / rh);
      if (x > P.x) this.at = Math.max(0, Math.min(pts - 1, Math.round(((x - P.x) / P.w) * (pts - 1))));
      this.invalidate();
    });
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop2 = every(this.num("period", 0.25), () => {
      this.at = (this.at + 1) % this.rows[0].length;
      this.invalidate();
    });
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  private area() {
    return { x: 44, y: 2, w: this.w - 48, h: this.h - 4 };
  }

  protected draw(th: Theme) {
    const g = this.g;
    const P = this.area();
    if (!this.rows.length || !this.rows[0].length) return;
    const rows = this.rows.length, pts = this.rows[0].length;
    const rh = P.h / rows;
    const cw = P.w / pts;
    for (let y = 0; y < rows; y++) {
      const top = P.y + y * rh;
      const on = y === this.sel;
      if (on) {
        g.fillStyle = alpha(th.s2, 0.16);
        g.fillRect(P.x - 44, top + 1, P.w + 44, rh - 2);
        g.fillStyle = th.s2;
        g.fillRect(P.x - 44, top + 1, 2, rh - 2);
      }
      this.label(this.labels[y] ?? `TRK ${pad(y + 1, 2)}`, P.x - 36, top + rh / 2, on ? th.s2 : th.text, 8, "left", on || this.litRows.includes(y) ? 1 : 0.55, false, 600);
      const bh = Math.min(10, rh * 0.32), by = top + rh * 0.22;
      const ly = Math.min(top + rh - 5, by + bh + 7);
      for (let i = 0; i < pts; i++) {
        const v = this.rows[y][i];
        g.fillStyle = v > 0.8 ? (on ? th.s2 : th.s3) : alpha(th.text, 0.12 + v * 0.5);
        g.fillRect(Math.round(P.x + i * cw), by + (v > 0.8 ? -2 : 0), Math.max(1, Math.round(cw) - 1), bh + (v > 0.8 ? 4 : 0));
      }
      for (let i = 8; i < pts; i += 8) {
        const x = Math.round(P.x + i * cw);
        this.hair(x, by - 4, x, by - 1, th.text, 0.5);
        const nearHead = Math.abs(i - this.at) < 4;
        if ((i % 16 === 0 || on) && !nearHead && rh > 22) {
          g.fillStyle = alpha(th.void, 0.7);
          g.fillRect(x - 9, ly - 4.5, 18, 9);
          this.label(pad(i + y * 8, 3), x, ly, th.text, 7.5, "center", on ? 0.85 : 0.62);
        }
      }
      this.hair(P.x, top + rh, P.x + P.w, top + rh, th.line, 0.6);
    }
    const k = this.litRows.length ? this.since(hub.reached(this), 260) : null;
    for (const y of this.litRows) if (y < rows) litBand(g, th, P.x - 40, P.y + y * rh + 1, P.w + 39, rh - 3, k);
    const hx = Math.round(P.x + (this.at + 0.5) * cw);
    this.hair(hx, P.y, hx, P.y + P.h, th.text, 0.9);
    g.fillStyle = th.text;
    g.beginPath();
    g.moveTo(hx - 4, P.y);
    g.lineTo(hx + 4, P.y);
    g.lineTo(hx, P.y + 5);
    g.fill();
    const sy = Math.min(P.y + this.sel * rh + rh - 5, P.y + this.sel * rh + Math.min(10, rh * 0.32) + rh * 0.22 + 7);
    g.fillRect(hx - 12, sy - 5.5, 24, 11);
    this.label(pad(this.at, 3), hx, sy, th.void, 8, "center", 1, true, 700);
  }
}

export interface FieldSite {
  /** Position on the map, 0-1 on each axis. */
  x: number;
  y: number;
  label: string;
  code: string;
  tone: string;
  /** 0-1 reach of the site's lit area. */
  r: number;
}

export interface FieldData {
  sites: FieldSite[];
  /** Routes as [from site, to site, bend]. */
  routes: [number, number, number][];
}

/**
 * A dot-matrix region map with labelled sites and routes between them, from `data`. The land and lights are drawn
 * once into an offscreen layer, so the moving route packets cost only a blit and a few dots per update. `sample`
 * places seven sites from `seed`.
 */
export class AxField extends AxCanvas {
  private landCv: HTMLCanvasElement | null = null;
  private sites: FieldSite[] = [];
  private routes: [number, number, number][] = [];
  private phase = 0;
  private stop2: (() => void) | null = null;
  private landKey = "";

  get data(): FieldData {
    return { sites: this.sites, routes: this.routes };
  }

  protected describe() {
    return `Map of ${this.sites.length} sites: ${this.sites.map((s) => s.label).join(", ")}`;
  }

  set data(d: FieldData) {
    this.sites = d.sites;
    this.routes = d.routes;
    this.landCv = null;
    this.invalidate();
  }

  protected setup() {
    if (!this.hasAttribute("sample")) return;
    const r = seeded(this.num("seed", 31));
    const names = ["HUB A-07", "NODE B-12", "SITE C-03", "RELAY D-41", "DEPOT E-09", "ARRAY F-22", "GATE G-05"];
    // one site per cell of a 4 x 2 grid keeps the label chips apart
    const cells = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => r() - 0.5);
    this.sites = names.map((label, i) => ({
      x: 0.1 + ((cells[i] % 4) + 0.15 + r() * 0.6) * 0.2,
      y: 0.18 + (Math.floor(cells[i] / 4) + 0.1 + r() * 0.6) * 0.34,
      label,
      code: `RST-${pad(Math.floor(r() * 9999), 4)}`,
      tone: i === 2 ? "alert" : i === 5 ? "s2" : "s1",
      r: 0.5 + r() * 0.5,
    }));
    this.routes = [
      [0, 2, 0.12],
      [1, 2, 0.08],
      [2, 4, 0.18],
      [3, 5, 0.1],
      [6, 1, 0.14],
    ];
  }

  protected connected() {
    super.connected();
    this.stop2 = ambientLoop(6, (k) => {
      this.phase = k;
      this.invalidate();
    }, 15);
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  protected layout() {
    this.landCv = null;
  }

  private land(x: number, y: number) {
    const n = (a: number, b: number) => Math.sin(a * 7.1 + Math.sin(b * 3.3) * 1.7) * Math.cos(b * 5.3 + Math.sin(a * 2.9) * 1.3);
    const v = n(x, y) * 0.55 + n(x * 2.3 + 4, y * 2.1 + 1) * 0.3 + n(x * 5.1 + 9, y * 4.7 + 3) * 0.15;
    const edge = Math.min(x, 1 - x, y * 1.4, (1 - y) * 1.4);
    return v + Math.min(0, edge - 0.08) * 3 > 0.05;
  }

  private bake(th: Theme) {
    const key = `${th.label}:${this.w}:${this.h}:${this.dpr}:${th.rules}`;
    if (this.landCv && key === this.landKey) return this.landCv;
    this.landKey = key;
    const c = (this.landCv ??= document.createElement("canvas"));
    c.width = this.cv.width;
    c.height = this.cv.height;
    const g = c.getContext("2d")!;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const s = 5;
    for (let y = s; y < this.h - s; y += s) {
      for (let x = s; x < this.w - s; x += s) {
        const fx = x / this.w, fy = y / this.h;
        if (!this.land(fx, fy)) continue;
        let lit = 0;
        for (const site of this.sites) {
          const d = Math.hypot((fx - site.x) * this.w, (fy - site.y) * this.h);
          lit = Math.max(lit, Math.exp(-d / (26 + site.r * 30)));
        }
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const rnd = hash - Math.floor(hash);
        if (lit > 0.18 && rnd < lit) {
          g.fillStyle = alpha(th.s4, 0.35 + lit * 0.65);
          g.fillRect(x - 1, y - 1, 2, 2);
        } else {
          g.fillStyle = alpha(th.text, 0.16 + rnd * 0.14);
          g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
      }
    }
    g.lineWidth = 1 / this.dpr;
    g.strokeStyle = alpha(th.text, 0.06 + th.rules * 0.06);
    for (let i = 1; i < 8; i++) {
      g.beginPath();
      g.moveTo((this.w * i) / 8, 0);
      g.lineTo((this.w * i) / 8, this.h);
      g.stroke();
    }
    for (let i = 1; i < 5; i++) {
      g.beginPath();
      g.moveTo(0, (this.h * i) / 5);
      g.lineTo(this.w, (this.h * i) / 5);
      g.stroke();
    }
    g.font = `500 ${this.fs(7.5)}px ${th.mono}`;
    g.fillStyle = alpha(th.text, 0.4);
    g.textBaseline = "middle";
    for (let i = 1; i < 5; i++) g.fillText(pad(i * 72, 3), 4, (this.h * i) / 5);
    return c;
  }

  protected draw(th: Theme) {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bake(th), 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const P = (s: FieldSite) => [s.x * this.w, s.y * this.h] as const;
    for (const [a, b, bend] of this.routes) {
      const [x0, y0] = P(this.sites[a]), [x1, y1] = P(this.sites[b]);
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - Math.hypot(x1 - x0, y1 - y0) * bend * 2;
      const p = new Path2D();
      p.moveTo(x0, y0);
      p.quadraticCurveTo(mx, my, x1, y1);
      this.line(p, alpha(th.s3, 0.75), 1);
      for (let k = 0; k < 3; k++) {
        const t = (this.phase + k / 3 + a * 0.13) % 1;
        const qx = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * mx + t * t * x1;
        const qy = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * my + t * t * y1;
        g.fillStyle = th.s3;
        g.fillRect(qx - 1.5, qy - 1.5, 3, 3);
      }
    }
    for (const s of this.sites) {
      const [x, y] = P(s);
      const c = toneColor(s.tone, th);
      g.strokeStyle = c;
      g.lineWidth = 1;
      g.strokeRect(Math.round(x) - 3.5, Math.round(y) - 3.5, 7, 7);
      g.fillStyle = c;
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
      const right = x < this.w * 0.75;
      const lx = x + (right ? 14 : -14), ly = y - 14;
      this.hair(x + (right ? 4 : -4), y - 4, lx, ly, c, 0.8);
      this.font(8, false, 600);
      const tw = g.measureText(s.label).width;
      const bx = right ? lx : lx - tw - 10;
      g.fillStyle = alpha(th.void, 0.85);
      g.fillRect(bx, ly - 16, tw + 10, 20);
      g.fillStyle = c;
      g.fillRect(bx, ly - 16, 2, 20);
      this.label(s.code, bx + 6, ly - 10, th.text, 7, "left", 0.5);
      this.label(s.label, bx + 6, ly - 1, s.tone === "alert" ? th.alert : th.text, 8, "left", 1, false, 600);
    }
  }
}
