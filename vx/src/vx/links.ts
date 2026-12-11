import { VxElement, svg, ticker, reducedMotion } from "./core";
import { hub, type Spot } from "./hub";

/** A run from `a` to `b` that goes straight first and turns 45 degrees for the last stretch. */
function elbow(a: Spot, b: Spot) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax >= ay) {
    const mx = a.x + Math.sign(dx) * (ax - ay);
    return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}H${mx.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  const my = a.y + Math.sign(dy) * (ay - ax);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}V${my.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/**
 * An overlay that joins every anchor of the lit record with 45 degree leaders and locks a reticle on each. It follows
 * the anchors on every frame while a record is lit, since the views under it move.
 */
export class VxLinks extends VxElement {
  private sv!: SVGSVGElement;
  private lines!: SVGPathElement;
  private rings!: SVGPathElement;
  private litId: string | null = null;
  private t0 = 0;
  private stop: (() => void) | null = null;

  protected init() {
    this.sv = svg("svg", { class: "vx-links__svg vx-vec", "aria-hidden": "true" });
    this.lines = svg("path", { class: "vx-links__line", pathLength: 1 });
    this.rings = svg("path", { class: "vx-links__ring" });
    this.sv.append(this.lines, this.rings);
    this.append(this.sv);
  }

  protected connected() {
    this.stop = ticker.add(() => this.paint());
  }

  protected disconnected() {
    this.stop?.();
  }

  private paint() {
    const id = hub.lit;
    if (id !== this.litId) {
      this.litId = id;
      this.t0 = performance.now();
    }
    if (!id) {
      if (this.lines.getAttribute("d")) {
        this.lines.setAttribute("d", "");
        this.rings.setAttribute("d", "");
      }
      return;
    }
    const box = this.getBoundingClientRect();
    const spots = hub
      .locate(id)
      .map((p) => ({ x: p.x - box.left, y: p.y - box.top, r: p.r ?? 5 }))
      .sort((a, b) => a.x - b.x);
    let d = "";
    for (let i = 1; i < spots.length; i++) d += elbow(spots[i - 1], spots[i]);
    const k = reducedMotion.matches ? 1 : Math.min(1, (performance.now() - this.t0) / 240);
    const e = 1 - (1 - k) ** 3;
    let r = "";
    for (const s of spots) {
      const R = s.r + 4 + (1 - e) * 10, L = Math.min(6, R * 0.6);
      r += `M${s.x - R} ${s.y - R + L}V${s.y - R}H${s.x - R + L}M${s.x + R - L} ${s.y - R}H${s.x + R}V${s.y - R + L}`;
      r += `M${s.x + R} ${s.y + R - L}V${s.y + R}H${s.x + R - L}M${s.x - R + L} ${s.y + R}H${s.x - R}V${s.y + R - L}`;
    }
    this.lines.setAttribute("d", d);
    this.lines.style.strokeDashoffset = String(1 - e);
    this.rings.setAttribute("d", r);
  }
}
