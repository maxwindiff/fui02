import { AxElement, capture, el } from "../ax";

/**
 * Resizable panes. Children are laid out along `dir` (row or col) with grow factors from `sizes`. Dragging a
 * gutter moves space between its two neighbours, and the factors persist under the element's id. A child panel
 * with `folded` drops to its header height and gives its space to the others.
 */
export class AxSplit extends AxElement {
  private panes: HTMLElement[] = [];
  private grow: number[] = [];

  protected init() {
    this.panes = Array.from(this.children) as HTMLElement[];
    const given = this.str("sizes").split(",").map(Number).filter((n) => n > 0);
    let saved: number[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(this.key) || "[]");
    } catch {}
    this.grow = this.panes.map((_, i) => (saved.length === this.panes.length ? saved[i] : given[i] ?? 1));
    this.panes.forEach((p, i) => {
      p.classList.add("split__pane");
      if (i < this.panes.length - 1) p.after(this.gutter(i));
    });
    this.apply();
    new MutationObserver(() => this.apply()).observe(this, { attributes: true, subtree: true, attributeFilter: ["folded"] });
  }

  private get key() {
    return `ax.split.${this.id || "x"}`;
  }

  private get row() {
    return this.str("dir", "row") === "row";
  }

  private apply() {
    this.panes.forEach((p, i) => {
      const folded = p.hasAttribute("folded");
      p.style.flex = folded ? "0 0 auto" : `${this.grow[i]} 1 0`;
    });
  }

  private gutter(i: number) {
    const g = el("div", "split__gutter");
    g.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      capture(g, e.pointerId);
      g.classList.add("is-drag");
      const a = this.panes[i], b = this.panes[i + 1];
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const total = this.row ? ra.width + rb.width : ra.height + rb.height;
      const sum = this.grow[i] + this.grow[i + 1];
      const start = this.row ? e.clientX : e.clientY;
      const sa = this.row ? ra.width : ra.height;
      const move = (ev: PointerEvent) => {
        const d = (this.row ? ev.clientX : ev.clientY) - start;
        const k = Math.min(0.92, Math.max(0.08, (sa + d) / total));
        this.grow[i] = sum * k;
        this.grow[i + 1] = sum * (1 - k);
        this.apply();
      };
      const up = () => {
        g.classList.remove("is-drag");
        g.removeEventListener("pointermove", move);
        g.removeEventListener("pointerup", up);
        try {
          localStorage.setItem(this.key, JSON.stringify(this.grow));
        } catch {}
      };
      g.addEventListener("pointermove", move);
      g.addEventListener("pointerup", up);
    });
    g.addEventListener("dblclick", () => {
      const given = this.str("sizes").split(",").map(Number);
      this.grow = this.panes.map((_, j) => given[j] || 1);
      localStorage.removeItem(this.key);
      this.apply();
    });
    return g;
  }
}

/** A provenance chain, `src › step › step`, set as text in `chain`. */
export class AxLineage extends AxElement {
  static observedAttributes = ["chain"];

  protected init() {
    this.paint();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.paint();
  }

  private paint() {
    this.replaceChildren();
    this.str("chain")
      .split("›")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s, i) => {
        if (i) this.append(el("i", "", "›"));
        this.append(el("span", i === 0 ? "is-src" : "", s));
      });
  }
}
