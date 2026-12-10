import { AxElement, DIALECTS, onData, storeOf, svg } from "./core";
import { hub, type Hit, type Ripple } from "./hub";

type P = { x: number; y: number };
type Lead = { at: number; soft?: boolean; wave?: boolean; pulse?: boolean };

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
 */
export class AxLinks extends AxElement {
  source: ((id: string) => P | null) | null = null;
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
            put(key, () => this.leader(s, t, f.severity, { at, pulse: true }, now), s, t);
          });
        n = seen.size;
        put(`${f.id}|src`, () => [svg("circle", { cx: s.x, cy: s.y, r: 2.5, class: "links__src" })], s);
      }
    } else {
      const r = hub.lock?.kind === "select" ? hub.lock : null;
      for (const id of hub.selection)
        hub.locate(id).forEach((t, i) => {
          const hit = hitOf(r, id, i);
          const key = `sel|${id}|${i}`;
          const at = timeOf(key, hit, true);
          // the leaders of a select fade once they land, and the brackets stay
          const lead = hit && !hit.src && r?.from && now < at + 900 * dur ? r.from : null;
          put(key, () => (lead ? this.leader(lead, t, "info", { at, wave: true, pulse: true }, now) : this.bracket(t, "info", at, now)), ...(lead ? [lead, t] : [t]));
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
          put(key, () => this.leader(from, t, "info", { at, soft: true }, now), from, t);
        });
        n = Math.max(1, pts.length - 1);
      }
    }

    // many leaders at full strength turn into a tangle, so line opacity falls with the square root of their count
    const lk = Math.max(0.2, Math.min(1, Math.sqrt(2 / Math.max(1, n)))).toFixed(3);
    for (const [k, t] of this.dying) if (now - t.t > 160) this.dying.delete(k);
    for (const [k, g] of this.shown)
      if (!groups.has(k) && !this.dying.has(k)) {
        g.classList.add("is-out");
        this.dying.set(k, { g, t: now });
      }
    for (const k of groups.keys()) this.dying.delete(k);
    this.born = alive;
    const sig = `${lk};${[...groups].map(([k, g]) => `${k}@${g.sig}`).join(";")};${[...this.dying.keys()].join(";")}`;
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
    this.root.replaceChildren(...[...this.dying.values()].map((d) => d.g), ...next.values());
    clearTimeout(this.outTimer);
    if (this.dying.size) this.outTimer = window.setTimeout(() => this.draw(), 170);
  }

  /** Four corner brackets that close on `t` with a small overshoot at time `at`, and a dot at its center. */
  private bracket(t: P, sev: string, at: number, now: number): SVGElement[] {
    const r = 6, k = 3;
    let d = "";
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d += `M${t.x + sx * r},${t.y + sy * (r - k)}V${t.y + sy * r}H${t.x + sx * (r - k)}`;
    const lock = svg("path", { d, class: `links__lock is-${sev}` });
    const dot = svg("circle", { cx: t.x, cy: t.y, r: 1.4, class: `links__dot is-${sev}` });
    for (const n of [lock, dot]) n.style.setProperty("--at", `${Math.round(at - now)}ms`);
    return [lock, dot];
  }

  /** A leader from `s` that reaches `t` when its bracket closes at `o.at`. */
  private leader(s: P, t: P, sev: string, o: Lead, now: number): SVGElement[] {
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
    const base = svg("path", { d, class: `links__path is-${sev}${o.soft ? " is-soft" : ""}${o.wave ? " is-wave" : ""}` });
    const nodes: SVGElement[] = [base];
    if (!o.soft) base.setAttribute("pathLength", "1");
    if (o.pulse) nodes.push(svg("path", { d, pathLength: 1, class: "links__pulse" }));
    const at = `${Math.round(o.at - now)}ms`;
    for (const n of nodes) n.style.setProperty("--at", at);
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
