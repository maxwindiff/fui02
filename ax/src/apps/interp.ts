import { AxCanvas, alpha, el, fmt, setText, type Theme } from "../ax";
import { hub, within, type Finding } from "./hub";
import type { AxAnalyst, Job } from "./analyst";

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

function changed() {
  for (const n of document.querySelectorAll("ip-lens, ip-thumbs, ip-pattern, ip-grid, ip-scatter")) (n as AxCanvas).invalidate();
}

/* logit lens ------------------------------------------------------------------------------------------------- */

export class LensGrid extends AxCanvas {
  private geom() {
    const p = P();
    const L = ip.d!.layers, T = p.tokens.length;
    const left = 30, top = 18, right = 64;
    return { L, T, left, top, cw: (this.w - left - right) / T, ch: (this.h - top - 4) / L, right };
  }

  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!ip.d || !this.isConnected) return null;
      const { left, top, cw, ch, T } = this.geom();
      const rc = this.cv.getBoundingClientRect();
      let p: { x: number; y: number } | null = null;
      if (id.startsWith("layer:")) p = { x: rc.left + left - 4, y: rc.top + top + ch * (Number(id.slice(6)) + 0.5) };
      else if (id.startsWith("tok:")) p = { x: rc.left + left + cw * (Number(id.slice(4)) + 0.5), y: rc.top + top - 6 };
      else if (id.startsWith("lens:")) {
        const [l, t] = id.slice(5).split(":").map(Number);
        p = { x: rc.left + left + cw * ((t < 0 ? T + t : t) + 0.5), y: rc.top + top + ch * (l + 0.5) };
      }
      return p && within(this, p) ? p : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const { left, top, cw, ch, L, T } = this.geom();
      const t = Math.floor((this.hover!.x - left) / cw), l = Math.floor((this.hover!.y - top) / ch);
      hub.setHover(t >= 0 && t < T && l >= 0 && l < L ? `tok:${t}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const g = this.g;
    const p = P();
    const { L, T, left, top, cw, ch } = this.geom();
    const ans = p.answer;
    for (let t = 0; t < T; t++) {
      const lit = hub.isLit(`tok:${t}`);
      g.save();
      g.beginPath();
      g.rect(left + t * cw, 0, cw - 1, top);
      g.clip();
      this.label(show(p.tokens[t]), left + t * cw + 2, 8, lit ? th.accent : alpha(th.text, t === T - 1 ? 0.95 : 0.6), 7.5);
      g.restore();
    }
    for (let l = 0; l < L; l++) {
      this.label(`L${l}`, left - 5, top + l * ch + ch / 2, hub.isLit(`layer:${l}`) ? th.accent : alpha(th.text, 0.55), 7.5, "right");
      for (let t = 0; t < T; t++) {
        const [tok, pr] = p.lens[l][t][0];
        const x = left + t * cw, y = top + l * ch;
        const isAns = t === T - 1 && tok === ans;
        const isNext = t < T - 1 && tok === p.tokens[t + 1];
        const tone = isAns ? th.ok : isNext ? th.s1 : th.s3;
        g.fillStyle = alpha(tone, 0.04 + Math.sqrt(pr) * (isAns || isNext ? 0.75 : 0.35));
        g.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        if (hub.isLit(`lens:${l}:${t}`) || hub.isLit(`lens:${l}:${t - T}`)) {
          g.strokeStyle = th.warn;
          g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        }
        if (cw > 22 && ch > 9) {
          g.save();
          g.beginPath();
          g.rect(x + 1, y, cw - 2, ch);
          g.clip();
          this.label(show(tok), x + 2, y + ch / 2, pr > 0.3 ? th.text : alpha(th.text, 0.55), 7);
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
    this.line(path, th.ok, 1.2, 0.9);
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
      this.label(show(p.tokens[k]).slice(0, 10), 0, 0, ip.query >= 0 && A[ip.query][k] > 0.2 ? th.accent : alpha(th.text, 0.55), 7);
      g.restore();
    }
    for (let q = 0; q < T; q++) {
      this.label(show(p.tokens[q]).slice(0, 11), left - 4, top + q * c + c / 2, q === ip.query ? th.accent : alpha(th.text, 0.6), 7.5, "right");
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
  const jobs: Job[] = [];

  jobs.push({
    id: "induct", label: "Induction head scan", reads: "16 × 40 random tokens ×2 › attn to i−39", min: 1.1,
    run: function* () {
      const heads = all.filter(([l, h]) => d.induction[l][h] > 0.4).sort((a, b) => d.induction[b[0]][b[1]] - d.induction[a[0]][a[1]]);
      yield 0.5;
      const ind = d.prompts.find((x) => x.id === "induct")!;
      const hurt = heads.filter(([l, h]) => ind.ablate[l][h] < -0.3);
      return [{
        id: "induct", job: "induct", severity: "info", confidence: 0.9, title: `${heads.length} induction heads`, metric: `${d.induction[heads[0][0]][heads[0][1]].toFixed(2)}`,
        detail: `${heads.slice(0, 6).map(name).join(", ")} put most of their attention on the token after the previous occurrence of the current token. On the repeated-text prompt, ablating ${hurt.length ? hurt.slice(0, 3).map(name).join(", ") : "any single one"} ${hurt.length ? "lowers" : "barely changes"} the logit difference, so the circuit is ${hurt.length > 2 ? "spread over several heads" : "redundant"}.`,
        evidence: heads.slice(0, 8).map(hid), focus: hid(heads[0]),
      }];
    },
  });

  jobs.push({
    id: "prev", label: "Previous-token heads", reads: "attn diagonal −1 › mean over batch", min: 0.7,
    run: function* () {
      const heads = all.filter(([l, h]) => d.prev_token[l][h] > 0.4).sort((a, b) => d.prev_token[b[0]][b[1]] - d.prev_token[a[0]][a[1]]);
      yield 0.6;
      if (!heads.length) return [];
      return [{
        id: "prev", job: "prev", severity: "info", confidence: 0.88, title: "Previous-token heads feed induction", metric: d.prev_token[heads[0][0]][heads[0][1]].toFixed(2),
        detail: `${heads.map(name).join(", ")} attend to the previous token. They sit in layers ${[...new Set(heads.map(([l]) => l))].join(", ")}, before the earliest induction heads, which matches the usual two-step induction circuit.`,
        evidence: heads.map(hid),
      }];
    },
  });

  jobs.push({
    id: "dla", label: "Direct logit attribution", reads: `${p.id} › head out · LN_f · (W_U[a] − W_U[b])`, min: 1,
    run: function* () {
      const s = all.map((x) => [x, p.dla[x[0]][x[1]]] as const).sort((a, b) => b[1] - a[1]);
      yield 0.6;
      const pos = s.slice(0, 3), neg = s.slice(-2).reverse();
      const out: Finding[] = [{
        id: "dla:pos", job: "dla", severity: "info", confidence: 0.85, title: `Heads that write ${show(p.answer).replace(/·/g, "")}`, metric: `+${pos[0][1].toFixed(2)}`,
        detail: `On "${p.text.slice(-40)}", ${pos.map(([x, v]) => `${name(x)} +${v.toFixed(2)}`).join(", ")} push the answer over the foil directly through the unembedding. The model's logit difference is ${p.logit_diff.toFixed(2)}.`,
        evidence: pos.map(([x]) => hid(x)), focus: hid(pos[0][0]),
      }];
      if (neg[0][1] < -0.2)
        out.push({
          id: "dla:neg", job: "dla", severity: "warn", confidence: 0.75, title: "Heads that argue against it", metric: neg[0][1].toFixed(2),
          detail: `${neg.map(([x, v]) => `${name(x)} ${v.toFixed(2)}`).join(", ")} write the foil, partly cancelling the heads above. Late heads with this sign often copy whatever token the earlier heads attend to.`,
          evidence: neg.map(([x]) => hid(x)),
        });
      return out;
    },
  });

  jobs.push({
    id: "ablate", label: "Mean-ablation sweep", reads: `${p.id} › 144 runs › Δ logit diff`, min: 1.3,
    run: function* () {
      const s = all.map((x) => [x, p.ablate[x[0]][x[1]]] as const).sort((a, b) => a[1] - b[1]);
      for (let i = 0; i < 10; i++) yield i / 10;
      const crit = s.slice(0, 4).filter(([, v]) => v < -0.15);
      const dlaTop = new Set(all.sort((a, b) => p.dla[b[0]][b[1]] - p.dla[a[0]][a[1]]).slice(0, 5).map(name));
      const overlap = crit.filter(([x]) => dlaTop.has(name(x)));
      if (!crit.length) return [];
      return [{
        id: "ablate", job: "ablate", severity: crit[0][1] < -1 ? "warn" : "info", confidence: 0.82, title: "Heads the answer depends on", metric: crit[0][1].toFixed(2),
        detail: `Replacing ${crit.map(([x, v]) => `${name(x)} (${v.toFixed(2)})`).join(", ")} with its mean output costs the most logit difference. ${overlap.length ? `${overlap.map(([x]) => name(x)).join(", ")} also lead the direct attribution, so they act on the output directly.` : "None of them lead the direct attribution, so they act through later heads."}`,
        evidence: crit.map(([x]) => hid(x)),
      }];
    },
  });

  jobs.push({
    id: "emerge", label: "Answer emergence", reads: "logit lens › rank of answer per layer", min: 0.8,
    run: function* () {
      const first10 = p.answer_rank.findIndex((r) => r < 10);
      const first1 = p.answer_rank.findIndex((r) => r === 0);
      yield 0.5;
      const last = p.answer_rank[p.answer_rank.length - 1];
      return [{
        id: "emerge", job: "emerge", severity: last > 0 ? "warn" : "info", confidence: 0.9, title: first1 >= 0 ? `Answer appears at layer ${first1}` : "Answer never reaches top-1", metric: first10 >= 0 ? `L${first10}` : "—",
        detail: `Read through the final norm and unembedding, ${show(p.answer).replace(/·/g, "")} enters the top 10 after layer ${first10} and ${first1 >= 0 ? `becomes the top token after layer ${first1}` : "never becomes the top token"}. ${last > 0 ? `The last layer pushes it back to rank ${last + 1}; the final output still ranks it ${p.top.findIndex(([t]) => t === p.answer) + 1}.` : ""}`,
        evidence: [first10, first1].filter((x) => x >= 0).map((l) => `lens:${l}:-1`).concat(first1 >= 0 ? [`layer:${first1}`] : []),
      }];
    },
  });

  jobs.push({
    id: "conf", label: "Calibration check", reads: "final softmax › top-10 › answer vs foil", min: 0.6,
    run: function* () {
      yield 0.5;
      const pa = p.top.find(([t]) => t === p.answer)?.[1] ?? 0;
      const pf = p.top.find(([t]) => t === p.foil)?.[1] ?? 0;
      if (pa > 0.3) return [];
      return [{
        id: "conf", job: "conf", severity: "warn", confidence: 0.8, title: "Low-confidence prediction", metric: `${(pa * 100).toFixed(1)}%`,
        detail: `The model gives ${show(p.answer).replace(/·/g, "")} ${(pa * 100).toFixed(1)}% and ${show(p.foil).replace(/·/g, "")} ${(pf * 100).toFixed(1)}%. The top ten hold ${(p.top.reduce((a, [, v]) => a + v, 0) * 100).toFixed(0)}% of the mass, so the recall is spread over many cities.`,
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

export function mountInterp(stage: HTMLElement, ctx: HTMLElement, analyst: AxAnalyst) {
  const d = ip.d!;
  stage.innerHTML = `
  <ax-split id="ip-main" dir="row" sizes="76,24">
    <ax-split id="ip-left" dir="col" sizes="11,52,37">
      <ax-panel code="I1" title="Prompt" sub="Tokens">
        <ax-segment slot="head" id="ip-prompt"></ax-segment>
        <div class="ip-toks" id="ip-toks"></div>
      </ax-panel>
      <ax-split id="ip-mid" dir="row" sizes="50,30,20">
        <ax-panel code="I2" title="Logit" sub="Lens" foldable>
          <ax-lineage slot="head" chain="resid post › LN_f › W_U › top-1"></ax-lineage>
          <ip-lens class="fill"></ip-lens>
        </ax-panel>
        <ax-panel code="I3" title="Attention" sub="All heads" foldable stacked>
          <span slot="meta" class="t5">12 × 12 · CAUSAL</span>
          <ip-thumbs class="fill"></ip-thumbs>
        </ax-panel>
        <ax-panel code="I4" title="Head" sub="Scores" foldable>
          <ip-scatter class="fill"></ip-scatter>
        </ax-panel>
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
    </ax-split>
    <ax-panel code="AN" title="Analyst" sub="Findings" id="ip-an"></ax-panel>
  </ax-split>`;
  (stage.querySelector("#ip-an") as any).body.append(analyst);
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
      c.append(el("span", "ip-tok__t", show(t)), el("span", "ip-tok__p", pr == null ? "→" : pr < 0.01 ? "<.01" : pr.toFixed(2).replace(/^0/, "")));
      c.addEventListener("pointerenter", () => hub.setHover(`tok:${i}`));
      c.addEventListener("pointerleave", () => hub.setHover(null));
      toks.append(c);
    });
    const out = el("span", "ip-out");
    out.append(el("span", "ip-out__k", "NEXT"));
    p.top.slice(0, 5).forEach(([t, v]) => {
      const c = el("span", `ip-out__c${t === p.answer ? " is-ans" : t === p.foil ? " is-foil" : ""}`);
      c.append(el("b", "", show(t)), document.createTextNode(` ${(v * 100).toFixed(1)}%`));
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
    analyst.submit(interpJobs());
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
