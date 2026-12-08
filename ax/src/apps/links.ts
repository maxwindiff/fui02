import { AxElement, ambientLoop, onData, svg } from "../ax";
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
  private stopLoop?: () => void;
  private paths: SVGPathElement[] = [];
  private phase = 0;

  protected init() {
    this.root = svg("svg", { class: "links__svg" });
    this.append(this.root);
    hub.addEventListener("change", () => this.draw());
  }

  protected connected() {
    this.stopData = onData(() => hub.active && this.draw());
    this.stopLoop = ambientLoop(1.6, (ph) => {
      if (!this.paths.length) return;
      this.phase = ph;
      for (const p of this.paths) p.style.strokeDashoffset = String(-ph * 24);
    });
  }

  protected disconnected() {
    this.stopData?.();
    this.stopLoop?.();
  }

  draw() {
    const g: SVGElement[] = [];
    this.paths = [];
    const f = hub.inspect;
    if (f && this.source) {
      const s = this.source(f.id);
      if (s) {
        const seen = new Set<string>();
        for (const id of f.evidence)
          for (const t of hub.locate(id)) {
            const k = `${Math.round(t.x)}:${Math.round(t.y)}`;
            if (seen.has(k)) continue;
            seen.add(k);
            g.push(...this.leader(s, t, f.severity));
          }
        g.push(svg("circle", { cx: s.x, cy: s.y, r: 2.5, class: "links__src" }));
      }
    } else if (hub.hover) {
      const pts = hub.locate(hub.hover);
      for (let i = 1; i < pts.length; i++) g.push(...this.leader(pts[0], pts[i], "info", true));
    }
    this.root.replaceChildren(...g);
  }

  private leader(s: P, t: P, sev: string, soft = false): SVGElement[] {
    const dir = t.x < s.x ? -1 : 1;
    const out = s.x + dir * 14;
    const dy = t.y - s.y;
    const run = Math.abs(t.x - out);
    const diag = Math.min(Math.abs(dy), Math.max(0, run - 10));
    const mx = out + dir * diag;
    const d = `M${s.x},${s.y} H${out} L${mx},${s.y + Math.sign(dy) * diag} L${mx},${t.y} H${t.x}`;
    const base = svg("path", { d, class: `links__path is-${sev}${soft ? " is-soft" : ""}` });
    const flow = svg("path", { d, class: `links__flow is-${sev}` });
    flow.style.strokeDashoffset = String(-this.phase * 24);
    this.paths.push(flow);
    return [base, flow, svg("circle", { cx: t.x, cy: t.y, r: 4, class: `links__ring is-${sev}` }), svg("circle", { cx: t.x, cy: t.y, r: 1.4, class: `links__dot is-${sev}` })];
  }
}
