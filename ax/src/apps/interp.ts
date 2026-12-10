import { AxCanvas, DIALECTS, alpha, el, fmt, keys, reducedMotion, showCard, hideCard, store, svg, theme, ticker, type Card, type Theme, hub, within, type Finding, cornerMark, noteTag, panelTabs, type Analyzer, type Job, cellAt } from "../ax";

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
  for (const n of document.querySelectorAll("ip-lens, ip-thumbs, ip-pattern, ip-grid, ip-scatter")) (n as AxCanvas).invalidate();
}

/* motion ------------------------------------------------------------------------------------------------------- */

const dur = () => DIALECTS[store.s.dialect].dur;
const clamp = (u: number) => (u < 0 ? 0 : u > 1 ? 1 : u);
/** Progress `u` in five steps under the stepped dialect. */
const steps = (u: number) => (store.s.dialect === "stepped" ? Math.ceil(u * 5) / 5 : u);
const out3 = (u: number) => 1 - (1 - u) ** 3;

/**
 * Eased progress at `now` of a motion that starts at `t0` and lasts `ms` times the dialect's duration. With reduced
 * motion every motion has already finished.
 */
function prog(now: number, t0: number, ms: number) {
  if (reducedMotion.matches) return 1;
  return out3(steps(clamp((now - t0) / (ms * dur()))));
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
 *   1. Tokens type into I1 from the left, one every `tokStep()`. Pattern rows and lens column heads appear with them.
 *   2. From 150 ms the logit-lens columns ink in from the left, each from L0 down to L11, `ROW` ms per layer.
 *   3. From `RANK0` the answer-rank trace draws down the layers, `RANK_STEP` ms per layer.
 *   4. When the trace reaches the layer where the answer turns top-1, brackets close on that cell and fade out by
 *      `SEQ_END`.
 * The other dialects stretch the timeline by their duration, up to the snap length. A click or key ends it at once.
 */
const SEQ_END = 1200, ROW = 22, RANK0 = 520, RANK_STEP = 25;
const tokStep = (T: number) => Math.min(24, 280 / T);
const colStart = (t: number, T: number) => 150 + t * Math.min(16, 300 / T);
let seq: { t0: number; k: number; stop: () => void } | null = null;

/** Time in the sequence at `now`, in snap ms, or Infinity when no sequence runs. */
function seqMs(now: number) {
  if (!seq) return Infinity;
  const ms = (now - seq.t0) / seq.k;
  return store.s.dialect === "stepped" ? Math.floor(ms / 60) * 60 : ms;
}

function startSeq(toks: HTMLElement) {
  endSeq();
  if (reducedMotion.matches || store.s.updates === "off") return;
  const k = Math.min(1, dur());
  const ac = new AbortController();
  const timer = setTimeout(endSeq, SEQ_END * k + 40);
  toks.style.setProperty("--ip-k", String(k));
  toks.style.setProperty("--ip-step", `${tokStep(P().tokens.length)}ms`);
  toks.classList.add("is-typing");
  seq = {
    t0: performance.now(), k, stop: () => {
      ac.abort();
      clearTimeout(timer);
      toks.classList.remove("is-typing");
    },
  };
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, endSeq, { capture: true, signal: ac.signal });
  for (const v of document.querySelectorAll<AxCanvas>("ip-lens, ip-pattern")) redrawFor(v, SEQ_END * k + 32);
}

function endSeq() {
  if (!seq) return;
  seq.stop();
  seq = null;
  changed();
}

/* hover card --------------------------------------------------------------------------------------------------- */

/*
 * Hovering a token runs a chain: the token brightens at once, a leader draws out of it after 80 ms, and a card with
 * the token's top five lens entries wipes in at 200 ms. The delays are CSS animation delays under `.is-in`. Moving to
 * another token while the card shows moves the card and the leader without replaying them. Leaving takes both down
 * after a short grace, so a sweep along a row of chips plays the chain once.
 */
const tip = { who: {}, lead: null as SVGSVGElement | null, on: false, hide: 0, key: "", follow: null as { t: number; x: number; y: number } | null };

/**
 * Shows the card for token `t` at layer `l`, hung off the viewport point (`x`, `y`). With `follow`, the card tracks
 * the lens cursor.
 */
function tokCard(t: number, l: number, x: number, y: number, follow = false) {
  clearTimeout(tip.hide);
  tip.follow = follow ? { t, x, y } : null;
  const key = `${ip.p}:${t}:${l}:${Math.round(x)}:${Math.round(y)}`;
  if (tip.on && key === tip.key) return;
  tip.key = key;
  const p = P();
  const th = theme();
  const top = p.lens[l][t];
  const c: Card = {
    tone: th.s1, chip: `L${l}`, right: `TOK ${t}`, title: show(p.tokens[t]), share: top[0][1],
    rows: [...top.map(([s, v]) => [show(s), pct(v)] as [string, string]), ["‖x‖", fmt(p.resid[l + 1][t], 1)]],
  };
  showCard(tip.who, c, x, y);
  const box = document.querySelector<HTMLElement>(".ax-card.is-on");
  const host = box?.parentElement;
  if (!box || !host) return;
  if (!tip.lead || tip.lead.parentElement !== host) {
    tip.lead?.remove();
    tip.lead = svg("svg", { class: "ip-lead" });
    host.append(tip.lead);
  }
  // the leader runs 12px out at 45 degrees, then flat into the card's header band, on whichever side has room
  const hr = host.getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight;
  const sx = x + 30 + w > innerWidth - 4 ? -1 : 1;
  const sy = y + 20 + h > innerHeight - 4 ? -1 : 1;
  const ex = x + sx * 12, ey = y + sy * 12;
  const left = sx > 0 ? ex + 14 : ex - 14 - w;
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
  private cell: [number, number] | null = null;
  /** The cursor glides from `from` to `ip.layer`, starting at `t0`. */
  private cur = { from: 11, t0: -Infinity };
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
    const rh = 3, rTop = this.h - 4 - 13 * rh;
    return { L, T, left, top, cw, ch: (rTop - 10 - top) / L, right, slant, widths, rh, rTop };
  }

  /** The cursor's layer at `now`, fractional while it glides. */
  private cursorAt(now: number) {
    return this.cur.from + (ip.layer - this.cur.from) * prog(now, this.cur.t0, 160);
  }

  setLayer(l: number) {
    l = Math.max(0, Math.min(ip.d!.layers - 1, l));
    if (l === ip.layer) return;
    const now = performance.now();
    this.cur = { from: this.cursorAt(now), t0: now };
    ip.layer = l;
    redrawFor(this, 160 * dur() + 32);
    this.invalidate();
    this.dispatchEvent(new Event("layer", { bubbles: true }));
  }

  /** Grows the MLP bars in, for a switch to MLP mode. */
  grow() {
    this.mlpAt = performance.now();
    redrawFor(this, 520 * dur() + 32);
    this.invalidate();
  }

  protected setup() {
    this.cur.from = ip.layer;
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected) return null;
      const { left, top, cw, ch, T, slant, widths } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      let p: { x: number; y: number } | null = null;
      if (id.startsWith("layer:")) p = { x: rc.left + left - 4, y: rc.top + top + ch * (Number(id.slice(6)) + 0.5) };
      else if (id.startsWith("tok:")) {
        const t = Number(id.slice(4));
        if (slant) {
          const d = Math.min(widths[t] ?? 0, (top - 10) / 0.71) * 0.71;
          p = { x: rc.left + left + cw * (t + 0.5) - 2 + d, y: rc.top + top - 5 - d };
        } else p = { x: rc.left + left + cw * t + 2 + Math.min(cw - 3, widths[t] ?? 0) / 2, y: rc.top + 2 };
      }
      else if (id.startsWith("lens:")) {
        const [l, t] = id.slice(5).split(":").map(Number);
        p = { x: rc.left + left + cw * ((t < 0 ? T + t : t) + 0.5), y: rc.top + top + ch * (l + 0.5) };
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
      const { left, top, cw, ch, L, T, rh, rTop } = this.geom();
      const { x, y } = this.hover;
      const rc = this.cv.getBoundingClientRect();
      const t = Math.floor((x - left) / cw);
      const inCols = x >= left && t >= 0 && t < T;
      const hit = ip.mode === "lens" ? cellAt({ x: left, y: top, cw, ch, cols: T, rows: L }, this.hover) : null;
      this.cell = hit ? [hit.row, hit.col] : null;
      if (hit) {
        hub.setHover(`tok:${hit.col}`);
        tokCard(hit.col, hit.row, rc.left + left + cw * (hit.col + 0.5), rc.top + top + ch * (hit.row + 0.5));
      } else if (inCols && y >= rTop - 3 && y < rTop + 13 * rh + 3) {
        hub.setHover(`tok:${t}`);
        tokCard(t, ip.layer, rc.left + left + cw * (t + 0.5), rc.top + rTop + 13 * rh, true);
      } else {
        const l = Math.floor((y - top) / ch);
        hub.setHover(x < left && l >= 0 && l < L ? `layer:${l}` : null);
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

    for (let t = 0; t < T; t++) {
      if (ms < t * step) continue;
      const hot = hub.isLit(`tok:${t}`);
      const ink = hot ? th.accent : mlp ? alpha(th.text, t === T - 1 ? 0.95 : 0.3) : alpha(th.text, t === T - 1 ? 0.95 : 0.6);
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
      if (l === ip.layer) {
        g.fillStyle = th.text;
        g.fillRect(2, y + ch / 2 - 6, left - 5, 12);
        this.label(`L${l}`, left - 5, y + ch / 2, th.void, 7.5, "right", 1, true, 700);
      } else this.label(`L${l}`, left - 5, y + ch / 2, hub.isLit(`layer:${l}`) ? th.accent : alpha(th.text, 0.25 + 0.3 * lit(l)), 7.5, "right");
      const on = lit(l);
      if (mlp) {
        this.mlpRow(th, l, y, left, T * cw, ch, on, ms);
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
        g.fillStyle = alpha(tone, (0.03 + Math.sqrt(pr) * (isAns || isNext ? 0.75 : 0.28)) * (0.3 + 0.7 * on));
        g.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        // the cell that just inked flashes white and settles
        if (ms - at < 2 * ROW) {
          g.fillStyle = alpha(th.text, 0.3 * (1 - (ms - at) / (2 * ROW)));
          g.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        }
        if (this.cell?.[0] === l && this.cell[1] === t) {
          g.strokeStyle = th.text;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        } else if (hub.isLit(`lens:${l}:${t}`) || hub.isLit(`lens:${l}:${t - T}`)) {
          g.strokeStyle = th.warn;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        }
        if (cw > 22 && ch > 9 && on > 0.02) {
          g.save();
          g.beginPath();
          g.rect(x + 1, y, cw - 2, ch);
          g.clip();
          this.font(7);
          g.globalAlpha = on;
          drawTok(g, tok, x + 2, y + ch / 2, pr > 0.3 ? th.text : alpha(th.text, 0.55), alpha(th.text, pr > 0.3 ? 0.3 : 0.18));
          g.restore();
        }
      }
    }
    // the leading edge of each column still inking
    if (ms < Infinity && !mlp)
      for (let t = 0; t < T; t++) {
        const n = Math.floor((ms - colStart(t, T)) / ROW) + 1;
        if (n > 0 && n < L) this.hair(left + t * cw + 0.5, top + n * ch, left + (t + 1) * cw - 0.5, top + n * ch, th.text, 0.9);
      }

    this.resid(th, left, cw, T, rh, rTop, ms);

    // the cursor: a rule under its layer, gliding between layers
    const yc = top + (cy + 1) * ch;
    this.hair(4, yc, left + T * cw, yc, th.text, ip.layer < L - 1 ? 0.85 : 0.3);
    const yr = rTop + (cy + 1) * rh + rh / 2;
    this.hair(left - 8, yr, left - 3, yr, th.text, 0.8);

    this.rankRail(th, top, ch, L, cy, ms);

    const first1 = p.answer_rank.findIndex((r) => r === 0);
    if (seq && first1 >= 0 && !mlp) {
      const tl = RANK0 + first1 * RANK_STEP;
      if (ms >= tl && ms < SEQ_END) {
        const s = 1 + 1.4 * (1 - out3(clamp((ms - tl) / 220)));
        g.globalAlpha = ms < 1000 ? 1 : 1 - (ms - 1000) / 200;
        g.strokeStyle = th.ok;
        g.lineWidth = 1.5;
        brackets(g, left + (T - 0.5) * cw, top + (first1 + 0.5) * ch, (cw + 4) * s, (ch + 4) * s, 4);
        g.globalAlpha = 1;
        g.lineWidth = 1;
      }
    }
  }

  /** Layer `l`'s six most active MLP neurons at the last position, as segmented bars on a shared scale. */
  private mlpRow(th: Theme, l: number, y: number, x0: number, w: number, ch: number, on: number, ms: number) {
    const p = P();
    const T = p.tokens.length;
    if (ms < colStart(T - 1, T) + l * ROW) return;
    const g = this.g;
    const max = Math.max(...p.mlp.flat().map((n) => n[1]));
    const grow = prog(performance.now(), this.mlpAt + l * 20 * dur(), 240);
    const sw = w / 6;
    const k = 0.3 + 0.7 * on;
    p.mlp[l].forEach(([n, a], j) => {
      const x = x0 + j * sw;
      g.fillStyle = alpha(th.text, 0.025);
      g.fillRect(x + 0.5, y + 0.5, sw - 1, ch - 1);
      if (ch > 14) {
        this.label(`N${n}`, x + 4, y + ch * 0.34, alpha(th.text, 0.5 * k), 7);
        this.label(a.toFixed(2), x + sw - 5, y + ch * 0.34, alpha(th.text, (j ? 0.7 : 0.95) * k), 7, "right");
      }
      const cells = Math.max(1, Math.floor((sw - 9) / 4));
      const n1 = Math.round((a / max) * cells * grow);
      const by = y + (ch > 14 ? ch * 0.66 : ch / 2 - 1.5);
      for (let i = 0; i < cells; i++) {
        g.fillStyle = i < n1 ? alpha(th.s1, (j ? 0.6 : 0.9) * k) : alpha(th.text, 0.07);
        g.fillRect(x + 4 + i * 4, by, 3, 3);
      }
    });
  }

  /** The residual norm strip: one column per position, one row from the embeddings down to each layer, log scale. */
  private resid(th: Theme, left: number, cw: number, T: number, rh: number, rTop: number, ms: number) {
    const g = this.g;
    const R = P().resid;
    // the first position carries a norm many times the rest, so it saturates and stays out of the scale
    const flat = R.flatMap((row) => row.slice(1));
    const lo = Math.log(Math.min(...flat)), hi = Math.log(Math.max(...flat));
    for (let r = 0; r < R.length; r++)
      for (let t = 0; t < T; t++) {
        if (ms < colStart(t, T) + r * ROW) continue;
        const u = clamp((Math.log(R[r][t]) - lo) / (hi - lo || 1));
        g.fillStyle = alpha(th.s2, 0.04 + 0.8 * u);
        g.fillRect(left + t * cw + 0.5, rTop + r * rh, cw - 1, rh);
      }
    for (let t = 0; t < T; t++)
      if (hub.isLit(`tok:${t}`)) {
        g.strokeStyle = th.accent;
        g.strokeRect(left + t * cw + 0.5, rTop - 1.5, cw - 1, R.length * rh + 2);
      }
    this.label("‖x‖", left - 10, rTop + (R.length * rh) / 2, alpha(th.text, 0.45), 7, "right");
    this.label("RESID", this.w - 58, rTop + (R.length * rh) / 2, alpha(th.text, 0.45), 7);
  }

  /** The answer's rank after each layer, on a log scale. Layers past the cursor or the trace draw dim. */
  private rankRail(th: Theme, top: number, ch: number, L: number, cy: number, ms: number) {
    const g = this.g;
    const p = P();
    const hx = this.w - 58;
    this.label("ANSWER RANK", hx, 8, alpha(th.text, 0.45), 7);
    const tr = Math.min(L - 1, ms === Infinity ? L - 1 : (ms - RANK0) / RANK_STEP);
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
      const k = l <= cy + 0.01 ? 1 : 0.3;
      g.globalAlpha = k;
      g.fillStyle = r === 0 ? th.ok : th.void;
      g.strokeStyle = th.ok;
      g.fillRect(x - 2, y - 2, 4, 4);
      g.strokeRect(x - 2, y - 2, 4, 4);
      g.globalAlpha = 1;
      this.label(r === 0 ? "1" : fmt(r + 1), hx + 54, y, r === 0 ? th.ok : alpha(th.text, 0.5), 7, "right", l === ip.layer && ip.layer < L - 1 ? 1 : k);
    });
    if (tr < L - 1) {
      const e = at(tr);
      g.fillStyle = th.text;
      g.fillRect(e.x - 1.5, e.y - 1.5, 3, 3);
    }
  }
}
/* attention thumbnails for all heads ------------------------------------------------------------------------- */

export class HeadThumbs extends AxCanvas {
  private geom() {
    const L = ip.d!.layers, H = ip.d!.heads;
    const left = 22, top = 12;
    const c = Math.min((this.w - left - 2) / H, (this.h - top - 2) / L);
    return { L, H, left, top, c };
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { left, top, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p = { x: rc.left + left + h * c + c / 2, y: rc.top + top + l * c + c / 2 };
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

const MORPH = 400;

/**
 * The attention pattern of the selected head. Picking another head morphs every cell from where it stands to the new
 * weight over 400 ms, and a pick during a morph starts from the cells as they are drawn at that moment. The header
 * numbers count to their new values, and the cell value labels cross-fade once the cells settle. Clicking a row pins
 * it as the query, and arcs then run along the diagonal from the query to each token it attends to.
 */
export class PatternView extends AxCanvas {
  private key = "";
  private prompt = -1;
  /** The matrix the cells morph toward, and their square-root weights at the start of the morph. */
  private to: number[][] | null = null;
  private from: Float32Array | null = null;
  private t0 = -Infinity;
  /** The matrix whose value labels show until the cells settle. */
  private labs: number[][] | null = null;
  private nums = { from: [0, 0, 0, 0], to: [0, 0, 0, 0], t0: -Infinity };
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
  }

  pin(q: number) {
    ip.pin = q;
    this.pinT0 = performance.now();
    if (q >= 0) redrawFor(this, 560 * dur() + 32);
    this.invalidate();
  }

  private geom() {
    const T = P().tokens.length;
    const left = 70, top = 56;
    const c = Math.min((this.w - left - 8) / T, (this.h - top - 8) / T);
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
    const s = Math.sqrt(this.to![q][k]);
    if (!this.from) return s;
    const f = this.from[q * this.to!.length + k];
    return f + (s - f) * prog(now, this.t0, MORPH);
  }

  /** Starts a morph when the head has changed since the last frame, from the cells as drawn on that frame. */
  private retarget(A: number[][], nums: number[], now: number) {
    const key = `${ip.head[0]}:${ip.head[1]}`;
    if (this.prompt === ip.p && key === this.key) return;
    if (this.prompt === ip.p && this.to && !reducedMotion.matches) {
      const T = A.length;
      const snap = new Float32Array(T * T);
      for (let q = 0; q < T; q++) for (let k = 0; k <= q; k++) snap[q * T + k] = this.at(q, k, now);
      const e = prog(now, this.nums.t0, Math.min(280, 300 / dur()));
      this.nums.from = this.nums.from.map((v, i) => v + (this.nums.to[i] - v) * e);
      if (prog(now, this.t0, MORPH) >= 1) this.labs = this.to;
      this.from = snap;
      this.t0 = this.nums.t0 = now;
      redrawFor(this, (MORPH + 160) * dur() + 32);
    } else {
      this.from = null;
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
    if (settled) this.from = null;
    // value labels hand over to the new head over 140 ms once the cells settle
    const lf = settled ? prog(now, this.t0 + MORPH * dur(), 140) : 0;
    if (lf >= 1) this.labs = A;

    this.label(`L${l}H${h}`, 0, 8, th.accent, 11, "left", 1, false, 700);
    const e = prog(now, this.nums.t0, Math.min(280, 300 / dur()));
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
        drawTok(g, p.tokens[k].slice(0, 10), 0, 0, hl >= 0 && A[hl][k] > 0.2 ? th.accent : alpha(th.text, 0.55), alpha(th.text, 0.2));
        g.restore();
      }
      for (let q = 0; q < rows; q++) {
        this.font(7.5);
        drawTok(g, p.tokens[q].slice(0, 11), left - 4, top + q * c + c / 2, q === ip.query || q === ip.pin ? th.accent : alpha(th.text, 0.6), alpha(th.text, 0.2), "right");
      }
    };
    if (rows < T) names();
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
        if (c <= 16) continue;
        const ink = a > 0.7 ? th.void : th.text;
        const old = this.labs?.[q][k] ?? 0, nu = A[q][k];
        if (this.labs !== A && old > 0.1) this.label(old.toFixed(2).slice(1), x + c / 2, y + c / 2, ink, 6.5, "center", 1 - lf);
        if (nu > 0.1 && (this.labs === A || lf > 0)) this.label(nu.toFixed(2).slice(1), x + c / 2, y + c / 2, ink, 6.5, "center", this.labs === A ? 1 : lf);
      }
    if (ip.pin >= 0 && ip.pin < rows) this.arcs(th, ip.pin, now);
    if (ip.pin >= 0 && ip.pin < rows) {
      g.strokeStyle = th.accent;
      g.lineWidth = 1.5;
      g.strokeRect(left + 0.75, top + ip.pin * c + 0.75, (ip.pin + 1) * c - 1.5, c - 1.5);
      g.lineWidth = 1;
    }
    if (ip.query >= 0 && ip.query !== ip.pin) {
      g.strokeStyle = alpha(th.accent, 0.7);
      g.strokeRect(left + 0.5, top + ip.query * c + 0.5, (ip.query + 1) * c - 1, c - 1);
    }
  }

  /**
   * Arcs from the pinned query's diagonal cell to the diagonal cell of each token it attends to, bowed into the empty
   * upper triangle. Width and strength follow the weight, so the arcs morph with the cells. Each arc draws out from
   * the query once, the strongest first.
   */
  private arcs(th: Theme, q: number, now: number) {
    const g = this.g;
    const { left, top, c } = this.geom();
    const d = (k: number) => ({ x: left + (k + 0.5) * c, y: top + (k + 0.5) * c });
    const ks: [number, number][] = [];
    for (let k = 0; k <= q; k++) {
      const s = this.at(q, k, now);
      if (s * s >= 0.03) ks.push([k, s * s]);
    }
    ks.sort((a, b) => b[1] - a[1]);
    const p0 = d(q);
    g.lineCap = "round";
    ks.forEach(([k, v], i) => {
      const e = prog(now, this.pinT0 + Math.min(i, 8) * 30 * dur(), 260);
      if (e <= 0) return;
      g.strokeStyle = alpha(th.s1, 0.35 + 0.6 * Math.sqrt(v));
      g.lineWidth = 0.6 + Math.sqrt(v) * 2.6;
      g.beginPath();
      let tip: { x: number; y: number };
      if (k === q) {
        const r = c * 0.42;
        const cx = p0.x + r * 0.75, cy = p0.y - r * 0.75;
        const a0 = Math.atan2(p0.y - cy, p0.x - cx);
        g.arc(cx, cy, r, a0, a0 + 2 * Math.PI * e);
        tip = { x: cx + r * Math.cos(a0 + 2 * Math.PI * e), y: cy + r * Math.sin(a0 + 2 * Math.PI * e) };
      } else {
        const p1 = d(k);
        const off = (q - k) * c * 0.5;
        const cp = { x: (p0.x + p1.x) / 2 + off, y: (p0.y + p1.y) / 2 - off };
        // the part of the curve up to `e`, split with de Casteljau
        const a = { x: p0.x + (cp.x - p0.x) * e, y: p0.y + (cp.y - p0.y) * e };
        const b = { x: cp.x + (p1.x - cp.x) * e, y: cp.y + (p1.y - cp.y) * e };
        tip = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
        g.moveTo(p0.x, p0.y);
        g.quadraticCurveTo(a.x, a.y, tip.x, tip.y);
      }
      g.stroke();
      g.fillStyle = e < 1 ? th.text : alpha(th.s1, 0.9);
      const r = e < 1 ? 1.5 : 1.25 + Math.sqrt(v);
      g.fillRect(tip.x - r, tip.y - r, 2 * r, 2 * r);
    });
    g.lineCap = "butt";
    g.lineWidth = 1;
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
    const left = 20, top = 14;
    const c = Math.min((this.w - left - 4) / d.heads, (this.h - top - 4) / d.layers);
    return { left, top, c };
  }

  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { left, top, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p = { x: rc.left + left + h * c + c / 2, y: rc.top + top + l * c + c / 2 };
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
      const q = { x: rc.left + p.x, y: rc.top + p.y };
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
  for (const [n, c] of [["ip-lens", LensGrid], ["ip-thumbs", HeadThumbs], ["ip-pattern", PatternView], ["ip-grid", HeadGrid], ["ip-scatter", HeadScatter]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

export function mountInterp(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const d = ip.d!;
  stage.innerHTML = `
    <ax-split id="ip-left" dir="col" sizes="11,52,37">
      <ax-panel code="I1" title="Prompt" sub="Tokens" class="ip-prompt">
        <ax-segment slot="head" id="ip-prompt"></ax-segment>
        <div class="ip-toks" id="ip-toks"></div>
      </ax-panel>
      <ax-split id="ip-mid2" dir="row" sizes="44,28,28">
        <ax-panel code="I2" title="Logit" sub="Lens" foldable>
        <ax-segment slot="head" id="ip-mode" options="lens=LENS,mlp=MLP"></ax-segment>
          <ip-lens class="fill"></ip-lens>
        </ax-panel>
        <ax-panel code="I3" title="Attention" sub="All heads" foldable stacked>
          <ip-thumbs class="fill"></ip-thumbs>
        </ax-panel>
        <ax-panel code="I4" id="ip-side"></ax-panel>
      </ax-split>
      <ax-split id="ip-bot" dir="row" sizes="40,20,20,20">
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
  const scatter = document.createElement("ip-scatter");
  scatter.className = "fill";
  panelTabs(stage.querySelector<HTMLElement>("#ip-side")!, [
    { key: "findings", label: "Findings", node: document.createElement("ax-issues"), count: true },
    { key: "scores", label: "Head scores", node: scatter },
  ]);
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
    return { x: r.left + r.width / 2, y: r.bottom };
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
  paintToks();
  run();
  return () => {
    endSeq();
    tokCardOff(true);
    tip.lead?.remove();
    tip.lead = null;
  };
}
