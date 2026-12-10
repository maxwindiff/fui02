import { AxCanvas, alpha, el, fmt, setText, type Theme } from "../ax";
import { hub, within, type Finding } from "./hub";
import { cornerMark, noteTag, panelTabs, type Analyzer, type Job } from "./issues";

interface Prompt {
  id: string; text: string; answer: string; foil: string; tokens: string[];
  attn: number[][][][]; lens: [string, number][][][]; answer_rank: number[];
  top: [string, number][]; tok_prob: number[]; resid: number[][]; dla: number[][]; mlp: [number, number][][];
  logit_diff: number; ablate: number[][];
}
interface InterpData { model: string; layers: number; heads: number; d_model: number; d_head: number; d_mlp: number; vocab: number; ctx: number; params: number; induction: number[][]; prev_token: number[][]; prompts: Prompt[] }

export const ip = { d: null as InterpData | null, p: 0, head: [9, 6] as [number, number], query: -1 };
const P = () => ip.d!.prompts[ip.p];
const show = (s: string) => s.replace(/\n/g, "↵").replace(/ /g, "·");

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

/* logit lens ------------------------------------------------------------------------------------------------- */

export class LensGrid extends AxCanvas {
  private cell: [number, number] | null = null;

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
    return { L, T, left, top, cw, ch: (this.h - top - 4) / L, right, slant, widths };
  }

  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected) return null;
      const { left, top, cw, ch, T } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      let p: { x: number; y: number } | null = null;
      if (id.startsWith("layer:")) p = { x: rc.left + left - 4, y: rc.top + top + ch * (Number(id.slice(6)) + 0.5) };
      else if (id.startsWith("tok:")) {
        const t = Number(id.slice(4));
        const { slant, widths } = this.geom();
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
    this.cv.addEventListener("pointermove", () => {
      const { left, top, cw, ch, L, T } = this.geom();
      const t = Math.floor((this.hover!.x - left) / cw), l = Math.floor((this.hover!.y - top) / ch);
      const inside = t >= 0 && t < T && l >= 0 && l < L;
      this.cell = inside ? [l, t] : null;
      hub.setHover(inside ? `tok:${t}` : null);
    });
    this.cv.addEventListener("pointerleave", () => {
      this.cell = null;
      hub.setHover(null);
    });
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { L, T, left, top, cw, ch, slant } = this.geom();
    const ans = p.answer;
    for (let t = 0; t < T; t++) {
      const lit = hub.isLit(`tok:${t}`);
      const ink = lit ? th.accent : alpha(th.text, t === T - 1 ? 0.95 : 0.6);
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
      this.label(`L${l}`, left - 5, top + l * ch + ch / 2, hub.isLit(`layer:${l}`) ? th.accent : alpha(th.text, 0.55), 7.5, "right");
      for (let t = 0; t < T; t++) {
        const [tok, pr] = p.lens[l][t][0];
        const x = left + t * cw, y = top + l * ch;
        const isAns = t === T - 1 && tok === ans;
        const isNext = t < T - 1 && tok === p.tokens[t + 1];
        const tone = isAns && pr > 0.3 ? th.ok : isNext ? th.s1 : th.s2;
        g.fillStyle = alpha(tone, 0.03 + Math.sqrt(pr) * (isAns || isNext ? 0.75 : 0.28));
        g.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        if (this.cell?.[0] === l && this.cell[1] === t) {
          g.strokeStyle = th.text;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        } else if (hub.isLit(`lens:${l}:${t}`) || hub.isLit(`lens:${l}:${t - T}`)) {
          g.strokeStyle = th.warn;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        }
        if (cw > 22 && ch > 9) {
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
    const hx = this.w - 58;
    this.label("ANSWER RANK", hx, 8, alpha(th.text, 0.45), 7);
    const path = new Path2D();
    p.answer_rank.forEach((r, l) => {
      const x = hx + (1 - Math.log10(r + 1) / 4) * 52;
      const y = top + l * ch + ch / 2;
      l ? path.lineTo(x, y) : path.moveTo(x, y);
      this.label(r === 0 ? "1" : fmt(r + 1), hx + 54, y, r === 0 ? th.ok : alpha(th.text, 0.5), 7, "right");
    });
    this.line(path, th.s1, 1.2, 0.9);
    p.answer_rank.forEach((r, l) => {
      const x = hx + (1 - Math.log10(r + 1) / 4) * 52;
      g.fillStyle = r === 0 ? th.ok : th.void;
      g.strokeStyle = th.ok;
      g.fillRect(x - 2, top + l * ch + ch / 2 - 2, 4, 4);
      g.strokeRect(x - 2, top + l * ch + ch / 2 - 2, 4, 4);
    });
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
    hub.addEventListener("change", () => this.invalidate());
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
    const h = Math.floor((this.hover.x - left) / c), l = Math.floor((this.hover.y - top) / c);
    return l >= 0 && l < L && h >= 0 && h < H ? [l, h] : null;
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

export class PatternView extends AxCanvas {
  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const q = this.rowAt();
      if (q !== ip.query) (ip.query = q), this.invalidate();
      hub.setHover(q >= 0 ? `tok:${q}` : null);
    });
    this.cv.addEventListener("pointerleave", () => ((ip.query = -1), hub.setHover(null), this.invalidate()));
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

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const [l, h] = ip.head;
    const A = p.attn[l][h];
    const { T, left, top, c } = this.geom();
    this.label(`L${l}H${h}`, 0, 8, th.accent, 11, "left", 1, false, 700);
    const ind = ip.d.induction[l][h], prv = ip.d.prev_token[l][h], dla = p.dla[l][h], ab = p.ablate[l][h];
    this.label(`IND ${ind.toFixed(2)}  PREV ${prv.toFixed(2)}  DLA ${dla >= 0 ? "+" : ""}${dla.toFixed(2)}  ABL ${ab >= 0 ? "+" : ""}${ab.toFixed(2)}`, 52, 8, alpha(th.text, 0.6), 7.5);
    for (let k = 0; k < T; k++) {
      g.save();
      g.translate(left + k * c + c / 2 + 3, top - 4);
      g.rotate(-Math.PI / 3);
      this.font(7);
      drawTok(g, p.tokens[k].slice(0, 10), 0, 0, ip.query >= 0 && A[ip.query][k] > 0.2 ? th.accent : alpha(th.text, 0.55), alpha(th.text, 0.2));
      g.restore();
    }
    for (let q = 0; q < T; q++) {
      this.font(7.5);
      drawTok(g, p.tokens[q].slice(0, 11), left - 4, top + q * c + c / 2, q === ip.query ? th.accent : alpha(th.text, 0.6), alpha(th.text, 0.2), "right");
      for (let k = 0; k < T; k++) {
        const x = left + k * c, y = top + q * c;
        if (k > q) {
          g.fillStyle = alpha(th.text, 0.02);
          g.fillRect(x + 0.5, y + 0.5, c - 1, c - 1);
          continue;
        }
        const v = A[q][k];
        g.fillStyle = alpha(th.s1, 0.05 + Math.sqrt(v) * 0.9);
        g.fillRect(x + 0.5, y + 0.5, c - 1, c - 1);
        if (c > 16 && v > 0.1) this.label(v.toFixed(2).slice(1), x + c / 2, y + c / 2, v > 0.5 ? th.void : th.text, 6.5, "center");
      }
    }
    if (ip.query >= 0) {
      g.strokeStyle = th.accent;
      g.strokeRect(left + 0.5, top + ip.query * c + 0.5, (ip.query + 1) * c - 1, c - 1);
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
    const left = 20, top = 14;
    const c = Math.min((this.w - left - 4) / d.heads, (this.h - top - 4) / d.layers);
    return { left, top, c };
  }

  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected || !id.startsWith("head:")) return null;
      const [l, h] = id.slice(5).split(":").map(Number);
      const { left, top, c } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      const p = { x: rc.left + left + h * c + c / 2, y: rc.top + top + l * c + c / 2 };
      return within(this, p) ? p : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const { left, top, c } = this.geom();
      const h = Math.floor((this.hover!.x - left) / c), l = Math.floor((this.hover!.y - top) / c);
      hub.setHover(l >= 0 && l < ip.d!.layers && h >= 0 && h < ip.d!.heads ? `head:${l}:${h}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const { left, top, c } = this.geom();
      const h = Math.floor((this.hover!.x - left) / c), l = Math.floor((this.hover!.y - top) / c);
      if (l < 0 || l >= ip.d!.layers || h < 0 || h >= ip.d!.heads) return;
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
    hub.addEventListener("change", () => this.invalidate());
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
  const toks = stage.querySelector("#ip-toks")!;

  const paintToks = () => {
    const p = P();
    toks.replaceChildren();
    p.tokens.forEach((t, i) => {
      const c = el("span", "ip-tok");
      c.dataset.i = String(i);
      const pr = i < p.tok_prob.length ? p.tok_prob[i] : null;
      const sur = pr == null ? 0 : Math.min(1, -Math.log2(Math.max(pr, 1e-6)) / 14);
      c.style.setProperty("--s", String(sur));
      c.append(tokNode("span", "ip-tok__t", t), el("span", "ip-tok__p", pr == null ? "→" : pr < 0.01 ? "<.01" : pr.toFixed(2).replace(/^0/, "")));
      c.addEventListener("pointerenter", () => hub.setHover(`tok:${i}`));
      c.addEventListener("pointerleave", () => hub.setHover(null));
      toks.append(c);
    });
    const out = el("span", "ip-out");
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
  });

  const run = () => {
    hub.resetFindings();
    analyzer.submit(interpJobs());
  };
  seg.addEventListener("change", () => {
    ip.p = d.prompts.findIndex((p) => p.id === seg.value);
    paintToks();
    changed();
    run();
  });
  paintToks();
  run();
  void setText;
}
