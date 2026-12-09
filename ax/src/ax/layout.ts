import { AxCanvas, el, reducedMotion, store } from "./core";

/*
 * Layout motion. A layout change (zoom, dock, fold, a drawer opening) runs inside `morph()`, which animates each
 * panel from its old box to its new one with a view transition. The browser snapshots the page before and after
 * the change, so the change itself stays an ordinary DOM update and needs no per-layout animation code.
 */

let seq = 0;
const edgeStyle = el("style");

type ViewTransition = { finished: Promise<void> };
type StartViewTransition = (cb: () => Promise<void>) => ViewTransition;

function boxes(panels: HTMLElement[]) {
  return panels.map((p) => {
    const r = p.getBoundingClientRect();
    return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
  });
}

/**
 * Runs `change` and animates every top-level panel under `scope` from its old box to its new one. The mode comes
 * from the layout setting:
 *   - morph: the frame moves and resizes with its new contents inside, pinned to the top left and clipped by the
 *     moving frame, so text never stretches
 *   - frame: the frame moves as an empty outline, then the contents wipe in from the top
 *   - cut: the change applies at once
 * Panels that end where they started get no outline. `front` names a panel to draw above the rest while it moves,
 * such as the one being zoomed. Rendering pauses while the browser waits for the new state, so canvases resize and
 * redraw synchronously before it is captured.
 */
export async function morph(scope: ParentNode, change: () => void, front?: HTMLElement | null) {
  const mode = store.s.layout;
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (mode === "cut" || !start || reducedMotion.matches) return change();
  const my = ++seq;
  const panels = Array.from(scope.querySelectorAll<HTMLElement>("ax-panel")).filter((p) => !p.parentElement?.closest("ax-panel"));
  const before = boxes(panels);
  panels.forEach((p, i) => {
    p.style.setProperty("view-transition-name", `axp${i}`);
    p.style.setProperty("view-transition-class", "axp");
  });
  let moved: HTMLElement[] = [];
  const t = start.call(document, async () => {
    change();
    AxCanvas.flushAll();
    const after = boxes(panels);
    moved = panels.filter((_, i) => after[i] !== before[i]);
    const sel = (pseudo: string, ps: HTMLElement[]) => ps.map((p) => `::view-transition-${pseudo}(${p.style.getPropertyValue("view-transition-name")})`).join(",");
    const css: string[] = [];
    if (moved.length) {
      css.push(`${sel("image-pair", moved)} { outline: 1px solid color-mix(in srgb, var(--ax-text) 60%, transparent); outline-offset: -1px; }`);
      if (mode === "frame") css.push(`${sel("new", moved)} { animation: none; opacity: 0; }`);
    }
    if (front && panels.includes(front)) css.push(`${sel("group", [front])} { z-index: 1; }`);
    edgeStyle.textContent = css.join("\n");
    if (!edgeStyle.isConnected) document.head.append(edgeStyle);
  });
  try {
    await t.finished;
  } catch {}
  if (my !== seq) return;
  for (const p of panels) {
    p.style.removeProperty("view-transition-name");
    p.style.removeProperty("view-transition-class");
  }
  edgeStyle.textContent = "";
  if (mode === "frame") for (const p of moved) replay(p, "is-fill");
}

/** Restarts a one-shot animation class on `node`. */
function replay(node: HTMLElement, cls: string) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
  node.addEventListener("animationend", () => node.classList.remove(cls), { once: true });
}

/**
 * Types the children of `node` in one after another, top to bottom, each wiping in from the left in steps, as rows
 * of a HUD readout do when a block opens.
 */
export function unfold(node: HTMLElement) {
  if (store.s.layout === "cut" || reducedMotion.matches) return;
  Array.from(node.children).forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i)));
  node.classList.remove("ax-unfold");
  void node.offsetWidth;
  node.classList.add("ax-unfold");
  const n = node.children.length;
  setTimeout(() => node.classList.remove("ax-unfold"), (160 + n * 28) * 2);
}

/**
 * Panel zoom for a stage. Each titled top-level panel under `stage` gets a zoom control in its head. Zooming a
 * panel fills the stage with it and docks every other titled panel as a header strip along the bottom edge.
 * Clicking a docked strip zooms that panel instead. The zoom control, a double click on the head, or Escape puts
 * the layout back. Every change runs through `morph()`.
 */
export class Zoom {
  private on: HTMLElement | null = null;
  private ro = new ResizeObserver(() => this.on && this.place());

  constructor(private stage: HTMLElement) {
    this.ro.observe(stage);
    stage.addEventListener("click", (e) => {
      const head = (e.target as HTMLElement).closest(".ax-panel__head");
      const p = head?.parentElement;
      if (p?.hasAttribute("docked") && !(e.target as HTMLElement).closest(".ax-panel__zoom")) this.set(p);
    });
    stage.addEventListener("dblclick", (e) => {
      const t = e.target as HTMLElement;
      const p = t.closest(".ax-panel__head")?.parentElement;
      if (p && this.panels().includes(p) && !t.closest("[slot], ax-tabs, .ax-panel__fold")) this.set(this.on === p ? null : p);
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.on && !(e.target as HTMLElement).closest("input, textarea")) this.set(null);
    });
  }

  /**
   * Drops any zoom left from earlier content and, when `enabled`, adds zoom controls to the panels now in the
   * stage. Content such as a scrolling specimen sheet leaves it off.
   */
  attach(enabled = true) {
    this.on = null;
    this.stage.classList.remove("is-zoomed");
    if (!enabled) return;
    for (const p of this.panels()) {
      if (p.querySelector(":scope > .ax-panel__head > .ax-panel__zoom")) continue;
      const z = el("span", "ax-panel__zoom");
      z.setAttribute("role", "button");
      z.tabIndex = 0;
      const flip = () => this.set(this.on === p ? null : p);
      z.addEventListener("click", (e) => (e.stopPropagation(), flip()));
      z.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip()));
      const head = p.querySelector<HTMLElement>(":scope > .ax-panel__head")!;
      const fold = head.querySelector(":scope > .ax-panel__fold");
      if (fold) fold.before(z);
      else head.append(z);
    }
  }

  private panels() {
    return Array.from(this.stage.querySelectorAll<HTMLElement>("ax-panel")).filter(
      (p) => !p.parentElement?.closest("ax-panel") && !p.hasAttribute("variant") && !p.querySelector<HTMLElement>(":scope > .ax-panel__head")?.hidden,
    );
  }

  set(p: HTMLElement | null) {
    if (p === this.on) return;
    const front = p ?? this.on;
    morph(this.stage, () => {
      this.on = p;
      this.place();
    }, front);
  }

  private place() {
    const ps = this.panels();
    const zoomed = this.on;
    this.stage.classList.toggle("is-zoomed", !!zoomed);
    for (const q of ps) {
      q.toggleAttribute("zoomed", q === zoomed);
      q.toggleAttribute("docked", !!zoomed && q !== zoomed);
      if (!zoomed) for (const k of ["left", "top", "width", "height"] as const) q.style.removeProperty(k);
    }
    if (!zoomed) return;
    const cs = getComputedStyle(this.stage);
    const sr = this.stage.getBoundingClientRect();
    const x0 = sr.left + this.stage.clientLeft + parseFloat(cs.paddingLeft);
    const y0 = sr.top + this.stage.clientTop + parseFloat(cs.paddingTop);
    const w = this.stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = this.stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const docked = ps.filter((q) => q !== zoomed);
    const gap = 6;
    const dh = docked.length ? (docked[0].querySelector<HTMLElement>(":scope > .ax-panel__head")?.offsetHeight ?? 16) + 2 : 0;
    const cw = Math.min(240, (w - gap * (docked.length - 1)) / Math.max(1, docked.length));
    const want = new Map<HTMLElement, [number, number, number, number]>([[zoomed, [0, 0, w, docked.length ? h - dh - gap : h]]]);
    docked.forEach((q, i) => want.set(q, [i * (cw + gap), h - dh, cw, dh]));
    // the containing block of an absolute panel varies (a grid area, a positioned wrapper), so each panel is placed
    // at zero first and then moved by the distance between where it ended up and where it belongs
    for (const [q, [, , bw, bh]] of want) Object.assign(q.style, { left: "0px", top: "0px", width: `${bw}px`, height: `${bh}px` });
    for (const [q, [x, y]] of want) {
      const r = q.getBoundingClientRect();
      q.style.left = `${x0 + x - r.left}px`;
      q.style.top = `${y0 + y - r.top}px`;
    }
  }
}
