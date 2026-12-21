/**
 * The linked data layer shared by every view in an app. Views refer to records by id strings such as `rank:3`,
 * `step:1400` or `slice:1:0:812`. The hub keeps the selection, the hovered record and the finding under
 * inspection, and views redraw from it on `change`.
 *
 * Views also register anchors: a function from a record id to the viewport point where the view shows that
 * record, or null when it does not. The link overlay asks every anchor for the evidence of the finding under
 * inspection and draws a line to each point it gets back.
 */

import { DIALECTS, reducedMotion, store } from "./core";

export type Severity = "info" | "warn" | "alert";
export const SEV_RANK: Record<Severity, number> = { alert: 2, warn: 1, info: 0 };

export interface Finding {
  id: string;
  /** The rule that produced the finding. */
  job: string;
  title: string;
  severity: Severity;
  /** The headline number, such as `+38 ms` or `r = 0.91`. */
  metric?: string;
  /** Where the finding applies, such as `R3 · S1300-1599` or `_check_key+0x40`. */
  where?: string;
  /** Key-value rows shown when the finding is expanded. */
  facts: [string, string][];
  evidence: string[];
  /** Short labels that views draw next to particular records, keyed by record id. */
  notes?: Record<string, string>;
  /** The record a view should bring into sight when the finding is opened. */
  focus?: string;
  /** A step or time range the finding is about, for views that summarize a window. */
  range?: [number, number];
  /** A label for the range, for views that annotate it. */
  tag?: string;
  /** The key of the painter that `ax-issues` uses to draw the finding's diagram. */
  art?: string;
}

/** The strongest finding that cites a record, and the notes findings attach to it. */
export interface Mark {
  sev: Severity;
  notes: string[];
}

/**
 * The kind of element an anchor points at, which picks the shape of its lock:
 * - `point`: a point on a line or a scatter, ringed with four ticks;
 * - `cell`: a cell in a matrix, a heat map or a hex dump, or a block in a graph, framed by four corners;
 * - `row`: a row in a table or a list, or a span on a timeline, held in an open bracket under it;
 * - `text`: a token or a label, between two inward chevrons;
 * - `object`: an object in a 3D scene, in a diamond with a dot on the point.
 */
export type Target = "point" | "cell" | "row" | "text" | "object";

/**
 * A view's point for a record. The radius `r` of a small mark there, or the width and height of a box centred on the
 * point, set the size of the lock. Without a `kind`, a point with a width is a row and any other is a point.
 */
export type Spot = { x: number; y: number; r?: number; w?: number; h?: number; kind?: Target };

export type Anchor = (id: string) => Spot | null;

type P = { x: number; y: number };

/** A point where a ripple locks on: a record's anchor, the time the lock lands, and the panel that holds it. */
export interface Hit {
  id: string;
  /** Which of the record's anchor points this is, in anchor order. */
  n: number;
  x: number;
  y: number;
  r?: number;
  w?: number;
  h?: number;
  kind?: Target;
  /** When the lock lands, in ms on the `performance.now()` clock. */
  at: number;
  /** Whether the hit sits in the panel the gesture came from, so no leader runs to it. */
  src: boolean;
  panel: Element | null;
}

/** How long a leader traces before its lock lands, in ms at the snap dialect. */
export const TRACE = 90;

/**
 * A ripple: the timeline of one gesture across the views. `lock` ripples come from a select or an opened finding,
 * and `hover` ripples from a hovered record.
 */
export interface Ripple {
  kind: "select" | "open" | "hover";
  t0: number;
  /** Where leaders start: the nearest hit in the source panel, or the point of the gesture. */
  from: Spot | null;
  /** The panel the gesture came from. */
  panel: Element | null;
  hits: Hit[];
  /** When the last lock has landed. */
  end: number;
}

class Hub extends EventTarget {
  selection = new Set<string>();
  hover: string | null = null;
  inspect: Finding | null = null;
  findings: Finding[] = [];
  private marks = new Map<string, Mark>();
  private anchors = new Set<Anchor>();
  private lit = new Set<string>();
  private queued = false;
  /** The ripple of the last select or opened finding, and of the hovered record. Null when the state came from code. */
  lock: Ripple | null = null;
  hovered: Ripple | null = null;
  private stamp = { open: false, select: false, hover: false, preview: false };
  /** A count that goes up whenever the findings change. */
  rev = 0;
  /** Whether the open finding is only a preview. */
  previewing = false;

  /** Records that views should emphasize: the hovered record, the selection, and the open finding's evidence. */
  isLit(id: string) {
    return this.lit.has(id);
  }

  /** The lit records whose ids start with one of `kinds`, joined into a string, for views that redraw only when those change. */
  litKey(kinds: string[]) {
    let s = "";
    for (const id of this.lit) if (kinds.some((k) => id.startsWith(k))) s += id + " ";
    return s;
  }

  get active() {
    return this.lit.size > 0;
  }

  select(ids: string[], add = false) {
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.stamp.select = true;
    this.emit();
  }

  toggle(id: string) {
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.stamp.select = true;
    this.emit();
  }

  clear() {
    this.selection.clear();
    this.inspect = null;
    this.stamp.select = true;
    this.emit();
  }

  setHover(id: string | null) {
    if (id === this.hover) return;
    this.hover = id;
    this.stamp.hover = true;
    this.emit();
  }

  /**
   * Opens a finding, or closes it with null. A `preview`, as on hovering a finding, lights the evidence and draws its
   * leaders at once, without the tour or the `focus` event that moves views to the evidence.
   */
  open(f: Finding | null, preview = false) {
    if (f === this.inspect && preview === this.previewing) return;
    // a rescan replaces a finding with a new object of the same id, which updates the leaders without a new tour
    if (preview || (!f && this.previewing)) this.stamp.preview = true;
    else if (f?.id !== this.inspect?.id || this.previewing) this.stamp.open = true;
    this.inspect = f;
    this.previewing = !!f && preview;
    this.emit();
    if (f?.focus && !preview) this.dispatchEvent(new CustomEvent("focus", { detail: f.focus }));
  }

  addFinding(f: Finding) {
    const i = this.findings.findIndex((x) => x.id === f.id);
    if (i >= 0) this.findings[i] = f;
    else this.findings.push(f);
    if (this.inspect?.id === f.id) this.inspect = f;
    this.remark();
    this.dispatchEvent(new CustomEvent("finding", { detail: f }));
    this.emit();
  }

  resetFindings() {
    this.findings = [];
    this.inspect = null;
    this.remark();
    this.dispatchEvent(new Event("findings-reset"));
    this.emit();
  }

  /** The mark on a record, or null when no finding cites it. */
  mark(id: string) {
    return this.marks.get(id) ?? null;
  }

  private remark() {
    this.rev++;
    this.marks.clear();
    for (const f of this.findings) {
      for (const id of new Set([...f.evidence, ...Object.keys(f.notes ?? {})])) {
        let m = this.marks.get(id);
        if (!m) this.marks.set(id, (m = { sev: f.severity, notes: [] }));
        else if (SEV_RANK[f.severity] > SEV_RANK[m.sev]) m.sev = f.severity;
        const n = f.notes?.[id];
        if (n && !m.notes.includes(n)) m.notes.push(n);
      }
    }
  }

  /** Drops every anchor, for when the views that registered them are replaced. */
  private views = new AbortController();

  /**
   * A signal that aborts on the next `endViews()`. Code that builds a set of views passes it to the listeners it adds
   * to the hub or the document, so they go away with those views.
   */
  get signal() {
    return this.views.signal;
  }

  /**
   * Removes the listeners added with `signal` and drops the hovered record, for when the views are replaced. A
   * removed view gets no pointerleave, so its hover would otherwise outlive it.
   */
  endViews() {
    this.views.abort();
    this.views = new AbortController();
    this.setHover(null);
    quiet = performance.now();
  }

  resetAnchors() {
    this.anchors.clear();
  }

  anchor(fn: Anchor) {
    this.anchors.add(fn);
    return () => this.anchors.delete(fn);
  }

  locate(id: string) {
    const out: Spot[] = [];
    for (const a of this.anchors) {
      const p = a(id);
      if (p) out.push(p);
    }
    return out;
  }

  /**
   * The time the newest ripple reaches `node`: the earliest lock landing inside its box. Null when no ripple
   * touches it. A canvas passes it to `since()` to draw a one-shot mark on the record it shows.
   */
  reached(node: Element): number | null {
    const w = [this.lock, this.hovered].filter((r): r is Ripple => !!r).sort((a, b) => b.t0 - a.t0);
    if (!w.length || performance.now() > w[0].end + 1500) return null;
    let at: number | null = null;
    for (const h of w[0].hits) if ((at == null || h.at < at) && within(node, h)) at = h.at;
    return at;
  }

  private emit() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.lit = new Set([...this.selection, ...(this.hover ? [this.hover] : []), ...(this.inspect?.evidence ?? [])]);
      const st = this.stamp;
      if (st.preview) this.lock = null;
      else if (st.open && this.inspect) this.lock = this.ripple("open", this.inspect.evidence);
      else if (st.open || (st.select && !this.inspect)) this.lock = this.selection.size ? this.ripple("select", [...this.selection]) : null;
      if (st.hover) this.hovered = this.hover ? this.ripple("hover", [this.hover]) : null;
      this.stamp = { open: false, select: false, hover: false, preview: false };
      this.dispatchEvent(new Event("change"));
    });
  }

  /**
   * Times a ripple across the anchors of `ids`, or returns null when no recent gesture caused the change or motion is
   * reduced. An opened finding locks its evidence in list order, at most 40 ms apart and within 120 ms. A select locks
   * the records in order of distance from the gesture: the source panel at once, then one view after another, 30 ms
   * apart. A hover locks everything at once, so the locks keep up with a sweep across records.
   */
  private ripple(kind: Ripple["kind"], ids: string[]): Ripple | null {
    const t0 = performance.now();
    const g = gesture(kind, t0);
    if (!g || reducedMotion.matches) return null;
    const dur = DIALECTS[store.s.dialect].dur;
    const panel = g.p ? (document.elementFromPoint(g.p.x, g.p.y)?.closest("ax-panel") ?? null) : g.el?.closest("ax-panel") ?? null;
    const from = g.p ?? centerOf(g.el);
    const hits: Hit[] = [];
    for (const id of ids)
      this.locate(id).forEach((p, n) => {
        const pan = panelAt(p);
        hits.push({ id, n, x: p.x, y: p.y, r: p.r, w: p.w, h: p.h, kind: p.kind, at: t0, src: !!panel && pan === panel, panel: pan });
      });
    if (hits.length > 48) hits.length = 48;
    const dist = (h: Hit) => (from ? Math.hypot(h.x - from.x, h.y - from.y) : 0);
    const trace = TRACE * dur;
    if (kind === "open") {
      const step = Math.min(40, 120 / Math.max(1, hits.length - 1)) * dur;
      hits.forEach((h, i) => (h.at = t0 + trace + i * step));
    } else if (kind === "select") {
      hits.sort((a, b) => Number(b.src) - Number(a.src) || dist(a) - dist(b));
      let i = 0;
      for (const h of hits) h.at = h.src ? t0 : t0 + trace + i++ * 30 * dur;
    }
    const src = hits.filter((h) => h.src).sort((a, b) => dist(a) - dist(b))[0];
    const end = hits.reduce((m, h) => Math.max(m, h.at), t0);
    return { kind, t0, from: src ? { x: src.x, y: src.y, r: src.r, w: src.w, h: src.h, kind: src.kind } : from, panel, hits, end };
  }
}

/*
 * The last gesture on the page, so the hub can tell a change a person caused from one made by code, and find where
 * it came from. Gestures before the last `endViews()` belong to the views that were replaced, such as the click on
 * a tab that mounted the current ones.
 */
let quiet = 0;
let press = { t: -1e9, p: null as P | null, el: null as Element | null };
let move = { t: -1e9, p: null as P | null };
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => (press = { t: performance.now(), p: { x: e.clientX, y: e.clientY }, el: null }), true);
  // pointerover comes before pointermove, and views often set the hover from it
  for (const type of ["pointerover", "pointermove"] as const)
    document.addEventListener(type, (e) => (move = { t: performance.now(), p: { x: e.clientX, y: e.clientY } }), { capture: true, passive: true });
  document.addEventListener("keydown", (e) => (press = { t: performance.now(), p: null, el: e.target as Element }), true);
}

function gesture(kind: Ripple["kind"], now: number) {
  const recent = (t: number) => t > quiet && now - t < 600;
  if (kind !== "select" && recent(move.t) && move.t >= press.t) return { p: move.p, el: null };
  return recent(press.t) ? press : null;
}

/** The innermost visible panel holding a viewport point. */
export function panelAt(p: P) {
  let best: Element | null = null;
  for (const n of document.querySelectorAll("ax-panel")) if (within(n, p) && (!best || best.contains(n))) best = n;
  return best;
}

export const hub = new Hub();

/** Point at the center of an element in viewport coordinates, or null when it is not laid out. */
export function centerOf(node: Element | null | undefined, side: "center" | "left" | "right" = "center") {
  if (!node) return null;
  const r = node.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  const x = side === "left" ? r.left : side === "right" ? r.right : r.left + r.width / 2;
  return { x, y: r.top + r.height / 2 };
}

/** Whether a viewport point lies inside an element's box, so anchors can skip records scrolled out of view. */
export function within(node: Element, p: { x: number; y: number }) {
  const r = node.getBoundingClientRect();
  return p.x >= r.left - 1 && p.x <= r.right + 1 && p.y >= r.top - 1 && p.y <= r.bottom + 1;
}
