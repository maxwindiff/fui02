import { VxCanvas, toneColor, pad, type Theme } from "./core";

export interface Mark {
  /** How long before the newest sample the event happened, in seconds. */
  back: number;
  label: string;
  tone?: string;
}

export interface Pen {
  label: string;
  tone?: string;
  unit?: string;
  /** The value range the pen spans from the bottom of the plot to the top. */
  lo: number;
  hi: number;
  data: ArrayLike<number>;
  /** Alarm limits, drawn as dashed rules. */
  limits?: number[];
  digits?: number;
}

/**
 * A multi-pen strip chart in the manner of a process historian. Each pen keeps its own scale, the newest sample sits
 * at the right edge, and the left axis reads in the first pen's units. The chart redraws when `pens` is assigned or
 * `push()` is called, and while the pointer moves over it.
 */
export class VxTrend extends VxCanvas {
  protected still = true;
  private _pens: Pen[] = [];
  /** Samples across the plot. */
  span = 300;
  /** Seconds between samples, for the time axis. */
  step = 1;
  /** Events flagged on the time axis. */
  marks: Mark[] = [];

  set pens(p: Pen[]) {
    this._pens = p;
    this.invalidate();
  }

  get pens() {
    return this._pens;
  }

  push() {
    this.invalidate();
  }

  protected draw(k: number, _dt: number, th: Theme) {
    const { g, w, h } = this;
    const pens = this._pens;
    const x0 = 38, x1 = w - 46, y0 = 18, y1 = h - 16;
    if (x1 - x0 < 20 || y1 - y0 < 10) return;
    const ink = toneColor(this.getAttribute("tone"), th);
    const X = (i: number, n: number) => x1 - ((n - 1 - i) / (this.span - 1)) * (x1 - x0);
    this.layer(g, "grid", `${this.span}:${this.step}:${pens[0]?.lo}:${pens[0]?.hi}:${pens[0]?.unit}`, (lg) => {
      lg.strokeStyle = ink;
      lg.lineWidth = 1;
      for (let j = 0; j <= 4; j++) {
        const y = Math.round(y1 - (j / 4) * (y1 - y0)) + 0.5;
        lg.globalAlpha = j === 0 ? 0.45 : 0.12;
        lg.beginPath();
        lg.moveTo(x0, y);
        lg.lineTo(x1, y);
        lg.stroke();
        const p = pens[0];
        if (p) this.text(lg, pad(p.lo + (j / 4) * (p.hi - p.lo), 1, p.digits ?? 0), x0 - 5, y, ink, 8, "right", 0.5);
      }
      const secs = this.span * this.step;
      const every = [10, 15, 30, 60, 120, 300, 600].find((s) => (secs / s) <= 8) ?? 600;
      for (let s = 0; s <= secs; s += every) {
        const x = Math.round(x1 - (s / secs) * (x1 - x0)) + 0.5;
        lg.globalAlpha = 0.12;
        lg.beginPath();
        lg.moveTo(x, y0);
        lg.lineTo(x, y1);
        lg.stroke();
        lg.globalAlpha = 0.5;
        lg.beginPath();
        lg.moveTo(x, y1);
        lg.lineTo(x, y1 + 4);
        lg.stroke();
        this.text(lg, s === 0 ? "NOW" : `-${s >= 60 ? `${s / 60}M` : `${s}S`}`, x, y1 + 10, ink, 8, "center", 0.45);
      }
      lg.globalAlpha = 1;
      if (pens[0]?.unit) this.text(lg, pens[0].unit, x0 - 5, y0 - 10, ink, 8, "right", 0.45);
    });
    const reveal = Math.min(1, k * 1.3);
    for (const m of this.marks) {
      const x = Math.round(x1 - (m.back / this.step / (this.span - 1)) * (x1 - x0)) + 0.5;
      if (x < x0 || x > x1) continue;
      const c = toneColor(m.tone ?? "ink3", th);
      g.strokeStyle = c;
      g.globalAlpha = 0.5;
      g.setLineDash([1, 3]);
      g.beginPath();
      g.moveTo(x, y0 + 6);
      g.lineTo(x, y1);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      const d = new Path2D();
      d.moveTo(x, y0 - 2), d.lineTo(x + 4, y0 + 2), d.lineTo(x, y0 + 6), d.lineTo(x - 4, y0 + 2), d.closePath();
      g.fillStyle = c;
      g.fill(d);
      this.text(g, m.label, x + 6, y0 + 2, c, 7.5, "left", 0.85);
    }
    const tags: { y: number; s: string; c: string }[] = [];
    pens.forEach((p, pi) => {
      const n = p.data.length;
      if (n < 2) return;
      const c = toneColor(p.tone ?? (["ink2", "ink3", "ink4", "ink"][pi % 4]), th);
      const Y = (v: number) => y1 - Math.min(1.04, Math.max(-0.02, (v - p.lo) / (p.hi - p.lo))) * (y1 - y0);
      const first = Math.max(0, n - this.span);
      const last = first + Math.floor((n - 1 - first) * reveal);
      const path = new Path2D();
      for (let i = first; i <= last; i++) i === first ? path.moveTo(X(i, n), Y(p.data[i])) : path.lineTo(X(i, n), Y(p.data[i]));
      if (pi === 0) {
        const area = new Path2D(path);
        area.lineTo(X(last, n), y1);
        area.lineTo(X(first, n), y1);
        area.closePath();
        this.fillArea(g, area, c, y0, y1);
      }
      for (const lim of p.limits ?? []) {
        const y = Math.round(Y(lim)) + 0.5;
        g.strokeStyle = c;
        g.globalAlpha = 0.55;
        g.setLineDash([2, 4]);
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(x1, y);
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
      }
      this.stroke(g, path, c, pi === 0 ? 1.4 : 1.1, 0.95, "trace");
      if (reveal >= 1) tags.push({ y: Y(p.data[n - 1]), s: pad(p.data[n - 1], 1, p.digits ?? 0), c });
    });
    tags.sort((a, b) => a.y - b.y);
    for (let i = 1; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, tags[i - 1].y + 11);
    for (const t of tags) {
      const flag = new Path2D();
      flag.moveTo(x1 + 1, t.y);
      flag.lineTo(x1 + 6, t.y - 5);
      flag.lineTo(w - 2, t.y - 5);
      flag.lineTo(w - 2, t.y + 5);
      flag.lineTo(x1 + 6, t.y + 5);
      flag.closePath();
      g.fillStyle = th.void;
      g.fill(flag);
      this.stroke(g, flag, t.c, 1, 0.9);
      this.text(g, t.s, w - 5, t.y + 0.5, t.c, 8.5, "right", 1, "IBM Plex Mono", 600);
    }
    let lx = x0;
    pens.forEach((p, pi) => {
      const c = toneColor(p.tone ?? (["ink2", "ink3", "ink4", "ink"][pi % 4]), th);
      g.fillStyle = c;
      g.fillRect(lx, 4, 8, 3);
      const s = `${p.label}${p.unit ? ` ${p.unit}` : ""}`;
      this.text(g, s, lx + 12, 6, c, 8.5, "left", 0.85, "IBM Plex Mono", 600);
      g.font = `600 8.5px "IBM Plex Mono"`;
      lx += 24 + g.measureText(s).width;
    });
    const hv = this.hover;
    if (hv && hv.x >= x0 && hv.x <= x1 && pens.length) {
      const back = Math.round(((x1 - hv.x) / (x1 - x0)) * (this.span - 1));
      const x = Math.round(x1 - (back / (this.span - 1)) * (x1 - x0)) + 0.5;
      g.strokeStyle = th.ink4;
      g.globalAlpha = 0.7;
      g.setLineDash([2, 2]);
      g.beginPath();
      g.moveTo(x, y0 - 4);
      g.lineTo(x, y1);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      const rows: [string, string][] = [];
      pens.forEach((p, pi) => {
        const n = p.data.length, i = n - 1 - back;
        if (i < 0) return;
        const v = p.data[i];
        const c = toneColor(p.tone ?? (["ink2", "ink3", "ink4", "ink"][pi % 4]), th);
        const y = y1 - Math.min(1, Math.max(0, (v - p.lo) / (p.hi - p.lo))) * (y1 - y0);
        g.fillStyle = c;
        g.fillRect(x - 2, y - 2, 4, 4);
        rows.push([c, `${p.label.padEnd(8).slice(0, 8)} ${pad(v, 1, p.digits ?? 0)}`]);
      });
      const bw = 118, bx = x + 8 + bw > x1 ? x - 8 - bw : x + 8;
      g.fillStyle = th.void;
      g.globalAlpha = 0.85;
      g.fillRect(bx, y0, bw, 14 + rows.length * 11);
      g.globalAlpha = 1;
      this.text(g, `T-${pad(back * this.step, 3)}S`, bx + 5, y0 + 7, th.ink4, 8, "left", 0.8);
      rows.forEach(([c, s], i) => this.text(g, s, bx + 5, y0 + 18 + i * 11, c, 8.5, "left", 1));
    }
  }
}
