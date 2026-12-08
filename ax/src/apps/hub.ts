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

export interface Finding {
  id: string;
  job: string;
  title: string;
  detail: string;
  severity: Severity;
  confidence: number;
  evidence: string[];
  /** A short readout shown on the card, such as `+38 ms` or `r = 0.91`. */
  metric?: string;
  /** The record a view should bring into sight when the finding is opened. */
  focus?: string;
  /** A step or time range the finding is about, for views that summarize a window. */
  range?: [number, number];
}

export type Anchor = (id: string) => { x: number; y: number } | null;

class Hub extends EventTarget {
  selection = new Set<string>();
  hover: string | null = null;
  inspect: Finding | null = null;
  findings: Finding[] = [];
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
    this.dispatchEvent(new CustomEvent("finding", { detail: f }));
  }

  resetFindings() {
    this.findings = [];
    this.inspect = null;
    this.dispatchEvent(new Event("findings-reset"));
    this.emit();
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
