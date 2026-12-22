import { AxCanvas, TEXT, DIALECTS, alpha, ambientLoop, el, fmt, reducedMotion, store, ticker, type Theme, hub, within, type Spot, type Finding, type ArtPainter, type AxIssues, type Severity, noteTag, panelTabs, sevTone, type Analyzer, type Job, Orbit, type Slot, SEV_RANK } from "../ax";

import { artOnly, faded, lerp, out3, painter, seg, stroke, txt } from "./art";

interface Ins { a: number; b: string; m: string; o: string; c: string; l: number | null; ref?: string; t?: number }
interface Block { id: number; start: number; end: number; n: number; succ: [number, string][] }
interface Fn { name: string; insns: Ins[]; start: number; end: number; blocks: Block[] }
interface BinData {
  file: string; format: string; size: number; compiler: string; flags: string; entry: number;
  functions: Fn[]; symbols: { addr: number; name: string }[]; imports: string[];
  xrefs: { from: number; fn: string; to: string; kind: string }[];
  sections: { name: string; size: number; addr: number; type: string; segment: string }[];
  hex: Record<string, string>; strings: { addr: number; s: string; refs: number[] }[]; source: string;
}

export const bin = { d: null as BinData | null, fn: "_main", ins: -1, lines: [] as { fn: Fn | null; ins: Ins | null; head?: string }[] };
const hx = (a: number, w = 9) => a.toString(16).padStart(w, "0");
const fnOf = (a: number) => bin.d!.functions.find((f) => a >= f.start && a < f.end) ?? null;
const insAt = (a: number) => fnOf(a)?.insns.find((i) => i.a === a) ?? null;

/** Selects the instruction at `addr` and scrolls every view to it except `from`, the view the click came from. */
function select(addr: number, from: Element | null = null) {
  bin.ins = addr;
  const f = fnOf(addr);
  if (f) bin.fn = f.name;
  hub.select([`ins:${addr}`]);
  for (const n of document.querySelectorAll("re-list, re-cfg, re-hex")) {
    (n as AxCanvas).invalidate();
    if (n !== from) n.dispatchEvent(new Event("reveal"));
  }
  document.dispatchEvent(new Event("re-sel"));
}

/* motion -------------------------------------------------------------------------------------------------------- */

const dur = () => DIALECTS[store.s.dialect].dur;
const clamp = (u: number) => (u < 0 ? 0 : u > 1 ? 1 : u);
/** Progress `u` in five steps under the stepped dialect. */
const steps = (u: number) => (store.s.dialect === "stepped" ? Math.ceil(u * 5) / 5 : u);
const out4 = (u: number) => 1 - (1 - u) ** 4;

/**
 * Eases from 0 to 1 over `ms` times the dialect's duration and calls `step` with the eased value on each ticker
 * frame. Once `mine()` turns false, a newer motion has taken over and this one stops where it stands. With reduced
 * motion, `step(1)` runs at once.
 */
function tween(ms: number, step: (e: number) => void, mine: () => boolean) {
  if (reducedMotion.matches) return step(1);
  const span = ms * dur(), t0 = performance.now();
  const off = ticker.add((_, now) => {
    if (!mine()) return void off();
    const u = clamp((now - t0) / span);
    step(out4(steps(u)));
    if (u >= 1) off();
  });
}

const runs = new Map<AxCanvas, number>();
let stopRuns: (() => void) | null = null;

/** Redraws `c` on every ticker frame for the next `ms`, for views that compute their motion from the clock in `draw()`. */
function redrawFor(c: AxCanvas, ms: number) {
  const until = performance.now() + ms;
  if ((runs.get(c) ?? 0) < until) runs.set(c, until);
  stopRuns ??= ticker.add((_, now) => {
    for (const [v, t] of runs) {
      v.invalidate();
      if (now > t) runs.delete(v);
    }
    if (!runs.size) {
      stopRuns!();
      stopRuns = null;
    }
  });
}

/*
 * Findings land one at a time. Each record a finding cites gets a stamp time, 20 ms after the record before it and
 * 60 ms after the previous finding's last record. The listing and the CFG draw a record's mark dim until its stamp
 * time, then at full strength with corner brackets closing on its tag.
 */
const stamps = new Map<string, number>();
let stampNext = 0;
let stampEnd = 0;
const STAMP = 220;

function stampFinding(f: Finding, views: AxCanvas[]) {
  if (reducedMotion.matches || store.s.updates === "off") return;
  const now = performance.now();
  let t = Math.max(now, stampNext);
  for (const id of new Set([...f.evidence, ...Object.keys(f.notes ?? {})])) {
    if (stamps.has(id)) continue;
    stamps.set(id, t);
    t += 20 * dur();
  }
  stampNext = t + 60 * dur();
  stampEnd = Math.max(stampEnd, t + STAMP * dur());
  for (const v of views) redrawFor(v, stampEnd - now + 32);
}

/** -1 before the record's stamp lands, then from 1 down to 0 over the landing, and 0 after it or without a stamp. */
function stampAt(id: string, now: number) {
  const t = stamps.get(id);
  if (t == null) return 0;
  if (now < t) return -1;
  return 1 - steps(clamp((now - t) / (STAMP * dur())));
}

/**
 * `noteTag()` with corner brackets closing in on the tag while its stamp `k` runs from 1 to 0. Before the stamp
 * lands, at `k` of -1, the tag draws dim.
 */
function stampTag(g: CanvasRenderingContext2D, th: Theme, text: string, x: number, y: number, sev: Severity, align: "left" | "right", strong: boolean, k: number) {
  g.save();
  if (k < 0) g.globalAlpha = 0.3;
  noteTag(g, th, text, x, y, sev, align, strong || k > 0.4);
  g.restore();
  if (k <= 0) return;
  g.save();
  g.font = `600 ${7 * th.scale}px ${th.mono}`;
  const w = g.measureText(text).width + 6, h = Math.round(10 * th.scale);
  const x0 = align === "right" ? x - w : x, p = 1.5 + 4 * k, l = 3;
  g.strokeStyle = alpha(sevTone(th, sev), 0.3 + 0.7 * k);
  g.lineWidth = 1;
  g.beginPath();
  for (const [cx, cy, sx, sy] of [[x0 - p, y - h / 2 - p, 1, 1], [x0 + w + p, y - h / 2 - p, -1, 1], [x0 - p, y + h / 2 + p, 1, -1], [x0 + w + p, y + h / 2 + p, -1, -1]]) {
    g.moveTo(cx + sx * l, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + sy * l);
  }
  g.stroke();
  g.restore();
}

/* linear listing ---------------------------------------------------------------------------------------------- */

const ROW = 12;
const TRAIL = [0.5, 0.3, 0.15];

type OpKind = "reg" | "imm" | "addr" | "sym" | "dim";
const OPS = /(#-?(?:0x[0-9a-f]+|\d+))|\b([wx](?:\d+|zr)|sp|lr|fp)\b|\b(0x[0-9a-f]+|\d+)\b|(_\w+)|([a-z]\w*)/g;
const opCache = new Map<string, { rest: string; toks: [number, string, OpKind][] }>();

/**
 * Splits an operand string into registers, immediates, addresses and symbols with their offsets. `rest` keeps the
 * punctuation and shift words in place, with the tokens blanked out.
 */
function operands(o: string) {
  let t = opCache.get(o);
  if (t) return t;
  const toks = [...o.matchAll(OPS)].map((m) => [m.index!, m[0], m[1] ? "imm" : m[2] ? "reg" : m[3] ? "addr" : m[4] ? "sym" : "dim"] as [number, string, OpKind]);
  let rest = o;
  for (const [i, s, kind] of toks) if (kind !== "dim") rest = rest.slice(0, i) + " ".repeat(s.length) + rest.slice(i + s.length);
  opCache.set(o, (t = { rest, toks }));
  return t;
}

export class Listing extends AxCanvas {
  protected textZoom = 1.3 / TEXT;
  private get row() {
    return Math.round(ROW * this.textZoom);
  }
  private top = 0;
  private glide = 0;
  private trail: { a: number; t: number }[] = [];

  protected setup() {
    this.tabIndex = 0;
    this.listen(hub, "change", () => this.invalidate());
    this.addEventListener("reveal", () => this.scrollToSel());
    this.listen(hub, "focus", (e) => {
      const id = (e as CustomEvent<string>).detail;
      if (id.startsWith("ins:")) select(Number(id.slice(4)));
      if (id.startsWith("fn:")) {
        const f = bin.d!.functions.find((x) => x.name === id.slice(3));
        if (f) select(f.start);
      }
    });
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.glide++;
      this.top = Math.max(0, Math.min(bin.lines.length - 4, Math.round(this.top) + Math.round(e.deltaY / this.row)));
      this.invalidate();
    }, { passive: false });
    this.cv.addEventListener("pointermove", () => {
      const ln = this.lineAt();
      const r = ln?.ins?.ref;
      hub.setHover(ln?.ins ? (r && this.hover!.x > 330 ? `ref:${r}` : ln.ins.l ? `line:${ln.ins.l}` : `ins:${ln.ins.a}`) : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const ln = this.lineAt();
      if (!ln?.ins) return;
      if (ln.ins.t != null && this.hover!.x > 200) select(ln.ins.t);
      else if (ln.ins.ref?.startsWith("_") && this.hover!.x > 200) {
        const f = bin.d!.functions.find((x) => x.name === ln.ins!.ref);
        f ? select(f.start) : select(ln.ins.a, this);
      } else select(ln.ins.a, this);
    });
    this.addEventListener("keydown", (e) => {
      const i = bin.lines.findIndex((l) => l.ins?.a === bin.ins);
      let j = i;
      if (e.key === "ArrowDown" || e.key === "j") j = i + 1;
      else if (e.key === "ArrowUp" || e.key === "k") j = i - 1;
      else if (e.key === "Enter" && bin.ins >= 0) {
        const ins = insAt(bin.ins);
        if (ins?.t != null) return select(ins.t);
        const f = bin.d!.functions.find((x) => x.name === ins?.ref);
        if (f) return select(f.start);
        return;
      } else return;
      e.preventDefault();
      while (bin.lines[j] && !bin.lines[j].ins) j += j > i ? 1 : -1;
      if (!bin.lines[j]?.ins) return;
      if (i >= 0 && !reducedMotion.matches) {
        this.trail = [{ a: bin.ins, t: performance.now() }, ...this.trail.filter((p) => p.a !== bin.lines[j].ins!.a)].slice(0, 3);
        redrawFor(this, 450 * dur());
      }
      select(bin.lines[j].ins!.a);
    });
  }

  state(): [string, string][] {
    const out: [string, string][] = [["TOP", `L${Math.round(this.top)} / ${bin.lines.length}`]];
    const ins = this.hover ? this.lineAt()?.ins : null;
    if (ins) out.push(["PTR", ins.a.toString(16)]);
    return out;
  }

  private lineAt() {
    return bin.lines[Math.floor(this.top + (this.hover!.y - 4) / this.row)];
  }

  /** Glides the listing so the selected instruction sits a third of the way down, when it is out of view. */
  private scrollToSel() {
    const i = bin.lines.findIndex((l) => l.ins?.a === bin.ins);
    const rows = Math.floor((this.h - 8) / this.row);
    if (i >= 0 && (i < this.top || i >= this.top + rows)) {
      const from = this.top, to = Math.max(0, i - Math.floor(rows / 3)), my = ++this.glide;
      tween(320, (e) => {
        this.top = from + (to - from) * e;
        this.invalidate();
      }, () => my === this.glide);
    }
    this.invalidate();
  }

  private anchorOf(id: string) {
    if (!bin.d || !this.isConnected) return null;
    let i = -1;
    if (id.startsWith("ins:")) i = bin.lines.findIndex((l) => l.ins?.a === Number(id.slice(4)));
    else if (id.startsWith("fn:")) i = bin.lines.findIndex((l) => l.head === id.slice(3));
    else if (id.startsWith("line:")) i = bin.lines.findIndex((l) => l.ins?.l === Number(id.slice(5)));
    if (i < 0) return null;
    const rc = this.cv.getBoundingClientRect();
    const y = rc.top + 4 + (i - this.top) * this.row + this.row / 2;
    const p: Spot = { x: rc.left + (44 + this.w - 4) / 2, y, w: this.w - 48, h: this.row - 1, kind: "row" };
    return within(this, { x: rc.left + 48, y }) ? p : null;
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const g = this.g;
    const now = performance.now();
    const first = Math.floor(this.top), dy = (this.top - first) * this.row;
    const rows = Math.ceil((this.h - 4) / this.row) + 1;
    const rail = Math.max(44 + 256 * this.textZoom, this.w - 124);
    const hoverLine = hub.hover?.startsWith("line:") ? Number(hub.hover.slice(5)) : null;
    const hoverRef = hub.hover?.startsWith("ref:") ? hub.hover.slice(4) : null;
    const trail = new Map<number, number>();
    this.trail = this.trail.filter((p) => now - p.t < 450 * dur());
    this.trail.forEach((p, k) => trail.set(p.a, TRAIL[k] * (1 - (now - p.t) / (450 * dur()))));
    this.font(8.5);
    const cw = g.measureText("0").width;
    // the columns were set out for the base type scale, and spread with the listing's zoom
    const X = (x: number) => 44 + (x - 44) * this.textZoom;
    const ink: Record<OpKind, string> = { reg: alpha(th.text, 0.9), imm: th.s2, addr: alpha(th.s1, 0.8), sym: th.s4, dim: alpha(th.text, 0.45) };
    const pos = new Map<number, number>();
    for (let r = 0; r < rows; r++) {
      const ln = bin.lines[first + r];
      if (!ln) break;
      const y = 4 + r * this.row + this.row / 2 - dy;
      if (ln.head) {
        g.fillStyle = alpha(th.band, 0.6);
        g.fillRect(0, y - this.row / 2, this.w, this.row);
        const f = ln.fn!;
        this.label(`${ln.head}`, 48, y, hub.isLit(`fn:${ln.head}`) ? th.accent : th.s2, 8.5, "left", 1, true, 700);
        this.label(`${hx(f.start)} · ${f.insns.length} INS · ${f.blocks.length} BLK · ${f.end - f.start} B`, X(170), y, alpha(th.text, 0.45), 7.5);
        const fm = hub.mark(`fn:${ln.head}`), k = stampAt(`fn:${ln.head}`, now);
        if (fm?.notes.length) this.rail(fm.notes.join(" "), rail, y, fm.sev, false, k);
        continue;
      }
      const ins = ln.ins!;
      pos.set(ins.a, y);
      const sel = ins.a === bin.ins;
      const lit = hub.isLit(`ins:${ins.a}`) || (hoverLine != null && ins.l === hoverLine) || (hoverRef != null && ins.ref === hoverRef);
      const tr = trail.get(ins.a);
      if (tr && !sel) {
        g.strokeStyle = alpha(th.accent, 0.6 * tr);
        g.lineWidth = 1;
        g.strokeRect(42.5, y - this.row / 2 + 0.5, X(176) - 44, this.row - 1);
      }
      if (sel || lit) {
        g.fillStyle = alpha(sel ? th.accent : th.text, sel ? 0.16 : 0.07);
        g.fillRect(36, y - this.row / 2, this.w, this.row);
      }
      const mk = hub.mark(`ins:${ins.a}`), k = stampAt(`ins:${ins.a}`, now);
      if (mk) {
        g.fillStyle = alpha(sevTone(th, mk.sev), k < 0 ? 0.2 : hub.inspect?.evidence.includes(`ins:${ins.a}`) || k > 0 ? 1 : 0.55);
        g.fillRect(36, y - this.row / 2 + 1, 2, this.row - 2);
      }
      this.label(hx(ins.a), 44, y, alpha(th.text, 0.4), 8);
      this.label(ins.b, X(112), y, alpha(th.text, 0.25), 7.5);
      const cls = /^(b|bl|br|ret|cb|tb)/.test(ins.m) ? th.s4 : /^(ldr|str|ldp|stp|ldrb|strb|adrp)/.test(ins.m) ? th.s1 : /^(cmp|tst|ccmp)/.test(ins.m) ? th.s2 : th.text;
      this.label(ins.m, X(180), y, cls, 8.5);
      const op = operands(ins.o);
      this.label(op.rest, X(222), y, ink.dim, 8.5);
      for (const [i, s, kind] of op.toks) if (kind !== "dim") this.label(s, X(222) + i * cw, y, ink[kind], 8.5);
      if (ins.c || ins.ref) {
        const txt = `; ${ins.ref && !ins.ref.startsWith("_") ? `"${ins.ref}"` : ins.ref ?? ins.c}`;
        const cx = Math.min(X(390), X(222) + 23 * cw), fit = Math.floor((rail - cx - 6) / (cw * 8 / 8.5));
        if (fit > 2) this.label(txt.length > fit ? txt.slice(0, fit - 1) + "…" : txt, cx, y, ins.ref?.startsWith("_") ? th.s2 : alpha(th.s3, 0.65), 8);
      }
      if (ins.l) this.label(`:${ins.l}`, this.w - 6, y, alpha(th.text, hoverLine === ins.l ? 0.9 : 0.3), 7.5, "right");
      if (mk?.notes.length) this.rail(mk.notes.join(" "), rail, y, mk.sev, lit, k);
    }
    const f = bin.d.functions.find((x) => x.name === bin.fn);
    let lane = 0;
    const lanes = 6;
    // branch lines add up where they share a target or run side by side
    g.save();
    g.globalCompositeOperation = th.light ? "multiply" : "lighter";
    for (const ins of f?.insns ?? []) {
      if (ins.t == null) continue;
      const y0 = pos.get(ins.a), y1 = pos.get(ins.t);
      if (y0 == null && y1 == null) continue;
      const a = y0 ?? (ins.t > ins.a ? this.h : 0), b = y1 ?? (ins.t > ins.a ? this.h : 0);
      const x = 32 - (lane++ % lanes) * 5;
      const back = ins.t <= ins.a;
      g.strokeStyle = alpha(back ? th.warn : ins.m === "b" ? th.text : th.s1, ins.a === bin.ins ? 1 : 0.45);
      g.lineWidth = ins.a === bin.ins ? 1.5 : 1;
      g.beginPath();
      g.moveTo(40, a);
      g.lineTo(x, a);
      g.lineTo(x, b);
      g.lineTo(40, b);
      g.stroke();
      if (y1 != null) {
        g.fillStyle = g.strokeStyle;
        g.beginPath();
        g.moveTo(41, b);
        g.lineTo(37, b - 2.5);
        g.lineTo(37, b + 2.5);
        g.fill();
      }
    }
    g.restore();
    const k = this.top / Math.max(1, bin.lines.length);
    g.fillStyle = alpha(th.text, 0.18);
    g.fillRect(this.w - 2, k * this.h, 2, Math.max(10, (rows / bin.lines.length) * this.h));
  }

  /** A note tag in the rail between the comments and the line numbers, clipped to the rail. */
  private rail(text: string, x: number, y: number, sev: Severity, strong: boolean, k: number) {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(x - 6, y - 18, this.w - 24 - x, 36);
    g.clip();
    stampTag(g, this.store.theme(), text, x + 6, y, sev, "left", strong, k);
    g.restore();
  }
}

/* control-flow graph ---------------------------------------------------------------------------------------- */

interface Node { b: Block; x: number; y: number; w: number; h: number; layer: number; ins: Ins[]; t: number; blink: number }
/**
 * A callout beside the graph in orbit mode: its text, the instruction a click on it selects, the block rows it points
 * at on screen, and where it sits. `x` is the column edge that faces the graph.
 */
interface Callout { side: -1 | 1; a: number; text: string; refs?: number; sev?: Severity; k?: number; to: { n: Node; tx: number; ty: number }[]; y: number; x: number; w: number; lane: number }
interface Edge { a: Node; b: Node; kind: string; pts: number[]; len: number; t: number; d: number }

/*
 * Ignition timing in milliseconds before the dialect scales it. Blocks light after the edges into them trace, and
 * the whole wave fits in IGNITE. A lit block's rows wipe in from the left one after another, ROW_GAP apart, each
 * over WIPE, and SETTLE covers the last row of an eight-row block.
 */
const IGNITE = 900, TRACE = 140, FLASH = 220, ROW_GAP = 20, WIPE = 90, SETTLE = 40 + 7 * ROW_GAP + WIPE;
/**
 * The light on the edges: noise sampled every FLOW_STEP graph units along each edge, drifting toward the edge's head
 * and changing shape as it goes, in FLOW_LEVELS strengths. An edge at rest carries REST of the light a selected or
 * hovered one does, and eases between the two over about EASE seconds.
 */
const FLOW_STEP = 3, FLOW_LEVELS = 8, REST = 0.5, EASE = 0.12;

const GRAD = Float32Array.from({ length: 512 }, (_, i) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return (v - Math.floor(v)) * Math.PI * 2;
});
/** Gradient noise over the plane, about -0.7 to 0.7. */
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const at = (i: number, j: number) => {
    const a = GRAD[(Math.imul(ix + i, 73) + Math.imul(iy + j, 179)) & 511];
    return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j);
  };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = at(0, 0), b = at(1, 0), c = at(0, 1), d = at(1, 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const edgeInk = (th: Theme, kind: string) => (kind === "taken" ? th.ok : kind === "fall" ? th.alert : kind === "back" ? th.warn : th.s1);
const inBlock = (n: Node, a: number) => a >= n.b.start && a < n.b.end;

/** Strokes the first `len` units of the polyline `pts` and returns the point where the stroke ends. */
function trace(g: CanvasRenderingContext2D, pts: number[], len: number) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  let x = pts[0], y = pts[1];
  for (let k = 2; k < pts.length; k += 2) {
    const dx = pts[k] - pts[k - 2], dy = pts[k + 1] - pts[k - 1], s = Math.hypot(dx, dy);
    if (len >= s) {
      g.lineTo((x = pts[k]), (y = pts[k + 1]));
      len -= s;
    } else {
      g.lineTo((x = pts[k - 2] + (dx * len) / s), (y = pts[k - 1] + (dy * len) / s));
      break;
    }
  }
  g.stroke();
  return [x, y];
}

/** Cuts `text` with an ellipsis so it fits `w` pixels in the current font. */
function fitText(g: CanvasRenderingContext2D, text: string, w: number) {
  if (g.measureText(text).width <= w) return text;
  let n = text.length;
  while (n > 1 && g.measureText(text.slice(0, n) + "…").width > w) n--;
  return text.slice(0, n) + "…";
}

export class CfgView extends AxCanvas {
  /** The ignition wave is the graph's part of the tab-entry assembly. */
  protected arrive = "own" as const;
  protected textZoom = 1.3 / TEXT;
  /** Block metrics in graph units, measured from the type at layout: header band, row height and operand column. */
  private hh = 10;
  private rh = 9.5;
  private ox = 32;
  private laidAt = 0;
  private nodes: Node[] = [];
  private edges: Edge[] = [];
  private laid = "";
  private pan = { x: 0, y: 0, k: 1 };
  private drag: { x: number; y: number; px: number; py: number } | null = null;
  private glide = 0;
  /** When the ignition wave started, and how long it runs before the dialect scales it. */
  private lit0 = 0;
  private span = 0;
  private ripple = new Map<number, number>();
  private rippleEnd = 0;
  private selId = -1;
  private hovId = -1;
  /** Seconds of flow so far, and each edge's eased strength from 0 at rest to 1 when lit. */
  private flowT = 0;
  private flowAt = 0;
  private lift = new WeakMap<Edge, number>();
  private ver = 0;
  /** The calls in the laid-out function, one per callee and block, for the orbit's call cluster. */
  private calls: { n: Node; r: number; a: number; name: string; refs: number }[] = [];
  private outs: Callout[] = [];
  /** The widths of the backdrops behind the left and right columns, or 0 where a column clears the graph. */
  private rails = [0, 0];
  private inOrbit = false;

  /**
   * Set while the stage shows an orbit. The graph's callees then float in a cluster on its left, and its exit codes
   * and finding tags in a cluster on its right, each joined to its block by a leader.
   */
  get orbit() {
    return this.inOrbit;
  }

  set orbit(on: boolean) {
    if (on === this.inOrbit) return;
    this.inOrbit = on;
    this.ver++;
    this.invalidate();
  }

  protected setup() {
    this.listen(hub, "change", () => {
      this.ver++;
      this.invalidate();
    });
    this.addEventListener("reveal", () => this.laid === bin.fn && this.centerOn(false, true));
    this.whileConnected(() => {
      let last = -1;
      const off = ambientLoop(1, (p) => {
        if (last >= 0) this.flowT += (p - last + 1) % 1;
        last = p;
        this.invalidate();
      });
      return () => void off();
    });
    hub.anchor((id) => {
      if (!this.isConnected || !id.startsWith("ins:")) return null;
      const a = Number(id.slice(4));
      const n = this.nodes.find((x) => inBlock(x, a));
      if (!n || fnOf(a)?.name !== this.laid) return null;
      const rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + this.tx(n.x), y: rc.top + this.ty(n.y + n.h / 2), w: n.w * this.pan.k, h: n.h * this.pan.k, kind: "cell" };
      return within(this, { x: p.x, y: rc.top + this.ty(n.y + this.hh / 2 + 1) }) ? p : null;
    });
    this.cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.glide++;
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.003 : 0.002));
      const nk = Math.max(0.3, Math.min(2.5, this.pan.k * k));
      this.pan.x = e.offsetX - ((e.offsetX - this.pan.x) * nk) / this.pan.k;
      this.pan.y = e.offsetY - ((e.offsetY - this.pan.y) * nk) / this.pan.k;
      this.pan.k = nk;
      this.invalidate();
    }, { passive: false });
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.glide++;
      this.drag = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y };
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointercancel", () => (this.drag = null));
    this.cv.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      this.pan.x = this.drag.px + e.clientX - this.drag.x;
      this.pan.y = this.drag.py + e.clientY - this.drag.y;
      this.invalidate();
    });
    this.cv.addEventListener("pointerup", (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) {
        const n = this.nodeAt(e.offsetX, e.offsetY);
        const c = n ? null : this.calloutAt(e.offsetX, e.offsetY);
        if (n) {
          const row = Math.floor(((e.offsetY - this.pan.y) / this.pan.k - n.y - this.hh - 3) / this.rh);
          select(n.ins[Math.max(0, Math.min(n.ins.length - 1, row))]?.a ?? n.b.start, this);
        } else if (c) select(c.a, this);
      }
    });
  }

  private tx(x: number) {
    return this.pan.x + x * this.pan.k;
  }

  private ty(y: number) {
    return this.pan.y + y * this.pan.k;
  }

  state(): [string, string][] {
    const out: [string, string][] = [["PAN", `${Math.round(this.pan.x)},${Math.round(this.pan.y)}`], ["ZOOM", `${this.pan.k.toFixed(2)}×`]];
    if (this.hover) out.push(["PTR", `${Math.round((this.hover.x - this.pan.x) / this.pan.k)},${Math.round((this.hover.y - this.pan.y) / this.pan.k)}`]);
    return out;
  }

  private calloutAt(px: number, py: number) {
    return this.outs.find((c) => py >= c.y - 6 && py <= c.y + 6 && px >= c.x - (c.side < 0 ? c.w : 0) - 2 && px <= c.x + (c.side > 0 ? c.w : 0) + 2) ?? null;
  }

  private nodeAt(px: number, py: number) {
    const x = (px - this.pan.x) / this.pan.k, y = (py - this.pan.y) / this.pan.k;
    return this.nodes.find((q) => x >= q.x - q.w / 2 && x <= q.x + q.w / 2 && y >= q.y && y <= q.y + q.h) ?? null;
  }

  private layoutFn(f: Fn) {
    const B = f.blocks;
    const back = new Set<string>();
    const state = new Map<number, number>();
    const dfs = (i: number) => {
      state.set(i, 1);
      for (const [j] of B[i].succ) {
        if (state.get(j) === 1) back.add(`${i}:${j}`);
        else if (!state.has(j)) dfs(j);
      }
      state.set(i, 2);
    };
    dfs(0);
    const layer = new Array(B.length).fill(0);
    for (let it = 0; it < B.length; it++)
      for (const b of B) for (const [j] of b.succ) if (!back.has(`${b.id}:${j}`)) layer[j] = Math.max(layer[j], layer[b.id] + 1);
    const byLayer: number[][] = [];
    B.forEach((b) => (byLayer[layer[b.id]] ??= []).push(b.id));
    const order = new Map<number, number>();
    byLayer.forEach((ids) => ids.forEach((id, k) => order.set(id, k)));
    for (let pass = 0; pass < 4; pass++)
      for (let L = 1; L < byLayer.length; L++) {
        const bc = (id: number) => {
          const preds = B.filter((b) => b.succ.some(([j]) => j === id) && layer[b.id] < L);
          return preds.length ? preds.reduce((a, b) => a + order.get(b.id)!, 0) / preds.length : order.get(id)!;
        };
        byLayer[L]?.sort((a, b) => bc(a) - bc(b)).forEach((id, k) => order.set(id, k));
      }
    // blocks take the size of their text: rows a little taller than the type, the operand column after the widest
    // mnemonic in the function, and each block as wide as its longest row, within limits
    const g = this.g;
    this.font(7);
    this.hh = Math.ceil(this.fs(7) + 4);
    this.font(7.5);
    this.rh = Math.round(this.fs(7.5) * 1.3 * 2) / 2;
    const insOf = (b: Block) => f.insns.filter((i) => i.a >= b.start && i.a < b.end);
    this.ox = 4 + Math.max(...f.insns.map((i) => g.measureText(i.m).width)) + 0.75 * this.rh;
    const rowW = (i: Ins) => g.measureText(i.ref && !i.ref.startsWith("_") ? `"${i.ref.slice(0, 18)}"` : i.ref ?? i.o).width;
    const bw = (b: Block) => Math.min(24 * this.rh, Math.max(16 * this.rh, Math.ceil(this.ox + Math.max(0, ...insOf(b).slice(0, 8).map(rowW)) + 8)));
    const bh = (b: Block) => this.hh + 4 + (Math.min(b.n, 8) + (b.n > 8 ? 1 : 0)) * this.rh + 2;
    const GX = 2.5 * this.rh, GY = 3 * this.rh;
    this.laidAt = this.fs(7.5);
    this.nodes = [];
    let y = 0;
    byLayer.forEach((ids) => {
      const ws = ids.map((id) => bw(B[id]));
      const tot = ws.reduce((a, w) => a + w, 0) + (ids.length - 1) * GX;
      let x = -tot / 2;
      ids.forEach((id, k) => {
        const b = B[id], w = ws[k];
        this.nodes.push({ b, x: x + w / 2, y, w, h: bh(b), layer: layer[id], ins: insOf(b), t: 0, blink: -1 });
        x += w + GX;
      });
      y += Math.max(...ids.map((id) => bh(B[id]))) + GY;
    });
    this.calls = [];
    for (const n of this.nodes) {
      const seen = new Set<string>();
      n.ins.forEach((i, r) => {
        if (i.m !== "bl" || !i.ref?.startsWith("_") || seen.has(i.ref)) return;
        seen.add(i.ref);
        this.calls.push({ n, r, a: i.a, name: i.ref, refs: bin.d!.xrefs.filter((x) => x.to === i.ref).length });
      });
    }
    const byId = new Map(this.nodes.map((n) => [n.b.id, n]));
    // loop edges run in lanes left of the leftmost block, so no block hides them
    const left = Math.min(...this.nodes.map((n) => n.x - n.w / 2));
    let lane = 0;
    this.edges = [];
    for (const n of this.nodes)
      for (const [j, kind] of n.b.succ) {
        const m = byId.get(j)!;
        const sx = n.x + (kind === "taken" ? 18 : kind === "fall" ? -18 : 0), sy = n.y + n.h;
        const isBack = back.has(`${n.b.id}:${j}`);
        const lx = isBack ? left - 14 - 6 * lane++ : 0;
        const pts = isBack ? [sx, sy, sx, sy + 8, lx, sy + 8, lx, m.y - 8, m.x - 20, m.y - 8, m.x - 20, m.y] : [sx, sy, sx, sy + 10, m.x, m.y - 10, m.x, m.y];
        let len = 0;
        for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
        this.edges.push({ a: n, b: m, kind: isBack ? "back" : kind, pts, len, t: 0, d: TRACE });
      }
    // a block lights TRACE after its last source lights plus 60 ms, and every edge into it traces over the TRACE
    // just before, so all of them reach the block as it lights
    for (const n of [...this.nodes].sort((p, q) => p.layer - q.layer)) {
      const into = this.edges.filter((e) => e.b === n && e.kind !== "back");
      n.t = into.length ? Math.max(...into.map((e) => e.a.t + 60 + TRACE)) : 0;
      for (const e of into) e.t = n.t - TRACE;
    }
    for (const e of this.edges) if (e.kind === "back") e.t = Math.max(e.a.t, e.b.t) + 60;
    const last = Math.max(1, ...this.nodes.map((n) => n.t), ...this.edges.map((e) => e.t + TRACE));
    const k = Math.min(1, (IGNITE - SETTLE) / last);
    for (const n of this.nodes) n.t *= k;
    for (const e of this.edges) {
      e.d = Math.max(70, TRACE * k);
      e.t = e.kind === "back" ? e.t * k : e.b.t - e.d;
      if (e.kind === "back") e.b.blink = Math.max(e.b.blink, e.t + e.d);
    }
    this.span = Math.max(...this.nodes.map((n) => n.t + Math.max(FLASH, SETTLE)), ...this.edges.map((e) => e.t + e.d), ...this.nodes.map((n) => n.blink + 160));
    // in a tab-entry assembly, the wave starts when the graph's panel reveals its contents
    const now = performance.now(), at = Math.max(now, this.arriveAt ?? now);
    this.lit0 = reducedMotion.matches ? -Infinity : at;
    if (!reducedMotion.matches) redrawFor(this, at - now + this.span * dur() + 32);
    this.ripple.clear();
    this.selId = this.hovId = -1;
    this.laid = f.name;
    this.centerOn(true);
  }

  /** The middle of row `r` of block `n`, in graph units. */
  private rowY(n: Node, r: number) {
    return n.y + this.hh + 4 + (r + 0.5) * this.rh;
  }

  /** An input that ends the assembly also ends the ignition, so the graph lands lit. */
  arrived() {
    super.arrived();
    this.lit0 = -Infinity;
  }

  /** Pans to the block holding the selected instruction. With `animate`, the pan eases there over a few frames. */
  private centerOn(reset = false, animate = false) {
    const n = this.nodes.find((q) => inBlock(q, bin.ins)) ?? this.nodes[0];
    if (!n) return;
    if (reset) this.pan.k = 0.9;
    const tx = this.w / 2 - n.x * this.pan.k;
    const ty = Math.min(28, this.h / 3 - n.y * this.pan.k);
    const my = ++this.glide;
    if (!animate || reducedMotion.matches) {
      this.pan.x = tx;
      this.pan.y = ty;
      this.invalidate();
      return;
    }
    const x0 = this.pan.x, y0 = this.pan.y;
    tween(420, (e) => {
      this.pan.x = x0 + (tx - x0) * e;
      this.pan.y = y0 + (ty - y0) * e;
      this.invalidate();
    }, () => my === this.glide);
  }

  /**
   * Starts a ripple through the selected block's ancestors and descendants when the selection moves to another block
   * of the same function.
   */
  private track(sel: Node | null, hov: Node | null, now: number) {
    const s = sel?.b.id ?? -1, h = hov?.b.id ?? -1;
    if (s === this.selId && h === this.hovId) return;
    const moved = s !== this.selId && this.selId >= 0;
    this.selId = s;
    this.hovId = h;
    if (reducedMotion.matches) return;
    redrawFor(this, EASE * 6000);
    if (!moved || !sel) return;
    const dist = new Map<Node, number>([[sel, 0]]);
    for (const dir of [1, -1]) {
      let ring = [sel];
      for (let d = 1; ring.length; d++) {
        const next: Node[] = [];
        for (const n of ring)
          for (const e of this.edges)
            if (e.kind !== "back" && (dir > 0 ? e.a : e.b) === n) {
              const m = dir > 0 ? e.b : e.a;
              if (!dist.has(m)) dist.set(m, d), next.push(m);
            }
        ring = next;
      }
    }
    this.ripple.clear();
    for (const [n, d] of dist) if (d > 0) this.ripple.set(n.b.id, now + (d - 1) * 80 * dur());
    this.rippleEnd = Math.max(now, ...this.ripple.values()) + FLASH * dur();
    redrawFor(this, this.rippleEnd - now + 32);
  }

  private hovered() {
    if (this.hover && !this.drag) {
      const { x, y } = this.hover;
      // a callout with several rows lights the block whose row is nearest the pointer
      return this.nodeAt(x, y) ?? this.calloutAt(x, y)?.to.reduce((a, b) => (Math.abs(b.ty - y) < Math.abs(a.ty - y) ? b : a)).n ?? null;
    }
    if (hub.hover?.startsWith("ins:")) {
      const a = Number(hub.hover.slice(4));
      return this.nodes.find((n) => inBlock(n, a)) ?? null;
    }
    return null;
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const f = bin.d.functions.find((x) => x.name === bin.fn);
    if (!f) return;
    if (this.laid !== f.name || this.laidAt !== this.fs(7.5)) this.layoutFn(f);
    const now = performance.now();
    const tau = (now - this.lit0) / dur();
    const sel = this.nodes.find((n) => inBlock(n, bin.ins)) ?? null;
    const hov = this.hovered();
    this.track(sel, hov, now);
    const busy = tau < this.span || now < this.rippleEnd || now < stampEnd;
    const key = busy ? String(now) : [this.laid, this.pan.x, this.pan.y, this.pan.k, bin.ins, hov?.b.id, this.ver, document.fonts?.status, this.w, this.h].join();
    if (this.inOrbit) this.place(th, now);
    else this.outs = [];
    this.layer("edges", key, () => {
      this.paintEdges(th, tau, sel, hov);
      this.paintLeads(th, tau, sel, hov);
    });
    this.paintFlow(th, tau, sel, hov, now);
    this.layer("blocks", key, () => {
      this.paintBlocks(th, f, tau, now);
      this.paintCallouts(th, tau, sel, hov);
    });
  }

  /**
   * Places the orbit's callouts in two columns beside the graph. Each callee and each note gets one callout, at the
   * height of the first row it points at that is in view, pushed down past the one above. The columns follow the
   * graph as it pans and stay inside the view, and rows out of view drop out.
   */
  private place(th: Theme, now: number) {
    const seen = (ty: number) => ty >= 16 && ty <= this.h - 4;
    const group = new Map<string, Callout>();
    const g = this.g;
    for (const c of this.calls) {
      const ty = this.ty(c.r < 8 ? this.rowY(c.n, c.r) : c.n.y + c.n.h - this.rh / 2);
      if (!seen(ty)) continue;
      const k = `c|${c.name}`;
      if (!group.has(k)) {
        this.font(7.5);
        group.set(k, { side: -1, a: c.a, text: c.name, refs: c.refs, to: [], y: 0, x: 0, w: g.measureText(`${c.name} ${c.refs}x`).width + 4, lane: 0 });
      }
      group.get(k)!.to.push({ n: c.n, tx: this.tx(c.n.x - c.n.w / 2), ty });
    }
    g.font = `600 ${7 * th.scale}px ${th.mono}`;
    for (const n of this.nodes) {
      const ty = this.ty(n.y + this.hh / 2 + 1);
      if (!seen(ty)) continue;
      for (const i of n.ins) {
        const m = hub.mark(`ins:${i.a}`);
        for (const note of m?.notes ?? []) {
          const k = `n|${note}`;
          let c = group.get(k);
          if (!c) group.set(k, (c = { side: 1, a: i.a, text: note, sev: m!.sev, k: -1, to: [], y: 0, x: 0, w: g.measureText(note).width + 6, lane: 0 }));
          if (SEV_RANK[m!.sev] > SEV_RANK[c.sev!]) c.sev = m!.sev;
          c.k = Math.max(c.k!, stampAt(`ins:${i.a}`, now));
          if (!c.to.some((t) => t.n === n)) c.to.push({ n, tx: this.tx(n.x + n.w / 2), ty });
        }
      }
    }
    const outs = [...group.values()];
    // the columns clear the blocks in view, so a wide layer further down does not push them out
    const shown = this.nodes.filter((n) => this.ty(n.y + n.h) > 14 && this.ty(n.y) < this.h);
    const x0 = Math.min(...shown.map((n) => this.tx(n.x - n.w / 2))), x1 = Math.max(...shown.map((n) => this.tx(n.x + n.w / 2)));
    const lw = Math.max(0, ...outs.filter((c) => c.side < 0).map((c) => c.w)), rw = Math.max(0, ...outs.filter((c) => c.side > 0).map((c) => c.w));
    const lx = Math.min(Math.max(x0 - 26, lw + 6), this.w - 6), rx = Math.max(Math.min(x1 + 26, this.w - rw - 6), 6);
    this.rails = [lx > x0 - 8 && lw ? lw + 10 : 0, rx < x1 + 8 && rw ? rw + 10 : 0];
    for (const side of [-1, 1]) {
      const col = outs.filter((c) => c.side === side).sort((p, q) => Math.min(...p.to.map((t) => t.ty)) - Math.min(...q.to.map((t) => t.ty)));
      let y = 26;
      col.forEach((c, i) => {
        c.x = side < 0 ? lx : rx;
        c.y = y = Math.max(Math.min(...c.to.map((t) => t.ty)), y);
        c.lane = i;
        y += 12;
      });
      // a column that runs past the bottom moves up, as far as the header strip
      const over = Math.min(y - 12 - (this.h - 8), (col[0]?.y ?? 26) - 26);
      if (over > 0) for (const c of col) c.y -= over;
    }
    this.outs = outs;
  }

  /** How far a leader to block `n` has traced: it starts once the block has lit and runs out from the block. */
  private outAt(n: Node, tau: number) {
    return steps(clamp((tau - n.t - FLASH) / TRACE));
  }

  /**
   * The callouts' leaders, drawn under the blocks, so a leader that crosses another block passes behind it. A
   * callout with several rows runs a spine of its own beside the column and branches into each block.
   */
  private paintLeads(th: Theme, tau: number, sel: Node | null, hov: Node | null) {
    const g = this.g;
    g.lineWidth = 1;
    for (const c of this.outs) {
      const hot = c.to.some((t) => t.n === sel || t.n === hov);
      const ink = c.sev ? sevTone(th, c.sev) : th.text;
      const spine = c.x - c.side * (8 + 3 * c.lane);
      for (const t of c.to) {
        const u = this.outAt(t.n, tau);
        if (u <= 0) continue;
        const ex = t.tx - c.side;
        const bx = c.side < 0 ? Math.min(spine, ex - 4) : Math.max(spine, ex + 4);
        const pts = [ex, t.ty, bx, t.ty, bx, c.y, c.x - c.side * 2, c.y];
        let len = 0;
        for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
        g.strokeStyle = alpha(ink, hot ? 0.8 : 0.45);
        trace(g, pts, u * len);
        g.fillStyle = alpha(ink, hot ? 1 : 0.7);
        g.fillRect(ex - 1.5, t.ty - 1.5, 3, 3);
      }
    }
  }

  /** The callout labels. Callees show their name and how many calls the binary makes to them. Notes stamp in as tags. */
  private paintCallouts(th: Theme, tau: number, sel: Node | null, hov: Node | null) {
    const g = this.g;
    const live = this.outs.filter((c) => this.outAt(c.to[0].n, tau) >= 1);
    // a column pinned over a graph wider than the view stands on a backdrop, so blocks pass under it
    const [lr, rr] = this.rails;
    if (live.length && (lr || rr)) {
      g.fillStyle = alpha(th.void, 0.96);
      g.strokeStyle = th.line;
      if (lr && live.some((c) => c.side < 0)) g.fillRect(0, 14, lr, this.h - 14), g.strokeRect(lr + 0.5, 14, 0, this.h - 14);
      if (rr && live.some((c) => c.side > 0)) g.fillRect(this.w - rr, 14, rr, this.h - 14), g.strokeRect(this.w - rr - 0.5, 14, 0, this.h - 14);
    }
    for (const [t, side] of [["CALLS", -1], ["NOTES", 1]] as const) {
      const col = live.filter((c) => c.side === side);
      if (col.length) this.label(t, col[0].x, Math.min(...col.map((c) => c.y)) - 11, alpha(th.text, 0.45), 7, side < 0 ? "right" : "left");
    }
    for (const c of live) {
      const hot = c.to.some((t) => t.n === sel || t.n === hov);
      if (c.side > 0) {
        stampTag(g, th, c.text, c.x, c.y, c.sev!, "left", hot, c.k ?? 0);
        continue;
      }
      const n = `${c.refs}x`;
      this.font(7.5);
      const nw = g.measureText(n).width;
      g.fillStyle = alpha(th.void, 0.85);
      g.fillRect(c.x - c.w, c.y - 5, c.w + 2, 10);
      this.label(n, c.x, c.y, alpha(th.text, hot ? 0.7 : 0.45), 7.5, "right");
      this.label(c.text, c.x - nw - 4, c.y, alpha(th.s4, hot ? 1 : 0.8), 7.5, "right");
    }
  }

  /** The ripple strength of block `n` at `now`, from 0.5 when its ring arrives down to 0. */
  private rip(n: Node, now: number) {
    const t = this.ripple.get(n.b.id);
    return t != null && now >= t ? 0.5 * (1 - steps(clamp((now - t) / (FLASH * dur())))) : 0;
  }

  /** Strokes the edges solid, each as far as the ignition wave has traced it. */
  private paintEdges(th: Theme, tau: number, sel: Node | null, hov: Node | null) {
    const g = this.g;
    const now = performance.now();
    const lw = 1 / this.pan.k + 0.3;
    const inRipple = (n: Node) => n === sel || this.ripple.has(n.b.id);
    g.save();
    // edges add up where they run together or meet, so the blocks many edges enter stand out
    g.globalCompositeOperation = th.light ? "multiply" : "lighter";
    g.translate(this.pan.x, this.pan.y);
    g.scale(this.pan.k, this.pan.k);
    for (const e of this.edges) {
      const u = steps(clamp((tau - e.t) / e.d));
      if (u <= 0) continue;
      const hot = e.a === sel || e.b === sel || e.a === hov || e.b === hov;
      const ringed = inRipple(e.a) && inRipple(e.b);
      const rip = ringed ? 2 * Math.max(this.rip(e.a, now), this.rip(e.b, now)) : 0;
      const rest = now < this.rippleEnd && !ringed ? 0.2 : e.kind === "back" ? 0.6 : 0.45;
      g.strokeStyle = g.fillStyle = alpha(edgeInk(th, e.kind), hot || u < 1 ? (e.kind === "jump" && u >= 1 ? 0.6 : 1) : Math.max(rip, rest));
      g.lineWidth = lw + (rip > 0 ? 0.6 * rip : 0);
      const [hx, hy] = trace(g, e.pts, u * e.len);
      if (u < 1) {
        g.fillStyle = th.text;
        g.fillRect(hx - 1.5, hy - 1.5, 3, 3);
        continue;
      }
      const [ax, ay] = e.pts.slice(-2);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(ax - 3, ay - 5);
      g.lineTo(ax + 3, ay - 5);
      g.fill();
      if (e.kind !== "back") continue;
      const cx = e.pts[4], cy = e.pts[5] - 9;
      g.beginPath();
      g.moveTo(cx - 3.5, cy + 3.5);
      g.lineTo(cx, cy);
      g.lineTo(cx + 3.5, cy + 3.5);
      g.stroke();
    }
    g.restore();
  }

  /** Lays the drifting light over the traced edges, gathered into one path per strength across all of them. */
  private paintFlow(th: Theme, tau: number, sel: Node | null, hov: Node | null, now: number) {
    const g = this.g, { x, y, k } = this.pan;
    const ease = 1 - Math.exp(-Math.min(0.1, (now - this.flowAt) / 1000) / EASE);
    this.flowAt = now;
    const paths = Array.from({ length: FLOW_LEVELS }, () => new Path2D());
    this.edges.forEach((e, i) => {
      const hot = e.a === sel || e.b === sel || (hov != null && (e.a === hov || e.b === hov)) ? 1 : 0, was = this.lift.get(e) ?? hot;
      const lift = was + (hot - was) * ease;
      this.lift.set(e, lift);
      if (tau - e.t < e.d) return;
      const amp = REST + (1 - REST) * lift;
      let at = 0;
      for (let j = 2; j < e.pts.length; j += 2) {
        const x0 = e.pts[j - 2], y0 = e.pts[j - 1], dx = e.pts[j] - x0, dy = e.pts[j + 1] - y0, s = Math.hypot(dx, dy);
        for (let d = 0; d < s; d += FLOW_STEP) {
          const ax = x0 + (dx * d) / s, ay = y0 + (dy * d) / s, sx = ax * k + x, sy = ay * k + y;
          if (sx < -8 || sy < -8 || sx > this.w + 8 || sy > this.h + 8) continue;
          const u = at + d - this.flowT * 26;
          // broad swells with finer grain inside them, and the troughs cut to nothing so the line's own color shows
          const n = noise(u / 32 + i * 17.3, this.flowT * 0.45 + i * 5.1) + 0.45 * noise(u / 11 + i * 31.7, this.flowT * 0.9);
          const v = clamp((n - 0.02) / 0.36) * amp;
          if (v < 0.5 / FLOW_LEVELS) continue;
          const end = Math.min(s, d + FLOW_STEP), p = paths[Math.min(FLOW_LEVELS - 1, Math.floor(v * FLOW_LEVELS))];
          p.moveTo(ax, ay);
          p.lineTo(x0 + (dx * end) / s, y0 + (dy * end) / s);
        }
        at += s;
      }
    });
    g.save();
    g.translate(x, y);
    g.scale(k, k);
    g.lineWidth = 1 / k + 0.5;
    paths.forEach((p, i) => {
      g.strokeStyle = alpha(th.text, ((i + 0.5) / FLOW_LEVELS) * (th.light ? 0.5 : 0.95));
      g.stroke(p);
    });
    g.restore();
  }

  private paintBlocks(th: Theme, f: Fn, tau: number, now: number) {
    const g = this.g;
    g.save();
    g.translate(this.pan.x, this.pan.y);
    g.scale(this.pan.k, this.pan.k);
    for (const n of this.nodes) {
      const v = tau - n.t;
      if (v < 0) continue;
      const sel = inBlock(n, bin.ins);
      const ev = n.ins.some((i) => hub.inspect?.evidence.includes(`ins:${i.a}`));
      let k = -1;
      const marks = n.ins.flatMap((i) => {
        const m = hub.mark(`ins:${i.a}`);
        if (!m) return [];
        k = Math.max(k, stampAt(`ins:${i.a}`, now));
        return [m];
      });
      const top = marks.sort((a, b) => (b.sev === "alert" ? 2 : b.sev === "warn" ? 1 : 0) - (a.sev === "alert" ? 2 : a.sev === "warn" ? 1 : 0))[0];
      const fl = Math.max(1 - steps(clamp(v / FLASH)), this.rip(n, now));
      const x0 = n.x - n.w / 2;
      g.fillStyle = alpha(th.panel, 0.95);
      g.fillRect(x0, n.y, n.w, n.h);
      const blink = n.blink >= 0 && tau >= n.blink && tau < n.blink + 160;
      const landed = top && k >= 0;
      g.strokeStyle = blink ? th.warn : sel ? th.accent : fl > 0 ? alpha(th.accent, 0.3 + 0.7 * fl) : ev && landed ? sevTone(th, top.sev) : landed ? alpha(sevTone(th, top.sev), 0.5) : alpha(th.line, 1);
      g.lineWidth = (sel || ev ? 1.5 : 1) + (blink ? 1 : fl);
      g.strokeRect(x0 + 0.5, n.y + 0.5, n.w - 1, n.h - 1);
      g.fillStyle = alpha(sel ? th.accent : th.band, sel ? 0.25 : 0.8);
      const hy = n.y + this.hh / 2 + 1;
      g.fillRect(x0 + 1, n.y + 1, n.w - 2, this.hh);
      if (fl > 0) {
        g.fillStyle = alpha(th.accent, 0.5 * fl);
        g.fillRect(x0 + 1, n.y + 1, n.w - 2, this.hh);
      }
      this.label(`BLK ${n.b.id}  ${hx(n.b.start, 4).slice(-4)}`, x0 + 4, hy, alpha(th.text, 0.7), 7);
      // in an orbit the notes move out to the callouts beside the graph
      const tags = this.inOrbit ? [] : [...new Set(marks.flatMap((m) => m.notes))];
      if (!(top && tags.length)) this.label(`${n.b.n}`, n.x + n.w / 2 - 4, hy, alpha(th.text, 0.45), 7, "right");
      // rows wipe in from the left in six steps, one row after another
      n.ins.slice(0, 8).forEach((i, r) => {
        const rv = Math.ceil(clamp((v - 40 - r * ROW_GAP) / WIPE) * 6) / 6;
        if (rv <= 0) return;
        const y = this.rowY(n, r), rh = this.rh;
        g.save();
        g.beginPath();
        g.rect(x0, y - rh / 2, (n.w - 3) * rv, rh);
        g.clip();
        if (i.a === bin.ins) {
          g.fillStyle = alpha(th.accent, 0.2);
          g.fillRect(x0 + 1, y - rh / 2, n.w - 2, rh);
        }
        this.label(i.m, x0 + 4, y, /^(b|cb|tb|ret)/.test(i.m) ? th.s4 : th.s1, 7.5);
        this.label(i.ref && !i.ref.startsWith("_") ? `"${i.ref.slice(0, 18)}"` : i.ref ?? i.o, x0 + this.ox, y, i.ref ? th.s2 : alpha(th.text, 0.75), 7.5);
        g.restore();
      });
      if (n.b.n > 8 && v > SETTLE) this.label(`+${n.b.n - 8}`, x0 + 4, this.rowY(n, 8), alpha(th.text, 0.4), 7);
      if (top && tags.length) {
        g.font = `600 ${7 * th.scale}px ${th.mono}`;
        stampTag(g, th, fitText(g, tags.join(" "), n.w - 72), x0 + n.w - 1, hy, top.sev, "right", ev, k);
      }
    }
    g.restore();
    const nBack = this.edges.filter((e) => e.kind === "back").length;
    const head = `${f.name}  ${f.blocks.length} BLOCKS · ${this.edges.length} EDGES · ${nBack} BACK`;
    this.font(7.5);
    g.fillStyle = th.panel;
    g.fillRect(0, 0, g.measureText(head).width + 8, 12);
    this.label(head, 4, 6, alpha(th.text, 0.5), 7.5);
    const legend: [string, string][] = [["TAKEN", "taken"], ["FALL", "fall"], ["JUMP", "jump"], ["LOOP", "back"]];
    let lx = this.w - 4;
    this.font(7);
    g.fillStyle = th.panel;
    g.fillRect(this.w - legend.reduce((a, [t]) => a + g.measureText(t).width + 30, 8), 0, this.w, 12);
    for (const [t, kind] of legend.reverse()) {
      lx -= g.measureText(t).width;
      this.label(t, lx, 6, edgeInk(th, kind), 7);
      lx -= 20;
      g.strokeStyle = edgeInk(th, kind);
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(lx, 6.5);
      g.lineTo(lx + 14, 6.5);
      if (kind === "back") {
        g.moveTo(lx + 5.5, 3);
        g.lineTo(lx + 9, 6.5);
        g.lineTo(lx + 5.5, 10);
      }
      g.stroke();
      lx -= 10;
      this.font(7);
    }
  }
}

/* hex ------------------------------------------------------------------------------------------------------- */

export class HexView extends AxCanvas {
  private shown = 0;
  private goal = -1;
  private sec = "";
  private glide = 0;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !id.startsWith("str:")) return null;
      const a = Number(id.slice(4));
      const sec = this.section();
      if (!sec || a < sec.addr || a >= sec.addr + sec.bytes.length / 2) return null;
      const off = a - sec.base;
      const rc = this.cv.getBoundingClientRect();
      const cw = Math.max(13, Math.min(19, (this.w - 70 - 16 * 6 - 12) / 16));
      const p: Spot = { x: rc.left + 68 + (off % 16) * cw + (cw - 1) / 2, y: rc.top + 14 + Math.floor(off / 16) * ROW + ROW / 2 - this.shown * ROW, w: cw - 1, h: ROW - 2, kind: "cell" };
      return within(this, p) ? p : null;
    });
  }

  private section() {
    const d = bin.d!;
    const a = hub.hover?.startsWith("str:") ? Number(hub.hover.slice(4)) : bin.ins >= 0 ? bin.ins : d.entry;
    for (const [k, v] of Object.entries(d.hex)) {
      const addr = parseInt(k.split("@")[1], 16);
      if (a >= addr && a < addr + v.length / 2) return { key: k, addr, base: addr - (addr % 16), bytes: (addr % 16 ? "  ".repeat(addr % 16) : "") + v, focus: a };
    }
    return null;
  }

  private scrollRows() {
    const s = this.section();
    if (!s) return 0;
    const row = Math.floor((s.focus - s.base) / 16);
    const rows = Math.floor((this.h - 16) / ROW);
    return Math.max(0, row - Math.floor(rows / 2));
  }

  /** The first row in view, gliding toward the row that centers the focus, and jumping when the section changes. */
  private rowTop(key: string) {
    const to = this.scrollRows();
    if (key !== this.sec || reducedMotion.matches) {
      this.sec = key;
      this.goal = this.shown = to;
      this.glide++;
    } else if (to !== this.goal) {
      const from = this.shown, my = ++this.glide;
      this.goal = to;
      tween(300, (e) => {
        this.shown = from + (to - from) * e;
        this.invalidate();
      }, () => my === this.glide);
    }
    return this.shown;
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const s = this.section();
    if (!s) return;
    const g = this.g;
    this.label(s.key.split("@")[0], 0, 5, th.s2, 7.5);
    this.label(`${fmt(s.bytes.trim().length / 2)} B`, this.w - 2, 5, alpha(th.text, 0.45), 7.5, "right");
    const shown = this.rowTop(s.key);
    const top = Math.floor(shown), dy = (shown - top) * ROW;
    const rows = Math.floor((this.h - 16) / ROW) + 1;
    const cw = Math.max(13, Math.min(19, (this.w - 70 - 16 * 6 - 12) / 16));
    const ax0 = 70 + 16 * cw + 10;
    const ins = insAt(bin.ins);
    const strHover = hub.hover?.startsWith("str:") ? bin.d.strings.find((x) => x.addr === Number(hub.hover!.slice(4))) : null;
    g.save();
    g.beginPath();
    g.rect(0, 10, this.w, this.h - 10);
    g.clip();
    for (let r = 0; r < rows; r++) {
      const off = (top + r) * 16;
      if (off * 2 >= s.bytes.length) break;
      const y = 14 + r * ROW + ROW / 2 - dy;
      this.label(hx(s.base + off), 0, y, alpha(th.text, 0.35), 7.5);
      for (let c = 0; c < 16; c++) {
        const byte = s.bytes.slice((off + c) * 2, (off + c) * 2 + 2);
        if (!byte.trim()) continue;
        const a = s.base + off + c;
        const v = parseInt(byte, 16);
        const inIns = ins && a >= ins.a && a < ins.a + 4;
        const inStr = strHover && a >= strHover.addr && a <= strHover.addr + strHover.s.length;
        if (inIns || inStr) {
          g.fillStyle = alpha(inIns ? th.accent : th.s2, 0.3);
          g.fillRect(68 + c * cw, y - ROW / 2 + 1, cw - 1, ROW - 2);
          g.fillRect(ax0 - 1 + c * 6, y - ROW / 2 + 1, 6, ROW - 2);
        }
        this.label(byte, 70 + c * cw, y, v === 0 ? alpha(th.text, 0.22) : v >= 0x20 && v < 0x7f ? th.s3 : th.s1, 8);
        const ch = v >= 0x20 && v < 0x7f ? String.fromCharCode(v) : "·";
        this.label(ch, ax0 + c * 6, y, v >= 0x20 && v < 0x7f ? alpha(th.text, 0.8) : alpha(th.text, 0.25), 8);
      }
    }
    g.restore();
  }
}

/* analyst --------------------------------------------------------------------------------------------------- */

const MAGIC: Record<number, [string, string]> = {
  0x811c9dc5: ["FNV-1a 32-bit offset basis", "FNV OFFSET"], 0x01000193: ["FNV-1a 32-bit prime", "FNV PRIME"],
  0x7f4a7c15: ["low half of golden-ratio 0x9e3779b97f4a7c15", "GOLDEN LO"], 0x01010101: ["byte-broadcast multiplier", "BYTE BCAST"],
  0x9e3779b9: ["golden-ratio constant (TEA, hash mixing)", "GOLDEN"],
};

function imm32(f: Fn) {
  const out: { a: number; v: number; reg: string }[] = [];
  f.insns.forEach((i, k) => {
    const m = /^(w\d+|x\d+), #(0x[0-9a-f]+|\d+)$/.exec(i.o);
    if (i.m === "mov" && m) {
      let v = Number(m[2]);
      const nx = f.insns[k + 1];
      const mk = nx && nx.m === "movk" ? /^(w\d+|x\d+), #(0x[0-9a-f]+), lsl #16$/.exec(nx.o) : null;
      if (mk && mk[1] === m[1]) v = (v | (Number(mk[2]) << 16)) >>> 0;
      out.push({ a: i.a, v: v >>> 0, reg: m[1] });
    }
  });
  return out;
}

function binJobs(): Job[] {
  const d = bin.d!;
  const jobs: Job[] = [];
  const F = (n: string) => d.functions.find((f) => f.name === n);
  const off = (f: Fn, a: number) => `${f.name}+0x${(a - f.start).toString(16)}`;

  jobs.push({
    id: "magic", label: "constant recognition",
    run: function* () {
      const out: Finding[] = [];
      for (const [k, f] of d.functions.entries()) {
        for (const c of imm32(f)) {
          const m = MAGIC[c.v];
          if (!m) continue;
          const fnv = m[0].startsWith("FNV");
          out.push({
            id: `magic:${c.a}`, art: "bits", job: "constant recognition", severity: "info", title: `${m[0].split(" ").slice(0, 2).join(" ")} constant`, metric: `0x${c.v.toString(16)}`, where: off(f, c.a),
            facts: [["Value", `0x${c.v.toString(16).padStart(8, "0")} → ${c.reg}`], ["Known as", m[0]], ["Address", hx(c.a)]],
            evidence: [`ins:${c.a}`, `fn:${f.name}`], focus: `ins:${c.a}`,
            notes: { [`ins:${c.a}`]: m[1], ...(fnv ? { [`fn:${f.name}`]: "FNV-1A" } : {}) },
          });
        }
        yield (k + 1) / d.functions.length;
      }
      return out;
    },
  });

  jobs.push({
    id: "vm", label: "dispatch loop detection",
    run: function* () {
      const out: Finding[] = [];
      for (const [k, f] of d.functions.entries()) {
        const cmps = f.insns.filter((i) => i.m === "cmp" && /^w\d+, #0x[0-9a-f]+$/.test(i.o));
        const regs = new Map<string, number[]>();
        cmps.forEach((i) => {
          const r = i.o.split(",")[0];
          regs.set(r, [...(regs.get(r) ?? []), Number(i.o.split("#")[1])]);
        });
        const [reg, vals] = [...regs.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
        const backs = f.insns.filter((i) => i.t != null && i.t <= i.a);
        const data = f.insns.filter((i) => i.ref && /^_[A-Z]/.test(i.ref));
        if (new Set(vals).size >= 4 && backs.length && data.length) {
          const loads = f.insns.filter((i) => i.m === "ldrb");
          const ops = [...new Set(vals)].sort((a, b) => a - b);
          const opCmps = cmps.filter((i) => i.o.startsWith(reg + ","));
          out.push({
            id: `vm:${f.name}`, art: "vm", job: "dispatch loop detection", severity: "warn", title: "Bytecode interpreter", metric: `${ops.length + 1} OPS`, where: f.name,
            facts: [
              ["Fetch", `ldrb from ${data[0].ref}`],
              ["Opcode reg", `${reg} vs ${ops.join(", ")}`],
              ["Back edges", `${backs.length} into the dispatch block`],
              ["Program", data[0].ref!],
            ],
            evidence: [`fn:${f.name}`, ...data.map((i) => `ins:${i.a}`), ...loads.slice(0, 2).map((i) => `ins:${i.a}`), ...backs.map((i) => `ins:${i.a}`)], focus: `ins:${loads[0]?.a ?? f.start}`,
            notes: {
              [`fn:${f.name}`]: "VM",
              ...Object.fromEntries(data.map((i) => [`ins:${i.a}`, "BYTECODE"])),
              ...Object.fromEntries(loads.slice(0, 2).map((i) => [`ins:${i.a}`, "FETCH"])),
              ...Object.fromEntries(opCmps.map((i) => [`ins:${i.a}`, `OP ${Number(i.o.split("#")[1])}`])),
              ...Object.fromEntries(backs.map((i) => [`ins:${i.a}`, "DISPATCH"])),
            },
          });
        }
        yield (k + 1) / d.functions.length;
      }
      return out;
    },
  });

  jobs.push({
    id: "format", label: "input format inference",
    run: function* () {
      const out: Finding[] = [];
      const ck = F("_check_key");
      yield 0.4;
      if (ck) {
        const len = ck.insns.find((i) => i.m === "cmp" && /#0x13$/.test(i.o));
        const dash = ck.insns.find((i) => i.m === "cmp" && /#0x2d$/.test(i.o));
        if (len && dash)
          out.push({
            id: "format:key", art: "key", job: "input format inference", severity: "info", title: "Key format XXXX-XXXX-XXXX-XXXX", metric: "19 CH", where: "_check_key",
            facts: [
              ["Length", `strlen == 19 at ${hx(len.a)}`],
              ["Separator", `'-' (0x2d) at ${hx(dash.a)}`],
              ["Groups", "4 calls to _parse_group"],
            ],
            evidence: [`ins:${len.a}`, `ins:${dash.a}`, "fn:_parse_group"], focus: `ins:${len.a}`,
            notes: { [`ins:${len.a}`]: "LEN 19", [`ins:${dash.a}`]: "'-'", "fn:_check_key": "KEY CHECK" },
          });
      }
      const pg = F("_parse_group");
      if (pg) {
        const has = (v: number) => pg.insns.find((i) => new RegExp(`#0x${v.toString(16)}\\b`).test(i.o));
        const b36 = has(0x24), z = has(0x30) ?? has(0x2f), A = has(0x41) ?? has(0x37) ?? has(0x40);
        if (b36)
          out.push({
            id: "format:b36", art: "b36", job: "input format inference", severity: "info", title: "Groups parse as base 36", metric: "×36", where: "_parse_group",
            facts: [
              ["Radix", "acc × 36 (0x24)"],
              ["Digits", z ? "c − '0'" : "not found"],
              ["Letters", A ? "c − 'A' + 10" : "not found"],
              ["Range", "0 to 1,679,615 per group"],
            ],
            evidence: [b36, z, A].filter(Boolean).map((i) => `ins:${i!.a}`), focus: `ins:${b36.a}`,
            notes: { [`ins:${b36.a}`]: "×36", ...(z ? { [`ins:${z.a}`]: "'0'" } : {}), ...(A ? { [`ins:${A.a}`]: "'A'" } : {}), "fn:_parse_group": "BASE36" },
          });
      }
      return out;
    },
  });

  jobs.push({
    id: "paths", label: "exit path mapping",
    run: function* () {
      const m = F("_main")!;
      const pairs: { s: string; code: number; a: number; s0: number }[] = [];
      m.insns.forEach((i, k) => {
        if (!i.ref || i.ref.startsWith("_")) return;
        const win = m.insns.slice(k, k + 5);
        const j = win.findIndex((x) => x.m === "mov" && /^w0, #0x/.test(x.o));
        const mv = j >= 0 ? win[j] : null;
        const after = mv ? m.insns[k + j + 1] : null;
        if (mv && after && after.m !== "bl") pairs.push({ s: i.ref, code: Number(mv.o.split("#")[1]), a: mv.a, s0: i.a });
      });
      yield 0.6;
      if (!pairs.length) return [];
      return [{
        id: "paths", art: "exits", job: "exit path mapping", severity: "info", title: `${pairs.length} error exits`, metric: pairs.map((p) => p.code).join("/"), where: "_main",
        facts: pairs.map((p) => [`exit ${p.code}`, `"${p.s}"`] as [string, string]),
        evidence: pairs.flatMap((p) => [`ins:${p.s0}`, `ins:${p.a}`]), focus: `ins:${pairs[0].s0}`,
        notes: Object.fromEntries(pairs.map((p) => [`ins:${p.a}`, `EXIT ${p.code}`])),
      }];
    },
  });

  jobs.push({
    id: "harden", label: "hardening audit",
    run: function* () {
      const callers = d.xrefs.filter((x) => x.to === "___stack_chk_fail");
      yield 0.5;
      return [{
        id: "harden", art: "fns", job: "hardening audit", severity: "info", title: `Stack canary in ${callers.length} function${callers.length === 1 ? "" : "s"}`, metric: `${callers.length}/${d.functions.length}`, where: callers.map((c) => c.fn).join(" "),
        facts: [
          ["Functions", callers.map((c) => c.fn).join(", ")],
          ["Check", "___stack_chk_guard on entry, ___stack_chk_fail on mismatch"],
          ["Policy", "-fstack-protector, functions with stack arrays"],
        ],
        evidence: callers.map((c) => `ins:${c.from}`).concat(callers.map((c) => `fn:${c.fn}`)),
        notes: Object.fromEntries(callers.map((c) => [`ins:${c.from}`, "CANARY"])),
      }];
    },
  });

  jobs.push({
    id: "unroll", label: "compiler transforms",
    run: function* () {
      const flat = d.functions.filter((f) => f.blocks.length === 1 && f.insns.length > 20);
      yield 0.5;
      if (!flat.length) return [];
      return [{
        id: "unroll", art: "fns", job: "compiler transforms", severity: "info", title: "Loops unrolled by -O2", metric: `${flat.length} FN`, where: flat.map((f) => f.name).join(" "),
        facts: flat.map((f) => [f.name, `${f.insns.length} ins in 1 block, loop in source`] as [string, string]),
        evidence: flat.map((f) => `fn:${f.name}`), notes: Object.fromEntries(flat.map((f) => [`fn:${f.name}`, "UNROLLED"])),
      }];
    },
  });

  return jobs;
}

/* finding diagrams ------------------------------------------------------------------------------------------- */

function binArt(): Record<string, ArtPainter> {
  return {
    // the constant's 32 bits, high half over low half
    bits: painter((g, o, k, th, f) => {
      const v = Number(f.metric), c = lerp(5.9, 9, o), rh = lerp(8.5, 13, o), x0 = lerp(1, 4, o), y0 = lerp(2.5, 7, o), n = Math.ceil(32 * out3(k));
      for (let i = 0; i < 32; i++) {
        const on = i < n && (v >>> (31 - i)) & 1, x = x0 + (i % 16) * c, y = y0 + (i >> 4) * rh;
        g.fillStyle = on ? th.accent : alpha(th.text, 0.14);
        g.fillRect(x, y, c - lerp(1.1, 1.6, o) - (i % 4 === 3 ? 0.8 : 0), rh - lerp(1.8, 3, o));
      }
      faded(g, artOnly(o), () => {
        const hex = (v >>> 0).toString(16).padStart(8, "0");
        for (let i = 0; i < 8; i++) txt(g, th, hex[i], x0 + ((i % 4) + 0.42) * 4 * c, i < 4 ? 42 : 50, alpha(th.text, i < 4 ? 0.5 : 0.75), 7.5, "center");
      });
    }),

    // the dispatch block, fanning out to each opcode's handler and looping back
    vm: painter((g, o, k, th, f) => {
      const n = parseInt(f.metric ?? "6"), x0 = lerp(6, 16, o), y = lerp(11, 25, o), x1 = lerp(52, 92, o), h = lerp(19, 44, o), u = out3(k);
      for (let i = 0; i < n; i++) {
        const ty = y - h / 2 + (h * i) / (n - 1);
        g.strokeStyle = alpha(th.warn, 0.7);
        g.beginPath();
        g.moveTo(x0 + 3, y);
        g.bezierCurveTo(x0 + (x1 - x0) * 0.5 * u, y, x0 + (x1 - x0) * 0.5 * u, y + (ty - y) * u, x0 + (x1 - x0) * u, y + (ty - y) * u);
        g.stroke();
        g.fillStyle = i ? th.text : alpha(th.text, 0.4);
        g.fillRect(x0 + (x1 - x0) * u, y + (ty - y) * u - lerp(0.8, 1.5, o), lerp(14, 8, o), lerp(1.6, 3, o));
        faded(g, artOnly(o), () => txt(g, th, i ? `OP ${i}` : "HALT", x1 + 13, ty + 0.5, alpha(th.text, i ? 0.7 : 0.4), 6.5));
      }
      g.fillStyle = th.warn;
      g.fillRect(x0 - 3, y - 3, 6, 6);
    }),

    // four groups of four characters and the dashes between them
    key: painter((g, o, k, th) => {
      const c = lerp(4.9, 7.6, o), x0 = lerp(1, 3, o), y = lerp(6, 16, o), h = lerp(10, 16, o), n = Math.ceil(19 * out3(k));
      for (let i = 0; i < n; i++) {
        const x = x0 + i * c;
        if (i % 5 === 4) stroke(g, th.text, 1.4, [x + 0.6, y + h / 2, x + c - 1.6, y + h / 2]);
        else {
          g.fillStyle = alpha(th.s2, 0.35);
          g.fillRect(x, y, c - 1, h);
          stroke(g, th.s2, 1, [x, y + h, x + c - 1, y + h]);
        }
      }
      faded(g, artOnly(o), () => [0, 1, 2, 3].forEach((i) => txt(g, th, `G${i}`, x0 + (i * 5 + 2) * c, 41, alpha(th.text, 0.55), 7, "center")));
    }),

    // the 36 digits a character can stand for
    b36: painter((g, o, k, th) => {
      const c = lerp(2.6, 4, o), x0 = lerp(1, 3, o), by = lerp(19, 38, o), n = Math.ceil(36 * out3(k));
      for (let i = 0; i < n; i++) {
        const h = lerp(3, 6, o) + (i / 35) * lerp(13, 26, o);
        g.fillStyle = i < 10 ? th.accent : alpha(th.s2, 0.75);
        g.fillRect(x0 + i * c, by - h, c - lerp(0.8, 1.3, o), h);
      }
      faded(g, artOnly(o), () => {
        txt(g, th, "0-9", x0, 47, th.text, 7);
        txt(g, th, "A-Z = 10-35", x0 + 10 * c, 47, th.s2, 7);
      });
    }),

    // _main laid out by address, with the exits it can take
    exits: painter((g, o, k, th, f) => {
      const m = bin.d!.functions.find((x) => x.name === "_main")!, x0 = lerp(1, 4, o), w = lerp(94, 142, o), y = lerp(12, 24, o), h = lerp(6, 10, o);
      const X = (a: number) => x0 + ((a - m.start) / (m.end - m.start)) * w;
      for (const b of m.blocks) {
        g.fillStyle = alpha(th.text, 0.2);
        g.fillRect(X(b.start), y, Math.max(0.6, X(b.end) - X(b.start) - 0.8), h);
      }
      const at = f.evidence.filter((_, i) => i % 2).map((e) => Number(e.slice(4))).sort((a, b) => a - b), codes = new Map(f.evidence.filter((_, i) => i % 2).map((e, i) => [Number(e.slice(4)), (f.metric ?? "").split("/")[i]]));
      at.forEach((a, i) => {
        if (k < i / (at.length + 1)) return;
        const x = X(a), up = lerp(3, 14 - (i % 2) * 7, o);
        stroke(g, th.accent, 1.2, [x, y + h, x, up]);
        g.fillStyle = th.accent;
        g.fillRect(x - 1.2, up - 1.2, 2.4, 2.4);
        faded(g, artOnly(o), () => txt(g, th, codes.get(a) ?? "", x + 3, up, th.text, 7));
      });
      faded(g, artOnly(o), () => txt(g, th, "_main", x0, 43, alpha(th.text, 0.5), 7));
    }),

    // every function as a bar as long as its code, split at its blocks, with the cited ones lit
    fns: painter((g, o, k, th, f) => {
      const F = bin.d!.functions, max = Math.max(...F.map((x) => x.end - x.start)), on = new Set(f.evidence);
      const x0 = lerp(1, 48, o), w = lerp(94, 98, o), rh = lerp(3, 7.3, o), u = out3(seg(k, 0, 0.8));
      F.forEach((x, i) => {
        const y = lerp(0.5, 1, o) + i * rh, lit = on.has(`fn:${x.name}`);
        g.fillStyle = lit ? th.accent : alpha(th.text, 0.25);
        for (const b of x.blocks) g.fillRect(x0 + ((b.start - x.start) / max) * w * u, y, Math.max(0.5, ((b.end - b.start) / max) * w * u - 0.7), rh - lerp(1, 2.4, o));
        faded(g, artOnly(o), () => txt(g, th, x.name, 45, y + rh / 2 - 0.8, lit ? th.text : alpha(th.text, 0.4), 6, "right"));
      });
    }),
  };
}

/** Instruction kinds for the selected function's mix, tested in order. */
const KINDS: [string, RegExp][] = [
  ["CALL", /^(bl|blr)$/], ["BRANCH", /^(b|b\..+|br|ret|cbn?z|tbn?z)$/], ["LOAD", /^ld/], ["STORE", /^st/],
  ["COMPARE", /^(cmp|cmn|tst|ccmp)$/], ["LOGIC", /^(and|orr|eor|bic|lsl|lsr|asr|ror|ubfx|bfi)/], ["MOVE", /^(mov|adr|csel|cset)/], ["MATH", /./],
];

/* source ----------------------------------------------------------------------------------------------------- */

const C_KW = new Set(["if", "else", "for", "while", "do", "switch", "case", "default", "break", "continue", "return", "static", "const", "struct", "enum", "sizeof", "typedef", "extern", "inline", "__attribute__"]);
const C_TY = /^(?:u?int(?:8|16|32|64)_t|size_t|char|int|long|short|void|float|double|unsigned|signed)$/;
const C_LEX = /(#\s*[a-z]+)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|<[\w./]+\.h>)|\b(0x[0-9a-fA-F]+u?|\d+u?)\b|([A-Za-z_]\w*)|(\/\/.*)/g;

/** Paints a line of C into `out` as text with spans for keywords, types, literals, numbers and comments. */
function lexC(line: string, out: HTMLElement) {
  let at = 0, prev = "";
  for (const m of line.matchAll(C_LEX)) {
    const w = m[4];
    const cls = m[1] ? "re-k" : m[2] ? "re-s" : m[3] ? "re-d" : m[5] ? "re-c" : C_KW.has(w) ? "re-k" : C_TY.test(w) || prev === "struct" || prev === "enum" ? "re-y" : "";
    if (w) prev = w;
    if (!cls) continue;
    if (m.index! > at) out.append(line.slice(at, m.index));
    out.append(el("span", cls, m[0]));
    at = m.index! + m[0].length;
  }
  if (at < line.length) out.append(line.slice(at));
  if (!line) out.append(" ");
}

/* page ------------------------------------------------------------------------------------------------------- */

export async function loadBinary() {
  if (bin.d) return;
  bin.d = await (await fetch("./data/re.json")).json();
  const lines: typeof bin.lines = [];
  for (const f of bin.d!.functions) {
    lines.push({ fn: f, ins: null, head: f.name });
    for (const i of f.insns) lines.push({ fn: f, ins: i });
  }
  bin.lines = lines;
  bin.ins = bin.d!.entry;
}

export function defineBinary() {
  for (const [n, c] of [["re-list", Listing], ["re-cfg", CfgView], ["re-hex", HexView]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

/** RE in orbit: the graph unboxed in the middle, the listing and source as side columns, and the lists and bookmarks along the bottom. */
const ORBIT: Record<string, Slot> = {
  B4: [0, 0, 0.3, 0.64],
  B5: [0.33, 0, 0.36, 0.64, "bare"],
  B7: [0.72, 0, 0.28, 0.64],
  B1: [0, 0.7, 0.17, 0.3],
  B2: [0.2, 0.7, 0.2, 0.3],
  B3: [0.43, 0.7, 0.12, 0.3],
  B6: [0.58, 0.7, 0.42, 0.3],
};

export function mountBinary(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const d = bin.d!;
  stage.innerHTML = `
  <ax-split id="re-root" dir="row" sizes="17,83">
    <ax-split id="re-side" dir="col" sizes="42.7,37.8,19.5">
      <ax-panel code="B1" title="Functions" foldable><div class="re-list" id="re-fns"></div><div class="ledger re-mix" id="re-mix"></div></ax-panel>
      <ax-panel code="B2" title="Strings" foldable><div class="re-list" id="re-strs"></div><div class="ledger re-mix re-secs" id="re-secs"></div></ax-panel>
      <ax-panel code="B3" title="Imports" foldable><div class="re-list" id="re-imps"></div></ax-panel>
    </ax-split>
    <ax-split id="re-center" dir="col" sizes="62,38">
      <ax-split id="re-top" dir="row" sizes="56,44">
        <ax-panel code="B4" title="Disassembly" sub="Linear">
          <re-list class="fill"></re-list>
        </ax-panel>
        <ax-panel code="B5" title="Graph" sub="CFG" stacked>
          <re-cfg class="fill"></re-cfg>
        </ax-panel>
      </ax-split>
      <ax-split id="re-bot" dir="row" sizes="50,50">
        <ax-panel code="B6" id="re-tabs"></ax-panel>
        <ax-panel code="B7" title="Source" sub="Debug info" foldable>
          <div class="re-src" id="re-src"></div>
        </ax-panel>
      </ax-split>
    </ax-split>
  </ax-split>`;
  const hex = document.createElement("re-hex");
  hex.className = "fill";
  const issues = document.createElement("ax-issues") as AxIssues;
  issues.setAttribute("wide", "");
  issues.painters = binArt();
  panelTabs(stage.querySelector<HTMLElement>("#re-tabs")!, [
    { key: "bookmarks", label: "Bookmarks", node: issues, count: true },
    { key: "hex", label: "Hex", node: hex },
  ]);
  const cfg = stage.querySelector<CfgView>("re-cfg")!;
  stage.addEventListener("orbit", (e) => (cfg.orbit = (e as CustomEvent<boolean>).detail), { signal: hub.signal });
  cfg.orbit = new Orbit(stage.querySelector<HTMLElement>("#re-root")!, "re", ORBIT).active;
  ctx.innerHTML = "";
  for (const [k, v] of [["FILE", d.file], ["FORMAT", d.format], ["SIZE", `${fmt(d.size)} B`], ["BUILD", d.flags]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  // a rule under each row spans the code: a function's blocks where they lie in it, and a string's or import's uses
  const text0 = Math.min(...d.functions.map((f) => f.start)), text1 = Math.max(...d.functions.map((f) => f.end));
  const pct = (a: number) => ((a - text0) / (text1 - text0)) * 100;
  const rule = (spans: [number, number][]) => {
    const r = el("i", "re-row__r");
    for (const [a, b] of spans) {
      const s = el("i");
      s.style.left = `${pct(a)}%`;
      s.style.width = `max(2px, calc(${pct(b) - pct(a)}% - 0.5px))`;
      r.append(s);
    }
    return r;
  };
  const fns = stage.querySelector("#re-fns")!;
  for (const f of d.functions) {
    const r = el("div", "re-row");
    r.dataset.id = `fn:${f.name}`;
    const callers = d.xrefs.filter((x) => x.to === f.name).length;
    r.append(el("span", "re-row__n", f.name), el("span", "re-row__m", `${f.end - f.start}B · ${f.blocks.length}b · ←${callers}`));
    r.append(rule(f.blocks.map((b) => [b.start, b.end])));
    r.addEventListener("click", () => select(f.start));
    r.addEventListener("pointerenter", () => hub.setHover(`fn:${f.name}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    fns.append(r);
  }
  const strs = stage.querySelector("#re-strs")!;
  for (const s of d.strings) {
    const r = el("div", "re-row");
    r.dataset.id = `str:${s.addr}`;
    r.append(el("span", "re-row__n is-str", s.s), el("span", "re-row__m", `${hx(s.addr).slice(-4)} · ${s.refs.length}x`));
    r.append(rule(s.refs.map((a) => [a, a])));
    r.addEventListener("click", () => s.refs[0] && select(s.refs[0]));
    r.addEventListener("pointerenter", () => hub.setHover(`str:${s.addr}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    strs.append(r);
  }
  const biggest = Math.max(...d.sections.map((s) => s.size));
  stage.querySelector("#re-secs")!.append(...d.sections.map((s) => {
    const r = el("div", "ledger__r"), bar = el("span", "ledger__bar");
    bar.style.setProperty("--v", String(Math.sqrt(s.size / biggest)));
    r.append(el("span", "", s.name), el("span", "", hx(s.addr).slice(-4)), bar, el("span", "", String(s.size)));
    return r;
  }));
  const imps = stage.querySelector("#re-imps")!;
  for (const n of d.imports) {
    const r = el("div", "re-row");
    r.dataset.id = `ref:${n}`;
    r.append(el("span", "re-row__n", n), el("span", "re-row__m", `${d.xrefs.filter((x) => x.to === n).length}x`));
    r.append(rule(d.xrefs.filter((x) => x.to === n).map((x) => [x.from, x.from])));
    r.addEventListener("pointerenter", () => hub.setHover(`ref:${n}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    r.addEventListener("click", () => {
      const x = d.xrefs.find((q) => q.to === n);
      if (x) select(x.from);
    });
    imps.append(r);
  }

  // each source line shows its first instruction's address, a bar with one cell per instruction, and the notes
  // of the findings that cite those instructions
  const src = stage.querySelector<HTMLElement>("#re-src")!;
  const byLine = new Map<number, Ins[]>();
  for (const f of d.functions) for (const i of f.insns) if (i.l) byLine.set(i.l, [...(byLine.get(i.l) ?? []), i]);
  const tags = new Map<number, HTMLElement>();
  d.source.split("\n").forEach((line, i) => {
    const l = i + 1, ins = byLine.get(l);
    const r = el("div", "re-src__l");
    r.dataset.l = String(l);
    const code = el("span", "re-src__t");
    lexC(line, code);
    const bar = el("span", "re-src__c");
    const tag = el("span", "re-src__g");
    const lead = el("span", "re-src__f");
    if (ins) {
      bar.style.setProperty("--n", String(ins.length));
      bar.title = `${ins.length} instruction${ins.length === 1 ? "" : "s"}`;
      tags.set(l, tag);
    }
    r.append(el("span", "re-src__n", String(l)), el("span", "re-src__a", ins ? hx(Math.min(...ins.map((x) => x.a))).slice(-4) : ""), bar, code, lead, tag);
    r.addEventListener("pointerenter", () => hub.setHover(`line:${l}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    r.addEventListener("click", () => ins && select(ins[0].a));
    src.append(r);
  });
  const tagLines = () => {
    for (const [l, tag] of tags) {
      const marks = byLine.get(l)!.map((i) => hub.mark(`ins:${i.a}`)).filter((m) => m != null);
      const notes = [...new Set(marks.flatMap((m) => m.notes))];
      tag.textContent = tag.title = notes.join(" ");
      const sev = marks.find((m) => m.sev === "alert")?.sev ?? marks.find((m) => m.sev === "warn")?.sev ?? marks[0]?.sev;
      if (notes.length && sev) tag.dataset.sev = sev;
      else delete tag.dataset.sev;
    }
  };

  const mix = stage.querySelector<HTMLElement>("#re-mix")!;
  let mixed = "";
  const paintMix = () => {
    const f = d.functions.find((x) => x.name === bin.fn);
    if (!f || mixed === f.name) return;
    mixed = f.name;
    const n = new Map<string, number>(KINDS.map(([k]) => [k, 0]));
    for (const i of f.insns) {
      const k = KINDS.find(([, re]) => re.test(i.m))![0];
      n.set(k, n.get(k)! + 1);
    }
    const names = (xs: string[]) => [...new Set(xs)].join(" ") || "–";
    const kv = (k: string, v: string) => {
      const r = el("div", "ledger__r ledger__kv");
      r.append(el("span", "", k), el("span", "", v));
      return r;
    };
    const frame = f.insns.map((i) => /^sub$/.test(i.m) && /^sp, sp, #(0x[0-9a-f]+)$/.exec(i.o)?.[1]).find((x) => x) ?? f.insns.map((i) => i.m === "stp" && /\[sp, #-(0x[0-9a-f]+)\]!/.exec(i.o)?.[1]).find((x) => x);
    mix.replaceChildren(
      kv("CALLS", names(d.xrefs.filter((x) => x.fn === f.name && x.kind === "call").map((x) => x.to))),
      kv("CALLED BY", names(d.xrefs.filter((x) => x.to === f.name).map((x) => x.fn))),
      kv("FRAME", frame ? `${Number(frame)} B` : "NONE"),
      ...[...n].map(([k, v]) => {
        const r = el("div", "ledger__r"), bar = el("span", "ledger__bar");
        bar.style.setProperty("--v", String(v / f.insns.length));
        r.append(el("span", "", k), bar, el("span", "", String(v)));
        return r;
      }),
    );
  };

  const sync = () => {
    paintMix();
    const ins = insAt(bin.ins);
    for (const r of src.querySelectorAll<HTMLElement>(".re-src__l")) {
      const l = Number(r.dataset.l);
      r.classList.toggle("is-sel", ins?.l === l);
      r.classList.toggle("is-lit", hub.isLit(`line:${l}`) || hub.hover === `line:${l}`);
    }
    for (const r of stage.querySelectorAll<HTMLElement>(".re-row")) {
      r.classList.toggle("is-lit", hub.isLit(r.dataset.id!) || r.dataset.id === `fn:${bin.fn}`);
      const mk = hub.mark(r.dataset.id!);
      if (mk) r.dataset.sev = mk.sev;
      else delete r.dataset.sev;
      const n = r.querySelector<HTMLElement>(".re-row__n")!;
      if (mk?.notes.length) n.dataset.note = mk.notes.join(" ");
      else delete n.dataset.note;
    }
  };
  let srcGlide = 0;
  src.addEventListener("wheel", () => srcGlide++, { passive: true, signal: hub.signal });
  document.addEventListener("re-sel", () => {
    sync();
    const ins = insAt(bin.ins);
    const r = ins?.l ? src.querySelector<HTMLElement>(`[data-l="${ins.l}"]`) : null;
    if (!r) return;
    const c = src.getBoundingClientRect(), b = r.getBoundingClientRect();
    if (b.top >= c.top && b.bottom <= c.bottom) return;
    const from = src.scrollTop, to = from + b.top - c.top - c.height / 3, my = ++srcGlide;
    tween(320, (e) => (src.scrollTop = from + (to - from) * e), () => my === srcGlide);
  }, { signal: hub.signal });
  hub.addEventListener("change", sync, { signal: hub.signal });

  stamps.clear();
  stampNext = performance.now() + 400 * dur();
  stampEnd = 0;
  const views = [...stage.querySelectorAll<AxCanvas>("re-list, re-cfg")];
  hub.addEventListener("finding", (e) => {
    stampFinding((e as CustomEvent<Finding>).detail, views);
    tagLines();
  }, { signal: hub.signal });
  hub.addEventListener("findings-reset", tagLines, { signal: hub.signal });

  hub.anchor((id) => {
    if (id.startsWith("fn:") || id.startsWith("str:") || id.startsWith("ref:")) {
      const r = stage.querySelector<HTMLElement>(`.re-row[data-id="${id}"]`);
      if (!r) return null;
      const b = r.getBoundingClientRect();
      const p: Spot = { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, kind: "row" };
      return within(r.parentElement!, { x: b.right - 2, y: p.y }) ? p : null;
    }
    if (id.startsWith("ins:")) {
      const ins = insAt(Number(id.slice(4)));
      const r = ins?.l ? src.querySelector<HTMLElement>(`[data-l="${ins.l}"]`) : null;
      if (!r) return null;
      const b = r.getBoundingClientRect();
      const p: Spot = { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, kind: "row" };
      return within(src, { x: b.left + 30, y: p.y }) ? p : null;
    }
    return null;
  });
  select(d.entry);
  analyzer.submit(binJobs());
}
