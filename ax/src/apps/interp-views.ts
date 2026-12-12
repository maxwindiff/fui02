import { AxCanvas, alpha, fmt, hub, within, cornerMark, type Spot, type Theme } from "../ax";
import { ip, P, show, drawTok, changed, brackets } from "./interp";

/*
 * Views for the mix layout of Interp. Each reads the shared state in `ip`, redraws on the hub's `change`, and
 * links heads, tokens and layers through the same record ids as the grid's views: `head:L:H`, `tok:T` and `layer:L`.
 */

const TAU = Math.PI * 2;
const sg = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`;
const name = (l: number, h: number) => `L${l}H${h}`;

/** Selects head `l`, `h` in every view. */
function pick(l: number, h: number) {
  ip.head = [l, h];
  hub.select([`head:${l}:${h}`]);
  changed();
}

/** Sets the logit-lens cursor to layer `l` in every view. */
function toLayer(l: number) {
  const lens = document.querySelector<AxCanvas & { setLayer(l: number): void }>("ip-lens");
  if (lens) lens.setLayer(l);
  else ip.layer = l;
  changed();
}

/** The answer's probability in the logit lens after layer `l` at the last position, or 0 below its top five. */
export function pAnswer(l: number) {
  const p = P();
  return p.lens[l][p.tokens.length - 1].find(([t]) => t === p.answer)?.[1] ?? 0;
}

/** The query whose attention the views show: the pinned pattern row, or else the last position. */
const query = () => (ip.pin >= 0 ? ip.pin : P().tokens.length - 1);

const means = new Map<string, number[]>();
/** Query `q`'s attention to each earlier position, averaged over all heads of all layers. */
function meanAttn(q: number) {
  const key = `${ip.p}:${q}`;
  let m = means.get(key);
  if (m) return m;
  const p = P(), d = ip.d!;
  m = new Array(q + 1).fill(0);
  for (let l = 0; l < d.layers; l++) for (let h = 0; h < d.heads; h++) for (let k = 0; k <= q; k++) m[k] += p.attn[l][h][q][k] / (d.layers * d.heads);
  means.set(key, m);
  return m;
}

function headValues(metric: string): { v: number[][]; signed: boolean; label: string } {
  const d = ip.d!, p = P();
  if (metric === "dla") return { v: p.dla, signed: true, label: `DLA · ${show(p.answer)} − ${show(p.foil)}` };
  if (metric === "ablate") return { v: p.ablate, signed: true, label: "Δ LOGIT DIFF · MEAN-ABLATED" };
  if (metric === "prev") return { v: d.prev_token, signed: false, label: "PREV-TOKEN SCORE" };
  return { v: d.induction, signed: false, label: "INDUCTION SCORE" };
}

/** Base for the views here: redraws on the hub's `change` and answers for the head under the pointer. */
abstract class IpView extends AxCanvas {
  protected setup() {
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
  }
}

/* ranked bars ---------------------------------------------------------------------------------------------------- */

interface Row { id: string | null; name: string; v: number; tone: "pos" | "neg" | "plain" | "ans" | "foil" }

/**
 * A ranked list of bars, as many rows as fit. `metric` picks the list: `dla`, `ablate`, `induction` or `prev` rank
 * heads by size, and `next` lists the model's top next tokens. A head row links to that head, and a click selects it.
 * Bars for heads whose ablation lowers the logit difference draw in dashes.
 */
export class HeadBars extends IpView {
  static observedAttributes = ["metric"];
  attributeChangedCallback() {
    this.invalidate();
  }

  private rows(): { rows: Row[]; label: string; max: number } {
    const d = ip.d!, p = P();
    const m = this.str("metric", "dla");
    if (m === "next") {
      const rows = p.top.map(([t, v]): Row => ({ id: null, name: show(t), v, tone: t === p.answer ? "ans" : t === p.foil ? "foil" : "plain" }));
      return { rows, label: `NEXT TOKEN · POS ${p.tokens.length}`, max: Math.max(...p.top.map(([, v]) => v)) };
    }
    const { v, signed, label } = headValues(m);
    const all: Row[] = [];
    for (let l = 0; l < d.layers; l++)
      for (let h = 0; h < d.heads; h++) all.push({ id: `head:${l}:${h}`, name: name(l, h), v: v[l][h], tone: !signed ? "plain" : v[l][h] >= 0 ? "pos" : "neg" });
    all.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    return { rows: all, label, max: Math.abs(all[0].v) || 1 };
  }

  private geom(n: number) {
    const top = 18;
    const rh = Math.max(15, Math.min(22, (this.h - top) / Math.min(n, 8)));
    return { top, rh, count: Math.min(n, Math.floor((this.h - top) / rh)), x0: 62, x1: this.w - 50 };
  }

  private at(): Row | null {
    if (!this.hover || !ip.d) return null;
    const { rows } = this.rows();
    const { top, rh, count } = this.geom(rows.length);
    const i = Math.floor((this.hover.y - top) / rh);
    return i >= 0 && i < count ? rows[i] : null;
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const { rows } = this.rows();
      const { top, rh, count, x0 } = this.geom(rows.length);
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0 || i >= count) return null;
      const rc = this.cv.getBoundingClientRect();
      const s: Spot = { x: rc.left + x0 / 2, y: rc.top + top + (i + 0.5) * rh, w: x0 - 6, h: 11, kind: "text" };
      return within(this, s) ? s : null;
    });
    this.cv.addEventListener("pointermove", () => hub.setHover(this.at()?.id ?? null));
    this.cv.addEventListener("click", () => {
      const r = this.at();
      if (!r?.id) return;
      const [l, h] = r.id.slice(5).split(":").map(Number);
      pick(l, h);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const { rows, label, max } = this.rows();
    const { top, rh, count, x0, x1 } = this.geom(rows.length);
    const k = this.arrival();
    this.label(label, 0, 6, alpha(th.text, 0.45), 7);
    const bh = 3;
    for (let i = 0; i < count; i++) {
      const r = rows[i];
      const y = top + (i + 0.5) * rh;
      const sel = r.id === `head:${ip.head[0]}:${ip.head[1]}`;
      const lit = r.id ? hub.isLit(r.id) : false;
      const w = Math.max(1, ((x1 - x0) * Math.abs(r.v)) / max) * (k == null ? 1 : Math.min(1, k * 1.4 - i * 0.05));
      this.font(7.5, true, sel ? 700 : 500);
      drawTok(g, r.name, 0, y, sel || lit ? th.accent : alpha(th.text, 0.75), alpha(th.text, 0.25));
      const ablate = this.str("metric") === "ablate";
      // an ablation that lowers the logit difference draws in dashes, and one that raises it draws in the foil's colour
      const tone = ablate ? (r.v < 0 ? th.text : th.s4) : r.tone === "pos" ? th.s3 : r.tone === "neg" ? th.s4 : r.tone === "ans" ? th.accent : r.tone === "foil" ? th.s4 : th.s2;
      this.hair(x0, y, x1, y, th.text, 0.07);
      g.fillStyle = alpha(tone, r.tone === "plain" ? 0.7 : 0.85);
      if (ablate && r.v < 0) for (let x = x0; x < x0 + w; x += 5) g.fillRect(x, y - bh / 2, Math.min(3, x0 + w - x), bh);
      else g.fillRect(x0, y - bh / 2, w, bh);
      g.fillStyle = sel || lit ? th.accent : tone;
      g.fillRect(x0 + w - 1, y - bh / 2 - 2, 1.5, bh + 4);
      if (sel) {
        g.strokeStyle = th.accent;
        brackets(g, x0 + w / 2, y, w + 6, bh + 6, 4);
      }
      const val = this.str("metric") === "next" ? (r.v < 0.01 ? "<.01" : r.v.toFixed(2)) : r.tone === "plain" ? r.v.toFixed(2) : sg(r.v);
      const warm = ablate ? r.v > 0 : r.tone === "neg" || r.tone === "foil";
      this.label(val, this.w - 2, y, warm ? th.s4 : sel ? th.accent : alpha(th.text, 0.7), 7.5, "right");
      const mk = r.id ? hub.mark(r.id) : null;
      if (mk) cornerMark(g, th, x0 - 8, y - 4, 8, mk.sev, 5);
    }
  }
}

/* answer rank by layer ---------------------------------------------------------------------------------------- */

/**
 * The answer through the layers: bars give the answer's probability in the logit lens after each layer, or with
 * `bars="resid"` the residual norm at the last position, and a line gives the answer's rank on a log scale, falling
 * to 1 at the layer where it becomes the top token. With `stack` the bars and the line take separate plots, one above
 * the other, and otherwise they share one. A click on a layer moves the lens cursor there.
 */
export class RankChart extends IpView {
  private geom() {
    const L = ip.d!.layers;
    const stack = this.hasAttribute("stack");
    const left = 34, right = 12, x = (l: number) => left + ((l + 0.5) * (this.w - left - right)) / L;
    const bot = this.h - 16;
    const top = 20;
    const barTop = top, barBot = stack ? top + (bot - top) * 0.48 : bot;
    const lineTop = stack ? barBot + 34 : top + 8, lineBot = bot;
    return { L, x, cw: (this.w - left - right) / L, left, top, bot, barTop, barBot, lineTop, lineBot, stack };
  }

  private layerAt() {
    if (!this.hover) return -1;
    const { L, left, cw } = this.geom();
    const l = Math.floor((this.hover.x - left) / cw);
    return l >= 0 && l < L ? l : -1;
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("layer:")) return null;
      const { x, bot } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const s: Spot = { x: rc.left + x(Number(id.slice(6))), y: rc.top + bot + 8, w: 22, h: 10, kind: "text" };
      return within(this, s) ? s : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const l = this.layerAt();
      hub.setHover(l >= 0 ? `layer:${l}` : null);
    });
    this.cv.addEventListener("click", () => {
      const l = this.layerAt();
      if (l >= 0) toLayer(l);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const p = P();
    const g = this.g;
    const { L, x, cw, left, bot, barTop, barBot, lineTop, lineBot, stack } = this.geom();
    const T = p.tokens.length;
    const k = this.arrival() ?? 1;
    const resid = this.str("bars") === "resid";
    const vals = Array.from({ length: L }, (_, l) => (resid ? p.resid[l + 1][T - 1] : pAnswer(l)));
    const vmax = resid ? Math.max(...vals) : 1;
    const ans = show(p.answer);
    this.label(resid ? `‖x‖ · POS ${T - 1}` : `P(${ans}) · LENS`, 0, 6, alpha(th.text, 0.45), 7);
    if (!stack) this.label(`RANK OF ${ans} · LOG`, this.w - 2, 6, alpha(th.s3, 0.8), 7, "right");
    else this.label(`RANK OF ${ans} · LOG`, 0, lineTop - 14, alpha(th.text, 0.45), 7);

    // bars
    for (let l = 0; l < L; l++) {
      const hgt = ((barBot - barTop) * vals[l] * Math.min(1, k * 1.5 - l * 0.04)) / vmax;
      const past = l > ip.layer;
      const top1 = p.answer_rank[l] === 0;
      const bw = Math.min(4, cw * 0.3);
      g.fillStyle = alpha(top1 && !resid ? th.accent : th.s2, (stack ? 0.7 : 0.55) * (past ? 0.4 : 1));
      g.fillRect(x(l) - bw / 2, barBot - hgt, bw, hgt);
      if (hgt > 1) g.fillRect(x(l) - bw / 2 - 2, barBot - hgt - 1, bw + 4, 1.5);
      if (stack && hgt > 0) this.label(resid ? vals[l].toFixed(1) : vals[l].toFixed(2), x(l), barBot - hgt - 7, alpha(th.text, past ? 0.3 : 0.6), 7, "center");
    }
    if (stack) this.hair(left, barBot, this.w - 12, barBot, th.line);

    // rank line, log scale from 1 at the bottom to the top decade
    const top = Math.max(1, Math.ceil(Math.log10(Math.max(...p.answer_rank) + 1)));
    const y = (r: number) => lineBot - (Math.log10(r + 1) / top) * (lineBot - lineTop);
    for (let e = 0; e <= top; e++) {
      const yy = y(10 ** e - 1);
      this.hair(left, yy, this.w - 12, yy, th.text, e === 0 ? 0.25 : 0.08);
      this.label(e === 0 ? "1" : fmt(10 ** e), left - 4, yy, alpha(th.text, 0.4), 6.5, "right");
    }
    const n = Math.max(1, Math.min(L, Math.ceil(k * L)));
    const path = new Path2D();
    for (let l = 0; l < n; l++) {
      if (l) path.lineTo(x(l), y(p.answer_rank[l]));
      else path.moveTo(x(l), y(p.answer_rank[l]));
    }
    this.line(path, th.s3, 1.25);
    const f1 = p.answer_rank.findIndex((r) => r === 0);
    for (let l = 0; l < n; l++) {
      const yy = y(p.answer_rank[l]);
      g.fillStyle = l === f1 ? th.accent : th.void;
      g.strokeStyle = th.s3;
      g.fillRect(x(l) - 2, yy - 2, 4, 4);
      g.strokeRect(x(l) - 2, yy - 2, 4, 4);
      if (l === ip.layer || l === 0 || (l === f1 - 1)) this.label(fmt(p.answer_rank[l] + 1), x(l), yy - 9, alpha(th.text, 0.6), 7, "center");
    }
    if (f1 >= 0 && n > f1) {
      g.strokeStyle = th.accent;
      brackets(g, x(f1), y(0), 14, 14, 4);
      const t = `RANK 1 · L${f1}`;
      this.font(7, true, 600);
      const tw = g.measureText(t).width + 6;
      g.clearRect(x(f1) - 10 - tw + 3, y(0) - 20, tw, 12);
      this.label(t, x(f1) - 10, y(0) - 14, th.accent, 7, "right", 1, true, 600);
    }

    // layer axis and the lens cursor
    for (let l = 0; l < L; l++) {
      const lit = hub.isLit(`layer:${l}`);
      this.label(`L${l}`, x(l), bot + 8, l === ip.layer || lit ? th.accent : alpha(th.text, 0.45), 7, "center", 1, true, l === ip.layer ? 700 : 500);
    }
    const xc = x(ip.layer);
    this.hair(xc, barTop, xc, lineBot, th.text, 0.25, [2, 3]);
  }
}

/* induction wheel ------------------------------------------------------------------------------------------------ */

/**
 * All 144 heads as bars around a wheel, layer by layer clockwise from the top, each as long as the head's score in
 * `metric` (induction by default). The selected head draws in white past the outer ring. Hovering a bar links its
 * head, and a click selects it.
 */
export class HeadWheel extends IpView {
  stateName() {
    return "Head wheel";
  }

  private geom() {
    const cx = this.w / 2, cy = this.h / 2;
    const R = Math.min(this.w, this.h) / 2 - 16;
    return { cx, cy, R, r0: R * 0.4 };
  }

  private ang(i: number) {
    return -Math.PI / 2 + ((i + 0.5) / 144) * TAU;
  }

  private at(): [number, number] | null {
    if (!this.hover || !ip.d) return null;
    const { cx, cy, R, r0 } = this.geom();
    const dx = this.hover.x - cx, dy = this.hover.y - cy, r = Math.hypot(dx, dy);
    if (r < r0 || r > R + 10) return null;
    let a = Math.atan2(dy, dx) + Math.PI / 2;
    if (a < 0) a += TAU;
    const i = Math.floor((a / TAU) * 144) % 144;
    return [Math.floor(i / 12), i % 12];
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { cx, cy, R } = this.geom();
      const a = this.ang(l * 12 + h);
      const rc = this.cv.getBoundingClientRect();
      return { x: rc.left + cx + Math.cos(a) * (R + 6), y: rc.top + cy + Math.sin(a) * (R + 6), r: 3, kind: "point" };
    });
    this.cv.addEventListener("pointermove", () => {
      const hd = this.at();
      hub.setHover(hd ? `head:${hd[0]}:${hd[1]}` : null);
    });
    this.cv.addEventListener("click", () => {
      const hd = this.at();
      if (hd) pick(hd[0], hd[1]);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const { cx, cy, R, r0 } = this.geom();
    const { v, signed } = headValues(this.str("metric", "induction"));
    const scale = Math.max(...v.flat().map(Math.abs)) || 1;
    const k = this.arrival() ?? 1;
    g.lineWidth = 1 / this.dpr;
    for (const [r, a] of [[R, 0.4], [r0, 0.25], [r0 + (R - r0 - 8) / 2, 0.08]] as const) {
      g.strokeStyle = alpha(th.text, a);
      g.beginPath();
      g.arc(cx, cy, r, 0, TAU);
      g.stroke();
    }
    for (let l = 0; l < 12; l++) {
      const a = this.ang(l * 12) - (0.5 / 144) * TAU;
      g.strokeStyle = alpha(th.text, 0.45);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4));
      g.lineTo(cx + Math.cos(a) * (R + 5), cy + Math.sin(a) * (R + 5));
      g.stroke();
      if (l % 3 === 0) {
        const m = this.ang(l * 12 + 6);
        this.label(`L${l}`, cx + Math.cos(m) * (R + 10), cy + Math.sin(m) * (R + 10), alpha(th.text, 0.45), 6.5, "center");
      }
    }
    const [sl, sh] = ip.head;
    for (let i = 0; i < 144; i++) {
      const l = Math.floor(i / 12), h = i % 12;
      const x = v[l][h] / scale;
      const sel = l === sl && h === sh;
      const id = `head:${l}:${h}`;
      const lit = hub.isLit(id);
      const a = this.ang(i);
      const len = sel ? R + 8 - r0 : Math.max(1.5, (R - 6 - r0) * Math.abs(x) * Math.min(1, k * 1.6 - i / 400));
      g.strokeStyle = sel ? th.accent : lit ? th.text : alpha(signed ? (x >= 0 ? th.s3 : th.s4) : th.s2, 0.25 + 0.7 * Math.abs(x));
      g.lineWidth = sel ? 2 : lit ? 1.6 : 1.2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (r0 + 2), cy + Math.sin(a) * (r0 + 2));
      g.lineTo(cx + Math.cos(a) * (r0 + 2 + len), cy + Math.sin(a) * (r0 + 2 + len));
      g.stroke();
      const mk = hub.mark(id);
      if (mk) {
        g.fillStyle = mk.sev === "warn" ? th.warn : mk.sev === "alert" ? th.alert : alpha(th.text, 0.7);
        g.fillRect(cx + Math.cos(a) * (R + 2) - 1, cy + Math.sin(a) * (R + 2) - 1, 2, 2);
      }
    }
    g.lineWidth = 1;
    const hv = v[sl][sh];
    this.label(name(sl, sh), cx, cy - 10, th.accent, 12, "center", 1, false, 700);
    const key = { induction: "IND", prev: "PREV", dla: "DLA", ablate: "ABL" }[this.str("metric", "induction")] ?? "";
    this.label(`${key} ${signed ? sg(hv) : hv.toFixed(2)}`, cx, cy + 6, alpha(th.text, 0.7), 7.5, "center");
    this.label("144 HEADS", cx, cy + 18, alpha(th.text, 0.35), 6.5, "center");
  }
}

/* answer rings ----------------------------------------------------------------------------------------------------- */

/**
 * One ring per layer, L0 outside and L11 inside, each arc as long as the answer's probability in the logit lens after
 * that layer. Layers where the answer is the top token draw in white. A thin blue arc along each ring gives the
 * answer's rank on a log scale over the vocabulary, closing as the rank nears 1. Past the lens cursor the rings dim. The centre
 * reads the answer's probability and rank at the cursor. Hovering a ring links its layer, and a click moves the
 * cursor there.
 */
export class LayerRings extends IpView {
  stateName() {
    return "Answer rings";
  }

  private geom() {
    const cx = this.w / 2, cy = this.h / 2;
    const R = Math.min(this.w, this.h) / 2 - 12;
    const ri = R * 0.36;
    return { cx, cy, R, ri, step: (R - ri) / ip.d!.layers };
  }

  private layerAt() {
    if (!this.hover) return -1;
    const { cx, cy, R, step } = this.geom();
    const r = Math.hypot(this.hover.x - cx, this.hover.y - cy);
    const l = Math.floor((R - r) / step);
    return l >= 0 && l < ip.d!.layers ? l : -1;
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("layer:")) return null;
      const { cx, cy, R, step } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      return { x: rc.left + cx - 3, y: rc.top + cy - (R - (Number(id.slice(6)) + 0.5) * step), r: 2.5, kind: "point" };
    });
    this.cv.addEventListener("pointermove", () => {
      const l = this.layerAt();
      hub.setHover(l >= 0 ? `layer:${l}` : null);
    });
    this.cv.addEventListener("click", () => {
      const l = this.layerAt();
      if (l >= 0) toLayer(l);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { cx, cy, R, ri, step } = this.geom();
    const L = ip.d.layers;
    const k = this.arrival() ?? 1;
    g.lineWidth = 1 / this.dpr;
    g.strokeStyle = alpha(th.text, 0.4);
    g.beginPath();
    g.arc(cx, cy, R + 6, 0, TAU);
    g.stroke();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      const r1 = R + (i % 9 === 0 ? 1 : 3);
      this.hair(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * (R + 6), cy + Math.sin(a) * (R + 6), th.text, 0.4);
    }
    for (let l = 0; l < L; l++) {
      const r = R - (l + 0.5) * step;
      const past = l > ip.layer;
      const lit = hub.isLit(`layer:${l}`) || l === ip.layer;
      g.lineWidth = Math.max(1, step * 0.5);
      g.strokeStyle = alpha(th.text, lit ? 0.16 : 0.07);
      g.beginPath();
      g.arc(cx, cy, r, 0, TAU);
      g.stroke();
      const grow = Math.min(1, k * 1.5 - l * 0.05);
      // under the probability, a thin arc for how near the answer's rank has come to 1, on a log scale
      const near = (1 - Math.log10(p.answer_rank[l] + 1) / Math.log10(ip.d.vocab)) * grow;
      if (near > 0) {
        g.lineWidth = 1.2;
        g.strokeStyle = alpha(th.s3, past ? 0.25 : 0.7);
        g.beginPath();
        g.arc(cx, cy, r + step * 0.34, -Math.PI / 2, -Math.PI / 2 + near * TAU);
        g.stroke();
        g.lineWidth = Math.max(1, step * 0.5);
      }
      const pa = pAnswer(l) * grow;
      if (pa > 0.002) {
        g.strokeStyle = alpha(p.answer_rank[l] === 0 ? th.accent : th.s2, past ? 0.3 : 0.95);
        g.beginPath();
        g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + pa * TAU);
        g.stroke();
      }
      if (l % 3 === 0 || lit) this.label(`L${l}`, cx - 4, cy - r, lit ? th.accent : alpha(th.text, 0.5), 6, "right", 1, true, lit ? 700 : 500);
    }
    g.lineWidth = 1;
    const l = ip.layer, rank = p.answer_rank[l];
    this.label(pAnswer(l).toFixed(2), cx, cy - 2, th.accent, Math.max(12, ri * 0.42), "center", 1, false, 700);
    this.label(`RANK ${fmt(rank + 1)}`, cx, cy - ri * 0.5, rank === 0 ? th.ok : alpha(th.text, 0.6), 7, "center", 1, true, 600);
    this.label(`${show(p.answer)} @ L${l}`, cx, cy + ri * 0.45, alpha(th.text, 0.55), 7, "center");
  }
}

/* attention arcs ------------------------------------------------------------------------------------------------- */

/**
 * The query's attention to every earlier token as arcs that rise from the token and land on the query: grey for the
 * mean over all 144 heads and blue for the selected head, each as heavy as its weight. The query is the last position
 * unless a pattern row is pinned. Hovering a token links it, and a click pins it as the query.
 */
export class AttnArcs extends IpView {
  private geom() {
    const T = P().tokens.length;
    const left = 12, right = 12;
    const cw = (this.w - left - right) / T;
    const base = this.h - 34;
    return { T, cw, base, x: (k: number) => left + (k + 0.5) * cw, left };
  }

  private tokAt() {
    if (!this.hover) return -1;
    const { T, cw, left } = this.geom();
    const t = Math.floor((this.hover.x - left) / cw);
    return t >= 0 && t < T ? t : -1;
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("tok:")) return null;
      const { x, base } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const s: Spot = { x: rc.left + x(Number(id.slice(4))), y: rc.top + base + 22, w: 30, h: 10, kind: "text" };
      return within(this, s) ? s : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const t = this.tokAt();
      hub.setHover(t >= 0 ? `tok:${t}` : null);
    });
    this.cv.addEventListener("click", () => {
      const t = this.tokAt();
      if (t < 0) return;
      ip.pin = t === ip.pin ? -1 : t;
      changed();
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { T, cw, base, x } = this.geom();
    const q = query();
    const mean = meanAttn(q);
    const [hl, hh] = ip.head;
    const sel = p.attn[hl][hh][q];
    const k = this.arrival() ?? 1;
    const hmax = base - 24;
    this.label(`A[${q}→k] · MEAN OF 144 HEADS`, 0, 6, alpha(th.text, 0.45), 7);
    this.label(name(hl, hh), this.w - 2, 6, th.s3, 7, "right", 1, true, 700);
    const arc = (k0: number, w: number, color: string, a: number, lift: number) => {
      const x0 = x(k0), x1 = x(q);
      const r = (x1 - x0) / 2;
      const hgt = Math.min(hmax, r * lift);
      g.strokeStyle = alpha(color, a);
      g.lineWidth = w;
      g.beginPath();
      g.ellipse((x0 + x1) / 2, base, r, hgt, 0, Math.PI, TAU);
      g.stroke();
    };
    const lit = (t: number) => hub.isLit(`tok:${t}`);
    this.blend(() => {
      for (let t = 0; t < q; t++) {
        const w = mean[t] * Math.min(1, k * 1.5);
        if (w < 0.004) continue;
        arc(t, 0.6 + Math.sqrt(w) * 4, lit(t) ? th.accent : th.text, (t === 0 ? 0.35 : 0.2) + 0.7 * Math.sqrt(w), 1.05);
      }
      for (let t = 0; t < q; t++) {
        const w = sel[t] * Math.min(1, k * 1.5);
        if (w < 0.03) continue;
        arc(t, 0.6 + Math.sqrt(w) * 2.4, th.s3, 0.35 + 0.6 * Math.sqrt(w), 0.8);
      }
    });
    g.lineWidth = 1;
    this.hair(x(0) - cw / 2, base, x(T - 1) + cw / 2, base, th.line);
    for (let t = 0; t < T; t++) {
      const on = t <= q;
      const tx = x(t);
      this.label(on && t < q ? (mean[t] < 0.01 ? "" : mean[t].toFixed(2).slice(1)) : "", tx, base + 9, mean[t] > 0.2 ? th.accent : alpha(th.text, 0.5), 6.5, "center");
      this.font(7.5, true, t === q ? 700 : 500);
      const s = show(p.tokens[t]);
      const w = Math.min(cw - 2, g.measureText(s).width);
      g.save();
      g.beginPath();
      g.rect(tx - cw / 2 + 1, base + 14, cw - 2, 16);
      g.clip();
      drawTok(g, p.tokens[t], tx - w / 2, base + 22, lit(t) || t === q ? th.accent : alpha(th.text, on ? 0.7 : 0.3), alpha(th.text, 0.2));
      g.restore();
    }
    g.fillStyle = th.accent;
    g.beginPath();
    g.arc(x(q), base, 4, 0, TAU);
    g.fill();
  }
}

/* head pattern, polar ---------------------------------------------------------------------------------------------- */

/**
 * The selected head's attention from the query to each earlier token as wedges around a disc, clockwise from the
 * top, each reaching out as far as its weight. The strongest wedge draws in white and its token reads in the middle.
 */
export class HeadPolar extends IpView {
  stateName() {
    return "Head pattern";
  }

  private geom() {
    return { cx: this.w / 2, cy: this.h / 2, R: Math.min(this.w, this.h) / 2 - 8, ri: Math.min(this.w, this.h) * 0.17 };
  }

  private tokAt() {
    if (!this.hover) return -1;
    const { cx, cy, R, ri } = this.geom();
    const r = Math.hypot(this.hover.x - cx, this.hover.y - cy);
    if (r < ri || r > R) return -1;
    const q = query();
    let a = Math.atan2(this.hover.y - cy, this.hover.x - cx) + Math.PI / 2;
    if (a < 0) a += TAU;
    return Math.min(q, Math.floor((a / TAU) * (q + 1)));
  }

  protected setup() {
    super.setup();
    this.cv.addEventListener("pointermove", () => {
      const t = this.tokAt();
      hub.setHover(t >= 0 ? `tok:${t}` : null);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { cx, cy, R, ri } = this.geom();
    const q = query();
    const [l, h] = ip.head;
    const A = p.attn[l][h][q];
    const da = TAU / (q + 1);
    let top = 0;
    for (let t = 1; t <= q; t++) if (A[t] > A[top]) top = t;
    const k = this.arrival() ?? 1;
    g.lineWidth = 1 / this.dpr;
    for (const u of [0.25, 0.5, 0.75, 1]) {
      g.strokeStyle = alpha(th.text, u === 1 ? 0.35 : 0.1);
      g.beginPath();
      g.arc(cx, cy, ri + (R - ri) * u, 0, TAU);
      g.stroke();
    }
    for (let t = 0; t <= q; t++) {
      const a0 = -Math.PI / 2 + t * da, a1 = a0 + da * 0.86;
      const r = ri + (R - ri) * Math.sqrt(A[t]) * k;
      const lit = hub.isLit(`tok:${t}`);
      g.fillStyle = t === top ? th.accent : lit ? alpha(th.accent, 0.7) : alpha(th.s3, 0.2 + 0.6 * Math.sqrt(A[t]));
      g.beginPath();
      g.arc(cx, cy, ri, a0, a1);
      g.arc(cx, cy, Math.max(ri + 1, r), a1, a0, true);
      g.closePath();
      g.fill();
    }
    this.label(name(l, h), cx, cy - 7, th.accent, 9, "center", 1, false, 700);
    this.font(7);
    const s = show(p.tokens[top]);
    this.label(`${s.slice(0, 8)} ${A[top].toFixed(2).replace(/^0/, "")}`, cx, cy + 6, alpha(th.text, 0.7), 6.5, "center");
  }
}

/* chord bloom ---------------------------------------------------------------------------------------------------- */

/**
 * Every token around a rim, with a chord from each token to each earlier token it attends to, averaged over all 144
 * heads, as heavy as the weight. Chords add up where they cross. The selected head's chords from the query draw in
 * blue. The middle reads the model's next token. Hovering a token lights its chords and links it.
 */
export class ChordBloom extends IpView {
  stateName() {
    return "Attention chords";
  }

  private geom() {
    const T = P().tokens.length;
    const cx = this.w / 2, cy = this.h / 2;
    const R = Math.min(this.w, this.h) / 2 - 40;
    return { T, cx, cy, R, at: (t: number) => -Math.PI / 2 + (t / T) * TAU };
  }

  private tokAt() {
    if (!this.hover) return -1;
    const { T, cx, cy, R } = this.geom();
    const r = Math.hypot(this.hover.x - cx, this.hover.y - cy);
    if (r < R - 30 || r > R + 40) return -1;
    let a = Math.atan2(this.hover.y - cy, this.hover.x - cx) + Math.PI / 2 + Math.PI / T;
    if (a < 0) a += TAU;
    return Math.floor((a / TAU) * T) % T;
  }

  protected setup() {
    super.setup();
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("tok:")) return null;
      const { cx, cy, R, at } = this.geom();
      const a = at(Number(id.slice(4)));
      const rc = this.cv.getBoundingClientRect();
      return { x: rc.left + cx + Math.cos(a) * R, y: rc.top + cy + Math.sin(a) * R, r: 4, kind: "point" };
    });
    this.cv.addEventListener("pointermove", () => {
      const t = this.tokAt();
      hub.setHover(t >= 0 ? `tok:${t}` : null);
    });
    this.cv.addEventListener("click", () => {
      const t = this.tokAt();
      if (t < 0) return;
      ip.pin = t === ip.pin ? -1 : t;
      changed();
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { T, cx, cy, R, at } = this.geom();
    const k = this.arrival() ?? 1;
    const pt = (t: number, r = R) => [cx + Math.cos(at(t)) * r, cy + Math.sin(at(t)) * r];
    const hot = Array.from({ length: T }, (_, t) => hub.isLit(`tok:${t}`));
    const any = hot.some(Boolean);
    g.lineWidth = 1 / this.dpr;
    for (const r of [R + 14, R - 14]) {
      g.strokeStyle = alpha(th.text, 0.12);
      g.beginPath();
      g.arc(cx, cy, r, 0, TAU);
      g.stroke();
    }
    const chord = (q: number, t: number, w: number, color: string, a: number) => {
      const [x0, y0] = pt(q), [x1, y1] = pt(t);
      // neighbours bow toward the rim, far pairs pull through the middle
      const span = Math.min(Math.abs(q - t), T - Math.abs(q - t)) / (T / 2);
      const pull = 0.15 + 0.85 * (1 - span);
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      g.strokeStyle = alpha(color, a);
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(cx + (mx - cx) * pull * 0.9, cy + (my - cy) * pull * 0.9, x1, y1);
      g.stroke();
    };
    this.blend(() => {
      for (let q = 1; q < T; q++) {
        const m = meanAttn(q);
        for (let t = 0; t < q; t++) {
          const w = m[t] * Math.min(1, k * 1.5);
          if (w < 0.03) continue;
          const on = hot[q] || hot[t];
          chord(q, t, 0.5 + Math.sqrt(w) * 2.5, on ? th.accent : th.text, (any && !on ? 0.05 : 0.12) + (t === 0 ? 0.2 : 0.6) * Math.sqrt(w) * (any && !on ? 0.3 : 1));
        }
      }
      const q = query(), [l, h] = ip.head;
      for (let t = 0; t < q; t++) {
        const w = p.attn[l][h][q][t] * Math.min(1, k * 1.5);
        if (w > 0.05) chord(q, t, 0.8 + Math.sqrt(w) * 2.5, th.s3, 0.4 + 0.6 * Math.sqrt(w));
      }
    });
    g.lineWidth = 1;
    const q = query();
    for (let t = 0; t < T; t++) {
      const [x, y] = pt(t);
      g.fillStyle = t === q || hot[t] ? th.accent : th.void;
      g.strokeStyle = th.text;
      g.beginPath();
      g.arc(x, y, T > 24 ? 2.5 : 3.5, 0, TAU);
      g.fill();
      g.stroke();
      const a = at(t);
      const [lx, ly] = pt(t, R + 22);
      g.save();
      g.translate(lx, ly);
      this.font(T > 24 ? 6.5 : 7.5, true, t === q ? 700 : 500);
      const s = show(p.tokens[t]).slice(0, 9);
      const w = g.measureText(s).width;
      const c = Math.cos(a);
      drawTok(g, p.tokens[t].slice(0, 9), c > 0.3 ? 0 : c < -0.3 ? -w : -w / 2, Math.sin(a) * 3, t === q || hot[t] ? th.accent : alpha(th.text, 0.7), alpha(th.text, 0.25));
      g.restore();
    }
    const ri = R * 0.2;
    g.fillStyle = th.panel;
    g.strokeStyle = alpha(th.text, 0.6);
    g.beginPath();
    g.arc(cx, cy, ri, 0, TAU);
    g.fill();
    g.stroke();
    const pa = p.top.find(([t]) => t === p.answer)?.[1] ?? 0;
    this.label(`NEXT · POS ${T}`, cx, cy - ri * 0.45, alpha(th.text, 0.5), 6.5, "center");
    this.label(show(p.top[0][0]).replace(/^·/, ""), cx, cy, th.accent, Math.max(11, ri * 0.3), "center", 1, false, 700);
    this.label(`P ${pa.toFixed(2)} · Δ ${p.logit_diff.toFixed(2)}`, cx, cy + ri * 0.45, alpha(th.text, 0.6), 6.5, "center");
  }
}
