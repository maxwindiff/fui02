/*
 * Linked views. Each view registers anchors that turn a record id, such as `eq:K-230` or `alarm:17`, into a point on
 * screen. Views call `hub.setHover()` and `hub.select()` with record ids and redraw on the hub's `change` event, and
 * `vx-links` draws leaders between every anchor of the lit record.
 */

export type Spot = { x: number; y: number; r?: number };
export type Anchor = (id: string) => Spot | null;

class Hub extends EventTarget {
  hover: string | null = null;
  selected: string | null = null;
  private anchors = new Set<Anchor>();
  private views = new AbortController();
  private queued = false;

  /** The record that views should emphasize: the hovered one, else the selected one. */
  get lit() {
    return this.hover ?? this.selected;
  }

  isLit(id: string) {
    return id === this.hover || id === this.selected;
  }

  setHover(id: string | null) {
    if (id === this.hover) return;
    this.hover = id;
    this.emit();
  }

  select(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.emit();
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

  /** A signal that aborts on the next `endViews()`, for listeners that belong to the current set of views. */
  get signal() {
    return this.views.signal;
  }

  /** Removes the listeners and anchors of the current views and clears hover and selection, before new views mount. */
  endViews() {
    this.views.abort();
    this.views = new AbortController();
    this.anchors.clear();
    this.hover = this.selected = null;
    this.emit();
  }

  private emit() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.dispatchEvent(new Event("change"));
    });
  }
}

export const hub = new Hub();

export type Sev = 1 | 2 | 3;
export const SEV_TONE: Record<Sev, string> = { 1: "ink3", 2: "ink", 3: "alert" };
export const SEV_CODE: Record<Sev, string> = { 1: "LO", 2: "HI", 3: "CRIT" };

export interface Alarm {
  /** The alarm point, such as `CW-FLOW-LO`. A point raised again reuses its entry. */
  id: string;
  /** The record the alarm belongs to, for linking, such as `eq:P-301A`. */
  ref: string;
  label: string;
  text: string;
  sev: Sev;
  /** When the alarm last came in, on the app's clock in seconds. */
  t: number;
  active: boolean;
  acked: boolean;
  shelved: boolean;
}

/**
 * The alarm lifecycle of ISA-18.2, reduced to what a screen shows. An alarm comes in unacknowledged. An operator
 * acknowledges it, and it stays on the board until its condition clears as well. A cleared alarm that nobody has
 * acknowledged stays on the board, flashing at a slower rate, until someone does.
 */
class Alarms extends EventTarget {
  list: Alarm[] = [];
  private queued = false;

  get(id: string) {
    return this.list.find((a) => a.id === id) ?? null;
  }

  raise(a: Omit<Alarm, "active" | "acked" | "shelved">) {
    const old = this.get(a.id);
    if (old?.active) return;
    if (old) Object.assign(old, a, { active: true, acked: false });
    else this.list.unshift({ ...a, active: true, acked: false, shelved: false });
    this.list.sort((x, y) => y.t - x.t);
    this.emit("raise", a.id);
  }

  clear(id: string) {
    const a = this.get(id);
    if (!a?.active) return;
    a.active = false;
    this.prune();
    this.emit("clear", id);
  }

  ack(id: string) {
    const a = this.get(id);
    if (!a || a.acked) return;
    a.acked = true;
    this.prune();
    this.emit("ack", id);
  }

  ackAll() {
    for (const a of this.list) a.acked = true;
    this.prune();
    this.emit("ack", "*");
  }

  shelve(id: string, on = true) {
    const a = this.get(id);
    if (!a) return;
    a.shelved = on;
    this.emit("shelve", id);
  }

  reset() {
    this.list = [];
    this.emit("reset", "*");
  }

  /** The worst severity among active alarms on `ref`, or 0. */
  worst(ref: string): number {
    let s = 0;
    for (const a of this.list) if (a.active && !a.shelved && a.ref === ref) s = Math.max(s, a.sev);
    return s;
  }

  get unacked() {
    return this.list.filter((a) => !a.acked && !a.shelved).length;
  }

  private prune() {
    this.list = this.list.filter((a) => a.active || !a.acked);
  }

  private emit(kind: string, id: string) {
    this.dispatchEvent(new CustomEvent("event", { detail: { kind, id } }));
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.dispatchEvent(new Event("change"));
    });
  }
}

export const alarms = new Alarms();
