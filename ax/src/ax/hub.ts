/**
 * The linked data layer shared by every view in an app. Views refer to records by id strings such as `rank:3`,
 * `step:1400` or `slice:1:0:812`. The hub keeps the selection, the hovered record and the finding under
 * inspection, and views redraw from it on `change`.
 *
 * Views also register anchors: a function from a record id to the viewport point where the view shows that
 * record, or null when it does not. The link overlay asks every anchor for the evidence of the finding under
 * inspection and draws a line to each point it gets back.
 */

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

export type Anchor = (id: string) => { x: number; y: number } | null;

class Hub extends EventTarget {
  selection = new Set<string>();
  hover: string | null = null;
  inspect: Finding | null = null;
  findings: Finding[] = [];
  private marks = new Map<string, Mark>();
  private anchors = new Set<Anchor>();
  private lit = new Set<string>();
  private queued = false;

  /** Records that views should emphasize: the hovered record, the selection, and the open finding's evidence. */
  isLit(id: string) {
    return this.lit.has(id);
  }

  get active() {
    return this.lit.size > 0;
  }

  select(ids: string[], add = false) {
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.emit();
  }

  toggle(id: string) {
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
    this.emit();
  }

  clear() {
    this.selection.clear();
    this.inspect = null;
    this.emit();
  }

  setHover(id: string | null) {
    if (id === this.hover) return;
    this.hover = id;
    this.emit();
  }

  open(f: Finding | null) {
    if (f === this.inspect) return;
    this.inspect = f;
    this.emit();
    if (f?.focus) this.dispatchEvent(new CustomEvent("focus", { detail: f.focus }));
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
  }

  resetAnchors() {
    this.anchors.clear();
  }

  anchor(fn: Anchor) {
    this.anchors.add(fn);
    return () => this.anchors.delete(fn);
  }

  locate(id: string) {
    const out: { x: number; y: number }[] = [];
    for (const a of this.anchors) {
      const p = a(id);
      if (p) out.push(p);
    }
    return out;
  }

  private emit() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.lit = new Set([...this.selection, ...(this.hover ? [this.hover] : []), ...(this.inspect?.evidence ?? [])]);
      this.dispatchEvent(new Event("change"));
    });
  }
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
