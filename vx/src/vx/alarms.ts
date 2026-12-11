import { VxElement, el, scramble } from "./core";
import { hub, alarms, SEV_TONE, SEV_CODE, type Alarm } from "./hub";

export interface Point {
  /** The alarm id the tile shows. */
  id: string;
  label: string;
  /** The record the tile links to, such as `eq:P-301A`. */
  ref: string;
}

function state(a: Alarm | null) {
  if (!a) return "norm";
  if (a.shelved) return "shelved";
  if (a.active) return a.acked ? "ack" : "in";
  return "rtn";
}

function centerOf(n: Element, r = 0) {
  const b = n.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: r || Math.min(b.width, b.height) / 2 };
}

/**
 * An annunciator panel: a grid of backlit windows, one per alarm point. A window that comes in flashes fast until
 * someone acknowledges it and then stays lit. A window that clears before anyone acknowledges it flashes slowly.
 */
export class VxAnnunciator extends VxElement {
  private tiles = new Map<string, HTMLElement>();
  private _points: Point[] = [];

  protected init() {
    this.setAttribute("role", "grid");
  }

  protected connected() {
    const on = () => this.paint();
    alarms.addEventListener("change", on);
    hub.addEventListener("change", on);
    const off = hub.anchor((id) => {
      for (const p of this._points) if (p.ref === id || `alarm:${p.id}` === id) {
        const t = this.tiles.get(p.id);
        if (t && state(alarms.get(p.id)) !== "norm") return { ...centerOf(t), r: 8 };
      }
      return null;
    });
    this.cleanup(() => {
      alarms.removeEventListener("change", on);
      hub.removeEventListener("change", on);
      off();
    });
  }

  set points(ps: Point[]) {
    this._points = ps;
    this.innerHTML = "";
    this.tiles.clear();
    for (const p of ps) {
      const t = el("div", "vx-ann__tile");
      t.append(el("span", "vx-ann__label", p.label), el("i", "vx-ann__code", p.id));
      t.addEventListener("click", () => {
        alarms.ack(p.id);
        hub.select(p.ref);
      });
      t.addEventListener("pointerenter", () => hub.setHover(p.ref));
      t.addEventListener("pointerleave", () => hub.setHover(null));
      this.tiles.set(p.id, t);
      this.append(t);
    }
    this.paint();
  }

  private paint() {
    for (const p of this._points) {
      const t = this.tiles.get(p.id)!;
      const a = alarms.get(p.id);
      t.dataset.state = state(a);
      t.setAttribute("tone", a ? SEV_TONE[a.sev] : "ink");
      t.classList.toggle("is-lit", hub.isLit(p.ref));
    }
  }
}

/** The alarm summary: one row per alarm, newest first. A click acknowledges the alarm and selects its record. */
export class VxAlarmList extends VxElement {
  /** Formats an alarm time from the app's clock. */
  clock: (t: number) => string = (t) => t.toFixed(1);
  private rows = new Map<string, HTMLElement>();

  protected init() {
    this.setAttribute("role", "list");
  }

  protected connected() {
    const on = () => this.paint();
    const ev = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d.kind === "raise") queueMicrotask(() => this.rows.get(d.id)?.classList.add("is-new"));
    };
    alarms.addEventListener("change", on);
    alarms.addEventListener("event", ev);
    hub.addEventListener("change", on);
    const off = hub.anchor((id) => {
      for (const a of alarms.list) if (a.ref === id || `alarm:${a.id}` === id) {
        const r = this.rows.get(a.id);
        if (!r || !r.offsetParent) return null;
        const pip = r.querySelector(".vx-al__sev")!;
        const pr = pip.getBoundingClientRect(), lr = this.getBoundingClientRect();
        if (pr.top < lr.top || pr.bottom > lr.bottom) return null;
        return { ...centerOf(pip), r: 5 };
      }
      return null;
    });
    this.cleanup(() => {
      alarms.removeEventListener("change", on);
      alarms.removeEventListener("event", ev);
      hub.removeEventListener("change", on);
      off();
    });
    this.paint();
  }

  private paint() {
    const keep = new Set<string>();
    let prev: HTMLElement | null = null;
    for (const a of alarms.list) {
      keep.add(a.id);
      let r = this.rows.get(a.id);
      if (!r) {
        r = el("div", "vx-al");
        r.setAttribute("role", "listitem");
        r.append(el("span", "vx-al__t"), el("b", "vx-al__sev"), el("span", "vx-al__label"), el("span", "vx-al__text"), el("span", "vx-al__st"));
        const id = a.id;
        r.addEventListener("click", () => {
          const x = alarms.get(id);
          if (!x) return;
          alarms.ack(id);
          hub.select(x.ref);
        });
        r.addEventListener("pointerenter", () => hub.setHover(alarms.get(id)?.ref ?? null));
        r.addEventListener("pointerleave", () => hub.setHover(null));
        r.addEventListener("animationend", () => r!.classList.remove("is-new"));
        this.rows.set(a.id, r);
        scramble(r.children[3] as HTMLElement, a.text, 300);
      }
      const c = r.children;
      c[0].textContent = this.clock(a.t);
      c[1].textContent = SEV_CODE[a.sev];
      c[2].textContent = a.label;
      if (!(c[3] as HTMLElement).textContent) c[3].textContent = a.text;
      c[4].textContent = a.shelved ? "SHLV" : a.active ? (a.acked ? "ACK" : "UNACK") : "RTN";
      r.dataset.state = state(a);
      r.setAttribute("tone", SEV_TONE[a.sev]);
      r.classList.toggle("is-lit", hub.isLit(a.ref));
      const want: ChildNode | null = prev ? prev.nextSibling : this.firstChild;
      if (want !== r) this.insertBefore(r, want);
      prev = r;
    }
    for (const [id, r] of this.rows) if (!keep.has(id)) {
      r.remove();
      this.rows.delete(id);
    }
    this.classList.toggle("is-empty", !alarms.list.length);
  }
}
