import { VxCanvas, rgba, type Theme } from "../../vx";

export interface Rung {
  label: string;
  ok: boolean;
}

/**
 * A single relay-logic rung: the permissives as normally open contacts in series, ending in the coil they energize.
 * Current, drawn as moving dashes, runs from the left rail up to the first open contact.
 */
export class PlLadder extends VxCanvas {
  contacts: Rung[] = [];
  coil = "RUN";
  private run = 0;

  protected draw(k: number, dt: number, th: Theme) {
    const { g, b, w, h } = this;
    const n = this.contacts.length;
    const x0 = 8, x1 = w - 8, y = Math.round(h * 0.42) + 0.5;
    const rail = new Path2D();
    rail.moveTo(x0, 4), rail.lineTo(x0, h - 4), rail.moveTo(x1, 4), rail.lineTo(x1, h - 4);
    this.stroke(g, rail, th.ink, 1.4, 0.8);
    const cw = 14, coilX = x1 - 34;
    const span = (coilX - 16 - (x0 + 10)) / Math.max(1, n);
    const xs = this.contacts.map((_, i) => x0 + 10 + span * (i + 0.5));
    let open = n;
    this.contacts.forEach((c, i) => {
      if (!c.ok && open === n) open = i;
    });
    const energized = open === n;
    const reveal = Math.min(1, k * 1.5);
    const wire = new Path2D();
    let px = x0;
    xs.forEach((x) => {
      wire.moveTo(px, y);
      wire.lineTo(x - cw / 2, y);
      px = x + cw / 2;
    });
    wire.moveTo(px, y);
    wire.lineTo(coilX - 9, y);
    wire.moveTo(coilX + 9, y);
    wire.lineTo(x1, y);
    g.globalAlpha = reveal;
    this.stroke(g, wire, th.ink, 1, 0.45);
    this.contacts.forEach((c, i) => {
      const x = xs[i], color = c.ok ? th.ink2 : th.alert;
      const s = new Path2D();
      s.moveTo(x - cw / 2, y), s.lineTo(x - 3, y);
      s.moveTo(x - 3, y - 7), s.lineTo(x - 3, y + 7);
      s.moveTo(x + 3, y - 7), s.lineTo(x + 3, y + 7);
      s.moveTo(x + 3, y), s.lineTo(x + cw / 2, y);
      if (c.ok) s.moveTo(x - 3, y), s.lineTo(x + 3, y);
      else s.moveTo(x - 2, y + 6), s.lineTo(x + 2, y - 6);
      this.stroke(g, s, color, 1.3, 1);
      const words = c.label.split(" ");
      words.forEach((wd, j) => this.text(g, wd, x, y + 15 + j * 9, color, 7.5, "center", c.ok ? 0.75 : 1));
    });
    const coil = new Path2D();
    coil.arc(coilX - 3, y, 9, Math.PI * 0.62, Math.PI * 1.38);
    coil.moveTo(coilX + 3 + 9 * Math.cos(Math.PI * 0.38), y + 9 * Math.sin(Math.PI * 0.38));
    coil.arc(coilX + 3, y, 9, Math.PI * 0.38, -Math.PI * 0.38, true);
    const cc = energized ? th.ink2 : th.alert;
    if (energized) {
      g.fillStyle = rgba(th.ink2, 0.25);
      g.beginPath();
      g.arc(coilX, y, 7, 0, Math.PI * 2);
      g.fill();
    }
    this.stroke(g, coil, cc, 1.4, 1);
    this.text(g, this.coil, coilX, y + 18, cc, 8, "center", 1, "IBM Plex Mono", 600);
    this.text(g, energized ? "ENERGIZED" : `OPEN AT ${open + 1}`, coilX, y - 16, cc, 7.5, "center", 0.8);
    g.globalAlpha = 1;
    // current flows from the left rail through every closed contact up to the first open one
    this.run += dt;
    const end = open === n ? x1 : xs[open] - 3;
    const cur = new Path2D();
    cur.moveTo(x0, y);
    cur.lineTo(end, y);
    b.setLineDash([3, 6]);
    b.lineDashOffset = -this.run * 30;
    this.stroke(b, cur, th.ink2, 1.6, 0.9 * reveal);
    b.setLineDash([]);
    b.lineDashOffset = 0;
  }
}
