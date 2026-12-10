import { AxElement, DIALECTS, onData, storeOf, svg } from "./core";
import { hub, panelAt, type Hit, type Ripple } from "./hub";

type P = { x: number; y: number; r?: number; w?: number; h?: number };
type Box = { left: number; top: number; right: number; bottom: number };
/** `faint` gives the time a persistent leader fades in, after the ripple's own leader has faded. */
type Lead = { at: number; soft?: boolean; wave?: boolean; pulse?: boolean; faint?: number };

/**
 * A viewport overlay that draws leader lines and lock brackets. With a finding open, lines run from its card to
 * every point where a view shows one of its evidence records. A selection gets a bracket on each of its records,
 * and a hovered record gets lines joining the places other views show it.
 *
 * Each gesture plays as a ripple that the hub times: brackets close one view after another, each leader traces
 * toward its bracket with a bright pulse at its head, and the leaders of a select fade once they have landed.
 * Panels that hold none of the records dim until the ripple is over. Lines and brackets that go away fade out over
 * 150 ms. The overlay draws only while something is lit and leaves the DOM alone while nothing moves, so it costs
 * nothing at rest.
 *
 * Leaders between panels leave the source panel by the edge facing the target and run along the gutter beside it.
 * The stretches that cross a panel draw at 40% strength through a mask, so lines over plots and text stay quiet.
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
  private shown = new Map<string, SVGGElement>();
  private dying = new Map<string, { g: SVGGElement; t: number }>();
  private sig = "";
  private dimFor: Ripple | null = null;
  private dimmed = new Set<Element>();
  private dimTimer = 0;
  private outTimer = 0;

  protected init() {
    this.root = svg("svg", { class: "links__svg" });
    this.append(this.root);
    this.listen(hub, "change", () => {
      if (hub.lock !== this.dimFor) this.dim(hub.lock);
      this.draw();
    });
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
    this.undim();
  }

  draw() {
    const now = performance.now();
    const dur = DIALECTS[storeOf(this).s.dialect].dur;
    const groups = new Map<string, { sig: string; nodes: () => SVGElement[] }>();
    const alive = new Map<string, number>();
    // a record without a ripple behind it locks when it first appears, or at once when code changed the selection
    const timeOf = (key: string, hit: Hit | undefined, still = false) => {
      const t = hit?.at ?? this.born.get(key) ?? (still ? now - 1e4 : now + 220 * dur);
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
    // brackets keep 2px inside their panel and the viewport, so a mark on a panel's edge does not hang off it
    const fit = (t: P): P => {
      if (t.w) return t;
      const r = (t.r ?? 7) + 3, b = boxOf(t);
      const lo = { x: Math.max(r + 2, b ? b.left + r + 2 : 0), y: Math.max(r + 2, b ? b.top + r + 2 : 0) };
      const hi = { x: Math.min(innerWidth - r - 2, b ? b.right - r - 2 : Infinity), y: Math.min(innerHeight - r - 2, b ? b.bottom - r - 2 : Infinity) };
      return { x: Math.min(Math.max(t.x, lo.x), Math.max(lo.x, hi.x)), y: Math.min(Math.max(t.y, lo.y), Math.max(lo.y, hi.y)), r: t.r };
    };
    // a leader to or from a row meets the row's edge on the side facing the other end
    const edge = (p: P, q: P): P => {
      if (!p.w) return p;
      const hw = p.w / 2, hh = (p.h ?? 0) / 2;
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
            const at = timeOf(key, hitOf(r, id, i));
            const ft = fit(t);
            put(key, () => this.leader(route(s, ft), ft, f.severity, { at, pulse: true }, now), s, t);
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
          // the leaders of a select fade once they land, and the brackets stay
          const fade = at + 900 * dur;
          const lead = hit && !hit.src && r?.from && now < fade ? r.from : null;
          const ft = fit(t);
          if (lead) put(key, () => this.leader(route(lead, ft), ft, "info", { at, wave: true, pulse: true }, now), lead, t);
          else if (home && t !== home) put(key, () => this.leader(route(home, ft), ft, "info", { at, faint: hit ? fade : -Infinity }, now), home, t);
          else put(key, () => this.bracket(ft, "info", at, now), t);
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
      if (!groups.has(k) && !this.dying.has(k)) {
        g.classList.add("is-out");
        this.dying.set(k, { g, t: now });
      }
    for (const k of groups.keys()) this.dying.delete(k);
    this.born = alive;
    const sig = `${lk};${mask};${[...groups].map(([k, g]) => `${k}@${g.sig}`).join(";")};${[...this.dying.keys()].join(";")}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.root.style.setProperty("--lk", lk);
    const next = new Map<string, SVGGElement>();
    for (const [k, g] of groups) {
      const el = svg("g");
      el.append(...g.nodes());
      next.set(k, el);
    }
    this.shown = next;
    const m = svg("mask", { id: "ax-links-mask", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: innerWidth, height: innerHeight });
    m.append(svg("rect", { x: 0, y: 0, width: innerWidth, height: innerHeight, fill: "#fff" }));
    for (const b of panes) m.append(svg("rect", { x: b.left, y: b.top, width: b.width, height: b.height, fill: "#666" }));
    const defs = svg("defs");
    defs.append(m);
    this.root.replaceChildren(defs, ...[...this.dying.values()].map((d) => d.g), ...next.values());
    clearTimeout(this.outTimer);
    if (this.dying.size) this.outTimer = window.setTimeout(() => this.draw(), 170);
  }

  /**
   * Four corner brackets that close on `t` with an overshoot at time `at`, and a dot at its center. They clear the
   * mark's radius by 3px, so they frame the view's own highlight.
   */
  private bracket(t: P, sev: string, at: number, now: number): SVGElement[] {
    // a row gets corners just inside its own box, so the locks on neighbouring rows stay apart
    const rx = t.w ? t.w / 2 - 1 : (t.r ?? 7) + 3, ry = t.h ? t.h / 2 - 0.5 : rx;
    const k = Math.max(3, Math.round(Math.min(rx, ry) * 0.45));
    let d = "";
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d += `M${t.x + sx * rx},${t.y + sy * (ry - k)}V${t.y + sy * ry}H${t.x + sx * (rx - k)}`;
    const lock = svg("path", { d, class: `links__lock is-${sev}${t.w ? " is-row" : ""}` });
    const nodes: SVGElement[] = [lock];
    if (!t.w) nodes.push(svg("circle", { cx: t.x, cy: t.y, r: 1.4, class: `links__dot is-${sev}` }));
    for (const n of nodes) n.style.setProperty("--at", `${Math.round(at - now)}ms`);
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

  /** A leader along the path `d` that reaches `t` when its bracket closes at `o.at`. */
  private leader(d: string, t: P, sev: string, o: Lead, now: number): SVGElement[] {
    const faint = o.faint != null;
    const kind = o.soft ? " is-soft" : faint ? " is-faint" : o.wave ? " is-wave" : "";
    const base = svg("path", { d, class: `links__path is-${sev}${kind}` });
    const nodes: SVGElement[] = [base];
    if (!o.soft && !faint) base.setAttribute("pathLength", "1");
    if (o.pulse) nodes.push(svg("path", { d, pathLength: 1, class: "links__pulse" }));
    const at = `${Math.round(o.at - now)}ms`;
    for (const n of nodes) {
      n.style.setProperty("--at", faint ? `${Math.max(-1e4, Math.round(o.faint! - now))}ms` : at);
      n.setAttribute("mask", "url(#ax-links-mask)");
    }
    return [...nodes, ...this.bracket(t, sev, o.at, now)];
  }

  /**
   * Dims the panels that hold none of the ripple's records until its last lock has landed. A hover ripple leaves
   * the panels as they are.
   */
  private dim(r: Ripple | null) {
    if (r?.kind === "hover") return;
    this.dimFor = r;
    this.undim();
    const next = new Set<Element>();
    if (r) {
      const keep = [r.panel, ...r.hits.map((h) => h.panel)].filter((p): p is Element => !!p);
      const scope = this.closest("ax-screen") ?? document;
      for (const p of scope.querySelectorAll("ax-panel")) {
        if (!p.getClientRects().length || keep.some((k) => p.contains(k))) continue;
        const up = p.parentElement?.closest("ax-panel");
        if (up && next.has(up)) continue;
        next.add(p);
      }
      const dur = DIALECTS[storeOf(this).s.dialect].dur;
      if (next.size) this.dimTimer = window.setTimeout(() => this.undim(), r.end - performance.now() + 420 * dur);
    }
    for (const p of next) p.classList.add("is-dim");
    this.dimmed = next;
  }

  private undim() {
    clearTimeout(this.dimTimer);
    for (const p of this.dimmed) p.classList.remove("is-dim");
    this.dimmed.clear();
  }
}
