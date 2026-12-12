import { AxCanvas, DIALECTS, el, reducedMotion, storeOf } from "./core";
import type { AxPanel } from "./frame";
import { decode, settle } from "./motion";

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
 * Runs `change` and animates every top-level panel under `scope` from its old box to its new one. Each frame moves
 * and resizes with its new contents inside, pinned to the top left and clipped by the moving frame, so text keeps
 * its size. Moved panels get an outline while they travel. `front` names a panel to draw above the rest while it moves,
 * such as the one being zoomed. Rendering pauses while the browser waits for the new state, so canvases resize and
 * redraw synchronously before it is captured.
 */
export async function morph(scope: ParentNode, change: () => void, front?: HTMLElement | null) {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (!start || reducedMotion.matches) return change();
  const my = ++seq;
  // the leader overlay hides while panels fly, since redrawing it over the moving snapshots drops frames
  document.documentElement.classList.add("ax-morphing");
  const panels = Array.from(scope.querySelectorAll<HTMLElement>("ax-panel")).filter((p) => !p.parentElement?.closest("ax-panel"));
  const before = boxes(panels);
  panels.forEach((p, i) => {
    p.style.setProperty("view-transition-name", `axp${i}`);
    p.style.setProperty("view-transition-class", "axp");
  });
  const t = start.call(document, async () => {
    change();
    AxCanvas.flushAll();
    const after = boxes(panels);
    // rail and bare panels have no box, so an outline around them would draw one
    const moved = panels.filter((p, i) => after[i] !== before[i] && !p.hasAttribute("variant"));
    const sel = (pseudo: string, ps: HTMLElement[]) => ps.map((p) => `::view-transition-${pseudo}(${p.style.getPropertyValue("view-transition-name")})`).join(",");
    const css: string[] = [];
    if (moved.length) css.push(`${sel("image-pair", moved)} { outline: 1px solid color-mix(in srgb, var(--ax-text) 60%, transparent); outline-offset: -1px; }`);
    if (front && panels.includes(front)) css.push(`${sel("group", [front])} { z-index: 1; }`);
    edgeStyle.textContent = css.join("\n");
    if (!edgeStyle.isConnected) document.head.append(edgeStyle);
  });
  try {
    await t.finished;
  } catch {}
  if (my !== seq) return;
  document.documentElement.classList.remove("ax-morphing");
  for (const p of panels) {
    p.style.removeProperty("view-transition-name");
    p.style.removeProperty("view-transition-class");
  }
  edgeStyle.textContent = "";
}

/**
 * Types the children of `node` in one after another, top to bottom, each wiping in from the left in steps, as rows
 * of a HUD readout do when a block opens.
 */
export function unfold(node: HTMLElement) {
  if (reducedMotion.matches) return;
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
      (p) =>
        !p.parentElement?.closest("ax-panel") &&
        (!p.hasAttribute("variant") || p.hasAttribute("data-orbit")) &&
        !p.querySelector<HTMLElement>(":scope > .ax-panel__head")?.hidden,
    );
  }

  /** Puts the layout back at once, for a change such as a mode switch that runs its own `morph()`. */
  clear() {
    if (!this.on) return;
    this.on = null;
    this.place();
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

/** A panel's place in an orbit: left, top, width and height as fractions of the stage, and the frame it takes there. */
export type Slot = [x: number, y: number, w: number, h: number, frame?: "rail" | "bare"];

/**
 * The layout modes a stage offers, for the layout segment in the top bar. `options` lists them as the segment's
 * options, `mode` is the chosen one and `active` says whether the stage shows it, since a stage too narrow for a
 * mode shows its grid. `persist` keeps faint leaders between linked views while the mode shows.
 */
export interface Layouts {
  readonly options: string;
  readonly mode: string;
  readonly active: boolean;
  readonly persist: boolean;
  set(mode: string, also?: () => void): void;
}

const offered = new WeakMap<Element, Layouts>();

/** Registers the layout modes that `root` offers. */
export function offerLayouts(root: Element, l: Layouts) {
  root.classList.add("ax-layouts");
  offered.set(root, l);
}

/** The layout modes offered by `scope` or by an element inside it. */
export function layoutsIn(scope: Element): Layouts | null {
  const s = scope.matches(".ax-layouts") ? scope : scope.querySelector(".ax-layouts");
  return s ? offered.get(s) ?? null : null;
}
const SNAP = 1 / 400;
/** `v` kept between 0 and `hi` and snapped to SNAP. */
const fit = (v: number, hi: number) => +(Math.round(Math.min(Math.max(v, 0), hi) / SNAP) * SNAP).toFixed(4);

/**
 * An orbit layout for a stage of split panes, after the holo-tablet in Ender's Game. In orbit mode the stage's
 * top-level panels leave their splits and float at the slots that `slots` gives by index code, as unboxed clusters
 * around the work. Each takes the rail or bare frame, without fill. Below `Orbit.MIN` px of stage width the stage keeps
 * its grid. `set()` switches modes through `morph()`. Dragging a panel by its head moves it to a new place, and a
 * drop that covers more than a quarter of another panel puts it back where it was. With a panel head focused, the
 * arrow keys move the panel, by a fifth as much with Shift, and Home puts it back in its slot. A double click on the
 * empty stage puts every panel back. The mode and the moved places persist under `key`.
 */
export class Orbit implements Layouts {
  static MIN = 1150;
  readonly options = "grid=GRID,orbit=ORBIT";
  private want: boolean;
  private on = false;
  private moved: Record<string, [number, number]> = {};
  private panels = new Map<HTMLElement, { code: string; slot: Slot; variant: string | null }>();
  private ro = new ResizeObserver(() => {
    if (!this.stage.isConnected) return this.ro.disconnect();
    if (this.fits() !== this.on) this.apply();
  });

  constructor(readonly stage: HTMLElement, readonly key: string, slots: Record<string, Slot>) {
    offerLayouts(stage, this);
    stage.classList.add("ax-orbit");
    for (const p of stage.querySelectorAll<HTMLElement>("ax-panel")) {
      const code = p.getAttribute("code") ?? "";
      if (!slots[code] || p.parentElement?.closest("ax-panel")) continue;
      p.dataset.orbit = code;
      this.panels.set(p, { code, slot: slots[code], variant: p.getAttribute("variant") });
    }
    this.want = this.read(`ax.orbit.${key}`) === "orbit";
    try {
      this.moved = JSON.parse(this.read(`ax.orbit.${key}.slots`) || "{}");
    } catch {}
    this.apply();
    this.ro.observe(stage);
    stage.addEventListener("pointerdown", (e) => this.grab(e));
    stage.addEventListener("keydown", (e) => this.nudge(e));
    stage.addEventListener("dblclick", (e) => e.target === stage && this.on && Object.keys(this.moved).length && this.reset());
  }

  /** The chosen mode. The stage shows it while it is wide enough, and the grid otherwise. */
  get mode(): "grid" | "orbit" {
    return this.want ? "orbit" : "grid";
  }

  /** Whether the stage shows the orbit now. */
  get active() {
    return this.on;
  }

  get persist() {
    return this.on;
  }

  /** Switches to `mode` through `morph()`. `also` runs inside the same change, such as a zoom being put back. */
  set(mode: string, also?: () => void) {
    if ((mode === "orbit") === this.want) return;
    this.want = mode === "orbit";
    this.write(`ax.orbit.${this.key}`, mode);
    morph(this.stage, () => {
      also?.();
      this.apply();
    });
  }

  private fits() {
    return this.want && this.stage.clientWidth >= Orbit.MIN;
  }

  private apply() {
    this.on = this.fits();
    this.stage.classList.toggle("is-orbit", this.on);
    for (const [p, { code, slot, variant }] of this.panels) {
      if (this.on) {
        const [x, y] = this.moved[code] ?? slot;
        p.style.setProperty("--ox", String(x));
        p.style.setProperty("--oy", String(y));
        p.style.setProperty("--ow", String(slot[2]));
        p.style.setProperty("--oh", String(slot[3]));
        p.setAttribute("variant", slot[4] ?? "rail");
        p.querySelector<HTMLElement>(":scope > .ax-panel__head")!.tabIndex = 0;
      } else {
        for (const k of ["--ox", "--oy", "--ow", "--oh"]) p.style.removeProperty(k);
        p.querySelector<HTMLElement>(":scope > .ax-panel__head")?.removeAttribute("tabindex");
        if (variant) p.setAttribute("variant", variant);
        else p.removeAttribute("variant");
      }
    }
    this.stage.dispatchEvent(new CustomEvent("orbit", { bubbles: true, detail: this.on }));
    document.dispatchEvent(new Event("ax-layout"));
  }

  private reset() {
    this.moved = {};
    this.write(`ax.orbit.${this.key}.slots`, null);
    morph(this.stage, () => this.apply());
  }

  /** Moves a panel with the pointer once a press on its head has travelled 4 px, and keeps the place on release. */
  private grab(e: PointerEvent) {
    const t = e.target as HTMLElement;
    const head = t.closest<HTMLElement>(".ax-panel__head");
    const p = head?.parentElement;
    const info = p && this.panels.get(p);
    if (!this.on || e.button !== 0 || !head || !p || !info || p.hasAttribute("zoomed") || p.hasAttribute("docked")) return;
    if (t.closest("[slot], [role], ax-segment, .ax-ptabs, input")) return;
    const [, , w, h] = info.slot;
    const x0 = parseFloat(p.style.getPropertyValue("--ox")), y0 = parseFloat(p.style.getPropertyValue("--oy"));
    const sw = this.stage.clientWidth, sh = this.stage.clientHeight;
    const sx = e.clientX, sy = e.clientY;
    let to: [number, number] | null = null;
    const ac = new AbortController();
    document.addEventListener("pointermove", (ev) => {
      if (!to && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!to) p.classList.add("is-moving");
      to = [fit(x0 + (ev.clientX - sx) / sw, 1 - w), fit(y0 + (ev.clientY - sy) / sh, 1 - h)];
      this.put(p, to);
    }, { signal: ac.signal });
    const up = () => {
      ac.abort();
      if (!to) return;
      p.classList.remove("is-moving");
      if (this.covers(p, to)) {
        morph(this.stage, () => this.put(p, [x0, y0]));
        return;
      }
      this.moved[info.code] = to;
      this.write(`ax.orbit.${this.key}.slots`, JSON.stringify(this.moved));
    };
    document.addEventListener("pointerup", up, { signal: ac.signal });
    document.addEventListener("pointercancel", up, { signal: ac.signal });
  }

  /** Whether `p` at `at` would cover more than a quarter of another panel, where neither would read. */
  private covers(p: HTMLElement, at: [number, number]) {
    const [, , w, h] = this.panels.get(p)!.slot;
    for (const [q, { code, slot }] of this.panels) {
      if (q === p) continue;
      const [x, y] = this.moved[code] ?? slot;
      const ox = Math.min(at[0] + w, x + slot[2]) - Math.max(at[0], x), oy = Math.min(at[1] + h, y + slot[3]) - Math.max(at[1], y);
      if (ox > 0 && oy > 0 && ox * oy > 0.25 * Math.min(w * h, slot[2] * slot[3])) return true;
    }
    return false;
  }

  private put(p: HTMLElement, at: [number, number]) {
    p.style.setProperty("--ox", String(at[0]));
    p.style.setProperty("--oy", String(at[1]));
    document.dispatchEvent(new Event("ax-layout"));
  }

  private nudge(e: KeyboardEvent) {
    const head = e.target as HTMLElement;
    const p = head.parentElement;
    const info = this.on && head.classList.contains("ax-panel__head") && p ? this.panels.get(p) : null;
    if (!p || !info) return;
    const [x, y] = this.moved[info.code] ?? info.slot;
    const k = e.shiftKey ? 0.002 : 0.01;
    const d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[e.key];
    if (e.key === "Home") {
      e.preventDefault();
      delete this.moved[info.code];
      this.write(`ax.orbit.${this.key}.slots`, JSON.stringify(this.moved));
      morph(this.stage, () => this.put(p, [info.slot[0], info.slot[1]]));
      return;
    }
    if (!d) return;
    e.preventDefault();
    const to: [number, number] = [fit(x + d[0], 1 - info.slot[2]), fit(y + d[1], 1 - info.slot[3])];
    if (this.covers(p, to)) return;
    this.moved[info.code] = to;
    this.write(`ax.orbit.${this.key}.slots`, JSON.stringify(this.moved));
    this.put(p, to);
  }

  private read(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  }

  private write(k: string, v: string | null) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {}
  }
}

/**
 * A part's place in a collage, in px of the collage's reference size: left, top, width and height for a box, or the
 * centre and radius for a disc.
 */
export type Place = [x: number, y: number, w: number, h: number] | [cx: number, cy: number, r: number];

/**
 * A layout of parts that overlap and cut into each other. Each child of `root` with a `data-at` name takes the place
 * that `places` gives under that name, and children without a place hide. On every resize the collage scales the
 * places from the `ref` size to the root's size. Boxes stretch with each axis, and discs scale with the smaller axis
 * so they stay round. A part listed later sits above the parts listed before it. A part marked `data-bite` cuts a
 * notch out of every panel below it that it overlaps, `gap` px wider than itself, so the lower panel's frame stops
 * short of the part and the void shows around it. The lower panel's contents step back from the edge that the part
 * comes in over least deeply, when that edge keeps more than half of the panel.
 */
export class Collage {
  private ro = new ResizeObserver(() => this.place());

  constructor(readonly root: HTMLElement, private places: Record<string, Place>, readonly ref: [number, number] = [1428, 833], readonly gap = 6) {
    root.classList.add("ax-collage");
    this.place();
    this.ro.observe(root);
  }

  /** Moves the parts to new places. Run it inside `morph()` to animate the panels there. */
  set(places: Record<string, Place>) {
    this.places = places;
    this.place();
  }

  place() {
    if (!this.root.isConnected) return this.ro.disconnect();
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (!W || !H) return;
    const sx = W / this.ref[0], sy = H / this.ref[1], s = Math.min(sx, sy);
    const names = Object.keys(this.places);
    const parts: { n: HTMLElement; x: number; y: number; w: number; h: number; disc: boolean; z: number }[] = [];
    for (const n of this.root.querySelectorAll<HTMLElement>(":scope > [data-at]")) {
      const p = this.places[n.dataset.at!];
      n.hidden = !p;
      if (!p) continue;
      const z = names.indexOf(n.dataset.at!) + 1;
      const b = p.length === 3
        ? { x: p[0] * sx - p[2] * s, y: p[1] * sy - p[2] * s, w: 2 * p[2] * s, h: 2 * p[2] * s, disc: true }
        : { x: p[0] * sx, y: p[1] * sy, w: p[2] * sx, h: p[3] * sy, disc: false };
      for (const k of ["x", "y", "w", "h"] as const) b[k] = Math.round(b[k]);
      parts.push({ n, ...b, z });
      n.style.setProperty("--l", `${b.x}px`);
      n.style.setProperty("--t", `${b.y}px`);
      n.style.setProperty("--w", `${b.w}px`);
      n.style.setProperty("--h", `${b.h}px`);
      n.style.setProperty("--z", String(z));
    }
    const g = this.gap;
    for (const t of parts) {
      if (t.n.tagName !== "AX-PANEL") continue;
      let holes = "";
      const pad = { l: 0, r: 0, t: 0, b: 0 };
      const head = t.n.querySelector<HTMLElement>(":scope > .ax-panel__head")?.offsetHeight ?? 0;
      for (const b of parts) {
        if (b.z <= t.z || !b.n.hasAttribute("data-bite")) continue;
        const x = b.x - t.x, y = b.y - t.y;
        if (b.disc) {
          const r = b.w / 2 + g, cx = x + b.w / 2, cy = y + b.h / 2;
          const dx = cx - Math.max(0, Math.min(t.w, cx)), dy = cy - Math.max(0, Math.min(t.h, cy));
          if (dx * dx + dy * dy >= r * r) continue;
          holes += `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
        } else {
          const x0 = x - g, y0 = y - g, x1 = x + b.w + g, y1 = y + b.h + g;
          if (x1 <= 0 || y1 <= 0 || x0 >= t.w || y0 >= t.h) continue;
          holes += `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
        }
        // the contents step back from the edge the part comes in over least deeply, unless that takes nearly half the panel
        const x0 = x - g, y0 = y - g, x1 = x + b.w + g, y1 = y + b.h + g;
        const sides = ([["l", x1, t.w], ["r", t.w - x0, t.w], ["t", y1 - head, t.h], ["b", t.h - y0, t.h]] as const)
          .filter(([k]) => (k === "l" ? x0 <= 0 : k === "r" ? x1 >= t.w : k === "t" ? y0 <= 0 : y1 >= t.h));
        const [k, d, span] = sides.sort((a, c) => a[1] / a[2] - c[1] / c[2])[0] ?? ["l", 0, 1];
        if (d > 0 && d < span * 0.45) pad[k] = Math.max(pad[k], Math.round(d));
      }
      if (holes) t.n.style.setProperty("--bite", `path(evenodd, "M0 0H${t.w}V${t.h}H0Z${holes}")`);
      else t.n.style.removeProperty("--bite");
      for (const [k, v] of Object.entries(pad)) {
        if (v) t.n.style.setProperty(`--bite-${k}`, `${v}px`);
        else t.n.style.removeProperty(`--bite-${k}`);
      }
    }
    document.dispatchEvent(new Event("ax-layout"));
  }
}

/*
 * Tab-entry assembly. The panels start row by row in reading order, ROW_GAP ms apart, and COL_GAP ms apart within a
 * row. The times are in ms at the snap dialect, counted from each panel's start:
 *   0 to 180      the frame's top edge traces from the code corner, then its sides, and the header band wipes open
 *                 from the same corner, lit at first and settling to its ink, before the code chip blinks
 *   60 to 240     the title decodes through block glyphs
 *   80 to 460     the canvases reveal, the first table rows slide in, and the other contents switch on
 * In an orbit or a collage, the panels start RING_GAP ms apart from the middle of the stage outwards instead of row by row.
 * Canvases reveal through `AxCanvas.arriveAt`: by default a wipe from the left, while plots such as `ax-line` and
 * `ax-heat` draw their own reveal. An app whose views have an entry sequence of their own listens for `assemble` on
 * the stage and starts it at `detail.at(node)`, the time the contents of the panel holding `node` start.
 */
const ROW_GAP = 60, COL_GAP = 20, RING_GAP = 40, TITLE = 60, BODY = 80, REVEAL = 380, ROWS = 6;

let running: { stage: HTMLElement; stop: (cut: boolean) => void } | null = null;

/** Ends a running assembly. With `cut`, everything lands on its final state at once. */
export function endAssembly(cut = true) {
  running?.stop(cut);
}

/** Marks the elements under `node` that switch on as a whole, down to the views that reveal in their own way. */
function plain(node: Element, out: HTMLElement[]) {
  for (const c of Array.from(node.children) as HTMLElement[]) {
    if (c.matches(".ax-canvas, ax-table, ax-panel, [data-arrive]")) continue;
    if (c.querySelector(".ax-canvas, ax-table, ax-panel, [data-arrive]")) plain(c, out);
    else out.push(c);
  }
}

/**
 * Each panel's start in ms, row by row from the top and left to right within a row. In an orbit the panels start one
 * after another from the middle of the stage outwards.
 */
function starts(panels: HTMLElement[], stage: HTMLElement) {
  const box = new Map(panels.map((p) => [p, p.getBoundingClientRect()]));
  const ring = stage.matches(".is-orbit, .ax-collage") ? stage : stage.querySelector(".is-orbit, .ax-collage");
  if (ring) {
    const s = ring.getBoundingClientRect();
    const off = (p: HTMLElement) => {
      const b = box.get(p)!;
      return Math.hypot((b.left + b.width / 2 - s.left) / s.width - 0.5, (b.top + b.height / 2 - s.top) / s.height - 0.5);
    };
    return new Map([...panels].sort((a, b) => off(a) - off(b)).map((p, i): [HTMLElement, number] => [p, i * RING_GAP]));
  }
  const sorted = [...panels].sort((a, b) => box.get(a)!.top - box.get(b)!.top);
  const rows: HTMLElement[][] = [];
  for (const p of sorted) {
    const row = rows[rows.length - 1];
    if (row && box.get(p)!.top - box.get(row[0])!.top < 24) row.push(p);
    else rows.push([p]);
  }
  const at = new Map<HTMLElement, number>();
  rows.forEach((row, r) => row.sort((a, b) => box.get(a)!.left - box.get(b)!.left).forEach((p, c) => at.set(p, r * ROW_GAP + c * COL_GAP)));
  return at;
}

/**
 * Plays the tab-entry assembly on the panels under `stage`, as the comment above lays out. It runs only when the tabs
 * setting is `entry`, and skips under reduced motion and with live data off. A pointer press, key or wheel ends it on
 * its final state.
 */
export function assemble(stage: HTMLElement) {
  endAssembly();
  const s = storeOf(stage).s;
  if (s.tabs !== "entry" || !s.live || reducedMotion.matches) return;
  const k = DIALECTS[s.dialect].dur;
  const t0 = performance.now();
  const panels = Array.from(stage.querySelectorAll<AxPanel>("ax-panel")).filter((p) => !p.parentElement?.closest("ax-panel") && p.getClientRects().length);
  const at = starts(panels, stage);
  const titles: HTMLElement[] = [];
  const marked: HTMLElement[] = [];
  const views: AxCanvas[] = [];
  for (const p of panels) {
    const d = at.get(p)!;
    p.style.setProperty("--ax-d0", `${d}ms`);
    for (const q of [p, ...p.querySelectorAll<AxPanel>("ax-panel")])
      for (const [node, text] of q.titleParts ?? []) {
        decode(node, text, undefined, { delay: TITLE + d, arrive: true, noise: "=-/\\" });
        titles.push(node);
      }
    for (const c of p.querySelectorAll<AxCanvas>(".ax-canvas")) {
      c.arriveAt = t0 + (BODY + d) * k;
      c.invalidate();
      views.push(c);
    }
    for (const t of p.querySelectorAll("ax-table"))
      t.querySelectorAll<HTMLElement>("tbody tr").forEach((r, j) => j < ROWS && (r.style.setProperty("--ax-ar", String(j)), marked.push(r)));
    const body = p.querySelector(":scope > .ax-panel__body");
    const flat: HTMLElement[] = [];
    if (body) plain(body, flat);
    for (const n of flat) n.classList.add("ax-asm-in");
    marked.push(...flat, p);
  }
  stage.classList.remove("ax-assemble");
  void stage.offsetWidth;
  stage.classList.add("ax-assemble");
  const bodyAt = (node: Element) => {
    const p = panels.find((q) => q.contains(node));
    return t0 + (BODY + (p ? at.get(p)! : 0)) * k;
  };
  stage.dispatchEvent(new CustomEvent("assemble", { detail: { t0, at: bodyAt } }));

  const ac = new AbortController();
  const end = (BODY + REVEAL + Math.max(0, ...at.values())) * k;
  const timer = setTimeout(() => endAssembly(false), end + 40);
  const me = {
    stage,
    stop(cut: boolean) {
      if (running !== me) return;
      running = null;
      ac.abort();
      clearTimeout(timer);
      stage.classList.remove("ax-assemble");
      for (const n of marked) n.classList.remove("ax-asm-in"), n.style.removeProperty("--ax-ar"), n.style.removeProperty("--ax-d0");
      if (!cut) return;
      for (const n of titles) settle(n);
      for (const c of views) c.arrived();
    },
  };
  running = me;
  for (const type of ["pointerdown", "keydown", "wheel"]) document.addEventListener(type, () => endAssembly(), { capture: true, passive: true, signal: ac.signal });
}

let swapping = 0;

/**
 * Runs `change`, which replaces what `stage` shows, as a tab transition. The outgoing view fades out while the
 * incoming one fades in. When `change` starts an assembly, the incoming view stands at full strength at once and
 * assembles over the fading old one. The chrome around the stage stays live, so a tab bar's indicator glides across
 * meanwhile. `parts` are further regions that change with the
 * stage, such as a status line, and they crossfade. Without view transitions, under reduced motion or with the tabs
 * setting at `none`, the change cuts.
 */
export async function swap(stage: HTMLElement, parts: HTMLElement | HTMLElement[], change: () => void) {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (!start || reducedMotion.matches || storeOf(stage).s.tabs === "none" || !stage.childElementCount) return change();
  const my = ++swapping;
  const named = [stage, ...[parts].flat()];
  named.forEach((n, i) => n.style.setProperty("view-transition-name", i ? `ax-swap-part${i}` : "ax-swap"));
  const root = document.documentElement;
  const t = start.call(document, async () => {
    change();
    AxCanvas.flushAll();
    root.classList.toggle("ax-swap-asm", running?.stage === stage);
  });
  try {
    await t.finished;
  } catch {}
  if (my !== swapping) return;
  for (const n of named) n.style.removeProperty("view-transition-name");
  root.classList.remove("ax-swap-asm");
}
