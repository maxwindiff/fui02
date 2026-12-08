import { VxCanvas, toneColor, seeded, pad, type Theme } from "./core";

function graticule(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, nx: number, ny: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.14;
  ctx.beginPath();
  for (let i = 0; i <= nx; i++) {
    const x = Math.round(x0 + (i / nx) * w) + 0.5;
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y0 + h);
  }
  for (let j = 0; j <= ny; j++) {
    const y = Math.round(y0 + (j / ny) * h) + 0.5;
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + w, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  const cx = Math.round(x0 + w / 2) + 0.5, cy = Math.round(y0 + h / 2) + 0.5;
  for (let i = 0; i <= nx * 5; i++) {
    const x = x0 + (i / (nx * 5)) * w;
    ctx.moveTo(x, cy - 2);
    ctx.lineTo(x, cy + 2);
  }
  for (let j = 0; j <= ny * 5; j++) {
    const y = y0 + (j / (ny * 5)) * h;
    ctx.moveTo(cx - 2, y);
    ctx.lineTo(cx + 2, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export class VxScope extends VxCanvas {
  private phase = 0;

  protected draw(k: number, dt: number, th: Theme) {
    const { g, b, w, h } = this;
    const ink = toneColor(this.getAttribute("tone"), th);
    const pad_ = 4;
    graticule(g, pad_, pad_, w - pad_ * 2, h - pad_ * 2, 10, 8, ink);
    this.phase += dt * 2.2 * this.num("rate", 1);
    const mode = this.str("mode", "wave");
    const p = new Path2D();
    const cx = w / 2, cy = h / 2;
    const A = (h / 2 - pad_ - 4) * Math.min(1, k * 1.5) * this.num("gain", 1);
    const N = 220;
    const reveal = Math.min(1, k * 1.25);
    let x0 = 0, xe = 0;
    for (let i = 0; i <= N * reveal; i++) {
      const u = i / N;
      let x: number, y: number;
      if (mode === "lissajous") {
        const a = u * Math.PI * 2;
        x = cx + Math.sin(3 * a + this.phase) * (w / 2 - pad_ - 6) * 0.85 * Math.min(1, k * 1.5);
        y = cy + Math.sin(2 * a) * A * 0.85;
      } else if (mode === "pulse") {
        x = pad_ + u * (w - pad_ * 2);
        const t = (u * 3 + this.phase * 0.35) % 1;
        const spike = t < 0.08 ? Math.sin((t / 0.08) * Math.PI) : 0;
        const dip = t > 0.1 && t < 0.18 ? -0.3 * Math.sin(((t - 0.1) / 0.08) * Math.PI) : 0;
        y = cy - (spike * 0.9 + dip + (Math.random() - 0.5) * 0.03) * A;
      } else {
        x = pad_ + u * (w - pad_ * 2);
        const s = Math.sin(u * Math.PI * 6 + this.phase) * 0.62 + Math.sin(u * Math.PI * 17 - this.phase * 1.7) * 0.18;
        y = cy - (s + (Math.random() - 0.5) * 0.04) * A;
      }
      if (i === 0) {
        p.moveTo(x, y);
        x0 = x;
      } else p.lineTo(x, y);
      xe = x;
    }
    if (mode !== "lissajous" && xe > x0) {
      const area = new Path2D(p);
      area.lineTo(xe, cy);
      area.lineTo(x0, cy);
      area.closePath();
      this.fillArea(g, area, ink, pad_, h - pad_, true);
    }
    this.stroke(b, p, ink, 1.4, 0.95, "trace");
    if (mode === "wave" && reveal > 0) {
      const p2 = new Path2D();
      for (let i = 0; i <= N * reveal; i++) {
        const u = i / N;
        const x = pad_ + u * (w - pad_ * 2);
        const y = cy - (Math.sin(u * Math.PI * 4 - this.phase * 0.6) * 0.38 + (Math.random() - 0.5) * 0.03) * A;
        i === 0 ? p2.moveTo(x, y) : p2.lineTo(x, y);
      }
      this.stroke(b, p2, this.ch2(th), 1, 0.6, "trace");
    } else if (mode === "pulse" && k > 0.5) {
      const ty = Math.round(cy - A * 0.55) + 0.5;
      g.strokeStyle = th.ink3;
      g.globalAlpha = 0.6;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(pad_, ty);
      g.lineTo(w - pad_, ty);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      this.text(g, "TRIG", w - pad_ - 2, ty - 6, th.ink3, 8, "right", 0.85);
    }
  }

  private ch2(th: Theme) {
    const tone = this.getAttribute("tone");
    return tone === "ink4" ? th.ink3 : th.ink4;
  }
}

export class VxSpectrum extends VxCanvas {
  private peaks: { x: number; h: number; s: number }[] = [];
  private cursor = 0;

  protected setup() {
    const r = seeded(this.num("seed", 11));
    const n = this.num("peaks", 7);
    for (let i = 0; i < n; i++) this.peaks.push({ x: 0.08 + r() * 0.84, h: 0.25 + r() * 0.75, s: 0.004 + r() * 0.008 });
    this.peaks.sort((a, b) => a.x - b.x);
  }

  protected persistScale() {
    return 0.4;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const { g, b, w, h } = this;
    const ink = toneColor(this.getAttribute("tone"), th);
    const x0 = 6, x1 = w - 6, y0 = 14, y1 = h - 16;
    g.strokeStyle = ink;
    g.globalAlpha = 0.5;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x0, y1 + 0.5);
    g.lineTo(x1, y1 + 0.5);
    for (let i = 0; i <= 20; i++) {
      const x = Math.round(x0 + (i / 20) * (x1 - x0)) + 0.5;
      g.moveTo(x, y1);
      g.lineTo(x, y1 + (i % 5 === 0 ? 5 : 2.5));
    }
    g.stroke();
    g.globalAlpha = 1;
    for (let i = 0; i <= 4; i++) {
      this.text(g, pad(i * 5, 2), x0 + (i / 4) * (x1 - x0), y1 + 11, ink, 8, i === 0 ? "left" : i === 4 ? "right" : "center", 0.45);
    }
    const t = this.t;
    const reveal = Math.min(1, k * 1.2);
    const p = new Path2D();
    const N = Math.floor((x1 - x0) / 1.5);
    let started = false;
    for (let i = 0; i <= N * reveal; i++) {
      const u = i / N;
      let v = (Math.random() - 0.5) * 0.008;
      this.peaks.forEach((pk, j) => {
        const hh = pk.h * (0.94 + 0.06 * Math.sin(t * 1.3 + j * 2));
        v += hh * Math.exp(-((u - pk.x) ** 2) / (2 * pk.s * pk.s));
      });
      const x = x0 + u * (x1 - x0), y = y1 - 1 - v * (y1 - y0);
      if (!started) {
        p.moveTo(x, y);
        started = true;
      } else p.lineTo(x, y);
    }
    if (started) {
      const area = new Path2D(p);
      area.lineTo(x0 + Math.floor(N * reveal) / N * (x1 - x0), y1);
      area.lineTo(x0, y1);
      area.closePath();
      this.fillArea(g, area, ink, y0, y1);
    }
    this.stroke(b, p, ink, 1.3, 1, "trace");
    this.peaks.forEach((pk, j) => {
      if (pk.x > reveal) return;
      const x = x0 + pk.x * (x1 - x0);
      const y = y1 - 1 - pk.h * (y1 - y0);
      const tones = [th.ink3, th.ink4, th.ink2];
      const color = j === 3 ? th.alert : tones[j % 3];
      const mk = new Path2D();
      mk.moveTo(x, y - 3);
      mk.lineTo(x + 3, y);
      mk.lineTo(x, y + 3);
      mk.lineTo(x - 3, y);
      mk.closePath();
      this.stroke(g, mk, color, 1, 0.9);
      this.text(g, String(j + 1), x, y - 10, color, 9, "center", 0.9);
    });
    this.cursor = (this.cursor + dt * 0.12) % 1;
    const cx = x0 + this.cursor * (x1 - x0);
    g.strokeStyle = th.ink2;
    g.globalAlpha = 0.45;
    g.setLineDash([2, 3]);
    g.beginPath();
    g.moveTo(Math.round(cx) + 0.5, y0 - 6);
    g.lineTo(Math.round(cx) + 0.5, y1);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
    this.text(g, `RT ${pad(this.cursor * 20, 2, 2)}`, Math.min(cx + 4, x1 - 50), y0 - 4, th.ink2, 8, "left", 0.8);
  }
}

export class VxRibbon extends VxCanvas {
  private clock = 0;

  protected persistScale() {
    return 0.5;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const { g, b, w, h } = this;
    this.clock += dt;
    const top = 16, bot = h - 22;
    const mid = (top + bot) / 2;
    const A = (bot - top) * 0.32;
    const W = (bot - top) * 0.16;
    const lines = this.num("lines", 14);
    const reveal = Math.min(1, k * 1.3);
    const t = this.t * 0.8;
    const bands: [string, number][] = [[th.ink, 0], [th.ink4, Math.PI]];
    for (const [color, off] of bands) {
      for (let i = 0; i < lines; i++) {
        const o = i / (lines - 1) - 0.5;
        const p = new Path2D();
        const N = 140;
        for (let s = 0; s <= N * reveal; s++) {
          const u = s / N;
          const ph = u * Math.PI * 2.6 + t + off;
          const x = u * w;
          const y = mid + Math.sin(ph) * A + o * W * 2 * Math.cos(ph * 0.5 + t * 0.4);
          s === 0 ? p.moveTo(x, y) : p.lineTo(x, y);
        }
        this.stroke(b, p, color, 0.8, 0.55, "trace");
      }
    }
    g.strokeStyle = th.ink3;
    g.lineWidth = 1;
    g.globalAlpha = 0.55;
    g.beginPath();
    for (let i = 1; i < 5; i++) {
      for (let j = 0; j < 3; j++) {
        const x = Math.round((i / 5) * w) + 0.5, y = Math.round(top + ((j + 0.5) / 3) * (bot - top)) + 0.5;
        g.moveTo(x - 5, y);
        g.lineTo(x + 5, y);
        g.moveTo(x, y - 5);
        g.lineTo(x, y + 5);
      }
    }
    g.stroke();
    g.globalAlpha = 0.8;
    g.beginPath();
    g.moveTo(0, bot + 0.5);
    g.lineTo(w, bot + 0.5);
    for (let i = 0; i <= 50; i++) {
      const x = Math.round((i / 50) * (w - 1)) + 0.5;
      g.moveTo(x, bot);
      g.lineTo(x, bot + (i % 5 === 0 ? 6 : 3));
    }
    g.stroke();
    g.globalAlpha = 1;
    const every = w < 260 ? 5 : w < 420 ? 2 : 1;
    for (let i = -5; i <= 5; i++) {
      if (i % every !== 0) continue;
      const x = ((i + 5) / 10) * w;
      this.text(g, i > 0 ? `+${i}` : String(i), Math.min(Math.max(x, 8), w - 8), bot + 14, th.ink, 9, "center", 0.7);
    }
    const c = this.clock;
    const tc = `${Math.floor(c / 60)}:${pad(Math.floor(c) % 60, 2)}:${pad(Math.floor((c % 1) * 10000), 4)}`;
    this.text(g, tc, w - 6, 8, th.ink, 11, "right", 0.85);
  }
}
