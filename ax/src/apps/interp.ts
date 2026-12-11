import { AxCanvas, DIALECTS, hatchPattern, alpha, el, fmt, keys, reducedMotion, showCard, hideCard, store, svg, theme, ticker, type Card, type Theme, hub, within, type Spot, type Finding, cornerMark, noteTag, panelTabs, type Analyzer, type Job, cellAt, CellMorph, Orbit, type Slot } from "../ax";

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
  for (const n of document.querySelectorAll("ip-lens, ip-thumbs, ip-pattern, ip-grid, ip-scatter, ip-stack")) (n as AxCanvas).invalidate();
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
    const p = P();
    const { L, H, left, top, c } = this.geom();
    const T = p.tokens.length;
    const px = (c - 3) / T;
    for (let h = 0; h < H; h++) this.label(String(h), left + h * c + c / 2, 5, alpha(th.text, 0.45), 7, "center");
    for (let l = 0; l < L; l++) {
      this.label(`L${l}`, left - 4, top + l * c + c / 2, alpha(th.text, 0.5), 7, "right");
      for (let h = 0; h < H; h++) {
        const x0 = left + h * c + 1, y0 = top + l * c + 1;
        const A = p.attn[l][h];
        g.fillStyle = alpha(th.panel, 0.9);
        g.fillRect(x0, y0, c - 2, c - 2);
        for (let q = 0; q < T; q++)
          for (let k = 0; k <= q; k++) {
            const v = A[q][k];
            if (v < 0.04) continue;
            g.fillStyle = alpha(th.s1, Math.min(1, 0.15 + v));
            g.fillRect(x0 + 0.5 + k * px, y0 + 0.5 + q * px, Math.max(0.8, px), Math.max(0.8, px));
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

const MORPH = 180;
const cellNum = (v: number) => (v >= 0.995 ? "1.0" : v.toFixed(2).slice(1));

/**
 * The attention pattern of the selected head. Picking another head morphs every cell from where it stands to the new
 * weight over 180 ms, and a pick during a morph starts from the cells as they are drawn at that moment. The head name
 * cross-fades, the header numbers count to their new values, and the cell value labels cross-fade once the cells
 * settle. Clicking a row pins it as the query, and leaders then run from the query to the tokens it attends to most.
 */
export class PatternView extends AxCanvas {
  protected arrive = "own" as const;
  private key = "";
  private prompt = -1;
  /** The matrix the cells morph toward, and the morph of their square-root weights. */
  private to: number[][] = [];
  private morph = new CellMorph(Math.sqrt);
  private t0 = -Infinity;
  /** The matrix whose value labels show until the cells settle. */
  private labs: number[][] | null = null;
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
    return this.morph.at(q, k, prog(now, this.t0, MORPH));
  }

  /** Starts a morph when the head has changed since the last frame, from the cells as drawn on that frame. */
  private retarget(A: number[][], nums: number[], now: number) {
    const key = `${ip.head[0]}:${ip.head[1]}`;
    if (this.prompt === ip.p && key === this.key) return;
    const move = this.prompt === ip.p && this.to.length > 0 && !reducedMotion.matches;
    this.morph.start(this.to, A, prog(now, this.t0, MORPH), !move);
    if (move) {
      const e = prog(now, this.nums.t0, Math.min(180, 240 / dur()));
      this.nums.from = this.nums.from.map((v, i) => v + (this.nums.to[i] - v) * e);
      if (prog(now, this.t0, MORPH) >= 1) this.labs = this.to;
      this.was = `L${this.key.replace(":", "H")}`;
      this.t0 = this.nums.t0 = now;
      redrawFor(this, (MORPH + 100) * dur() + 32);
    } else {
      this.labs = A;
      this.nums.from = nums;
    }
    this.to = A;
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
    const settled = prog(now, this.t0, MORPH) >= 1;
    if (settled) this.morph.settle();
    // value labels hand over to the new head over 90 ms once the cells settle
    const lf = settled ? prog(now, this.t0 + MORPH * dur(), 90) : 0;
    if (lf >= 1) this.labs = A;

    // the outgoing name fades out over the first 60 ms and the new one in over the next 90 ms
    const out = prog(now, this.t0, 60);
    if (out < 1) this.label(this.was, 0, 8, th.accent, 11, "left", 1 - out, false, 700);
    this.label(`L${l}H${h}`, 0, 8, th.accent, 11, "left", prog(now, this.t0 + 60 * dur(), 90), false, 700);
    const e = prog(now, this.nums.t0, Math.min(180, 240 / dur()));
    const [ind, prv, dla, ab] = this.nums.from.map((v, i) => v + (this.nums.to[i] - v) * e);
    const sg = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
    this.label(`IND ${ind.toFixed(2)}  PREV ${prv.toFixed(2)}  DLA ${sg(dla)}  ABL ${sg(ab)}`, 52, 8, alpha(th.text, 0.6), 7.5);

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
        const s = this.at(q, k, now);
        const a = 0.05 + s * 0.9;
        g.fillStyle = alpha(th.s1, a);
        g.fillRect(x + 0.5, y + 0.5, c - 1, c - 1);
        if (c <= 13) continue;
        const ink = a > 0.55 ? th.void : th.text;
        const old = this.labs?.[q][k] ?? 0, nu = A[q][k];
        const min = c > 16 ? 0.1 : 0.3;
        if (this.labs !== A && old > min) this.label(cellNum(old), x + c / 2, y + c / 2, ink, 6.5, "center", 1 - lf);
        if (nu > min && (this.labs === A || lf > 0)) this.label(cellNum(nu), x + c / 2, y + c / 2, ink, 6.5, "center", this.labs === A ? 1 : lf);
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
    for (let l = 0; l < v.length; l++) {
      if (l % 2 === 0) this.label(String(l), left - 4, top + l * c + c / 2, alpha(th.text, 0.45), 7, "right");
      for (let h = 0; h < v[l].length; h++) {
        const x = v[l][h] / scale;
        const tone = div ? (x >= 0 ? th.s1 : th.s4) : th.s2;
        g.fillStyle = alpha(tone, 0.04 + Math.min(1, Math.abs(x)) * 0.9);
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
        id: "induct", job: "induction scan", severity: "info", title: `${heads.length} induction heads`, metric: d.induction[heads[0][0]][heads[0][1]].toFixed(2), where: name(heads[0]),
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
        id: "prev", job: "previous-token scan", severity: "info", title: "Previous-token heads", metric: d.prev_token[heads[0][0]][heads[0][1]].toFixed(2), where: name(heads[0]),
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
        id: "dla:pos", job: "direct logit attribution", severity: "info", title: `Heads that write ${tok(p.answer)}`, metric: `+${pos[0][1].toFixed(2)}`, where: name(pos[0][0]),
        facts: [
          ["Heads", pos.map(([x, v]) => `${name(x)} +${v.toFixed(2)}`).join(", ")],
          ["Direction", `W_U[${tok(p.answer)}] − W_U[${tok(p.foil)}]`],
          ["Logit diff", p.logit_diff.toFixed(2)],
        ],
        evidence: pos.map(([x]) => hid(x)), focus: hid(pos[0][0]), notes: note(pos.map(([x]) => x), "+DLA"),
      }];
      if (neg[0][1] < -0.2)
        out.push({
          id: "dla:neg", job: "direct logit attribution", severity: "warn", title: `Heads that write ${tok(p.foil)}`, metric: neg[0][1].toFixed(2), where: name(neg[0][0]),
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
        id: "ablate", job: "mean-ablation sweep", severity: crit[0][1] < -1 ? "warn" : "info", title: "Heads the answer depends on", metric: crit[0][1].toFixed(2), where: name(crit[0][0]),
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
        id: "emerge", job: "answer emergence", severity: last > 0 ? "warn" : "info", title: first1 >= 0 ? `Answer appears at layer ${first1}` : "Answer never reaches top-1", metric: first10 >= 0 ? `L${first10}` : "—", where: tok(p.answer),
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
        id: "conf", job: "calibration", severity: "warn", title: "Low-confidence prediction", metric: `${(pa * 100).toFixed(1)}%`, where: `tok ${p.tokens.length - 1}`,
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

/* page ------------------------------------------------------------------------------------------------------- */

export async function loadInterp() {
  if (ip.d) return;
  ip.d = await (await fetch("./data/interp.json")).json();
  ip.layer = ip.d!.layers - 1;
}

export function defineInterp() {
  for (const [n, c] of [["ip-lens", LensGrid], ["ip-thumbs", HeadThumbs], ["ip-pattern", PatternView], ["ip-grid", HeadGrid], ["ip-scatter", HeadScatter], ["ip-stack", LayerStack]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

/** Interp in orbit: the prompt across the top, the lens on the left, the thumbnails beside it, the pattern in the middle, findings on the right and the score grids along the bottom. */
/* the model as a volume ------------------------------------------------------------------------------------- */

export type StackView = "front" | "iso" | "side";
const STACK_CAMS: Record<StackView, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0 },
  iso: { yaw: -0.62, pitch: 0.36 },
  side: { yaw: -Math.PI / 2, pitch: 0 },
};
/** The box's size across (tokens), up (layers) and in depth (heads), and the height of each layer's slab. */
const SX = 2.4, SY = 0.95, SZ = 0.9;
const slabY = (l: number) => 0.07 + l * 0.078;

/**
 * GPT-2 as a volume: tokens across, layers up, heads in depth. Each layer is a slab of dots, one per head and key
 * token, lit by how much that head attends from the query token to the key. The heads that move the answer most arc
 * from the query to the tokens they read, white when they push toward the answer and orange when they push toward
 * the foil. The slab's front edge carries the logit lens at each position, so the front camera reads as the lens
 * grid. Its right edge carries each head's direct logit attribution as a bar, so the side camera reads as the
 * attribution map. The query is the last token, unless a row of the selected head's pattern is hovered or pinned.
 */
export class LayerStack extends AxCanvas {
  private yaw = 0;
  private pitch = 0;
  private from = { yaw: 0, pitch: 0 };
  private shown: StackView = "front";
  private dragged = false;
  private P: ((x: number, y: number, z: number) => [number, number]) | null = null;

  setView(v: StackView) {
    this.from = { yaw: this.yaw, pitch: this.pitch };
    this.shown = v;
    this.dragged = false;
    this.tween("cam", 550);
  }

  private q() {
    const T = P().tokens.length;
    return ip.query >= 0 ? ip.query : ip.pin >= 0 ? ip.pin : T - 1;
  }

  private tx(i: number) {
    return (i + 0.5) / P().tokens.length;
  }

  private hz(h: number) {
    return (h + 0.5) / ip.d!.heads;
  }

  /** The heads to draw arcs for: the largest by attribution and ablation together, the selected head and any lit. */
  private loud() {
    const d = ip.d!, p = P(), all: [number, number, number][] = [];
    for (let l = 0; l < d.layers; l++) for (let h = 0; h < d.heads; h++) all.push([l, h, Math.abs(p.dla[l][h]) + 0.5 * Math.abs(p.ablate[l][h])]);
    all.sort((a, b) => b[2] - a[2]);
    const set = new Set(all.slice(0, 10).map(([l, h]) => `${l}:${h}`));
    set.add(`${ip.head[0]}:${ip.head[1]}`);
    for (let l = 0; l < d.layers; l++) for (let h = 0; h < d.heads; h++) if (hub.isLit(`head:${l}:${h}`)) set.add(`${l}:${h}`);
    return [...set].map((k) => k.split(":").map(Number) as [number, number]);
  }

  private pick(x: number, y: number): [number, number] | null {
    if (!this.P || !ip.d) return null;
    const d = ip.d, q = this.q();
    let best: [number, number] | null = null, bd = 64;
    for (let l = 0; l < d.layers; l++)
      for (let h = 0; h < d.heads; h++)
        for (let i = 0; i <= q; i++) {
          const [px, py] = this.P(this.tx(i), slabY(l), this.hz(h));
          const dd = (px - x) ** 2 + (py - y) ** 2;
          if (dd < bd) (bd = dd), (best = [l, h]);
        }
    return best;
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    let drag: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
    this.cv.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false };
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        if (!drag.moved) {
          drag.moved = true;
          this.dragged = true;
          this.dispatchEvent(new Event("orbit"));
        }
        this.yaw = drag.yaw + dx * 0.008;
        this.pitch = clamp(drag.pitch + dy * 0.008, 0, 1.45);
        this.invalidate();
        return;
      }
      const hd = this.pick(e.offsetX, e.offsetY);
      hub.setHover(hd ? `head:${hd[0]}:${hd[1]}` : null);
    });
    this.cv.addEventListener("pointerup", (e) => {
      const was = drag;
      drag = null;
      if (!was || was.moved) return;
      const hd = this.pick(e.offsetX, e.offsetY);
      if (!hd) return;
      ip.head = hd;
      hub.select([`head:${hd[0]}:${hd[1]}`]);
      changed();
      this.dispatchEvent(new Event("head", { bubbles: true }));
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !this.P) return null;
      const rc = this.cv.getBoundingClientRect(), T = P().tokens.length;
      const at = (x: number, y: number, z: number, kind: Spot["kind"] = "point"): Spot | null => {
        const [sx, sy] = this.P!(x, y, z);
        const p: Spot = { x: rc.left + sx, y: rc.top + sy, kind };
        return within(this, p) ? p : null;
      };
      if (id.startsWith("head:")) {
        const [l, h] = id.slice(5).split(":").map(Number);
        return at(this.tx(this.q()), slabY(l), this.hz(h));
      }
      if (id.startsWith("lens:")) {
        const [l, t] = id.slice(5).split(":").map(Number);
        return at(this.tx(t < 0 ? T - 1 : t), slabY(l), 0);
      }
      if (id.startsWith("layer:")) return at(0, slabY(Number(id.slice(6))), 0);
      if (id.startsWith("tok:")) return at(this.tx(Number(id.slice(4))), 0, 0, "text");
      return null;
    });
  }

  protected draw(th: Theme) {
    const d = ip.d;
    if (!d) return;
    const g = this.g, p = P(), T = p.tokens.length, L = d.layers, H = d.heads, q = this.q();
    if (!this.dragged) {
      const k = this.eased("cam"), to = STACK_CAMS[this.shown];
      this.yaw = this.from.yaw + (to.yaw - this.from.yaw) * k;
      this.pitch = this.from.pitch + (to.pitch - this.from.pitch) * k;
    }
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const raw = (x: number, y: number, z: number): [number, number] => {
      const X = (x - 0.5) * SX, U = y * SY, D = (z - 0.5) * SZ;
      return [X * cy - D * sy, -((X * sy + D * cy) * sp + U * cp)];
    };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [0, 1.06]) for (const y of [0, 1.02]) for (const z of [0, 1]) {
      const [a, b] = raw(x, y, z);
      (x0 = Math.min(x0, a)), (x1 = Math.max(x1, a)), (y0 = Math.min(y0, b)), (y1 = Math.max(y1, b));
    }
    const ml = 70, mr = 40, mt = 58, mb = 34;
    const k = Math.min((this.w - ml - mr) / (x1 - x0), (this.h - mt - mb) / (y1 - y0));
    const ox = ml + (this.w - ml - mr - (x1 - x0) * k) / 2 - x0 * k, oy = mt + (this.h - mt - mb - (y1 - y0) * k) / 2 - y0 * k;
    const Pj = (this.P = (x: number, y: number, z: number): [number, number] => {
      const [a, b] = raw(x, y, z);
      return [ox + a * k, oy + b * k];
    });
    const line = (pts: [number, number, number][], ink: string, w = 1) => {
      g.beginPath();
      pts.forEach((v, i) => (i ? g.lineTo(...Pj(...v)) : g.moveTo(...Pj(...v))));
      g.strokeStyle = ink;
      g.lineWidth = w;
      g.stroke();
    };
    const front = Math.abs(this.yaw) < 0.3 && this.pitch < 0.3, side = Math.abs(this.yaw) > 1.2;
    const cw = Math.abs(Pj(1, 0, 0)[0] - Pj(0, 0, 0)[0]) / T;
    const xq = this.tx(q), sel = (l: number, h: number) => ip.head[0] === l && ip.head[1] === h;
    const dscale = Math.max(0.3, ...p.dla.flat().map(Math.abs));
    const nextOf = (i: number) => (i < T - 1 ? p.tokens[i + 1] : p.answer);

    // the residual stream of each token, rising through the slabs: brighter where its norm is larger
    let rmax = 1;
    for (const row of p.resid) for (const v of row) rmax = Math.max(rmax, v);
    for (let i = 0; i < T; i++)
      for (let l = 0; l < L; l++) {
        const a = i === q ? 0.75 : 0.05 + 0.25 * Math.sqrt(p.resid[l + 1][i] / rmax);
        line([[this.tx(i), l ? slabY(l - 1) : 0, 0], [this.tx(i), slabY(l), 0]], alpha(i === q ? th.accent : th.text, a), i === q ? 1.2 : 1);
      }
    line([[xq, slabY(L - 1), 0], [xq, 1.02, 0]], alpha(th.accent, 0.75), 1.2);

    const loud = this.loud();
    for (let l = 0; l < L; l++) {
      const y = slabY(l);
      // the slab as a faint plate, its outline, and the query's line through it in depth
      g.beginPath();
      for (const [x, z] of [[0, 0], [1, 0], [1, 1], [0, 1]]) g.lineTo(...Pj(x, y, z));
      g.closePath();
      g.fillStyle = alpha(th.text, 0.025);
      g.fill();
      line([[0, y, 0], [1, y, 0], [1, y, 1], [0, y, 1], [0, y, 0]], alpha(th.text, front ? 0.1 : 0.16));
      line([[xq, y, 0], [xq, y, 1]], alpha(th.accent, 0.22));
      // one dot per head and key, its size and ink by the attention from the query to that key
      const bins = Array.from({ length: 6 }, () => new Path2D());
      for (let h = 0; h < H; h++)
        for (let i = 0; i <= q; i++) {
          const v = p.attn[l][h][q][i];
          if (v < 0.02 && !side) continue;
          const [sx, sy2] = Pj(this.tx(i), y, this.hz(h)), r = 0.6 + 2.4 * Math.sqrt(v);
          bins[Math.min(5, Math.floor(v * 6))].rect(sx - r / 2, sy2 - r / 2, r, r);
        }
      bins.forEach((b, n) => {
        g.fillStyle = alpha(th.text, 0.12 + 0.17 * n);
        g.fill(b);
      });
      // the lens along the front edge: each position's top token, lit by its probability, green where it is the
      // token that comes next
      for (let i = 0; i < T; i++) {
        const [tok, pr] = p.lens[l][i][0], hit = tok === nextOf(i);
        const [sx, sy2] = Pj(this.tx(i), y, 0), w = Math.max(3, Math.min(cw - 3, 44)), hh = 11;
        // a chip standing on the slab's front edge, in the plane of the tokens and layers
        const xa = this.tx(i) - w / cw / T / 2, xb = 2 * this.tx(i) - xa, ya = y - 0.012, yb = y + 0.012;
        g.beginPath();
        for (const [x, yy] of [[xa, ya], [xb, ya], [xb, yb], [xa, yb]] as const) g.lineTo(...Pj(x, yy, 0));
        g.closePath();
        g.fillStyle = alpha(hit ? th.ok : th.text, 0.06 + 0.55 * pr);
        g.fill();
        if (front && (cw > 30 || i === q)) {
          this.font(7);
          g.save();
          g.beginPath();
          g.rect(sx - w / 2, sy2 - hh / 2 - 4, w, hh + 8);
          g.clip();
          drawTok(g, tok, sx - w / 2 + 2, sy2, alpha(hit ? th.ok : th.text, 0.5 + 0.5 * Math.min(1, pr * 2)), alpha(th.text, 0.25));
          g.restore();
        }
      }
      // attribution bars standing on the slab's right edge, up for the answer and down for the foil
      for (let h = 0; h < H; h++) {
        const v = p.dla[l][h] / dscale, z = this.hz(h);
        if (Math.abs(v) < 0.04) continue;
        line([[1.03, y, z], [1.03, y + v * 0.07, z]], alpha(v > 0 ? th.s1 : th.s4, 0.35 + 0.6 * Math.min(1, Math.abs(v))), 2);
      }
      line([[1.03, y, 0], [1.03, y, 1]], alpha(th.text, 0.12));
      this.label(`L${l}`, Pj(0, y, 0)[0] - 8, Pj(0, y, 0)[1], alpha(th.text, l === q ? 1 : 0.5), 7, "right");
      const rk = p.answer_rank[l];
      this.label(rk === 0 ? "TOP" : `#${rk + 1}`, Pj(0, y, 0)[0] - 26, Pj(0, y, 0)[1], rk === 0 ? th.ok : alpha(th.text, 0.3), 6.5, "right");
    }

    // the loudest heads: a node on the query's line at the head's depth, and an arc to each key it reads. A lit or
    // selected head's row runs across its slab.
    for (const [l, h] of loud) {
      if (hub.isLit(`head:${l}:${h}`) || sel(l, h)) line([[0, slabY(l), this.hz(h)], [1, slabY(l), this.hz(h)]], alpha(sel(l, h) ? th.accent : th.text, 0.35));
      const y = slabY(l), z = this.hz(h), v = p.dla[l][h], lit = hub.isLit(`head:${l}:${h}`) || sel(l, h);
      const ink = sel(l, h) ? th.accent : v >= 0 ? th.s1 : th.s4;
      for (let i = 0; i < q; i++) {
        const a = p.attn[l][h][q][i];
        if (a < 0.12) continue;
        const xi = this.tx(i), lift = 0.02 + 0.06 * Math.abs(xq - xi);
        const path = new Path2D(), N = 16;
        for (let n = 0; n <= N; n++) {
          const u = n / N, [sx, sy2] = Pj(xq + (xi - xq) * u, y + lift * 4 * u * (1 - u), z);
          n ? path.lineTo(sx, sy2) : path.moveTo(sx, sy2);
        }
        if (lit) {
          this.blend(() => {
            g.lineWidth = 4;
            g.strokeStyle = alpha(ink, 0.12);
            g.stroke(path);
          });
        }
        g.lineWidth = 0.6 + 1.8 * a;
        g.strokeStyle = alpha(ink, ((lit ? 0.5 : 0.25) + 0.5 * a) * (front && !lit ? 0.5 : 1));
        g.stroke(path);
        const [ex, ey] = Pj(xi, y, z);
        g.fillStyle = alpha(ink, 0.9);
        g.fillRect(ex - 1.5, ey - 1.5, 3, 3);
      }
      const [nx, ny] = Pj(xq, y, z);
      g.fillStyle = th.void;
      g.strokeStyle = ink;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(nx, ny - 3.5);
      g.lineTo(nx + 3.5, ny);
      g.lineTo(nx, ny + 3.5);
      g.lineTo(nx - 3.5, ny);
      g.closePath();
      g.fill();
      g.stroke();
      if (lit || !front) this.label(`${l}.${h}`, nx + 6, ny - 5, alpha(ink, lit ? 1 : 0.6), 6.5);
      const mk = hub.mark(`head:${l}:${h}`);
      if (mk && lit) noteTag(g, th, mk.notes.join(" "), nx + 6, ny + 8, mk.sev);
    }

    // the tokens on the floor, and the prediction above the query's line
    for (let i = 0; i < T && !side; i++) {
      const [sx, sy2] = Pj(this.tx(i), 0, 0);
      this.font(i === q ? 7.5 : 7, true, i === q ? 600 : 500);
      g.save();
      g.translate(sx, sy2 + 6);
      if (cw < 34) g.rotate(-Math.PI / 4);
      drawTok(g, p.tokens[i], 0, 0, i === q ? th.accent : hub.isLit(`tok:${i}`) ? th.text : alpha(th.text, 0.6), alpha(th.text, 0.25), cw < 34 ? "right" : "left");
      g.restore();
    }
    if (q === T - 1) {
      const [tx, ty] = Pj(xq, 1.02, 0);
      p.top.slice(0, 4).forEach(([t, v], n) => {
        const y = ty - 10 - (3 - n) * 11, ink = t === p.answer ? th.ok : t === p.foil ? th.s4 : alpha(th.text, 0.55);
        this.font(n ? 7 : 8, true, n ? 500 : 600);
        drawTok(g, t, tx + 6, y, ink, alpha(th.text, 0.25));
        this.label(pct(v), tx - 6, y, alpha(th.text, 0.45), 6.5, "right");
      });
    }
    if (!front)
      for (let h = 0; h < H; h += side ? 1 : H - 1) {
        const [hx, hy] = Pj(1.03, 0, this.hz(h));
        this.label(`H${h}`, hx + (side ? 0 : 6), hy + 10, alpha(th.text, 0.45), 6.5, side ? "center" : "left");
      }
  }
}

const ORBIT: Record<string, Slot> = {
  I1: [0.345, 0, 0.655, 0.19],
  I9: [0, 0, 0.32, 0.64],
  I2: [0.345, 0.235, 0.18, 0.33],
  I5: [0.545, 0.235, 0.25, 0.43, "bare"],
  I4: [0.815, 0.235, 0.185, 0.43],
  I3: [0, 0.72, 0.2, 0.28],
  I6: [0.4, 0.72, 0.2, 0.28],
};

export function mountInterp(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const d = ip.d!;
  stage.innerHTML = `
    <ax-split id="ip-left2" dir="col" sizes="10,56,34">
      <ax-panel code="I1" title="Prompt" sub="Tokens" class="ip-prompt">
        <ax-segment slot="head" id="ip-prompt"></ax-segment>
        <div class="ip-toks" id="ip-toks"></div>
      </ax-panel>
      <ax-split id="ip-mid3" dir="row" sizes="64,36">
        <ax-panel code="I9" title="Model" sub="Tokens × layers × heads">
          <ax-segment slot="meta" id="ip-view" options="front=Front,iso=Iso,side=Side"></ax-segment>
          <ip-stack class="fill"></ip-stack>
        </ax-panel>
        <ax-panel code="I4" id="ip-side"></ax-panel>
      </ax-split>
      <ax-split id="ip-bot2" dir="row" sizes="34,22,22,22">
        <ax-panel code="I2" title="Logit" sub="Lens" foldable>
        <ax-segment slot="head" id="ip-mode" options="lens=LENS,mlp=MLP"></ax-segment>
          <ip-lens class="fill"></ip-lens>
        </ax-panel>
        <ax-panel code="I3" title="Attention" sub="All heads" foldable stacked>
          <ip-thumbs class="fill"></ip-thumbs>
        </ax-panel>
        <ax-panel code="I5" title="Pattern" sub="Selected head">
          <ip-pattern class="fill"></ip-pattern>
        </ax-panel>
        <ax-panel code="I6" id="ip-heads"></ax-panel>
      </ax-split>
    </ax-split>`;
  const scatter = document.createElement("ip-scatter");
  scatter.className = "fill";
  panelTabs(stage.querySelector<HTMLElement>("#ip-side")!, [
    { key: "findings", label: "Findings", node: document.createElement("ax-issues"), count: true },
    { key: "scores", label: "Head scores", node: scatter },
  ]);
  const grid = (m: string) => {
    const n = document.createElement("ip-grid");
    n.setAttribute("metric", m);
    n.className = "fill";
    return n;
  };
  panelTabs(stage.querySelector<HTMLElement>("#ip-heads")!, [
    { key: "dla", label: "Attribution", node: grid("dla") },
    { key: "ablate", label: "Ablation", node: grid("ablate") },
    { key: "induction", label: "Induction", node: grid("induction") },
  ]);
  const stack = stage.querySelector<LayerStack>("ip-stack")!;
  const view = stage.querySelector("#ip-view") as HTMLElement & { value: string };
  view.setAttribute("value", "front");
  view.addEventListener("change", () => view.value && stack.setView(view.value as StackView));
  stack.addEventListener("orbit", () => (view.value = ""));
  new Orbit(stage.querySelector<HTMLElement>("#ip-left2")!, "interp", ORBIT);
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

  const paintToks = () => {
    const p = P();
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
    p.top.slice(0, 5).forEach(([t, v]) => {
      const c = el("span", `ip-out__c${t === p.answer ? " is-ans" : t === p.foil ? " is-foil" : ""}`);
      c.append(tokNode("b", "", t), document.createTextNode(` ${(v * 100).toFixed(1)}%`));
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
