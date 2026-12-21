import { Light, alpha, hideCard, hub, lin, reducedMotion, showCard, type Batch, type Theme } from "../ax";
import { Backdrop } from "./backdrop";
import { ip } from "./interp";

const P = () => ip.d!.prompts[ip.p];
const show = (s: string) => s.replace(/\n/g, "↵").replace(/ /g, "·");
const LOW = -0.56, TOP = 0.6, SEG = 28;
/** Threads draw from this much attention up. */
const MIN = 0.03;

/** Thread shape shared by the shader and the hover test: an arc from the source's stream to the destination's. */
const SHAPE = /* glsl */ `
vec3 thread(float u, float xs, float xt, float y, float dy, float h) {
  float th = (h + 0.5) / 12.0 * 6.2831853, r = sin(3.14159265 * u) * (0.05 + 0.34 * abs(xt - xs));
  return vec3(mix(xs, xt, u), y + dy * u * u * (3.0 - 2.0 * u) + sin(th) * r * 0.22, cos(th) * r + sin(th) * r * 0.35);
}
`;

/**
 * The whole model's attention on the prompt. Tokens stand along the floor and their residual streams rise through
 * the twelve layers. Every head draws a thread from each token it reads to the token it writes, as bright as the
 * attention, and the twelve heads fan around the streams. At the last token the threads take the head's effect on the
 * answer: green toward the answer, orange toward the foil. The selected head's threads burn white. The first token
 * draws most of GPT-2's idle attention, so its threads are dimmed.
 */
export class Loom extends Backdrop {
  protected seat = [0.5, 0.52];
  protected span = [2.5, 1.5];
  protected swayBy = 0.16;
  private gl: { L: Light; threads: Batch; streams: Batch; nodes: Batch } | null = null;
  private key = "";
  private t0 = 0;
  private sel: number[] = [0, 0];
  private on = new Float32Array(144);

  protected setupScene() {
    this.yaw = -0.42;
    this.pitch = 0.2;
    this.dist = 3.4;
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const h = this.hit();
      hub.setHover(h ? `head:${h[0]}:${h[1]}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    let down = [0, 0];
    this.cv.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    this.cv.addEventListener("click", (e) => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const h = this.hit();
      if (h) hub.select([`head:${h[0]}:${h[1]}`]);
    });
  }

  private x(t: number) {
    const n = P().tokens.length;
    return n < 2 ? 0 : (t / (n - 1) - 0.5) * 2.1;
  }

  private y(l: number) {
    return LOW + ((l + 0.5) / 12) * (TOP - LOW);
  }

  private at(u: number, s: number, t: number, l: number, h: number): [number, number, number] {
    const xs = this.x(s), xt = this.x(t), th = ((h + 0.5) / 12) * Math.PI * 2, r = Math.sin(Math.PI * u) * (0.05 + 0.34 * Math.abs(xt - xs));
    return [xs + (xt - xs) * u, this.y(l) + ((TOP - LOW) / 12) * 0.7 * u * u * (3 - 2 * u) + Math.sin(th) * r * 0.22, Math.cos(th) * r + Math.sin(th) * r * 0.35];
  }

  /** The head whose thread runs nearest under the pointer, within 6 px, with the token it writes and the one it reads. */
  private hit(): [number, number, number, number] | null {
    const m = this.hover;
    if (!m || this.dragging || !ip.d || !this.inWindow(m.x, m.y)) return null;
    this.cam();
    const p = P(), T = p.tokens.length;
    let best = 36, out: [number, number, number, number] | null = null;
    for (let l = 0; l < 12; l++)
      for (let h = 0; h < 12; h++)
        for (let t = 1; t < T; t++)
          for (let s = 1; s < t; s++) {
            if (p.attn[l][h][t][s] < 0.2) continue;
            for (let k = 1; k < 8; k++) {
              const [x, y, z] = this.at(k / 8, s, t, l, h);
              this.pr(x, y, z);
              const d = (this.px - m.x) ** 2 + (this.py - m.y) ** 2;
              if (d < best) (best = d), (out = [l, h, t, s]);
            }
          }
    return out;
  }

  private build(L: Light) {
    const G = this.gl?.L === L ? this.gl : { L, threads: L.batch([4, 4], true), streams: L.batch([4], true), nodes: L.batch([4, 3]) };
    this.gl = G;
    const p = P(), T = p.tokens.length, last = T - 1, v: number[] = [], st: number[] = [], nd: number[] = [];
    let top = 0;
    for (const row of p.dla) for (const d of row) top = Math.max(top, Math.abs(d));
    for (let l = 0; l < 12; l++)
      for (let h = 0; h < 12; h++)
        for (let t = 1; t < T; t++)
          for (let s = 0; s < t; s++) {
            const a = p.attn[l][h][t][s];
            if (a < MIN) continue;
            v.push(this.x(s), this.x(t), this.y(l), h, a * (s ? 1 : 0.16), l, t === last ? p.dla[l][h] / top : 0, Math.random());
          }
    let rm = 0;
    for (const row of p.resid) for (const r of row) rm = Math.max(rm, Math.log(1 + r));
    for (let t = 0; t < T; t++)
      for (let l = 0; l < 12; l++) {
        const res = p.resid[l + 1]?.[t] ?? p.resid[l]?.[t] ?? 0;
        st.push(this.x(t), l, Math.log(1 + res) / rm, t === last ? 1 : 0);
        const [w, pr] = p.lens[l][t][0], ans = t === last && w === p.answer ? 1 : t === last && w === p.foil ? 2 : 0;
        nd.push(this.x(t), this.y(l), 0, l, pr, ans, t === last ? 1 : 0);
      }
    L.fill(G.threads, v, true);
    L.fill(G.streams, st, true);
    L.fill(G.nodes, nd, true);
    return G;
  }

  protected draw(th: Theme) {
    if (!ip.d) return;
    const L = this.light();
    if (!L) return;
    const key = `${ip.p}`;
    if (key !== this.key || this.gl?.L !== L) (this.key = key), (this.t0 = this.now), this.build(L);
    const grow = reducedMotion.matches ? 13 : Math.min(13, ((this.now - this.t0) / 1500) * 13);
    // the heads lit from any view burn, or the selected one when none is
    this.on.fill(0);
    let any = false;
    for (let i = 0; i < 144; i++) if (hub.isLit(`head:${(i / 12) | 0}:${i % 12}`)) (this.on[i] = 1), any || (this.sel = [(i / 12) | 0, i % 12]), (any = true);
    if (!any) (this.sel = ip.head), (this.on[ip.head[0] * 12 + ip.head[1]] = 1);
    this.swaying(() => {
      const [ox, oy] = this.origin();
      L.render(this.g, this.w, this.h, this.dpr, this.lightCam(ox, oy), this.t, () => this.scene(L, th, grow), { bloom: 0.42, knee: 0.6, exposure: 0.8, grain: 0.02, fringe: 1.5 });
      this.type(th);
    });
    const h = this.hit();
    if (!h) return hideCard(this);
    const [l, hd, t, s] = h, p = P(), rc = this.cv.getBoundingClientRect();
    showCard(this, {
      tone: th.text, chip: `L${l}H${hd}`, right: `${(p.attn[l][hd][t][s] * 100).toFixed(1)}%`, title: `${show(p.tokens[t])} reads ${show(p.tokens[s])}`,
      rows: [["ATTRIBUTION", p.dla[l][hd].toFixed(3)], ["ABLATION", p.ablate[l][hd].toFixed(3)], ["INDUCTION", ip.d.induction[l][hd].toFixed(2)]],
    }, rc.left + this.hover!.x, rc.top + this.hover!.y);
  }

  private scene(L: Light, th: Theme, grow: number) {
    const G = this.gl!, ice = lin(th.s3), ink = lin(th.text), ok = lin(th.ok), foil = lin(th.s4);
    let gl = L.gl;
    const tones = (P: ReturnType<Light["program"]>) => {
      gl = L.use(P);
      gl.uniform3f(P.u("uIce"), ...ice);
      gl.uniform3f(P.u("uInk"), ...ink);
      gl.uniform3f(P.u("uOk"), ...ok);
      gl.uniform3f(P.u("uFoil"), ...foil);
      gl.uniform1f(P.u("uGrow"), grow);
      gl.uniform2f(P.u("uSel"), this.sel[0], this.sel[1]);
      gl.uniform1fv(P.u("uOn"), this.on);
    };
    const T = /* glsl */ `uniform vec3 uIce, uInk, uOk, uFoil; uniform float uGrow; uniform vec2 uSel; const float LOW = ${LOW}, TOP = ${TOP}, STEP = ${((TOP - LOW) / 12).toFixed(6)};`;
    this.motes(L, th, 0.4);

    /* a plate per layer, felt more than seen */
    tones(L.program("loom.plate", T + /* glsl */ `
      out vec2 q; flat out float l;
      void main() {
        int k = gl_VertexID % 6; l = float(gl_VertexID / 6); q = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
        gl_Position = clipOf(viewOf(vec3(q.x * 1.16, LOW + (l + 0.5) * STEP, q.y * 0.5)));
      }`, T + /* glsl */ `
      in vec2 q; flat in float l; out vec4 o;
      void main() {
        vec2 e = 1.0 - abs(q), w = fwidth(q); float edge = max(1.0 - smoothstep(0.0, w.x * 1.3, e.x), 1.0 - smoothstep(0.0, w.y * 1.3, e.y));
        float on = step(l, uGrow), sel = step(abs(l - uSel.x), 0.1);
        o = vec4((uIce * (0.0025 + 0.03 * edge) + uInk * sel * (0.006 + 0.09 * edge)) * on, 0.0);
      }`));
    L.depth("off");
    L.blend("add");
    L.drawCount(72);

    /* residual streams */
    tones(L.program("loom.stream", T + /* glsl */ `
      layout(location=0) in vec4 aS; out float side, v, amp, last; flat out float l;
      void main() {
        l = aS.y; float up = float(gl_VertexID >> 1), s = float(gl_VertexID & 1) * 2.0 - 1.0; amp = aS.z; last = aS.w; v = up; side = s;
        vec4 c = clipOf(viewOf(vec3(aS.x, LOW + (l + up) * STEP, 0.0))); c.x += s * (1.0 + 4.5 * aS.z * aS.z) / uView.x * 2.0 * c.w; gl_Position = c;
      }`, T + /* glsl */ `
      in float side, v, amp, last; flat in float l; out vec4 o;
      void main() {
        float x = abs(side), g = exp(-x * x * 5.0), y = l + v, on = smoothstep(uGrow + 0.2, uGrow - 0.2, y), head = exp(-abs(y - uGrow) * 3.0) * step(uGrow, 12.5);
        float run = pow(fract(y / 12.0 - uTime * 0.09 + last * 0.3), 14.0);
        o = vec4((mix(uIce, uInk, 0.25 + 0.5 * last) * g * (0.03 + 0.12 * amp + run * 0.4) * (0.7 + 0.8 * last) ) * on + uInk * g * head, 0.0);
      }`));
    L.drawQuads(G.streams);

    /* threads */
    const tp = L.program("loom.thread", T + SHAPE + /* glsl */ `
      uniform float uOn[144];
      layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; out float u, side; flat out vec4 k; flat out float sel;
      void main() {
        u = float(gl_VertexID >> 1) / ${SEG}.0; float s = float(gl_VertexID & 1) * 2.0 - 1.0; side = s;
        sel = uOn[int(aB.y + 0.5) * 12 + int(aA.w + 0.5)]; k = vec4(aB.x, aB.z, aB.w, aB.y);
        float dy = STEP * 0.7;
        vec4 a = clipOf(viewOf(thread(u, aA.x, aA.y, aA.z, dy, aA.w))), b = clipOf(viewOf(thread(u + 0.01, aA.x, aA.y, aA.z, dy, aA.w)));
        vec2 d = normalize((b.xy / b.w - a.xy / a.w) * uView.xy + 1e-6);
        float hw = (0.55 + 0.9 * aB.x + 0.9 * sel) + 0.5;
        a.xy += vec2(-d.y, d.x) * s * hw / uView.xy * 2.0 * a.w; gl_Position = a;
      }`, T + /* glsl */ `
      in float u, side; flat in vec4 k; flat in float sel; out vec4 o;
      void main() {
        float line = smoothstep(1.0, 0.25, abs(side)), a = k.x, on = step(k.w, uGrow - 0.6);
        float ph = fract(u - uTime * 0.22 + k.z * 7.0), pulse = pow(ph, 10.0) * a;
        float far = mix(0.45, 1.0, u);
        vec3 c = mix(uIce, uInk, 0.18) * (0.003 + 0.085 * a * a * a + pulse * 0.3);
        float e = abs(k.y); c += (k.y > 0.0 ? uOk : uFoil) * e * (0.18 + 0.95 * a) * (0.6 + 1.6 * pulse);
        c = mix(c, uInk * (0.02 + 0.42 * a + 1.1 * pulse), sel);
        o = vec4(c * line * far * on, 0.0);
      }`);
    tones(tp);
    gl.bindVertexArray(G.threads.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2, G.threads.n);

    /* what each stream would say at each layer: the lens's top probability */
    tones(L.program("loom.node", T + /* glsl */ `
      layout(location=0) in vec4 aP; layout(location=1) in vec3 aV; out vec3 v; out float on;
      void main() { gl_Position = clipOf(viewOf(aP.xyz)); v = aV; on = step(aP.w, uGrow - 0.5); gl_PointSize = (2.5 + 13.0 * sqrt(aV.x)) * uView.z; }`, T + /* glsl */ `
      in vec3 v; in float on; out vec4 o;
      void main() {
        vec2 p = abs(gl_PointCoord - 0.5) * 2.0; float r = p.x + p.y, w = fwidth(r) * 1.2;
        float ring = smoothstep(1.0, 1.0 - w, r) * smoothstep(0.62 - w, 0.62, r), core = smoothstep(0.34 + w, 0.34, r);
        vec3 c = v.y > 1.5 ? uFoil : v.y > 0.5 ? uOk * 1.3 : mix(uIce, uInk, 0.6);
        o = vec4(c * (ring * (0.09 + 0.3 * v.x) + core * (0.14 + 0.8 * v.x)) * on * (0.55 + v.z * 0.8), 0.0);
      }`));
    L.drawPoints(G.nodes);
  }

  private type(th: Theme) {
    const p = P(), T = p.tokens.length, g = this.g;
    const every = Math.ceil(T / 16);
    p.tokens.forEach((t, i) => {
      const on = hub.isLit(`tok:${i}`);
      if (i % every && !on && i !== T - 1) return;
      this.pr(this.x(i), LOW, 0);
      if (!this.inWindow(this.px, this.py)) return;
      g.save();
      g.translate(this.px, this.py + 8);
      g.rotate(0.6);
      this.label(show(t), 0, 0, on ? th.accent : th.text, 7.5, "left", on ? 1 : 0.7);
      g.restore();
    });
    for (let l = 0; l < 12; l++) {
      this.pr(-1.16, this.y(l), 0.5);
      if (this.inWindow(this.px - 20, this.py)) this.label(`L${l}`, this.px - 5, this.py, l === this.sel[0] ? th.accent : th.text, 6.5, "right", l === this.sel[0] ? 1 : 0.4, true, l === this.sel[0] ? 700 : 500);
    }
    // the answer over the last stream
    this.pr(this.x(T - 1), TOP, 0);
    const [w, v] = p.top[0], c = w === p.answer ? th.ok : w === p.foil ? th.s4 : th.text;
    this.hair(this.px, this.py - 2, this.px, this.py - 14, c, 0.8);
    this.label(show(w), this.px, this.py - 31, c, 13, "center", 1, false, 600);
    this.label(`${(v * 100).toFixed(1)}%`, this.px, this.py - 19, alpha(c, 0.8), 7, "center");
    const [l, t] = this.clear;
    this.label(`L${this.sel[0]}H${this.sel[1]}`, l + 10, t + 10, th.text, 8, "left", 0.9, true, 700);
    this.label(`${this.gl!.threads.n.toLocaleString("en")} THREADS`, l + 10, t + 21, th.text, 6.5, "left", 0.45);
  }

  state(): [string, string][] {
    const h = this.hit();
    return [...super.state().slice(0, 3), ...(h ? ([["HEAD", `L${h[0]}H${h[1]}`]] as [string, string][]) : [])];
  }
}
