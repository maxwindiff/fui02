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

/*
 * Tab-entry assembly. The panels start row by row in reading order, ROW_GAP ms apart, and COL_GAP ms apart within a
 * row. The times are in ms at the snap dialect, counted from each panel's start:
 *   0 to 180      the frame's top edge traces from the code corner, then its sides, and the header band wipes open
 *                 from the same corner, lit at first and settling to its ink, before the code chip blinks
 *   60 to 240     the title decodes through block glyphs
 *   80 to 460     the canvases reveal, the first table rows slide in, and the other contents switch on
 * Canvases reveal through `AxCanvas.arriveAt`: by default a wipe from the left, while plots such as `ax-line` and
 * `ax-heat` draw their own reveal. An app whose views have an entry sequence of their own listens for `assemble` on
 * the stage and starts it at `detail.at(node)`, the time the contents of the panel holding `node` start.
 */
const ROW_GAP = 60, COL_GAP = 20, TITLE = 60, BODY = 80, REVEAL = 380, ROWS = 6;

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

/** Each panel's start in ms, row by row from the top and left to right within a row. */
function starts(panels: HTMLElement[]) {
  const box = new Map(panels.map((p) => [p, p.getBoundingClientRect()]));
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
 * Plays the tab-entry assembly on the panels under `stage`, as the comment above lays out. It skips under reduced
 * motion, with live data off, and with the arrive setting off. A pointer press, key or wheel ends it on its final state.
 */
export function assemble(stage: HTMLElement) {
  endAssembly();
  const s = storeOf(stage).s;
  if (!s.arrive || !s.live || reducedMotion.matches) return;
  const k = DIALECTS[s.dialect].dur;
  const t0 = performance.now();
  const panels = Array.from(stage.querySelectorAll<AxPanel>("ax-panel")).filter((p) => !p.parentElement?.closest("ax-panel") && p.getClientRects().length);
  const at = starts(panels);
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
 * stage, such as a status line, and they crossfade. Without view transitions, under reduced motion or with the swap
 * setting off, the change cuts.
 */
export async function swap(stage: HTMLElement, parts: HTMLElement | HTMLElement[], change: () => void) {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (!start || reducedMotion.matches || !storeOf(stage).s.swap || !stage.childElementCount) return change();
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
