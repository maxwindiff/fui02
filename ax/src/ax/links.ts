import { AxElement, DIALECTS, onData, storeOf, svg } from "./core";
import { hub, panelAt, TRACE, type Hit, type Ripple, type Spot, type Target } from "./hub";

type P = Spot;
type Box = { left: number; top: number; right: number; bottom: number };
/** How long a select's leader shows from the start of its trace until it has faded, in ms at the snap dialect. */
const WAVE = 300;
/** `faint` gives the time a persistent leader fades in, after the ripple's own leader has faded. */
type Lead = { at: number; soft?: boolean; wave?: boolean; pulse?: boolean; faint?: number };

const kindOf = (t: P): Target => t.kind ?? (t.w ? "row" : "point");
/** The radius of a point's ring and of an object's diamond. */
const ring = (t: P) => (t.r ?? 2) + 4;
const diamond = (t: P) => (t.r ?? 6) + 5;
/** How far the lock on a spot without a box reaches from its centre. A point's ticks reach 3px past its ring. */
const reach = (t: P) => {
  const k = kindOf(t);
  return k === "point" ? ring(t) + 3 : k === "object" ? diamond(t) : (t.r ?? 7) + 3;
};
/** How far the lock on a box stands off the box. */
const OUT = 1.5;

/**
 * A viewport overlay that draws leader lines and locks. With a finding open, lines run from its card to every point
 * where a view shows one of its evidence records. A selection gets a lock on each of its records, and a hovered
 * record gets lines joining the places other views show it. Each lock is drawn in the shape for the `kind` of its
 * anchor point (`Target` in hub.ts).
 *
 * Each gesture plays as a ripple that the hub times: locks close one view after another, each leader traces toward
 * its lock with a bright pulse at its head, and the leaders of a select fade once they have landed. The lines of a
 * hover or a previewed finding appear at once and go at once, so a sweep replaces them without a wait. Other lines
 * and locks that go away fade out over 150 ms. The overlay draws only while something is lit and leaves the DOM
 * alone while nothing moves, so it costs nothing at rest.
 *
 * Leaders between panels leave the source panel by the edge facing the target and run along the gutter beside it.
 * The stretches that cross a panel draw at 70% strength through a mask, so lines over plots and text stay quiet.
 *
 * With `persist` set, as in an orbit layout, faint leaders at about 12% strength keep joining the views that show
 * the selection once the ripple's own leaders have faded. They run from the view whose panel sits nearest the middle
 * of the screen, where an orbit keeps the work. Opening a finding draws its own leaders at full strength in their place.
 */
export class AxLinks extends AxElement {
  source: ((id: string) => P | null) | null = null;
  private keep = false;
  private root!: SVGSVGElement;
  private stopData?: () => void;
  /** When each lock without a ripple landed, so the overlay, which is rebuilt on every data tick, keeps its timing. */
  private born = new Map<string, number>();
  /** The groups drawn last, and groups that went away and are fading out, with the time they went. */
  private shown = new Map<string, SVGGElement[]>();
  private dying = new Map<string, { g: SVGGElement[]; t: number }>();
  private sig = "";
  /** The groups drawn last for a hover or a preview, which go without fading out. */
  private quick = new Set<string>();
  private outTimer = 0;

  protected init() {
    this.root = svg("svg", { class: "links__svg" });
    this.append(this.root);
    this.listen(hub, "change", () => this.draw());
    this.listen(document, "ax-layout", () => hub.active && this.draw());
  }

  get persist() {
    return this.keep;
  }

  set persist(on: boolean) {
    if (on === this.keep) return;
    this.keep = on;
    this.draw();
  }

  protected connected() {
    this.stopData = onData(() => (hub.active || this.dying.size) && this.draw());
  }

  protected disconnected() {
    this.stopData?.();
  }

  draw() {
    const now = performance.now();
    const dur = DIALECTS[storeOf(this).s.dialect].dur;
    const groups = new Map<string, { sig: string; nodes: () => SVGElement[] }>();
    const quick = new Set<string>();
    const alive = new Map<string, number>();
    // a record without a ripple behind it locks when it first appears, or at once when code changed the selection
    const timeOf = (key: string, hit: Hit | undefined, still = false) => {
      const t = hit?.at ?? this.born.get(key) ?? (still ? now - 1e4 : now + TRACE * dur);
      if (!hit) alive.set(key, t);
      return t;
    };
    const hitOf = (r: Ripple | null, id: string, n: number) => r?.hits.find((h) => h.id === id && h.n === n);
    const boxes = new Map<string, Box | null>();
    const boxOf = (p: P) => {
      const k = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (!boxes.has(k)) boxes.set(k, panelAt(p)?.getBoundingClientRect() ?? null);
      return boxes.get(k)!;
    };
    // locks keep 2px inside their panel and the viewport, so a mark on a panel's edge does not hang off it
    const fit = (t: P): P => {
      if (t.w) {
        // a box wider than the part of it in view, such as a long source line, is cut to its panel
        const b = boxOf(t), hh = (t.h ?? t.w) / 2, m = 2 + OUT;
        if (!b) return t;
        const l = Math.max(t.x - t.w / 2, b.left + m), r = Math.min(t.x + t.w / 2, b.right - m);
        const u = Math.max(t.y - hh, b.top + m), d = Math.min(t.y + hh, b.bottom - m);
        if (r - l === t.w && d - u === hh * 2) return t;
        return r > l && d > u ? { ...t, x: (l + r) / 2, y: (u + d) / 2, w: r - l, h: d - u } : t;
      }
      const r = reach(t), b = boxOf(t);
      const lo = { x: Math.max(r + 2, b ? b.left + r + 2 : 0), y: Math.max(r + 2, b ? b.top + r + 2 : 0) };
      const hi = { x: Math.min(innerWidth - r - 2, b ? b.right - r - 2 : Infinity), y: Math.min(innerHeight - r - 2, b ? b.bottom - r - 2 : Infinity) };
      return { ...t, x: Math.min(Math.max(t.x, lo.x), Math.max(lo.x, hi.x)), y: Math.min(Math.max(t.y, lo.y), Math.max(lo.y, hi.y)) };
    };
    // a leader meets the outside of the lock on the side facing its other end, so it stops short of the element
    const edge = (p: P, q: P): P => {
      if (!p.w && !p.kind) return p;
      const hw = p.w ? p.w / 2 + OUT : reach(p), hh = p.w ? (p.h ?? 0) / 2 + OUT : hw;
      if (q.x < p.x - hw) return { x: p.x - hw, y: p.y };
      if (q.x > p.x + hw) return { x: p.x + hw, y: p.y };
      return { x: p.x, y: q.y < p.y ? p.y - hh : p.y + hh };
    };
    const route = (s: P, t: P) => this.route(edge(s, t), edge(t, s), boxOf(s), boxOf(t));
    const put = (key: string, nodes: () => SVGElement[], ...pts: P[]) =>
      groups.set(key, { sig: pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(" "), nodes });

    const f = hub.inspect;
    let n = 1;
    if (f && this.source) {
      const s = this.source(f.id);
      if (s) {
        const r = hub.lock?.kind === "open" ? hub.lock : null;
        const seen = new Set<string>();
        for (const id of f.evidence)
          hub.locate(id).forEach((t, i) => {
            const k = `${Math.round(t.x)}:${Math.round(t.y)}`;
            if (seen.has(k)) return;
            seen.add(k);
            const key = `${f.id}|${id}|${i}`;
            const at = timeOf(key, hitOf(r, id, i), hub.previewing);
            const ft = fit(t);
            put(key, () => this.leader(route(s, ft), ft, f.severity, { at, pulse: !hub.previewing }, now), s, t);
            if (hub.previewing) quick.add(key);
          });
        n = seen.size;
        put(`${f.id}|src`, () => [svg("circle", { cx: s.x, cy: s.y, r: 2.5, class: "links__src" })], s);
      }
    } else {
      const r = hub.lock?.kind === "select" ? hub.lock : null;
      // persistent leaders converge on the point in the panel nearest the middle of the screen, where an orbit keeps
      // the work; panels rank by their centres, so the same view stays the origin from one selection to the next
      let home: P | null = null;
      if (this.keep) {
        const mid = (p: P) => {
          const b = boxOf(p) ?? { left: p.x, right: p.x, top: p.y, bottom: p.y };
          return Math.hypot((b.left + b.right) / 2 - innerWidth / 2, (b.top + b.bottom) / 2 - innerHeight / 2);
        };
        for (const id of hub.selection) for (const p of hub.locate(id)) if (!home || mid(p) < mid(home)) home = p;
      }
      for (const id of hub.selection)
        hub.locate(id).forEach((t, i) => {
          const hit = hitOf(r, id, i);
          const key = `sel|${id}|${i}`;
          const at = timeOf(key, hit, true);
          // the leaders of a select fade once they land, and the locks stay
          const fade = at + (WAVE - TRACE) * dur;
          const lead = hit && !hit.src && r?.from && now < fade ? r.from : null;
          const ft = fit(t);
          if (lead) put(key, () => this.leader(route(lead, ft), ft, "info", { at, wave: true, pulse: true }, now), lead, t);
          else if (home && t !== home) put(key, () => this.leader(route(home, ft), ft, "info", { at, faint: hit ? fade : -Infinity }, now), home, t);
          else put(key, () => this.lock(ft, "info", at, now), t);
        });
      const h = hub.hover;
      if (h && !hub.selection.has(h)) {
        const pts = hub.locate(h);
        const r = hub.hovered;
        const from = r?.from ?? pts[0];
        pts.forEach((t, i) => {
          const hit = hitOf(r, h, i);
          if (hit ? hit.src : t === from) return;
          const key = `hov|${h}|${i}`;
          const at = timeOf(key, hit);
          const ft = fit(t);
          put(key, () => this.leader(route(from, ft), ft, "info", { at, soft: true }, now), from, t);
          quick.add(key);
        });
        n = Math.max(1, pts.length - 1);
      }
    }

    // many leaders at full strength turn into a tangle, so line opacity falls with the square root of their count
    const lk = Math.max(0.2, Math.min(1, Math.sqrt(2 / Math.max(1, n)))).toFixed(3);
    const scope = this.closest("ax-screen") ?? document;
    const panes = groups.size ? [...scope.querySelectorAll("ax-panel")].map((p) => p.getBoundingClientRect()).filter((b) => b.width && b.height) : [];
    const mask = panes.map((b) => `${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)},${Math.round(b.height)}`).join(" ");
    for (const [k, t] of this.dying) if (now - t.t > 160) this.dying.delete(k);
    for (const [k, g] of this.shown)
      if (!groups.has(k) && !this.dying.has(k) && !this.quick.has(k)) {
        for (const e of g) e.classList.add("is-out");
        this.dying.set(k, { g, t: now });
      }
    for (const k of groups.keys()) this.dying.delete(k);
    this.born = alive;
    this.quick = quick;
    const sig = `${Math.round(hub.lock?.t0 ?? 0)};${lk};${mask};${[...groups].map(([k, g]) => `${k}@${g.sig}`).join(";")};${[...this.dying.keys()].join(";")}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.root.style.setProperty("--lk", lk);
    // the lines of every group share one masked layer, since a mask on each line costs a full-screen pass per line
    const next = new Map<string, SVGGElement[]>();
    for (const [k, g] of groups) {
      const lines = svg("g"), marks = svg("g");
      for (const n of g.nodes()) (n.classList.contains("links__path") || n.classList.contains("links__pulse") ? lines : marks).append(n);
      next.set(k, [lines, marks]);
    }
    this.shown = next;
    const m = svg("mask", { id: "ax-links-mask", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: innerWidth, height: innerHeight });
    m.append(svg("rect", { x: 0, y: 0, width: innerWidth, height: innerHeight, fill: "#fff" }));
    for (const b of panes) m.append(svg("rect", { x: b.left, y: b.top, width: b.width, height: b.height, fill: "#b3b3b3" }));
    const defs = svg("defs");
    defs.append(m);
    const all = [...[...this.dying.values()].map((d) => d.g), ...next.values()];
    const masked = svg("g", { mask: "url(#ax-links-mask)" });
    masked.append(...all.map(([lines]) => lines));
    this.root.replaceChildren(defs, masked, ...all.map(([, marks]) => marks));
    clearTimeout(this.outTimer);
    if (this.dying.size) this.outTimer = window.setTimeout(() => this.draw(), 170);
  }

  /**
   * The lock on `t`, which closes at time `at` by scaling in toward the element. Its shape follows the kind of
   * element, and it stands clear of the element, so the text in a cell or a small point stays legible.
   */
  private lock(t: P, sev: string, at: number, now: number): SVGElement[] {
    const k = kindOf(t), { x, y } = t;
    const hw = (t.w ?? 0) / 2 + OUT, hh = (t.h ?? t.w ?? 0) / 2 + OUT;
    const nodes: SVGElement[] = [];
    let d = "";
    if (k === "point") {
      const r = ring(t);
      nodes.push(svg("circle", { cx: x, cy: y, r }));
      d = `M${x - r},${y}h-3M${x + r},${y}h3M${x},${y - r}v-3M${x},${y + r}v3`;
    } else if (k === "object") {
      const r = diamond(t);
      d = `M${x},${y - r}L${x + r},${y}L${x},${y + r}L${x - r},${y}Z`;
      nodes.push(svg("circle", { cx: x, cy: y, r: 1.4, class: `links__dot is-${sev}` }));
    } else if (k === "row") {
      // an open bracket under the row, so the locks on neighbouring rows stay apart and the row's text stays clear
      d = `M${x - hw},${y}V${y + hh}H${x + hw}V${y}`;
    } else if (k === "text") {
      const a = Math.min(hh, 5);
      d = `M${x - hw - 3},${y - a}L${x - hw},${y}L${x - hw - 3},${y + a}M${x + hw + 3},${y - a}L${x + hw},${y}L${x + hw + 3},${y + a}`;
    } else {
      const c = Math.max(3, Math.min(7, Math.round(Math.min(hw, hh) * 0.5)));
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d += `M${x + sx * hw},${y + sy * (hh - c)}V${y + sy * hh}H${x + sx * (hw - c)}`;
    }
    if (d) nodes.push(svg("path", { d }));
    for (const n of nodes) {
      if (!n.classList.contains("links__dot")) n.setAttribute("class", `links__lock is-${sev} is-${k}`);
      n.style.setProperty("--at", `${Math.round(at - now)}ms`);
      n.style.transformOrigin = `${x}px ${y}px`;
    }
    return nodes;
  }

  /**
   * The path of a leader from `s` to `t`. Between panels it leaves the source panel `sp` by the edge facing the
   * target panel `tp`, runs along the gutter, and turns into the target. A target below or above takes the gutter
   * under or over the source first, since layouts split into rows of panels. Within a panel, or between overlapping
   * ones, it leaves sideways and bends at 45 degrees.
   */
  private route(s: P, t: P, sp: Box | null, tp: Box | null): string {
    const g = 5;
    if (sp && tp && (sp.left !== tp.left || sp.top !== tp.top)) {
      if (tp.top >= sp.bottom - 1) return `M${s.x},${s.y} V${sp.bottom + g} H${t.x} V${t.y}`;
      if (tp.bottom <= sp.top + 1) return `M${s.x},${s.y} V${sp.top - g} H${t.x} V${t.y}`;
      if (tp.left >= sp.right - 1) return `M${s.x},${s.y} H${sp.right + g} V${t.y} H${t.x}`;
      if (tp.right <= sp.left + 1) return `M${s.x},${s.y} H${sp.left - g} V${t.y} H${t.x}`;
    }
    const dir = t.x < s.x ? -1 : 1;
    const out = s.x + dir * 14;
    const dy = t.y - s.y;
    const run = Math.abs(t.x - out);
    const diag = Math.min(Math.abs(dy), Math.max(0, run - 10));
    const mx = out + dir * diag;
    // a target almost straight above or below gets a vertical elbow, since the sideways run would leave the source
    // column
    const steep = Math.abs(t.x - s.x) < 40 && Math.abs(dy) > Math.abs(t.x - s.x);
    return steep ? `M${s.x},${s.y} V${(s.y + t.y) / 2} H${t.x} V${t.y}` : `M${s.x},${s.y} H${out} L${mx},${s.y + Math.sign(dy) * diag} L${mx},${t.y} H${t.x}`;
  }

  /** A leader along the path `d` that reaches `t` when its lock closes at `o.at`. */
  private leader(d: string, t: P, sev: string, o: Lead, now: number): SVGElement[] {
    const faint = o.faint != null;
    const kind = o.soft ? " is-soft" : faint ? " is-faint" : o.wave ? " is-wave" : "";
    const base = svg("path", { d, class: `links__path is-${sev}${kind}` });
    const nodes: SVGElement[] = [base];
    if (!o.soft && !faint) base.setAttribute("pathLength", "1");
    if (o.pulse) nodes.push(svg("path", { d, pathLength: 1, class: "links__pulse" }));
    const at = `${Math.round(o.at - now)}ms`;
    for (const n of nodes) n.style.setProperty("--at", faint ? `${Math.max(-1e4, Math.round(o.faint! - now))}ms` : at);
    return [...nodes, ...this.lock(t, sev, o.at, now)];
  }
}
