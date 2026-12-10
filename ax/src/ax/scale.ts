import { capture } from "./core";

/*
 * Drawing primitives shared by the plots: scales from data to pixels, tick selection, hit testing on a grid and a
 * draggable range for overview strips.
 */

/** A map from a data domain to a pixel range. Calling it maps a value; `invert` maps a pixel back. */
export interface Scale {
  (v: number): number;
  invert(px: number): number;
  domain: [number, number];
  range: [number, number];
}

/** A linear scale from `domain` to `range`. */
export function linear(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain, [r0, r1] = range;
  const f = ((v: number) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0)) as Scale;
  f.invert = (px) => d0 + ((px - r0) / (r1 - r0)) * (d1 - d0);
  f.domain = domain;
  f.range = range;
  return f;
}

/**
 * A base-10 log scale. The domain is given as exponents, so `log10([-0.5, 3], r)` spans 10^-0.5 to 10^3 without a
 * round trip through `Math.pow`.
 */
export function log10(exponents: [number, number], range: [number, number]): Scale {
  const [e0, e1] = exponents, [r0, r1] = range;
  const f = ((v: number) => r0 + ((Math.log10(v) - e0) / (e1 - e0)) * (r1 - r0)) as Scale;
  f.invert = (px) => 10 ** (e0 + ((px - r0) / (r1 - r0)) * (e1 - e0));
  f.domain = [10 ** e0, 10 ** e1];
  f.range = range;
  return f;
}

/** Rounded axis ticks covering [lo, hi], about `n` of them, on steps of 1, 2, 2.5 or 5 times a power of ten. */
export function niceTicks(lo: number, hi: number, n = 4): number[] {
  const span = hi - lo || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10) || 0);
  return out;
}

/** A tick label with as many decimals as the tick step needs, up to three. */
export function tickText(v: number, step: number) {
  const dec = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));
  return v.toFixed(dec);
}

/**
 * The first of `steps` that puts ticks at least `minPx` apart when `span` data units cover `px` pixels, or
 * `fallback` when none does. The default steps suit seconds.
 */
export function stepFor(span: number, px: number, minPx: number, steps = [1, 2, 5, 10, 20, 30, 60, 120], fallback = 300) {
  return steps.find((k) => (k / span) * px >= minPx) ?? fallback;
}

/** Multiples of `step` inside [lo, hi]. */
export function stepTicks(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}

export interface Grid {
  /** Top left corner of the first cell. */
  x: number;
  y: number;
  /** Cell width and height. */
  cw: number;
  ch: number;
  cols: number;
  rows: number;
}

/** The cell of `grid` under point `p`, or null outside the grid. */
export function cellAt(grid: Grid, p: { x: number; y: number } | null): { col: number; row: number } | null {
  if (!p) return null;
  const col = Math.floor((p.x - grid.x) / grid.cw), row = Math.floor((p.y - grid.y) / grid.ch);
  return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows ? { col, row } : null;
}

/** What a drag on a range does: resize its left or right edge, move it, or start a new range. */
export type RangeMode = "l" | "r" | "move" | "new";

export interface RangeDragOptions {
  /** The pointer position along the strip, in the units of `edges`. */
  at(e: PointerEvent): number;
  /** The range's current edges. */
  edges(): [number, number];
  /** How close to an edge grabs it. */
  grab(): number;
  /** Picks the mode for a press, after the default choice by position. Returning another mode overrides it. */
  start?(mode: RangeMode, x0: number): RangeMode | void;
  /** Called as the pointer moves while pressed, with the press position and the current one. */
  drag(mode: RangeMode, x0: number, x: number): void;
  /** Called once when the press ends. */
  end?(mode: RangeMode, x0: number, x: number): void;
  /** Hover cursors per mode, and the cursor while moving. */
  cursors: Record<RangeMode, string> & { moving?: string };
  /** Cancels the browser's default press handling, such as text selection. */
  prevent?: boolean;
}

/**
 * Makes `node` a strip with a draggable range, as in an overview under a plot. A press near an edge resizes the
 * range, a press inside moves it, and a press elsewhere starts a new range.
 */
export function rangeDrag(node: HTMLElement, o: RangeDragOptions) {
  const modeAt = (x: number): RangeMode => {
    const [a, b] = o.edges();
    const k = o.grab();
    if (Math.abs(x - a) < k) return "l";
    if (Math.abs(x - b) < k) return "r";
    return x > a && x < b ? "move" : "new";
  };
  node.addEventListener("pointermove", (e) => {
    if (!e.buttons) node.style.cursor = o.cursors[modeAt(o.at(e))];
  });
  node.style.touchAction = "none";
  node.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (o.prevent) e.preventDefault();
    const x0 = o.at(e);
    const mode = o.start?.(modeAt(x0), x0) || modeAt(x0);
    capture(node, e.pointerId);
    if (mode === "move" && o.cursors.moving) node.style.cursor = o.cursors.moving;
    let last = x0;
    const mv = (ev: PointerEvent) => {
      last = o.at(ev);
      o.drag(mode, x0, last);
    };
    const up = (ev: Event) => {
      node.removeEventListener("pointermove", mv);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("lostpointercapture", up);
      if (ev instanceof PointerEvent && ev.type === "pointerup") last = o.at(ev);
      node.style.cursor = o.cursors[modeAt(last)];
      o.end?.(mode, x0, last);
    };
    node.addEventListener("pointermove", mv);
    node.addEventListener("pointerup", up);
    node.addEventListener("lostpointercapture", up);
  });
}
