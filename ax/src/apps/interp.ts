import { AxCanvas, DIALECTS, hatchPattern, alpha, el, fmt, keys, reducedMotion, showCard, hideCard, store, svg, theme, ticker, type Card, type Theme, hub, within, type Spot, type Finding, type ArtPainter, type AxIssues, cornerMark, noteTag, panelTabs, type Analyzer, type Job, cellAt, Orbit, type Slot } from "../ax";
import { seatBackdrop } from "./backdrop";
import { Loom } from "./loom";
import { artOnly, faded, glyphOnly, lerp, painter, stroke, txt, where } from "./art";

interface Prompt {
  id: string; text: string; answer: string; foil: string; tokens: string[];
  attn: number[][][][]; lens: [string, number][][][]; answer_rank: number[];
  top: [string, number][]; tok_prob: number[]; resid: number[][]; dla: number[][]; mlp: [number, number][][];
  logit_diff: number; ablate: number[][];
}
interface InterpData { model: string; layers: number; heads: number; d_model: number; d_head: number; d_mlp: number; vocab: number; ctx: number; params: number; induction: number[][]; prev_token: number[][]; prompts: Prompt[] }

/**
 * Shared view state. `query` is the pattern row under the pointer and `pin` the row clicked to draw its attention
 * arcs. `layer` is the logit-lens cursor, and `mode` picks what the lens grid shows.
 */
export const ip = { d: null as InterpData | null, p: 0, head: [9, 6] as [number, number], query: -1, pin: -1, layer: 11, mode: "lens" as "lens" | "mlp" };
const P = () => ip.d!.prompts[ip.p];
const show = (s: string) => s.replace(/\n/g, "↵").replace(/ /g, "·");
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
/** A token for the hover card, where a token of spaces alone shows them as open boxes. */
const cardTok = (s: string) => (s.trim() ? show(s) : show(s).replace(/·/g, "␣"));

/** A token as DOM, with the dots standing in for spaces dimmed. */
function tokNode(tag: "span" | "b", cls: string, s: string) {
  const n = el(tag, cls);
  for (const part of show(s).split(/(·+)/)) if (part) n.append(part[0] === "·" ? el("i", "ip-sp", part) : document.createTextNode(part));
  return n;
}

/**
 * Draws a token on a canvas with the font already set, dimming the dots standing in for spaces. `align` right
 * ends the token at `x`.
 */
function drawTok(g: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, dim: string, align: "left" | "right" = "left") {
  const t = show(s);
  let cx = align === "right" ? x - g.measureText(t).width : x;
  g.textAlign = "left";
  g.textBaseline = "middle";
  for (const part of t.split(/(·+)/)) {
    if (!part) continue;
    g.fillStyle = part[0] === "·" ? dim : color;
    g.fillText(part, cx, y);
    cx += g.measureText(part).width;
  }
}

function changed() {
  for (const n of document.querySelectorAll("ip-loom, ip-lens, ip-thumbs, ip-pattern, ip-grid, ip-scatter")) (n as AxCanvas).invalidate();
}

/* motion ------------------------------------------------------------------------------------------------------- */

const dur = () => DIALECTS[store.s.dialect].dur;
const clamp = (u: number, lo = 0, hi = 1) => (u < lo ? lo : u > hi ? hi : u);
/** Progress `u` in five steps under the stepped dialect. */
const steps = (u: number) => (store.s.dialect === "stepped" ? Math.ceil(u * 5) / 5 : u);
const out2 = (u: number) => 1 - (1 - u) ** 2;
const out3 = (u: number) => 1 - (1 - u) ** 3;

/**
 * Eased progress at `now` of a motion that starts at `t0` and lasts `ms` times the dialect's duration. With reduced
 * motion every motion has already finished.
 */
function prog(now: number, t0: number, ms: number) {
  if (reducedMotion.matches) return 1;
  return out2(steps(clamp((now - t0) / (ms * dur()))));
}

const runs = new Map<AxCanvas, number>();
let stopRuns: (() => void) | null = null;

/** Redraws `c` on every ticker frame for the next `ms`, for views that compute their motion from the clock in `draw()`. */
function redrawFor(c: AxCanvas, ms: number) {
  if (reducedMotion.matches) return c.invalidate();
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

/** Four corner brackets around the box centred on (`x`, `y`), `w` by `h`, with arms of length `k`. */
function brackets(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number) {
  g.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const cx = x + (sx * w) / 2, cy = y + (sy * h) / 2;
    g.moveTo(cx - sx * k, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy - sy * k);
  }
  g.stroke();
}

/** How long a front takes to cross a grid and how long a cell shows half strength behind it, in ms at the snap dialect. */
const FRONT = 420, ARRIVE = 90;

/**
 * Switches a grid of cells from one state to the next along a stepped front that runs from the top left to the bottom
 * right, two rows to a stair. A change during a run starts a new front from the cells as they stand.
 */
class Front<T> {
  private from: T[][] | null = null;
  private to: T[][] = [];
  private t0 = -Infinity;

  /** Starts a front toward `next`. With `cut`, a change of shape or reduced motion, the cells switch at once. */
  start(next: T[][], now: number, cut = false) {
    const R = next.length, C = next[0]?.length ?? 0;
    const same = !cut && !reducedMotion.matches && this.to.length === R && this.to[0]?.length === C;
    this.from = same ? next.map((row, r) => row.map((_, c) => this.at(r, c, now)[0])) : null;
    this.to = next;
    this.t0 = same ? now : -Infinity;
  }

  /** The state cell (`r`, `c`) shows at `now`, and how far it has arrived, from 0 as the front reaches it to 1. */
  at(r: number, c: number, now: number): [T, number] {
    if (!this.from) return [this.to[r][c], 1];
    const R = this.to.length, C = this.to[0].length, last = C - 1 + ((R - 1) >> 1) * 2;
    const d = (c + (r >> 1) * 2) / (last || 1), ms = (now - this.t0) / dur() - d * (FRONT - ARRIVE);
    return ms < 0 ? [this.from[r][c], 1] : [this.to[r][c], clamp(ms / ARRIVE)];
  }

  running(now: number) {
    if (this.from && now - this.t0 >= FRONT * dur()) this.from = null;
    return !!this.from;
  }
}

/** Outlines a cell the front has just reached, and returns the strength its fill draws at. */
function arriving(g: CanvasRenderingContext2D, th: Theme, k: number, x: number, y: number, w: number, h: number) {
  if (k >= 1) return 1;
  g.strokeStyle = alpha(th.text, 0.55 * (1 - k));
  g.strokeRect(x, y, w, h);
  return 0.5;
}

/*
 * A prompt switch replays the prompt being read through the model. The times are in ms at the snap dialect, counted
 * from the switch:
 *   1. The prompt's segment chip flashes, and tokens type into I1 from the left, one every `tokStep()`. Pattern rows
 *      and lens column heads appear with their tokens.
 *   2. From 30 ms the logit-lens columns ink in from the left, each from L0 down to L11, `ROW` ms per layer.
 *   3. The answer-rank trace draws down the layers just behind the ink of the last column.
 *   4. When the trace reaches the layer where the answer turns top-1, brackets close on that cell, hold and fade.
 * The whole sequence ends by about 600 ms. The stepped dialect shortens it, and glide keeps the snap length. A click
 * or key ends it at once.
 */
const ROW = 12, LOCK = 240;
const tokStep = (T: number) => Math.min(12, 150 / T);
const colStart = (t: number, T: number) => 30 + t * Math.min(8, 150 / T);
/** When the answer-rank trace reaches layer `l`. */
const rankAt = (l: number, T: number) => colStart(T - 1, T) + l * ROW + 20;
const first1 = () => P().answer_rank.findIndex((r) => r === 0);
let seq: { t0: number; k: number; end: number; stop: () => void } | null = null;

/** Time in the sequence at `now`, in snap ms, or Infinity when no sequence runs. */
function seqMs(now: number) {
  if (!seq) return Infinity;
  const ms = (now - seq.t0) / seq.k;
  return store.s.dialect === "stepped" ? Math.floor(ms / 60) * 60 : ms;
}

/** Starts the prompt sequence, at the time `at` on the `performance.now()` clock when given, or now. */
function startSeq(toks: HTMLElement, at?: number) {
  endSeq();
  if (reducedMotion.matches || store.s.updates === "off") return;
  const k = Math.min(1, dur());
  const wait = Math.max(0, (at ?? 0) - performance.now());
  const T = P().tokens.length, f1 = first1();
  const end = Math.max(rankAt(ip.d!.layers, T), f1 >= 0 ? rankAt(f1, T) + LOCK : 0);
  const ac = new AbortController();
  const timer = setTimeout(endSeq, wait + end * k + 40);
  toks.style.setProperty("--ip-k", String(k));
  toks.style.setProperty("--ip-wait", `${wait}ms`);
  toks.style.setProperty("--ip-step", `${tokStep(P().tokens.length)}ms`);
  toks.classList.add("is-typing");
  const chip = document.querySelector("#ip-prompt .ax-segment__chip.is-on");
  chip?.classList.add("ip-hit");
  seq = {
    t0: performance.now() + wait, k, end, stop: () => {
      ac.abort();
      clearTimeout(timer);
      toks.classList.remove("is-typing");
      chip?.classList.remove("ip-hit");
    },
  };
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, endSeq, { capture: true, signal: ac.signal });
  for (const v of document.querySelectorAll<AxCanvas>("ip-lens, ip-pattern")) redrawFor(v, wait + end * k + 32);
}

function endSeq() {
  if (!seq) return;
  seq.stop();
  seq = null;
  changed();
}

/* hover card --------------------------------------------------------------------------------------------------- */

/*
 * Hovering a token runs a chain: the token brightens at once, a leader draws out of it after 30 ms, and a card with
 * the token's top five lens entries fades in at 80 ms. The delays are CSS animation delays under `.is-in`. Moving to
 * another token while the card shows moves the card and the leader without replaying them. Leaving takes both down
 * after a short grace, so a sweep along a row of chips plays the chain once.
 */
const tip = { who: {}, lead: null as SVGSVGElement | null, on: false, hide: 0, key: "", follow: null as { t: number; x: number; y: number } | null };

/**
 * Shows the card for token `t` at layer `l`, hung off the viewport point (`x`, `y`) on the bottom edge of the thing
 * hovered, or off (`x`, `y0`) on its top edge when the card has to go above it. With `follow`, the card tracks the
 * lens cursor.
 */
function tokCard(t: number, l: number, x: number, y: number, follow = false, y0 = y) {
  clearTimeout(tip.hide);
  tip.follow = follow ? { t, x, y } : null;
  const key = `${ip.p}:${t}:${l}:${Math.round(x)}:${Math.round(y)}`;
  if (tip.on && key === tip.key) return;
  tip.key = key;
  const p = P();
  const th = theme();
  const top = p.lens[l][t];
  const c: Card = {
    tone: th.s1, chip: `L${l}`, right: `TOK ${t}`, title: cardTok(p.tokens[t]), share: top[0][1],
    rows: top.map(([s, v]) => [cardTok(s), pct(v)]),
  };
  showCard(tip.who, c, x, y, false);
  const box = document.querySelector<HTMLElement>(".ax-card.is-on");
  const host = box?.parentElement;
  if (!box || !host) return;
  if (!tip.lead || tip.lead.parentElement !== host) {
    tip.lead?.remove();
    tip.lead = svg("svg", { class: "ip-lead" });
    host.append(tip.lead);
  }
  // the leader runs 18px out at 45 degrees, then flat into the card's header band, on whichever side has room
  // inside the logit lens panel, so the card stays clear of the panels beside it
  const hr = host.getBoundingClientRect();
  const br = document.querySelector("ip-lens")?.closest("ax-panel")?.getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight;
  const sx = x + 42 + w > Math.min(innerWidth, br?.right ?? innerWidth) - 4 ? -1 : 1;
  const sy = y + 20 + h > innerHeight - 4 ? -1 : 1;
  if (sy < 0) y = y0;
  const ex = x + sx * 18, ey = y + sy * 18;
  const left = sx > 0 ? ex + 20 : ex - 20 - w;
  const topY = sy > 0 ? ey - 7 : ey - h + 7;
  box.style.left = `${left - hr.left}px`;
  box.style.top = `${topY - hr.top}px`;
  const ox = -hr.left, oy = -hr.top;
  tip.lead.replaceChildren(
    svg("path", { d: `M${x + ox},${y + oy} L${ex + ox},${ey + oy} H${(sx > 0 ? left : left + w) + ox}`, pathLength: 1 }),
    svg("circle", { cx: x + ox, cy: y + oy, r: 1.5 }),
  );
  if (!tip.on) {
    box.classList.remove("is-in");
    tip.lead.classList.remove("is-in");
    void box.offsetWidth;
    box.classList.add("ip-card", "is-in");
    tip.lead.classList.add("is-in");
  }
  tip.on = true;
}

function tokCardOff(now = false) {
  clearTimeout(tip.hide);
  const off = () => {
    tip.on = false;
    tip.follow = null;
    hideCard(tip.who);
    document.querySelector(".ax-card")?.classList.remove("ip-card", "is-in");
    tip.lead?.replaceChildren();
  };
  if (now) off();
  else tip.hide = window.setTimeout(off, 90);
}

/* logit lens ------------------------------------------------------------------------------------------------- */

/**
 * The logit lens: the top token read from the residual stream after each layer, at each position. A layer cursor
 * splits the grid. Layers down to the cursor show their top token, and the layers after it stay dim, so stepping the
 * cursor down shows the answer forming. Under the grid a strip shows the residual norm at the same positions, from
 * the embeddings down to the last layer. In MLP mode the grid shows each layer's most active MLP neurons at the last
 * position.
 */
export class LensGrid extends AxCanvas {
  /** The prompt sequence reveals the grid when the tab assembles. */
  protected arrive = "own" as const;
  private cell: [number, number] | null = null;
  /** The cursor glides from `from` to `ip.layer` over `ms`, starting at `t0`. */
  private cur = { from: 11, t0: -Infinity, ms: 100 };
  private mlpAt = -Infinity;

  private geom() {
    const p = P();
    const L = ip.d!.layers, T = p.tokens.length;
    const left = 30, right = 64;
    const cw = (this.w - left - right) / T;
    // column heads tilt 45 degrees when the widest token no longer fits its column
    this.font(7.5);
    const widths = p.tokens.map((t) => this.g.measureText(show(t)).width);
    const slant = Math.max(...widths) > cw - 3;
    const top = slant ? Math.round(10 + Math.min(40, Math.max(...widths) * 0.71)) : 18;
    const R = p.resid.length;
    const rh = Math.max(3, Math.min(5, Math.round(this.h / 80))), rTop = this.h - 4 - R * rh;
    return { L, T, left, top, cw, ch: (rTop - 10 - top) / L, right, slant, widths, R, rh, rTop };
  }

  /** The cursor's layer at `now`, fractional while it glides. */
  private cursorAt(now: number) {
    return this.cur.from + (ip.layer - this.cur.from) * prog(now, this.cur.t0, this.cur.ms);
  }

  setLayer(l: number) {
    l = Math.max(0, Math.min(ip.d!.layers - 1, l));
    if (l === ip.layer) return;
    const now = performance.now();
    const from = this.cursorAt(now);
    const ms = Math.min(200, 80 + 15 * Math.abs(l - from));
    this.cur = { from, t0: now, ms };
    ip.layer = l;
    redrawFor(this, ms * dur() + 32);
    this.invalidate();
    this.dispatchEvent(new Event("layer", { bubbles: true }));
  }

  /** Grows the MLP bars in, for a switch to MLP mode. */
  grow() {
    this.mlpAt = performance.now();
    redrawFor(this, (160 + 10 * 12) * dur() + 32);
    this.invalidate();
  }

  protected setup() {
    this.cur.from = ip.layer;
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected) return null;
      const { left, top, cw, ch, T, slant, widths } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      let p: Spot | null = null;
      if (id.startsWith("layer:")) p = { x: rc.left + left / 2 - 1, y: rc.top + top + ch * (Number(id.slice(6)) + 0.5), w: left - 6, h: ch - 2, kind: "row" };
      else if (id.startsWith("tok:")) {
        if (ip.mode === "mlp") return null;
        const t = Number(id.slice(4));
        // a slanted head's lock holds the box the tilted label spans
        if (slant) {
          const d = Math.min(widths[t] ?? 0, (top - 10) / 0.71) * 0.71;
          p = { x: rc.left + left + cw * (t + 0.5) - 2 + d / 2, y: rc.top + top - 5 - d / 2, w: d, h: d, kind: "text" };
        } else {
          const w = Math.min(cw - 3, widths[t] ?? 0);
          p = { x: rc.left + left + cw * t + 2 + w / 2, y: rc.top + 8, w, h: 9, kind: "text" };
        }
      }
      else if (id.startsWith("lens:")) {
        const [l, t] = id.slice(5).split(":").map(Number);
        p = { x: rc.left + left + cw * ((t < 0 ? T + t : t) + 0.5), y: rc.top + top + ch * (l + 0.5), w: cw - 1, h: ch - 1, kind: "cell" };
      }
      return p && within(this, p) ? p : null;
    });
    keys(this, {
      ArrowUp: () => this.setLayer(ip.layer - 1),
      ArrowDown: () => this.setLayer(ip.layer + 1),
      Home: () => this.setLayer(0),
      End: () => this.setLayer(ip.d!.layers - 1),
    });
    let drag = false;
    const layerAt = () => {
      const { top, ch } = this.geom();
      return Math.floor((this.hover!.y - top) / ch);
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (!this.hover || this.hover.x >= this.geom().left) return;
      const l = layerAt();
      if (l < 0 || l >= ip.d!.layers) return;
      drag = true;
      this.cv.setPointerCapture(e.pointerId);
      this.setLayer(l);
    });
    this.cv.addEventListener("pointerup", () => (drag = false));
    this.cv.addEventListener("pointermove", () => {
      if (!this.hover) return;
      if (drag) return this.setLayer(layerAt());
      const { left, top, cw, ch, L, T, R, rh, rTop } = this.geom();
      const { x, y } = this.hover;
      const rc = this.cv.getBoundingClientRect();
      const t = Math.floor((x - left) / cw);
      const inCols = x >= left && t >= 0 && t < T;
      const hit = ip.mode === "lens" ? cellAt({ x: left, y: top, cw, ch, cols: T, rows: L }, this.hover) : null;
      const l = Math.floor((y - top) / ch);
      const gutter = x < left && l >= 0 && l < L;
      this.cv.style.cursor = gutter ? "ns-resize" : "";
      this.cell = hit ? [hit.row, hit.col] : null;
      if (hit) {
        hub.setHover(`tok:${hit.col}`);
        const cy = rc.top + top + ch * hit.row;
        tokCard(hit.col, hit.row, rc.left + left + cw * (hit.col + 0.5), cy + ch - 0.5, false, cy + 0.5);
      } else if (inCols && y >= rTop - 3 && y < rTop + R * rh + 3) {
        hub.setHover(`tok:${t}`);
        tokCard(t, ip.layer, rc.left + left + cw * (t + 0.5), rc.top + rTop + R * rh, true);
      } else {
        hub.setHover(gutter ? `layer:${l}` : null);
        tokCardOff();
      }
    });
    this.cv.addEventListener("pointerleave", () => {
      this.cell = null;
      hub.setHover(null);
      tokCardOff();
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const now = performance.now();
    const ms = seqMs(now);
    const { L, T, left, top, cw, ch, slant, rh, rTop } = this.geom();
    const cy = this.cursorAt(now);
    /** How far layer `l` is lit by the cursor, 1 down to the cursor and 0 after it. */
    const lit = (l: number) => clamp(cy - l + 1);
    const mlp = ip.mode === "mlp";
    const step = tokStep(T);
    const ans = p.answer;

    if (mlp) this.label(`TOP MLP NEURONS · POS ${T - 1} ${show(p.tokens[T - 1])}`, left, 8, alpha(th.text, 0.45), 7);
    else
      for (let t = 0; t < T; t++) {
        if (ms < t * step) continue;
        const hot = hub.isLit(`tok:${t}`);
        const ink = hot ? th.accent : alpha(th.text, t === T - 1 ? 0.95 : 0.6);
        this.font(7.5);
        g.save();
        if (slant) {
          g.translate(left + (t + 0.5) * cw - 2, top - 5);
          g.rotate(-Math.PI / 4);
          drawTok(g, p.tokens[t], 0, 0, ink, alpha(th.text, 0.2));
        } else {
          g.beginPath();
          g.rect(left + t * cw, 0, cw - 1, top);
          g.clip();
          drawTok(g, p.tokens[t], left + t * cw + 2, 8, ink, alpha(th.text, 0.2));
        }
        g.restore();
      }

    for (let l = 0; l < L; l++) {
      const y = top + l * ch;
      if (hub.isLit(`layer:${l}`)) {
        g.fillStyle = alpha(th.text, 0.08);
        g.fillRect(0, y + 0.5, left - 2, ch - 1);
      }
      if (l === ip.layer) {
        g.fillStyle = th.text;
        g.fillRect(2, y + ch / 2 - 6, left - 5, 12);
        this.label(`L${l}`, left - 5, y + ch / 2, th.void, 7.5, "right", 1, true, 700);
      } else this.label(`L${l}`, left - 5, y + ch / 2, hub.isLit(`layer:${l}`) ? th.accent : alpha(th.text, 0.25 + 0.3 * lit(l)), 7.5, "right");
      const on = lit(l);
      // token text switches at the cursor's edge rather than fading, so no small text passes through half strength
      const text = l <= cy + 1e-6;
      if (mlp) {
        this.mlpRow(th, l, y, left, T * cw, ch, on, text, ms);
        continue;
      }
      for (let t = 0; t < T; t++) {
        const at = colStart(t, T) + l * ROW;
        if (ms < at) continue;
        const [tok, pr] = p.lens[l][t][0];
        const x = left + t * cw;
        const isAns = t === T - 1 && tok === ans;
        const isNext = t < T - 1 && tok === p.tokens[t + 1];
        const tone = isAns && pr > 0.3 ? th.ok : isNext ? th.s1 : th.s2;
        g.fillStyle = alpha(tone, (0.03 + Math.sqrt(pr) * (isAns || isNext ? 0.75 : 0.28)) * (0.3 + 0.7 * on) * (text ? 1 : 0.5));
        g.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        if (this.cell?.[0] === l && this.cell[1] === t) {
          g.strokeStyle = th.text;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        } else if (hub.isLit(`lens:${l}:${t}`) || hub.isLit(`lens:${l}:${t - T}`)) {
          g.strokeStyle = th.warn;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        }
        if (cw > 22 && ch > 9 && text) {
          g.save();
          g.beginPath();
          g.rect(x + 1, y, cw - 2, ch);
          g.clip();
          this.font(7);
          drawTok(g, tok, x + 2, y + ch / 2, pr > 0.3 ? th.text : alpha(th.text, 0.55), alpha(th.text, pr > 0.3 ? 0.3 : 0.18));
          g.restore();
        }
      }
    }
    // the leading edge of each column still inking
    if (ms < Infinity)
      for (let t = mlp ? T - 1 : 0; t < T; t++) {
        const n = Math.floor((ms - colStart(t, T)) / ROW) + 1;
        const x0 = mlp ? left : left + t * cw;
        if (n > 0 && n < L) this.hair(x0 + 0.5, top + n * ch, left + (t + 1) * cw - 0.5, top + n * ch, th.text, 0.9);
      }

    this.resid(th, left, cw, T, rh, rTop, ms, cy);

    // the cursor: a rule under its layer, gliding between layers
    const yc = top + (cy + 1) * ch;
    this.hair(4, yc, left + T * cw, yc, th.text, ip.layer < L - 1 ? 0.55 : 0.3);

    // in MLP mode the rail draws as it does past the cursor, dim and without numbers
    this.rankRail(th, top, ch, L, T, mlp ? -1 : cy, ms);

    const f1 = first1();
    if (seq && f1 >= 0 && !mlp) {
      const tl = rankAt(f1, T);
      if (ms >= tl && ms < tl + LOCK) {
        const s = 4 + 6 * (1 - out3(clamp((ms - tl) / 100)));
        g.globalAlpha = ms < tl + 140 ? 1 : 1 - (ms - tl - 140) / (LOCK - 140);
        g.strokeStyle = th.ok;
        g.lineWidth = 1.5;
        brackets(g, left + (T - 0.5) * cw, top + (f1 + 0.5) * ch, cw + 2 * s, ch + 2 * s, 7);
        g.globalAlpha = 1;
        g.lineWidth = 1;
      }
    }
  }

  /**
   * Layer `l`'s six most active MLP neurons at the last position, each a number over a segmented bar on a scale
   * shared by all layers. The most active neuron of the layer draws in white.
   */
  private mlpRow(th: Theme, l: number, y: number, x0: number, w: number, ch: number, on: number, text: boolean, ms: number) {
    const p = P();
    const T = p.tokens.length;
    if (ms < colStart(T - 1, T) + l * ROW) return;
    const g = this.g;
    const max = Math.max(...p.mlp.flat().map((n) => n[1]));
    const grow = prog(performance.now(), this.mlpAt + l * 10 * dur(), 160);
    const sw = w / 6;
    const k = 0.3 + 0.7 * on;
    p.mlp[l].forEach(([n, a], j) => {
      const x = x0 + j * sw;
      if (ch > 14 && text) {
        this.label(`N${n}`, x + 4, y + ch * 0.32, alpha(th.text, 0.5), 7);
        this.label(a.toFixed(2), x + sw - 5, y + ch * 0.32, alpha(th.text, j ? 0.45 : 0.95), 7, "right");
      }
      const cells = Math.max(1, Math.floor((sw - 8) / 4));
      const n1 = Math.round((a / max) * cells * grow);
      const by = y + (ch > 14 ? ch * 0.62 : ch / 2 - 2);
      for (let i = 0; i < cells; i++) {
        g.fillStyle = i < n1 ? (j ? alpha(th.s2, 0.75 * k) : alpha(th.s1, 0.95 * k)) : alpha(th.text, 0.1);
        g.fillRect(x + 4 + i * 4, by, 3, 4);
      }
    });
  }

  /**
   * The residual norm strip: one column per position, one row from the embeddings down to each layer. Each cell shows
   * the norm against the median of its row on a log scale, so the positions that stand out at each depth read at once,
   * and a profile in the right gutter shows the median of each row. Rows past the cursor dim with the grid.
   */
  private resid(th: Theme, left: number, cw: number, T: number, rh: number, rTop: number, ms: number, cy: number) {
    const g = this.g;
    const R = P().resid;
    // the first position carries a norm many times the rest, so it stays out of the medians and the scale
    const med = R.map((row) => {
      const s = row.slice(1).sort((a, b) => a - b);
      return s.length ? s[s.length >> 1] : row[0];
    });
    const rel = R.map((row, r) => row.map((v) => Math.log(v / med[r])));
    // the scale spans three deviations either side of the median, and a cell more than three spans out draws hatched
    const devs = rel.flatMap((row) => row.slice(1));
    const span = Math.max(0.02, 3 * Math.sqrt(devs.reduce((a, v) => a + v * v, 0) / (devs.length || 1)));
    const hatch = hatchPattern(g, th.s2, this.dpr);
    for (let r = 0; r < R.length; r++) {
      const k = 0.3 + 0.7 * clamp(cy - r + 2);
      const y = rTop + r * rh;
      for (let t = 0; t < T; t++) {
        if (ms < colStart(t, T) + r * ROW) continue;
        const u = rel[r][t] / span;
        const x = left + t * cw + 0.5;
        const off = Math.abs(u) > 3;
        g.fillStyle = alpha(th.s2, (off ? 0.3 : 0.06 + 0.84 * ((clamp(u, -1, 1) + 1) / 2) ** 1.6) * k);
        g.fillRect(x, y, cw - 1, rh);
        if (off) {
          g.fillStyle = hatch;
          g.fillRect(x, y, cw - 1, rh);
        }
      }
    }
    for (let t = 0; t < T; t++)
      if (hub.isLit(`tok:${t}`)) {
        g.strokeStyle = th.accent;
        g.strokeRect(left + t * cw + 0.5, rTop - 1.5, cw - 1, R.length * rh + 2);
      }
    this.label("EMB", left - 5, rTop + 2, alpha(th.text, 0.45), 6.5, "right");
    this.label(`L${R.length - 2}`, left - 5, rTop + R.length * rh - 2, alpha(th.text, 0.45), 6.5, "right");

    // the profile: each row's median norm as a bar on a log scale, with the first and last values
    const hx = this.w - 58, bw = 30;
    const lo = Math.log(Math.min(...med)), hi = Math.log(Math.max(...med));
    this.label("RESID ‖x‖", hx, rTop - 5, alpha(th.text, 0.45), 6.5);
    for (let r = 0; r < R.length; r++) {
      if (ms < colStart(T - 1, T) + r * ROW) continue;
      const u = (Math.log(med[r]) - lo) / (hi - lo || 1);
      g.fillStyle = alpha(th.s2, 0.75 * (0.3 + 0.7 * clamp(cy - r + 2)));
      g.fillRect(hx, rTop + r * rh, Math.max(1, 2 + u * (bw - 2)), rh - 1);
    }
    const num = (v: number) => (v < 10 ? v.toFixed(1) : fmt(Math.round(v)));
    this.label(num(med[0]), this.w - 4, rTop + 2, alpha(th.text, 0.45), 6.5, "right");
    this.label(num(med[R.length - 1]), this.w - 4, rTop + R.length * rh - 2, alpha(th.text, 0.7), 6.5, "right");
  }

  /** The answer's rank after each layer, on a log scale. Layers past the cursor draw dim and without numbers. */
  private rankRail(th: Theme, top: number, ch: number, L: number, T: number, cy: number, ms: number) {
    const g = this.g;
    const p = P();
    const hx = this.w - 58;
    this.label("ANSWER RANK", hx, 8, alpha(th.text, 0.45), 7);
    const tr = Math.min(L - 1, ms === Infinity ? L - 1 : (ms - rankAt(0, T)) / ROW);
    if (tr < 0) return;
    const pts = p.answer_rank.map((r, l) => ({ x: hx + (1 - Math.log10(r + 1) / 4) * 52, y: top + l * ch + ch / 2 }));
    const at = (u: number) => {
      const i = Math.min(L - 2, Math.floor(u)), f = u - i;
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f };
    };
    const span = (a: number, b: number) => {
      const path = new Path2D();
      const s = at(a);
      path.moveTo(s.x, s.y);
      for (let l = Math.floor(a) + 1; l < b; l++) path.lineTo(pts[l].x, pts[l].y);
      const e = at(b);
      path.lineTo(e.x, e.y);
      return path;
    };
    const lim = Math.min(tr, cy);
    if (lim > 0) this.line(span(0, lim), th.s1, 1.2, 0.9);
    if (tr > lim) this.line(span(Math.max(0, lim), tr), th.s1, 1.2, 0.25);
    p.answer_rank.forEach((r, l) => {
      if (l > tr) return;
      const { x, y } = pts[l];
      const past = l > cy + 1e-6;
      g.globalAlpha = past ? 0.3 : 1;
      g.fillStyle = r === 0 ? th.ok : th.void;
      g.strokeStyle = th.ok;
      g.fillRect(x - 2, y - 2, 4, 4);
      g.strokeRect(x - 2, y - 2, 4, 4);
      g.globalAlpha = 1;
      if (!past) this.label(r === 0 ? "1" : fmt(r + 1), hx + 54, y, r === 0 ? th.ok : alpha(th.text, l === ip.layer && ip.layer < L - 1 ? 1 : 0.5), 7, "right");
    });
    if (tr < L - 1) {
      const e = at(tr);
      g.fillStyle = th.text;
      g.fillRect(e.x - 2, e.y - 2, 4, 4);
    }
  }
}

/* attention thumbnails for all heads ------------------------------------------------------------------------- */

export class HeadThumbs extends AxCanvas {
  /** The prompt each head's thumbnail shows. */
  private front = new Front<number>();
  private prompt = -1;
  private sheets = new Map<number, { key: string; cv: HTMLCanvasElement }>();

  /** All heads' patterns on a prompt, painted once per size and theme, so a hover or a front only copies them. */
  private sheet(th: Theme, prompt: number, L: number, H: number, c: number) {
    const k = this.dpr, key = `${c.toFixed(2)}|${k}|${th.s1}|${th.panel}`;
    const old = this.sheets.get(prompt);
    if (old?.key === key) return old.cv;
    const cv = old?.cv ?? document.createElement("canvas");
    cv.width = Math.ceil(H * c * k);
    cv.height = Math.ceil(L * c * k);
    const g = cv.getContext("2d")!;
    g.scale(k, k);
    const p = ip.d!.prompts[prompt], T = p.tokens.length, px = (c - 3) / T, z = Math.max(0.8, px);
    const inks = Array.from({ length: 16 }, () => new Path2D());
    g.fillStyle = alpha(th.panel, 0.9);
    for (let l = 0; l < L; l++)
      for (let h = 0; h < H; h++) {
        const x0 = h * c + 1, y0 = l * c + 1;
        g.fillRect(x0, y0, c - 2, c - 2);
        for (let q = 0; q < T; q++)
          for (let s = 0; s <= q; s++) {
            const v = p.attn[l][h][q][s];
            if (v >= 0.04) inks[Math.min(15, Math.floor(Math.min(1, 0.15 + v) * 16))].rect(x0 + 0.5 + s * px, y0 + 0.5 + q * px, z, z);
          }
      }
    inks.forEach((path, i) => {
      g.fillStyle = alpha(th.s1, (i + 0.5) / 16);
      g.fill(path);
    });
    this.sheets.set(prompt, { key, cv });
    return cv;
  }

  private geom() {
    const L = ip.d!.layers, H = ip.d!.heads;
    const top = 12;
    const c = Math.min((this.w - 24) / H, (this.h - top - 2) / L);
    // a slot wider than the grid centres it
    const left = 22 + Math.max(0, (this.w - 24 - H * c) / 2);
    return { L, H, left, top, c };
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { left, top, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + left + h * c + c / 2, y: rc.top + top + l * c + c / 2, w: c - 1, h: c - 1, kind: "cell" };
      return within(this, p) ? p : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const hd = this.at();
      hub.setHover(hd ? `head:${hd[0]}:${hd[1]}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const hd = this.at();
      if (!hd) return;
      ip.head = hd;
      hub.select([`head:${hd[0]}:${hd[1]}`]);
      changed();
      this.dispatchEvent(new Event("head", { bubbles: true }));
    });
  }

  private at(): [number, number] | null {
    if (!this.hover) return null;
    const { L, H, left, top, c } = this.geom();
    const hit = cellAt({ x: left, y: top, cw: c, ch: c, cols: H, rows: L }, this.hover);
    return hit ? [hit.row, hit.col] : null;
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const { L, H, left, top, c } = this.geom();
    const now = performance.now();
    if (this.prompt !== ip.p) {
      this.front.start(Array.from({ length: L }, () => new Array<number>(H).fill(ip.p)), now, this.prompt < 0);
      if (this.prompt >= 0) redrawFor(this, FRONT * dur() + 32);
      this.prompt = ip.p;
    }
    const still = !this.front.running(now), k = this.dpr, whole = this.sheet(th, ip.p, L, H, c);
    if (still) g.drawImage(whole, left, top, whole.width / k, whole.height / k);
    for (let h = 0; h < H; h++) this.label(String(h), left + h * c + c / 2, 5, alpha(th.text, 0.45), 7, "center");
    for (let l = 0; l < L; l++) {
      this.label(`L${l}`, left - 4, top + l * c + c / 2, alpha(th.text, 0.5), 7, "right");
      for (let h = 0; h < H; h++) {
        const x0 = left + h * c + 1, y0 = top + l * c + 1;
        if (!still) {
          const [p, e] = this.front.at(l, h, now), sw = c * k;
          g.globalAlpha = arriving(g, th, e, x0, y0, c - 2, c - 2);
          g.drawImage(this.sheet(th, p, L, H, c), h * sw, l * sw, sw, sw, left + h * c, top + l * c, c, c);
          g.globalAlpha = 1;
        }
        const id = `head:${l}:${h}`;
        const sel = ip.head[0] === l && ip.head[1] === h;
        if (hub.isLit(id) || sel) {
          g.strokeStyle = sel ? th.accent : hub.inspect?.evidence.includes(id) ? th.warn : th.text;
          g.lineWidth = sel ? 1.5 : 1;
          g.strokeRect(x0 - 0.5, y0 - 0.5, c - 1, c - 1);
        }
        const mk = hub.mark(id);
        if (mk) {
          cornerMark(g, th, x0, y0, c - 2, mk.sev, Math.min(7, c / 4));
          if (mk.notes.length && c > 34) noteTag(g, th, mk.notes[0], x0 + 1, y0 + c - 8, mk.sev, "left", hub.isLit(id));
        }
      }
    }
  }
}


/* large pattern for the selected head ------------------------------------------------------------------------ */

const cellNum = (v: number) => (v >= 0.995 ? "1.0" : v.toFixed(2).slice(1));

/**
 * The attention pattern of the selected head. Picking another head switches the cells to the new weights along a
 * stepped front (`Front`). The head name cross-fades and the header numbers count to their new values. Clicking a row pins it as the query, and leaders then run from the query to the tokens it attends to most.
 */
export class PatternView extends AxCanvas {
  protected arrive = "own" as const;
  private key = "";
  private prompt = -1;
  private front = new Front<number>();
  private t0 = -Infinity;
  private nums = { from: [0, 0, 0, 0], to: [0, 0, 0, 0], t0: -Infinity };
  private was = "";
  private pinT0 = -Infinity;

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const q = this.rowAt();
      if (q !== ip.query) (ip.query = q), this.invalidate();
      hub.setHover(q >= 0 ? `tok:${q}` : null);
    });
    this.cv.addEventListener("pointerleave", () => ((ip.query = -1), hub.setHover(null), this.invalidate()));
    this.cv.addEventListener("click", () => {
      const q = this.rowAt();
      if (q >= 0) this.pin(q === ip.pin ? -1 : q);
    });
    // the head this view shows answers for that head at its name, so linked views lead to the pattern too
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || id !== `head:${ip.head[0]}:${ip.head[1]}`) return null;
      this.font(11, false, 700);
      const w = this.g.measureText(`L${ip.head[0]}H${ip.head[1]}`).width + 8;
      const rc = this.cv.getBoundingClientRect();
      return { x: rc.left + w / 2 - 4, y: rc.top + 8, w, h: 16, kind: "text" };
    });
  }

  pin(q: number) {
    ip.pin = q;
    this.pinT0 = performance.now();
    if (q >= 0) redrawFor(this, 260 * dur() + 32);
    this.invalidate();
  }

  private geom() {
    const T = P().tokens.length;
    const top = 56;
    const c = Math.min((this.w - 78) / T, (this.h - top - 8) / T);
    const left = 70 + Math.max(0, (this.w - 78 - T * c) / 2);
    return { T, left, top, c };
  }

  private rowAt() {
    if (!this.hover) return -1;
    const { T, top, c } = this.geom();
    const q = Math.floor((this.hover.y - top) / c);
    return q >= 0 && q < T ? q : -1;
  }

  /** The square-root weight cell (`q`, `k`) shows at `now`. */
  private at(q: number, k: number, now: number) {
    return Math.sqrt(this.front.at(q, k, now)[0]);
  }

  /** Starts a front when the head has changed since the last frame. */
  private retarget(A: number[][], nums: number[], now: number) {
    const key = `${ip.head[0]}:${ip.head[1]}`;
    if (this.prompt === ip.p && key === this.key) return;
    const move = this.prompt === ip.p && !reducedMotion.matches;
    this.front.start(A.map((row) => Array.from({ length: A.length }, (_, k) => row[k] ?? 0)), now, !move);
    if (move) {
      const e = prog(now, this.nums.t0, Math.min(180, 240 / dur()));
      this.nums.from = this.nums.from.map((v, i) => v + (this.nums.to[i] - v) * e);
      this.was = `L${this.key.replace(":", "H")}`;
      this.t0 = this.nums.t0 = now;
      redrawFor(this, FRONT * dur() + 32);
    } else this.nums.from = nums;
    this.nums.to = nums;
    this.key = key;
    this.prompt = ip.p;
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const [l, h] = ip.head;
    const A = p.attn[l][h];
    const { T, left, top, c } = this.geom();
    const now = performance.now();
    const ms = seqMs(now);
    this.retarget(A, [ip.d.induction[l][h], ip.d.prev_token[l][h], p.dla[l][h], p.ablate[l][h]], now);
    const settled = !this.front.running(now);

    // the outgoing name fades out over the first 60 ms and the new one in over the next 90 ms
    const out = prog(now, this.t0, 60);
    if (out < 1) this.label(this.was, 0, 8, th.accent, 11, "left", 1 - out, false, 700);
    this.label(`L${l}H${h}`, 0, 8, th.accent, 11, "left", prog(now, this.t0 + 60 * dur(), 90), false, 700);
    const e = prog(now, this.nums.t0, Math.min(180, 240 / dur()));
    const [ind, prv, dla, ab] = this.nums.from.map((v, i) => v + (this.nums.to[i] - v) * e);
    const sg = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
    // each score keeps a fixed share of the width, and a narrow panel drops PREV
    const nums = [["IND", ind.toFixed(2)], ["PREV", prv.toFixed(2)], ["DLA", sg(dla)], ["ABL", sg(ab)]].filter(([k]) => k !== "PREV" || this.w > 270);
    nums.forEach(([k, v], i) => {
      const x = 50 + (i * (this.w - 50)) / nums.length;
      this.label(k, x, 8, alpha(th.text, 0.5), 7);
      this.label(v, x + (k.length + 0.8) * 4.7, 8, th.text, 7.5, "left", 0.85);
    });

    const rows = ms === Infinity ? T : Math.max(0, Math.min(T, Math.floor((ms - 60) / tokStep(T)) + 1));
    const hl = ip.query >= 0 ? ip.query : ip.pin;
    const names = () => {
      const g = this.g;
      for (let k = 0; k < rows; k++) {
        g.save();
        g.translate(left + k * c + c / 2 + 3, top - 4);
        g.rotate(-Math.PI / 3);
        this.font(7);
        drawTok(g, p.tokens[k].slice(0, 10), 0, 0, hl >= 0 && k <= hl && this.at(hl, k, now) ** 2 > 0.2 ? th.accent : alpha(th.text, 0.55), alpha(th.text, 0.2));
        g.restore();
      }
      for (let q = 0; q < rows; q++) {
        this.font(7.5);
        drawTok(g, p.tokens[q].slice(0, 11), left - 4, top + q * c + c / 2, q === ip.query || q === ip.pin ? th.accent : alpha(th.text, 0.6), alpha(th.text, 0.2), "right");
      }
    };
    if (rows < T || (hl >= 0 && !settled)) names();
    else this.layer("names", `${ip.p}|${ip.query}|${ip.pin}|${hl >= 0 ? `${l}:${h}` : ""}`, names);

    for (let q = 0; q < rows; q++)
      for (let k = 0; k < T; k++) {
        const x = left + k * c, y = top + q * c;
        if (k > q) {
          g.fillStyle = alpha(th.text, 0.02);
          g.fillRect(x + 0.5, y + 0.5, c - 1, c - 1);
          continue;
        }
        const [v, e] = this.front.at(q, k, now);
        const a = 0.05 + Math.sqrt(v) * 0.9 * arriving(g, th, e, x + 0.5, y + 0.5, c - 1, c - 1);
        g.fillStyle = alpha(th.s1, a);
        g.fillRect(x + 0.5, y + 0.5, c - 1, c - 1);
        if (c <= 13) continue;
        if (e >= 1 && v > (c > 16 ? 0.1 : 0.3)) this.label(cellNum(v), x + c / 2, y + c / 2, a > 0.55 ? th.void : th.text, 6.5, "center");
      }
    if (ip.pin >= 0 && ip.pin < rows) this.arcs(th, ip.pin, now);
    if (ip.pin >= 0 && ip.pin < rows) {
      g.strokeStyle = alpha(th.accent, 0.55);
      g.strokeRect(left + 0.5, top + ip.pin * c + 0.5, (ip.pin + 1) * c - 1, c - 1);
    }
    if (ip.query >= 0 && ip.query !== ip.pin) {
      g.strokeStyle = alpha(th.accent, 0.7);
      g.strokeRect(left + 0.5, top + ip.query * c + 0.5, (ip.query + 1) * c - 1, c - 1);
    }
  }

  /**
   * Leaders from the pinned query to the four tokens it attends to most. Each leader leaves the query's diagonal cell
   * up its column, turns at the key's row and runs left into the key's diagonal cell, so it stays in the empty upper
   * triangle. Width and strength follow the weight, so the leaders morph with the cells and fade out as their weight
   * goes. Each draws out from the query once, the strongest first, and corner brackets close on its key.
   */
  private arcs(th: Theme, q: number, now: number) {
    const g = this.g;
    const { left, top, c } = this.geom();
    const mid = (k: number) => left + (k + 0.5) * c;
    const ks: [number, number][] = [];
    for (let k = 0; k <= q; k++) {
      const s = this.at(q, k, now);
      if (s * s >= 0.05) ks.push([k, s * s]);
    }
    ks.sort((a, b) => b[1] - a[1]);
    const top4 = ks.slice(0, 4);
    const x0 = mid(q), y0 = top + (q + 0.5) * c;
    // each leader climbs in its own lane of the query's column, so the shared run reads as separate traces
    for (let i = top4.length - 1; i >= 0; i--) {
      const [k, v] = top4[i];
      const e = prog(now, this.pinT0 + i * 25 * dur(), 160);
      if (e <= 0) continue;
      const fade = clamp((v - 0.05) / 0.07);
      // the leader to the first token spans the whole width, so it stays quieter
      const a = Math.min(k === 0 ? 0.5 : 1, i === 0 ? 0.65 : 0.25 + 0.4 * Math.sqrt(v));
      g.strokeStyle = alpha(th.s1, a * fade);
      g.lineWidth = 0.75 + Math.sqrt(v) * 1.25;
      const lx = x0 + (i - 1) * Math.max(1, Math.min(3, c * 0.22));
      const x1 = mid(k), y1 = top + (k + 0.5) * c;
      const up = y0 - y1, run = lx - x1;
      let tip = { x: lx, y: y0 };
      if (k < q) {
        const d = e * (up + run);
        g.beginPath();
        g.moveTo(lx, y0);
        tip = d <= up ? { x: lx, y: y0 - d } : { x: lx - (d - up), y: y1 };
        if (d > up) g.lineTo(lx, y1);
        g.lineTo(tip.x, tip.y);
        g.stroke();
      }
      g.lineWidth = 1;
      if (e < 1) {
        g.fillStyle = th.text;
        g.fillRect(tip.x - 1.5, tip.y - 1.5, 3, 3);
      } else {
        g.strokeStyle = alpha(th.s1, 0.9 * fade);
        brackets(g, x1, y1, c - 2, c - 2, 3);
      }
    }
  }
}

/* 12x12 head score map: dla, ablation or induction ----------------------------------------------------------- */

export class HeadGrid extends AxCanvas {
  static observedAttributes = ["metric"];
  attributeChangedCallback() {
    this.invalidate();
  }

  private vals(): { v: number[][]; div: boolean; scale: number; label: string } {
    const d = ip.d!, p = P();
    const m = this.str("metric", "dla");
    if (m === "ablate") return { v: p.ablate, div: true, scale: Math.max(0.3, ...p.ablate.flat().map(Math.abs)), label: "Δ LOGIT DIFF WHEN MEAN-ABLATED" };
    if (m === "induction") return { v: d.induction, div: false, scale: 1, label: "INDUCTION SCORE · REPEATED RANDOM TOKENS" };
    if (m === "prev") return { v: d.prev_token, div: false, scale: 1, label: "PREVIOUS-TOKEN SCORE" };
    return { v: p.dla, div: true, scale: Math.max(0.3, ...p.dla.flat().map(Math.abs)), label: `DIRECT LOGIT ATTR · ${show(p.answer)} − ${show(p.foil)}` };
  }

  private front = new Front<number>();
  private was = "";

  private geom() {
    const d = ip.d!;
    const top = 14;
    const c = Math.min((this.w - 24) / d.heads, (this.h - top - 4) / d.layers);
    const left = 20 + Math.max(0, (this.w - 24 - d.heads * c) / 2);
    return { left, top, c };
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { left, top, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p: Spot = { x: rc.left + left + h * c + c / 2, y: rc.top + top + l * c + c / 2, w: c - 1, h: c - 1, kind: "cell" };
      return within(this, p) ? p : null;
    });
    const headAt = () => {
      const { left, top, c } = this.geom();
      const hit = cellAt({ x: left, y: top, cw: c, ch: c, cols: ip.d!.heads, rows: ip.d!.layers }, this.hover);
      return hit && [hit.row, hit.col];
    };
    this.cv.addEventListener("pointermove", () => {
      const at = headAt();
      hub.setHover(at ? `head:${at[0]}:${at[1]}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const at = headAt();
      if (!at) return;
      const [l, h] = at;
      ip.head = [l, h];
      hub.select([`head:${l}:${h}`]);
      changed();
      this.dispatchEvent(new Event("head", { bubbles: true }));
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const { v, div, scale, label } = this.vals();
    const { left, top, c } = this.geom();
    this.label(label, 0, 5, alpha(th.text, 0.45), 7);
    const now = performance.now(), key = `${this.str("metric", "dla")}:${div ? ip.p : ""}`;
    if (key !== this.was) {
      this.front.start(v.map((row) => row.map((x) => x / scale)), now, !this.was);
      if (this.was) redrawFor(this, FRONT * dur() + 32);
      this.was = key;
    }
    this.front.running(now);
    for (let l = 0; l < v.length; l++) {
      if (l % 2 === 0) this.label(String(l), left - 4, top + l * c + c / 2, alpha(th.text, 0.45), 7, "right");
      for (let h = 0; h < v[l].length; h++) {
        const [x, e] = this.front.at(l, h, now);
        const tone = div ? (x >= 0 ? th.s1 : th.s4) : th.s2;
        g.fillStyle = alpha(tone, 0.04 + Math.min(1, Math.abs(x)) * 0.9 * arriving(g, th, e, left + h * c + 0.5, top + l * c + 0.5, c - 1, c - 1));
        g.fillRect(left + h * c + 0.5, top + l * c + 0.5, c - 1, c - 1);
        const id = `head:${l}:${h}`;
        if (hub.isLit(id) || (ip.head[0] === l && ip.head[1] === h)) {
          g.strokeStyle = ip.head[0] === l && ip.head[1] === h ? th.accent : th.text;
          g.strokeRect(left + h * c + 0.5, top + l * c + 0.5, c - 1, c - 1);
        }
        const mk = hub.mark(id);
        if (mk) cornerMark(g, th, left + h * c + 0.5, top + l * c + 0.5, c - 1, mk.sev, Math.min(5, c / 3));
      }
    }
  }
}

/* induction vs previous-token scatter ------------------------------------------------------------------------ */

export class HeadScatter extends AxCanvas {
  private pt(l: number, h: number) {
    const d = ip.d!;
    const L = 22, B = this.h - 14;
    return { x: L + d.prev_token[l][h] * (this.w - L - 6), y: B - d.induction[l][h] * (B - 10) };
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const p = this.pt(l, h);
      const rc = this.cv.getBoundingClientRect();
      const q: Spot = { x: rc.left + p.x, y: rc.top + p.y, r: 3.5, kind: "point" };
      return within(this, q) ? q : null;
    });
  }

  protected draw(th: Theme) {
    const d = ip.d;
    if (!d) return;
    const g = this.g;
    const L = 22, B = this.h - 14;
    this.hair(L, B, this.w - 4, B, th.line);
    this.hair(L, 8, L, B, th.line);
    this.label("PREV-TOKEN →", this.w - 4, this.h - 5, alpha(th.text, 0.45), 7, "right");
    this.label("IND", 0, 10, alpha(th.text, 0.45), 7);
    for (let l = 0; l < d.layers; l++)
      for (let h = 0; h < d.heads; h++) {
        const p = this.pt(l, h);
        const lit = hub.isLit(`head:${l}:${h}`);
        g.fillStyle = alpha(l < 4 ? th.s3 : l < 8 ? th.s1 : th.s2, lit ? 1 : 0.6);
        g.beginPath();
        g.arc(p.x, p.y, lit ? 3.5 : 2, 0, Math.PI * 2);
        g.fill();
        if (lit || d.induction[l][h] > 0.6 || d.prev_token[l][h] > 0.5) this.label(`${l}.${h}`, p.x + 4, p.y - 4, lit ? th.text : alpha(th.text, 0.6), 7);
      }
  }
}

/* analyst ---------------------------------------------------------------------------------------------------- */

function interpJobs(): Job[] {
  const d = ip.d!;
  const p = P();
  const all: [number, number][] = [];
  for (let l = 0; l < d.layers; l++) for (let h = 0; h < d.heads; h++) all.push([l, h]);
  const hid = ([l, h]: [number, number]) => `head:${l}:${h}`;
  const name = ([l, h]: [number, number]) => `L${l}H${h}`;
  const tok = (t: string) => show(t).replace(/·/g, "");
  const note = (xs: [number, number][], text: string) => Object.fromEntries(xs.map((x) => [hid(x), text]));
  const jobs: Job[] = [];

  jobs.push({
    id: "induct", label: "induction scan",
    run: function* () {
      const heads = all.filter(([l, h]) => d.induction[l][h] > 0.4).sort((a, b) => d.induction[b[0]][b[1]] - d.induction[a[0]][a[1]]);
      yield 0.5;
      const ind = d.prompts.find((x) => x.id === "induct")!;
      const hurt = heads.filter(([l, h]) => ind.ablate[l][h] < -0.3);
      return [{
        id: "induct", art: "heads", job: "induction scan", severity: "info", title: `${heads.length} induction heads`, metric: d.induction[heads[0][0]][heads[0][1]].toFixed(2), where: name(heads[0]),
        facts: [
          ["Heads", heads.slice(0, 6).map((x) => `${name(x)} ${d.induction[x[0]][x[1]].toFixed(2)}`).join(", ")],
          ["Score", "attention to token after previous occurrence, 16 × 40 random tokens"],
          ["Ablation", hurt.length ? `${hurt.slice(0, 3).map(name).join(", ")} lower Δ on repeated text` : "no single head lowers Δ by > 0.3"],
        ],
        evidence: heads.slice(0, 8).map(hid), focus: hid(heads[0]), notes: note(heads.slice(0, 8), "IND"),
      }];
    },
  });

  jobs.push({
    id: "prev", label: "previous-token scan",
    run: function* () {
      const heads = all.filter(([l, h]) => d.prev_token[l][h] > 0.4).sort((a, b) => d.prev_token[b[0]][b[1]] - d.prev_token[a[0]][a[1]]);
      yield 0.6;
      if (!heads.length) return [];
      return [{
        id: "prev", art: "heads", job: "previous-token scan", severity: "info", title: "Previous-token heads", metric: d.prev_token[heads[0][0]][heads[0][1]].toFixed(2), where: name(heads[0]),
        facts: [
          ["Heads", heads.map((x) => `${name(x)} ${d.prev_token[x[0]][x[1]].toFixed(2)}`).join(", ")],
          ["Layers", [...new Set(heads.map(([l]) => l))].join(", ")],
          ["Earliest IND", (() => { const i = all.filter(([l, h]) => d.induction[l][h] > 0.4).sort((a, b) => a[0] - b[0])[0]; return i ? `layer ${i[0]}` : "none"; })()],
        ],
        evidence: heads.map(hid), notes: note(heads, "PREV"),
      }];
    },
  });

  jobs.push({
    id: "dla", label: "direct logit attribution",
    run: function* () {
      const s = all.map((x) => [x, p.dla[x[0]][x[1]]] as const).sort((a, b) => b[1] - a[1]);
      yield 0.6;
      const pos = s.slice(0, 3), neg = s.slice(-2).reverse();
      const out: Finding[] = [{
        id: "dla:pos", art: "heads", job: "direct logit attribution", severity: "info", title: `Heads that write ${tok(p.answer)}`, metric: `+${pos[0][1].toFixed(2)}`, where: name(pos[0][0]),
        facts: [
          ["Heads", pos.map(([x, v]) => `${name(x)} +${v.toFixed(2)}`).join(", ")],
          ["Direction", `W_U[${tok(p.answer)}] − W_U[${tok(p.foil)}]`],
          ["Logit diff", p.logit_diff.toFixed(2)],
        ],
        evidence: pos.map(([x]) => hid(x)), focus: hid(pos[0][0]), notes: note(pos.map(([x]) => x), "+DLA"),
      }];
      if (neg[0][1] < -0.2)
        out.push({
          id: "dla:neg", art: "heads", job: "direct logit attribution", severity: "warn", title: `Heads that write ${tok(p.foil)}`, metric: neg[0][1].toFixed(2), where: name(neg[0][0]),
          facts: [
            ["Heads", neg.map(([x, v]) => `${name(x)} ${v.toFixed(2)}`).join(", ")],
            ["Direction", `toward ${tok(p.foil)}`],
          ],
          evidence: neg.map(([x]) => hid(x)), notes: note(neg.map(([x]) => x), "−DLA"),
        });
      return out;
    },
  });

  jobs.push({
    id: "ablate", label: "mean-ablation sweep",
    run: function* () {
      const s = all.map((x) => [x, p.ablate[x[0]][x[1]]] as const).sort((a, b) => a[1] - b[1]);
      for (let i = 0; i < 10; i++) yield i / 10;
      const crit = s.slice(0, 4).filter(([, v]) => v < -0.15);
      const dlaTop = new Set([...all].sort((a, b) => p.dla[b[0]][b[1]] - p.dla[a[0]][a[1]]).slice(0, 5).map(name));
      const overlap = crit.filter(([x]) => dlaTop.has(name(x)));
      if (!crit.length) return [];
      return [{
        id: "ablate", art: "heads", job: "mean-ablation sweep", severity: crit[0][1] < -1 ? "warn" : "info", title: "Heads the answer depends on", metric: crit[0][1].toFixed(2), where: name(crit[0][0]),
        facts: [
          ["Heads", crit.map(([x, v]) => `${name(x)} ${v.toFixed(2)}`).join(", ")],
          ["Also top DLA", overlap.length ? overlap.map(([x]) => name(x)).join(", ") : "none"],
          ["Sweep", `144 runs, Δ logit diff, baseline ${p.logit_diff.toFixed(2)}`],
        ],
        evidence: crit.map(([x]) => hid(x)), notes: note(crit.map(([x]) => x), "CRIT"),
      }];
    },
  });

  jobs.push({
    id: "emerge", label: "answer emergence",
    run: function* () {
      const first10 = p.answer_rank.findIndex((r) => r < 10);
      const first1 = p.answer_rank.findIndex((r) => r === 0);
      yield 0.5;
      const last = p.answer_rank[p.answer_rank.length - 1];
      return [{
        id: "emerge", art: "rank", job: "answer emergence", severity: last > 0 ? "warn" : "info", title: first1 >= 0 ? `Answer appears at layer ${first1}` : "Answer never reaches top-1", metric: first10 >= 0 ? `L${first10}` : "—", where: tok(p.answer),
        facts: [
          ["Top-10 from", first10 >= 0 ? `layer ${first10}` : "never"],
          ["Top-1 from", first1 >= 0 ? `layer ${first1}` : "never"],
          ["Final rank", String(p.top.findIndex(([t]) => t === p.answer) + 1 || "> 10")],
        ],
        evidence: [first10, first1].filter((x) => x >= 0).map((l) => `lens:${l}:-1`).concat(first1 >= 0 ? [`layer:${first1}`] : []),
      }];
    },
  });

  jobs.push({
    id: "conf", label: "calibration",
    run: function* () {
      yield 0.5;
      const pa = p.top.find(([t]) => t === p.answer)?.[1] ?? 0;
      const pf = p.top.find(([t]) => t === p.foil)?.[1] ?? 0;
      if (pa > 0.3) return [];
      return [{
        id: "conf", art: "probs", job: "calibration", severity: "warn", title: "Low-confidence prediction", metric: `${(pa * 100).toFixed(1)}%`, where: `tok ${p.tokens.length - 1}`,
        facts: [
          ["Answer", `${tok(p.answer)} ${(pa * 100).toFixed(1)}%`],
          ["Foil", `${tok(p.foil)} ${(pf * 100).toFixed(1)}%`],
          ["Top-10 mass", `${(p.top.reduce((a, [, v]) => a + v, 0) * 100).toFixed(0)}%`],
        ],
        evidence: [`tok:${p.tokens.length - 1}`],
      }];
    },
  });

  return jobs;
}

/* finding diagrams ------------------------------------------------------------------------------------------- */

const ART_W = 56;

function interpArt(): Record<string, ArtPainter> {
  return {
    // the 12 by 12 heads at the score the rule reads, with the heads it cites lit, and each layer's total beside it
    heads: painter((g, o, k, th, f) => {
      const d = ip.d!, p = P(), div = f.id.startsWith("dla") || f.id === "ablate";
      const v = f.id === "induct" ? d.induction : f.id === "prev" ? d.prev_token : f.id === "ablate" ? p.ablate : p.dla;
      const max = Math.max(...v.flat().map(Math.abs)), on = new Set(f.evidence), neg = f.id === "dla:neg";
      const c = lerp(1.75, 4.3, o), x0 = lerp(1, 3, o), y0 = lerp(0.5, 1, o), pad = lerp(0.3, 0.7, o), tone = f.severity === "warn" ? th.warn : th.accent;
      v.forEach((row, l) => {
        if (l / 12 > out2(k) * 1.01) return;
        row.forEach((s, h) => {
          const lit = on.has(`head:${l}:${h}`);
          g.fillStyle = lit ? (neg ? th.s4 : tone) : alpha(div && s < 0 ? th.s4 : th.s2, 0.14 + 0.5 * (Math.abs(s) / max));
          const e = lit ? lerp(0.35, 0, o) : 0;
          g.fillRect(x0 + h * c - e, y0 + l * c - e, c - pad + 2 * e, c - pad + 2 * e);
        });
        faded(g, artOnly(o), () => {
          const sum = row.reduce((a, b) => a + (div ? b : Math.max(0, b)), 0), top = Math.max(...v.map((r) => Math.abs(r.reduce((a, b) => a + b, 0))));
          const hot = row.some((_, h) => on.has(`head:${l}:${h}`)), w = (sum / top) * (div ? 28 : 56), at = div ? 92 : 62;
          g.fillStyle = hot ? (neg ? th.s4 : tone) : alpha(th.text, 0.35);
          g.fillRect(w < 0 ? at + w : at, y0 + l * c, Math.max(0.8, Math.abs(w)), c - 1);
        });
      });
      faded(g, artOnly(o), () => {
        const ls = [...new Set(f.evidence.filter((e) => e.startsWith("head:")).map((e) => Number(e.split(":")[1])))].sort((a, b) => a - b), a = ls[0], b = ls[ls.length - 1];
        txt(g, th, a === b ? `L${a}` : `L${a}-${b}`, 148, y0 + ((a + b) / 2) * c + 2, alpha(th.text, 0.7), 6.5, "right");
      });
      faded(g, glyphOnly(o), () => where(g, th, f.where ?? "", 26, 11, neg ? th.s4 : alpha(th.text, 0.7)));
    }, ART_W),

    // the answer's rank after each layer, on a log scale
    rank: painter((g, o, k, th) => {
      const r = P().answer_rank, x0 = lerp(2, 6, o), x1 = lerp(54, 144, o), y0 = lerp(4, 8, o), y1 = lerp(19, 42, o);
      const X = (l: number) => x0 + (l / (r.length - 1)) * (x1 - x0), Y = (v: number) => y0 + (Math.log10(v + 1) / 4) * (y1 - y0);
      const n = Math.max(1, Math.ceil(r.length * out2(k))), f1 = first1();
      stroke(g, alpha(th.text, 0.25), 1, [x0, y0, x1, y0]);
      stroke(g, th.s1, lerp(1, 1.3, o), r.slice(0, n).flatMap((v, l) => [X(l), Y(v)]));
      r.slice(0, n).forEach((v, l) => {
        const z = v === 0 ? lerp(3, 4.5, o) : lerp(0, 3, o);
        g.fillStyle = v === 0 ? th.ok : alpha(th.text, 0.7);
        g.fillRect(X(l) - z / 2, Y(v) - z / 2, z, z);
      });
      faded(g, artOnly(o), () => {
        txt(g, th, "RANK 1", x0, 16, alpha(th.text, 0.45), 7);
        txt(g, th, "L0", x0, 50, alpha(th.text, 0.45), 7);
        if (f1 >= 0) txt(g, th, `L${f1}`, X(f1), 50, th.ok, 7, "center");
      });
    }, ART_W),

    // the ten likeliest next tokens
    probs: painter((g, o, k, th) => {
      const p = P(), x0 = lerp(1, 4, o), w = lerp(54, 142, o) / 10, by = lerp(20, 40, o), hh = lerp(17, 34, o), m = p.top[0][1];
      p.top.forEach(([t, v], i) => {
        const h = Math.max(1, (v / m) * hh * out2(k));
        g.fillStyle = t === p.answer ? th.ok : t === p.foil ? th.s4 : alpha(th.text, 0.45);
        g.fillRect(x0 + i * w, by - h, w - lerp(1.2, 3, o), h);
        faded(g, artOnly(o), () => txt(g, th, show(t).slice(0, 3), x0 + i * w, 48, alpha(th.text, 0.6), 6));
      });
    }, ART_W),
  };
}

/* page ------------------------------------------------------------------------------------------------------- */

export async function loadInterp() {
  if (ip.d) return;
  ip.d = await (await fetch("./data/interp.json")).json();
  ip.layer = ip.d!.layers - 1;
}

export function defineInterp() {
  for (const [n, c] of [["ip-loom", Loom], ["ip-lens", LensGrid], ["ip-thumbs", HeadThumbs], ["ip-pattern", PatternView], ["ip-grid", HeadGrid], ["ip-scatter", HeadScatter]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

/** Interp in orbit: the prompt across the top, the lens on the left, the thumbnails beside it, the pattern in the middle, findings on the right and the score grids along the bottom. */
const ORBIT: Record<string, Slot> = {
  I1: [0.345, 0, 0.655, 0.19],
  I2: [0, 0, 0.32, 0.64],
  I3: [0.345, 0.235, 0.18, 0.33],
  I9: [0.545, 0.235, 0.25, 0.43, "bare"],
  I5: [0.3, 0.72, 0.2, 0.28],
  I4: [0.815, 0.235, 0.185, 0.43],
  I6: [0, 0.72, 0.2, 0.28],
  I7: [0.6, 0.72, 0.2, 0.28],
  I8: [0.8, 0.72, 0.2, 0.28],
};

export function mountInterp(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const d = ip.d!;
  stage.innerHTML = `
    <ip-loom></ip-loom>
    <ax-split id="ip-left3" class="ax-over" dir="col" sizes="11,55,34">
      <ax-panel code="I1" title="Prompt" sub="Tokens" class="ip-prompt">
        <ax-segment slot="head" id="ip-prompt"></ax-segment>
        <div class="ip-toks" id="ip-toks"></div>
      </ax-panel>
      <ax-split id="ip-mid3" dir="row" sizes="38,38,24">
        <ax-panel code="I2" title="Logit" sub="Lens" foldable>
        <ax-segment slot="head" id="ip-mode" options="lens=LENS,mlp=MLP"></ax-segment>
          <ip-lens class="fill"></ip-lens>
        </ax-panel>
        <ax-panel code="I9" id="ip-win" title="Attention" sub="Loom"></ax-panel>
        <ax-panel code="I4" id="ip-side"></ax-panel>
      </ax-split>
      <ax-split id="ip-bot3" dir="row" sizes="20,20,20,20,20">
        <ax-panel code="I3" title="Attention" sub="All heads" foldable stacked>
          <ip-thumbs class="fill"></ip-thumbs>
        </ax-panel>
        <ax-panel code="I5" title="Pattern" sub="Selected head">
          <ip-pattern class="fill"></ip-pattern>
        </ax-panel>
        <ax-panel code="I6" title="Direct" sub="Attribution" foldable>
          <ip-grid metric="dla" class="fill"></ip-grid>
        </ax-panel>
        <ax-panel code="I7" title="Ablation" sub="Sweep" foldable>
          <ip-grid metric="ablate" class="fill"></ip-grid>
        </ax-panel>
        <ax-panel code="I8" title="Induction" sub="Score" foldable>
          <ip-grid metric="induction" class="fill"></ip-grid>
        </ax-panel>
      </ax-split>
    </ax-split>`;
  const win = stage.querySelector<HTMLElement>("#ip-win")!;
  seatBackdrop(stage, stage.querySelector("ip-loom") as Loom, win, (lit) => (win.hidden = !lit));
  const issues = document.createElement("ax-issues") as AxIssues;
  issues.painters = interpArt();
  issues.style.setProperty("--art-w", `${ART_W}px`);
  const scatter = document.createElement("ip-scatter");
  scatter.className = "fill";
  const heads = el("div", "ledger ip-heads"), findings = el("div", "ip-findings fill");
  findings.append(issues, heads);
  panelTabs(stage.querySelector<HTMLElement>("#ip-side")!, [
    { key: "findings", label: "Findings", node: findings, count: true },
    { key: "scores", label: "Head scores", node: scatter },
  ]);
  new Orbit(stage.querySelector<HTMLElement>("#ip-left3")!, "interp", ORBIT);
  ctx.innerHTML = "";
  for (const [k, v] of [["MODEL", "GPT-2 small"], ["PARAMS", `${fmt(d.params / 1e6, 1)}M`], ["SHAPE", `${d.layers}L · ${d.heads}H · d${d.d_model}`], ["VOCAB", fmt(d.vocab)]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  const seg = stage.querySelector("#ip-prompt") as HTMLElement & { value: string };
  seg.setAttribute("options", d.prompts.map((p) => `${p.id}=${p.id.toUpperCase()}`).join(","));
  seg.setAttribute("value", d.prompts[ip.p].id);
  const toks = stage.querySelector<HTMLElement>("#ip-toks")!;
  const lens = stage.querySelector<LensGrid>("ip-lens")!;
  const pattern = stage.querySelector<PatternView>("ip-pattern")!;
  const mode = stage.querySelector("#ip-mode") as HTMLElement & { value: string };
  mode.setAttribute("value", ip.mode);
  mode.addEventListener("change", () => {
    ip.mode = mode.value === "mlp" ? "mlp" : "lens";
    tokCardOff(true);
    lens.grow();
  });

  // the heads that move the answer most, each with its effect when ablated and the token it reads from the last one
  const paintHeads = () => {
    const p = P(), sg = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}`;
    const top = p.dla.flatMap((row, l) => row.map((v, h) => [l, h, v] as const)).sort((a, b) => Math.abs(b[2]) - Math.abs(a[2])).slice(0, 24);
    const most = Math.abs(top[0][2]);
    const cells = (...c: string[]) => c.map((t) => el("span", "", t));
    const head = el("div", "ledger__r ledger__h");
    head.append(...cells("HEAD", "DLA", "", "ABL", "READS", ""));
    heads.replaceChildren(head, ...top.map(([l, h, v]) => {
      const q = p.attn[l][h][p.tokens.length - 1], k = q.indexOf(Math.max(...q.slice(1))), r = el("div", "ledger__r");
      const [name, dla, bar, abl, tokEl, w] = cells(`L${l}H${h}`, sg(v), "", sg(p.ablate[l][h]), "", q[k].toFixed(2).replace(/^0/, ""));
      bar.className = `ledger__bar${v < 0 ? " is-neg" : ""}`;
      bar.style.setProperty("--v", String(Math.abs(v) / most));
      tokEl.append(tokNode("b", "", p.tokens[k]));
      r.dataset.id = `head:${l}:${h}`;
      r.append(name, dla, bar, abl, tokEl, w);
      return r;
    }));
  };
  const headOf = (e: Event) => (e.target as Element).closest<HTMLElement>(".ledger__r[data-id]")?.dataset.id ?? null;
  heads.addEventListener("pointerover", (e) => hub.setHover(headOf(e)));
  heads.addEventListener("pointerleave", () => hub.setHover(null));
  heads.addEventListener("click", (e) => {
    const id = headOf(e);
    if (!id) return;
    ip.head = id.slice(5).split(":").map(Number) as [number, number];
    hub.select([id]);
    changed();
  });
  hub.addEventListener("change", () => {
    for (const r of heads.querySelectorAll<HTMLElement>("[data-id]")) r.classList.toggle("is-lit", hub.isLit(r.dataset.id!));
  }, { signal: hub.signal });

  const paintToks = () => {
    const p = P();
    paintHeads();
    toks.replaceChildren();
    p.tokens.forEach((t, i) => {
      const c = el("span", "ip-tok");
      c.dataset.i = String(i);
      const pr = i < p.tok_prob.length ? p.tok_prob[i] : null;
      const sur = pr == null ? 0 : Math.min(1, -Math.log2(Math.max(pr, 1e-6)) / 14);
      c.style.setProperty("--s", String(sur));
      c.style.setProperty("--i", String(i));
      c.append(tokNode("span", "ip-tok__t", t), el("span", "ip-tok__p", pr == null ? "→" : pr < 0.01 ? "<.01" : pr.toFixed(2).replace(/^0/, "")));
      c.addEventListener("pointerenter", () => {
        c.classList.add("is-hot");
        hub.setHover(`tok:${i}`);
        const r = c.getBoundingClientRect();
        tokCard(i, ip.layer, r.left + r.width / 2, r.bottom, true);
      });
      c.addEventListener("pointerleave", () => {
        c.classList.remove("is-hot");
        hub.setHover(null);
        tokCardOff();
      });
      toks.append(c);
    });
    const out = el("span", "ip-out");
    out.style.setProperty("--i", String(p.tokens.length));
    out.append(el("span", "ip-out__k", "NEXT"));
    p.top.forEach(([t, v]) => {
      const c = el("span", `ip-out__c${t === p.answer ? " is-ans" : t === p.foil ? " is-foil" : ""}`);
      c.style.setProperty("--v", String(v / p.top[0][1]));
      c.append(tokNode("b", "", t), el("span", "", `${(v * 100).toFixed(1)}%`));
      out.append(c);
    });
    out.append(el("span", "ip-out__k", `Δ ${p.logit_diff.toFixed(2)}`));
    toks.append(out);
  };
  hub.anchor((id) => {
    if (!id.startsWith("tok:")) return null;
    const c = toks.querySelector<HTMLElement>(`[data-i="${id.slice(4)}"]`);
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, kind: "text" };
  });
  hub.addEventListener("change", () => {
    for (const c of toks.querySelectorAll<HTMLElement>(".ip-tok")) c.classList.toggle("is-lit", hub.isLit(`tok:${c.dataset.i}`));
  }, { signal: hub.signal });

  const run = () => {
    hub.resetFindings();
    analyzer.submit(interpJobs());
  };
  seg.addEventListener("change", () => {
    ip.p = d.prompts.findIndex((p) => p.id === seg.value);
    ip.pin = -1;
    tokCardOff(true);
    paintToks();
    changed();
    run();
    startSeq(toks);
  });
  lens.addEventListener("layer", () => {
    const f = tip.follow;
    if (f && tip.on) tokCard(f.t, ip.layer, f.x, f.y, true);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ip.pin >= 0) pattern.pin(-1);
  }, { signal: hub.signal });
  // the prompt sequence is I1's and I2's part of the tab-entry assembly
  toks.dataset.arrive = "";
  stage.addEventListener("assemble", (e) => startSeq(toks, (e as CustomEvent<{ at: (n: Element) => number }>).detail.at(toks)), { signal: hub.signal });
  paintToks();
  run();
  return () => {
    endSeq();
    tokCardOff(true);
    tip.lead?.remove();
    tip.lead = null;
  };
}
