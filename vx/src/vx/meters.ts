import { VxCanvas, VxElement, ambientLoop, el, pad, setText, svg, ticker, store, toneColor, type Theme } from "./core";

function walker(base: number, amp: number) {
  let v = base, target = base, acc = 0;
  return (dt: number) => {
    acc += dt;
    if (acc > 0.35 + Math.random() * 0.6) {
      acc = 0;
      target = Math.min(1, Math.max(0, base + (Math.random() - 0.5) * 2 * amp));
    }
    v += (target - v) * Math.min(1, dt * 5);
    return v;
  };
}

export class VxBar extends VxElement {
  static observedAttributes = ["value", "label"];
  private lbl!: HTMLElement;
  private val!: HTMLElement;
  private v = 0;
  private css = "";
  private stop: (() => void) | null = null;

  protected init() {
    this.lbl = el("span", "vx-bar__label");
    this.val = el("span", "vx-bar__val");
    const track = el("div", "vx-bar__track");
    track.append(el("div", "vx-bar__fill"), el("div", "vx-bar__cap"));
    this.append(this.lbl, track, this.val);
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.lbl) return;
    this.lbl.textContent = this.str("label");
    this.set(this.num("value", 0));
  }

  set value(v: number) {
    this.set(v);
  }

  private set(v: number) {
    this.v = Math.min(1, Math.max(0, v));
    const css = this.v.toFixed(3);
    if (css !== this.css) this.style.setProperty("--v", (this.css = css));
    setText(this.val, pad(this.v * 100, 3, 0));
  }

  protected connected() {
    if (!this.hasAttribute("live")) return;
    const w = walker(this.num("value", 0.5), this.num("amp", 0.18));
    this.stop = ticker.add((dt) => store.s.ambient && this.set(w(dt)));
  }

  protected disconnected() {
    this.stop?.();
  }
}

export class VxArc extends VxElement {
  static observedAttributes = ["value", "label"];
  private segs: SVGPathElement[] = [];
  private num_!: SVGTextElement;
  private lblT!: SVGTextElement;
  private v = 0;
  private shown = 0;
  private inner!: SVGCircleElement;
  private spin: (() => void) | null = null;
  private stop: (() => void) | null = null;

  protected init() {
    const n = this.num("segments", 32);
    const sweep = (this.num("sweep", 250) * Math.PI) / 180;
    const R = 50, r0 = 38, r1 = 46;
    const sv = svg("svg", { viewBox: "-60 -60 120 120", class: "vx-arc__svg vx-vec" });
    const start = Math.PI / 2 + (Math.PI * 2 - sweep) / 2;
    const gap = 0.022;
    for (let i = 0; i < n; i++) {
      const a0 = start + (i / n) * sweep + gap, a1 = start + ((i + 1) / n) * sweep - gap;
      const p = (a: number, r: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
      const d = `M${p(a0, r0)}L${p(a0, r1)}A${r1} ${r1} 0 0 1 ${p(a1, r1)}L${p(a1, r0)}A${r0} ${r0} 0 0 0 ${p(a0, r0)}Z`;
      const s = svg("path", { d, class: "vx-arc__seg" });
      sv.append(s);
      this.segs.push(s);
    }
    let ticks = "";
    for (let i = 0; i <= 10; i++) {
      const a = start + (i / 10) * sweep;
      const l = i % 5 === 0 ? 6 : 3;
      ticks += `M${Math.cos(a) * R} ${Math.sin(a) * R}L${Math.cos(a) * (R + l)} ${Math.sin(a) * (R + l)}`;
    }
    sv.append(svg("path", { d: ticks, class: "vx-arc__ticks" }));
    this.inner = svg("circle", { r: 30, class: "vx-arc__inner" });
    sv.append(this.inner);
    this.num_ = svg("text", { y: 4, class: "vx-arc__num", "text-anchor": "middle" });
    this.lblT = svg("text", { y: 18, class: "vx-arc__lbl", "text-anchor": "middle" });
    sv.append(this.num_, this.lblT);
    this.append(sv);
    this.attributeChangedCallback();
    this.paint();
  }

  attributeChangedCallback() {
    if (!this.lblT) return;
    this.lblT.textContent = this.str("label");
    this.v = Math.min(1, Math.max(0, this.num("value", 0)));
  }

  /** Sets the fill from 0 to 1. The arc eases toward it. */
  set value(v: number) {
    this.v = Math.min(1, Math.max(0, v));
  }

  protected connected() {
    const w = this.hasAttribute("live") ? walker(this.num("value", 0.5), this.num("amp", 0.15)) : null;
    this.stop = ticker.add((dt) => {
      if (w && store.s.ambient) this.v = w(dt);
      const d = this.v - this.shown;
      if (Math.abs(d) < 0.001) return;
      this.shown += d * Math.min(1, dt * 6);
      this.paint();
    });
    this.spin = ambientLoop(24, (k) => (this.inner.style.transform = `rotate(${(k * 360).toFixed(1)}deg)`), 24);
  }

  protected disconnected() {
    this.stop?.();
    this.spin?.();
  }

  boot() {
    this.shown = 0;
    this.paint();
  }

  private paint() {
    const n = this.segs.length;
    const lit = Math.round(this.shown * n);
    const warn = this.num("warn", 0.85);
    this.segs.forEach((s, i) => {
      s.classList.toggle("is-on", i < lit);
      s.classList.toggle("is-mid", i < lit && i / n >= warn - 0.22 && i / n < warn);
      s.classList.toggle("is-warn", i < lit && i / n >= warn);
    });
    setText(this.num_, pad(this.shown * this.num("scale", 100), 3, this.num("decimals", 0)));
  }
}

export class VxPips extends VxCanvas {
  private levels: number[] = [];
  private peaks: number[] = [];
  private walkers: ((dt: number) => number)[] = [];

  protected setup() {
    const cols = this.num("cols", 8);
    for (let i = 0; i < cols; i++) {
      const base = 0.35 + 0.4 * Math.abs(Math.sin(i * 1.7 + 0.4));
      this.walkers.push(walker(base, 0.3));
      this.levels.push(base);
      this.peaks.push(base);
    }
  }

  protected persistScale() {
    return 0;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const cols = this.walkers.length;
    const rows = this.num("rows", 16);
    const { g, w, h } = this;
    const gapX = Math.max(3, (w / cols) * 0.28), gapY = Math.max(2, (h / rows) * 0.3);
    const cw = (w - gapX * (cols - 1)) / cols;
    const ch = (h - gapY * (rows - 1)) / rows;
    const ink = toneColor(this.getAttribute("tone"), th);
    for (let c = 0; c < cols; c++) {
      if (dt > 0) this.levels[c] = this.walkers[c](dt);
      const lv = this.levels[c] * Math.min(1, k * 1.4);
      this.peaks[c] = Math.max(lv, this.peaks[c] - dt * 0.25);
      const lit = Math.round(lv * rows);
      const pk = Math.min(rows - 1, Math.round(this.peaks[c] * rows));
      const x = c * (cw + gapX);
      for (let r = 0; r < rows; r++) {
        const y = h - (r + 1) * ch - r * gapY;
        const on = r < lit;
        const f = r / rows;
        g.fillStyle = on ? (f > 0.82 ? th.alert : f > 0.58 ? th.ink3 : ink) : ink;
        if (on && th.glow > 0.02) {
          g.globalCompositeOperation = "lighter";
          g.globalAlpha = 0.16 * th.glow;
          g.fillRect(x - 1.5, y - 1.5, cw + 3, ch + 3);
          g.globalCompositeOperation = "source-over";
        }
        g.globalAlpha = on ? 0.92 : 0.1;
        g.fillRect(x, y, cw, ch);
        if (on) {
          g.globalAlpha = 0.35;
          g.fillStyle = th.void;
          for (let sy = y + 2; sy < y + ch - 1; sy += 3) g.fillRect(x + 1, sy, cw - 2, 1);
          g.globalAlpha = 1;
          g.fillStyle = "#fff";
          g.globalAlpha = 0.35;
          g.fillRect(x, y, cw, 1);
        }
        if (r === pk && !on) {
          g.globalAlpha = 0.9;
          g.fillStyle = th.ink2;
          g.fillRect(x, y + ch - 1.5, cw, 1.5);
        }
      }
    }
    g.globalAlpha = 1;
  }
}
