import { AxElement, onData, svg } from "./core";
import { hub } from "./hub";

type P = { x: number; y: number };

/**
 * A viewport overlay that draws leader lines. With a finding open, lines run from its card to every point where a
 * view shows one of its evidence records. With a record hovered in one view, lines join the places other views
 * show the same record. Lines are drawn only while something is open or hovered, so the overlay costs nothing at
 * rest.
 */
export class AxLinks extends AxElement {
  source: ((id: string) => P | null) | null = null;
  private root!: SVGSVGElement;
  private stopData?: () => void;
  /** When each leader first appeared. The overlay is rebuilt on every data tick, and the lock-on animation of a
   * rebuilt leader starts at a negative delay equal to its age, so it runs once and then holds. */
  private born = new Map<string, number>();

  protected init() {
    this.root = svg("svg", { class: "links__svg" });
    this.append(this.root);
    hub.addEventListener("change", () => this.draw());
  }

  protected connected() {
    this.stopData = onData(() => hub.active && this.draw());
  }

  protected disconnected() {
    this.stopData?.();
  }

  draw() {
    const g: SVGElement[] = [];
    const now = performance.now();
    const alive = new Map<string, number>();
    const age = (key: string) => {
      const t = this.born.get(key) ?? now;
      alive.set(key, t);
      return now - t;
    };
    const f = hub.inspect;
    let n = 1;
    if (f && this.source) {
      const s = this.source(f.id);
      if (s) {
        const seen = new Set<string>();
        for (const id of f.evidence)
          hub.locate(id).forEach((t, i) => {
            const k = `${Math.round(t.x)}:${Math.round(t.y)}`;
            if (seen.has(k)) return;
            seen.add(k);
            g.push(...this.leader(s, t, f.severity, false, age(`${f.id}|${id}|${i}`)));
          });
        n = seen.size;
        g.push(svg("circle", { cx: s.x, cy: s.y, r: 2.5, class: "links__src" }));
      }
    } else if (hub.hover) {
      const pts = hub.locate(hub.hover);
      for (let i = 1; i < pts.length; i++) g.push(...this.leader(pts[0], pts[i], "info", true, age(`${hub.hover}|${i}`)));
      n = pts.length - 1;
    }
    // many leaders at full strength turn into a tangle, so line opacity falls with the square root of their count
    this.root.style.setProperty("--lk", Math.max(0.2, Math.min(1, Math.sqrt(2 / Math.max(1, n)))).toFixed(3));
    this.root.replaceChildren(...g);
    this.born = alive;
  }

  private leader(s: P, t: P, sev: string, soft = false, age = 0): SVGElement[] {
    const dir = t.x < s.x ? -1 : 1;
    const out = s.x + dir * 14;
    const dy = t.y - s.y;
    const run = Math.abs(t.x - out);
    const diag = Math.min(Math.abs(dy), Math.max(0, run - 10));
    const mx = out + dir * diag;
    // a target almost straight above or below gets a vertical elbow, since the sideways run would leave the source
    // column
    const steep = Math.abs(t.x - s.x) < 40 && Math.abs(dy) > Math.abs(t.x - s.x);
    const d = steep ? `M${s.x},${s.y} V${(s.y + t.y) / 2} H${t.x} V${t.y}` : `M${s.x},${s.y} H${out} L${mx},${s.y + Math.sign(dy) * diag} L${mx},${t.y} H${t.x}`;
    const base = svg("path", { d, class: `links__path is-${sev}${soft ? " is-soft" : ""}` });
    if (!soft) base.setAttribute("pathLength", "1");
    // the leader traces out from the source, then four corner brackets close on the target with a small
    // overshoot and hold
    const r = 6, k = 3;
    let br = "";
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) br += `M${t.x + sx * r},${t.y + sy * (r - k)}V${t.y + sy * r}H${t.x + sx * (r - k)}`;
    const lock = svg("path", { d: br, class: `links__lock is-${sev}` });
    const dot = svg("circle", { cx: t.x, cy: t.y, r: 1.4, class: `links__dot is-${sev}` });
    for (const n of [base, lock, dot]) n.style.setProperty("--age", `${-Math.round(age)}ms`);
    return [base, lock, dot];
  }
}
