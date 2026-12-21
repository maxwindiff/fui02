import { Light, alpha, hideCard, hub, lin, sevTone, showCard, type Batch, type Rgb, type Spot, type Theme } from "../ax";
import { Backdrop } from "./backdrop";
import { CAUSE_TONE, EVERY, Fade, N, RACKS, S, cur, getFleet, gpuCard, rackPool } from "./fleet";
import { hoverStep, hubChanged, run } from "./train";

const SEG = 80, HALF = 2.3;
/** How far the pods' ribbons wind around the tube over one step, in radians. */
const TWIST = 3.3;
/** Where each phase ends along the step, as a share of its length. The all-reduce releases at `FREE`. */
const D1 = 0.1, F1 = 0.34, B1 = 0.7, FREE = 0.84;
const PHASES: [string, number][] = [["DATA", 0], ["FORWARD", D1], ["BACKWARD", F1], ["ALL-REDUCE", B1], ["OPTIMIZER", FREE]];
const RAD = 0.4, REACH = 0.5, GAIN = 4.2;
/** Seconds that a front of light takes from the start of the step to its end. */
const PERIOD = 6;

const ss = (a: number, b: number, x: number) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** The strand's shape, shared by the shader and `at()`. `e` is the GPU's data, compute and network excess. */
const SHAPE = /* glsl */ `
float late(float t, vec3 e) {
  return (e.x * smoothstep(0.0, ${D1}, t) + e.y * smoothstep(${D1}, ${B1}, t)) * (1.0 - smoothstep(${B1}, ${FREE}, t))
    + e.z * smoothstep(${B1}, ${FREE - 0.03}, t) * (1.0 - smoothstep(${FREE}, 0.97, t));
}
float tube(float t) {
  float pinch = smoothstep(${F1 + 0.12}, ${FREE}, t) * (1.0 - smoothstep(${FREE}, 1.04, t));
  return ${RAD} * (0.22 + 0.78 * smoothstep(-0.06, 0.40, t)) * (1.0 - 0.88 * pinch);
}
float splay(float l) { return l > 0.0 ? ${REACH} * (1.0 - exp(-l * ${(GAIN / REACH).toFixed(3)})) : l * ${GAIN}; }
`;

/**
 * The fleet's step as light. Each of the 4,096 GPUs is a strand that runs from the start of the step on the left to
 * its end on the right, and the strands wind around a tube with the pods side by side. A GPU that runs late bends
 * away from the tube by its excess, in its cause's ink, from the phase that held it up. Every GPU has to wait for the
 * slowest one in the all-reduce, so all strands meet there. Fronts of light run along the strands, and a late GPU's
 * front trails the others until they meet.
 */
export class FleetFlow extends Backdrop {
  protected seat = [0.47, 0.52];
  protected span = [3.0, 1.42];
  protected swayBy = 0.12;
  private gl: { L: Light; strands: Batch; tex: WebGLTexture | null } | null = null;
  private e = new Float32Array(N * 4);
  private fade = new Fade(this, 0.28);
  private tagS = new Map<number, { a: number; ink: string; note: string; lit: boolean }>();
  /** Each rack's slowest GPU in the sample. */
  private who = new Uint16Array(RACKS);

  protected setupScene() {
    this.yaw = -0.5;
    this.pitch = 0.14;
    this.dist = 3.6;
    const changed = hubChanged(["rack:", "pod:"], true);
    this.listen(hub, "change", () => changed() && this.invalidate());
    hub.anchor((id) => {
      if (!run.d || !this.isConnected || this.hidden || !id.startsWith("rack:")) return null;
      this.cam();
      const r = Number(id.slice(5)), rc = this.cv.getBoundingClientRect();
      this.peak(r);
      if (!this.inWindow(this.px, this.py)) return null;
      return { x: rc.left + this.px, y: rc.top + this.py, w: 10, h: 10, kind: "object" } as Spot;
    });
    this.cv.addEventListener("pointermove", () => {
      const g = this.hit();
      hub.setHover(g != null ? `rack:${g >> 5}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    let down = [0, 0];
    this.cv.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    this.cv.addEventListener("click", (e) => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const g = this.hit();
      if (g != null) hub.select([`rack:${g >> 5}`]);
    });
  }

  private sample() {
    return Math.max(0, Math.min(cur(), Math.floor((hoverStep() ?? run.cursor) / EVERY)));
  }

  private angle(g: number) {
    return (((g >> 9) + 0.24 + 0.52 * ((g & 511) / 512)) / 8) * Math.PI * 2;
  }

  /** Projects GPU `g`'s strand at `t` along the step. */
  private at(g: number, t: number) {
    const o = g * 4, e = this.e;
    const l = (e[o] * ss(0, D1, t) + e[o + 1] * ss(D1, B1, t)) * (1 - ss(B1, FREE, t)) + e[o + 2] * ss(B1, FREE - 0.03, t) * (1 - ss(FREE, 0.97, t));
    const pinch = ss(F1 + 0.12, FREE, t) * (1 - ss(FREE, 1.04, t));
    const r = RAD * (0.22 + 0.78 * ss(-0.06, 0.4, t)) * (1 - 0.88 * pinch) + (l > 0 ? REACH * (1 - Math.exp((-l * GAIN) / REACH)) : l * GAIN);
    const a = this.angle(g) + this.t * 0.05 + t * TWIST;
    this.pr((t * 2 - 1) * HALF, Math.sin(a) * r, Math.cos(a) * r);
  }

  /** Projects the point where rack `r`'s slowest GPU strays furthest. */
  private peak(r: number) {
    const g = this.who[r], o = g * 4, e = this.e;
    this.at(g, e[o + 2] > e[o] && e[o + 2] > e[o + 1] ? FREE - 0.03 : e[o] > e[o + 1] ? 0.22 : B1);
  }

  /** The late GPU whose strand runs nearest under the pointer, or the nearest rack's slowest GPU. */
  private hit(): number | null {
    const m = this.hover;
    if (!m || this.dragging || !run.d || !this.inWindow(m.x, m.y)) return null;
    this.cam();
    let best = 100, out: number | null = null;
    for (let r = 0; r < RACKS; r++) {
      const g = this.who[r], o = g * 4, hot = Math.max(this.e[o], this.e[o + 1], this.e[o + 2]) > 0.03;
      for (let k = 1; k < 24; k++) {
        this.at(g, k / 24);
        const d = ((this.px - m.x) ** 2 + (this.py - m.y) ** 2) * (hot ? 0.3 : 1);
        if (d < best) (best = d), (out = g);
      }
    }
    return out;
  }

  private build(L: Light) {
    const strands = L.batch([4], true), v = new Float32Array(N * 4);
    for (let g = 0; g < N; g++) v.set([g, this.angle(g), Math.random(), Math.random()], g * 4);
    L.fill(strands, v, true);
    return (this.gl = { L, strands, tex: null });
  }

  protected draw(th: Theme) {
    if (!run.d) return;
    const L = this.light();
    if (!L) return;
    const s = this.sample(), G = this.gl?.L === L ? this.gl : this.build(L), f = getFleet(), p = rackPool();
    this.fade.begin();
    for (let g = 0; g < N; g++) {
      const i = (s * N + g) * 3, o = g * 4;
      for (let k = 0; k < 3; k++) this.e[o + k] = this.fade.to(this.e[o + k], f.exc[i + k]);
    }
    for (let r = 0; r < RACKS; r++) this.who[r] = p.who[r * S + s];
    G.tex = L.data(G.tex, 64, 64, 4, this.e);
    this.swaying(() => {
      const [ox, oy] = this.origin();
      L.render(this.g, this.w, this.h, this.dpr, this.lightCam(ox, oy), this.t, () => this.scene(L, G, th), { bloom: 0.55, knee: 0.5, exposure: 1, grain: 0.02, fringe: 1.5 });
      this.type(th, s);
    });
    this.fade.end();
    const g = this.hit();
    if (g == null) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, g, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }

  private scene(L: Light, G: NonNullable<FleetFlow["gl"]>, th: Theme) {
    const ink = lin(th.text), ice = lin(th.s3), tones = new Float32Array(CAUSE_TONE.flatMap((k) => lin(th[k] as string)));
    const lit = new Float32Array(RACKS);
    let any = 0;
    for (let r = 0; r < RACKS; r++) if ((lit[r] = hub.isLit(`rack:${r}`) ? 1 : 0)) any = 1;
    const use = (P: ReturnType<Light["program"]>) => {
      const gl = L.use(P);
      gl.uniform3f(P.u("uInk"), ...(ink as Rgb));
      gl.uniform3f(P.u("uIce"), ...(ice as Rgb));
      return gl;
    };
    L.depth("off");
    this.motes(L, th, 0.22);

    /* a gate at each phase, and circles at 5 and 10% late where the all-reduce starts */
    use(L.program("flow.gate", `const float AT[5] = float[5](0.0, ${D1}, ${F1}, ${B1}, ${FREE});` + SHAPE + /* glsl */ `
      out vec2 q; flat out float r0, late_;
      void main() {
        int k = gl_VertexID % 6; q = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
        float t = AT[gl_VertexID / 6]; r0 = tube(t); late_ = gl_VertexID / 6 == 3 ? 1.0 : 0.0;
        gl_Position = clipOf(viewOf(vec3((t * 2.0 - 1.0) * ${HALF}, q.y, q.x)));
      }`, SHAPE + /* glsl */ `
      in vec2 q; flat in float r0, late_; out vec4 o; uniform vec3 uIce, uInk;
      float ring(float r, float at, float w) { float a = fwidth(r); return 1.0 - smoothstep(w, w + a * 1.2, abs(r - at)); }
      void main() {
        float r = length(q), a = atan(q.y, q.x), t = a / 6.2831853 + uTime * 0.004;
        float c = ring(r, r0 + 0.05, 0.0) * 0.07;
        c += late_ * (ring(r, r0 + splay(0.05), 0.0) * 0.05 * step(0.5, fract(t * 90.0)) + ring(r, r0 + splay(0.10), 0.0) * 0.08 * step(0.35, fract(t * 24.0)));
        
        o = vec4(mix(uIce, uInk, 0.35) * c, 0.0);
      }`));
    L.blend("add");
    L.drawCount(30);

    /* strands */
    const P = L.program("flow.strand", SHAPE + /* glsl */ `
      layout(location=0) in vec4 aG; uniform sampler2D uE; uniform float uLit[${RACKS}]; uniform vec3 uTone[3]; uniform vec3 uIce, uInk; uniform float uAny;
      out float side; out vec3 col;
      vec3 at(float t, vec3 e) {
        float r = tube(t) * mix(0.55 + 0.45 * aG.w, 1.0, smoothstep(0.02, 0.06, max(e.x, max(e.y, e.z)))) + splay(late(t, e)) + 0.022 * sin(t * 8.0 + aG.w * 40.0 + uTime * 0.4) * (1.0 - 0.8 * smoothstep(0.6, 0.84, t));
        float a = aG.y + uTime * 0.05 + t * ${TWIST};
        return vec3((t * 2.0 - 1.0) * ${HALF}, sin(a) * r, cos(a) * r);
      }
      void main() {
        int g = int(aG.x + 0.5); vec3 e = texelFetch(uE, ivec2(g & 63, g >> 6), 0).rgb; float lit = uLit[g >> 5];
        float t = float(gl_VertexID >> 1) / ${SEG}.0, s = float(gl_VertexID & 1) * 2.0 - 1.0; side = s;
        vec4 p = clipOf(viewOf(at(t, e))), q = clipOf(viewOf(at(t + 0.01, e))); vec2 d = normalize((q.xy / q.w - p.xy / p.w) * uView.xy + 1e-6);
        float l = max(late(t, e), 0.0), hot = smoothstep(0.03, 0.11, l), coc = abs(1.0 - uProj.y / p.w) * 5.0;
        float hw = 0.95 + 0.35 * hot + 0.3 * lit + coc;
        p.xy += vec2(-d.y, d.x) * s * hw / uView.xy * 2.0 * p.w; gl_Position = p;
        // the front runs with the clock, and falls behind by the GPU's excess
        float clock = fract(uTime / ${PERIOD}.0) * 1.35 - 0.05, back = clock - l * 0.9 - 0.05 * aG.w * aG.w - t;
        float front = back > 0.0 ? exp(-back * 13.0) : exp(back * 90.0);
        float run = pow(fract(t * 1.6 - uTime * 0.10 + aG.w * 17.0), 26.0);
        int k = e.x > e.y && e.x > e.z ? 0 : e.y > e.z ? 1 : 2;
        vec3 base = mix(uIce, uInk, 0.12 + 0.2 * front);
        float thin = 0.10 + 0.90 * smoothstep(0.0, ${RAD}, tube(t));
        float w = pow(aG.z, 26.0); vec3 c = base * (0.0003 + 0.040 * w + (0.0016 + 0.085 * w) * front + (0.003 + 0.20 * w) * run) * thin;
        c += uTone[k] * hot * (0.03 + 0.07 * hot + 0.3 * front) * (0.35 + 0.65 * aG.z);
        c = c * mix(1.0, 0.7, uAny * (1.0 - lit)) + uInk * lit * (0.012 + 0.03 * hot + 0.12 * front);
        c *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.90, t) / (0.6 + 0.4 * hw);
        col = c;
      }`, /* glsl */ `
      in float side; in vec3 col; out vec4 o;
      void main() { o = vec4(col * (1.0 - smoothstep(0.2, 1.0, abs(side))), 0.0); }`);
    const gl = use(P);
    L.bind(P, "uE", G.tex!, 0);
    gl.uniform1fv(P.u("uLit"), lit);
    gl.uniform1f(P.u("uAny"), any);
    gl.uniform3fv(P.u("uTone"), tones);
    gl.bindVertexArray(G.strands.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2, G.strands.n);
  }

  private type(th: Theme, s: number) {
    const g = this.g;
    const foot = this.h - this.clear[3] - 8;
    PHASES.forEach(([name, t], i) => {
      this.pr((t * 2 - 1) * HALF, 0, 0);
      const x = this.px;
      this.pr(((PHASES[i + 1]?.[1] ?? 1) * 2 - 1) * HALF, 0, 0);
      const end = Math.min(this.px, this.w - this.clear[2]) - 4;
      if (end < x) return;
      this.hair(x, foot - 8, x, foot - 14, th.text, 0.5);
      this.hair(x, foot - 8, end, foot - 8, th.text, 0.18);
      this.label(name, x, foot, th.text, 7, "left", 0.55, true, 600);
    });
    const want = new Map<number, { ink: string; note: string; lit: boolean }>();
    for (const fd of hub.findings) {
      const open = hub.inspect?.id === fd.id;
      if (fd.severity === "info" && !open) continue;
      for (const id of fd.evidence)
        if (id.startsWith("rack:") && !want.has(Number(id.slice(5))) && want.size < 8) want.set(Number(id.slice(5)), { ink: sevTone(th, fd.severity), note: fd.notes?.[id] ?? "", lit: open || hub.isLit(id) });
    }
    for (const [r, t] of want) if (!this.tagS.has(r)) this.tagS.set(r, { a: 0, ...t });
    const placed: [number, number][] = [];
    for (const [r, t] of this.tagS) {
      const on = want.get(r);
      if (on) Object.assign(t, on);
      t.a = this.fade.to(t.a, on ? 1 : 0);
      if (!on && t.a === 0) {
        this.tagS.delete(r);
        continue;
      }
      this.peak(r);
      const px = this.px, py = this.py;
      if (!this.inWindow(px, py)) continue;
      const up = py < this.origin()[1] ? -1 : 1, lim = up < 0 ? this.clear[1] + 14 : foot - 26;
      let ty = up < 0 ? Math.max(lim, py - 18) : Math.min(lim, py + 18);
      // a tag that would land on another steps past it, toward the middle
      while (placed.some(([x, y]) => Math.abs(x - px) < 70 && Math.abs(y - ty) < 22)) ty -= up * 23;
      placed.push([px, ty]);
      const ink = alpha(t.ink, (t.lit ? 1 : 0.85) * t.a);
      g.fillStyle = alpha(th.void, 0.55 * t.a);
      g.fillRect(px + 8, ty - 12, 56, 24);
      g.strokeStyle = ink;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + 8, ty);
      g.lineTo(px + 62, ty);
      g.stroke();
      this.label(`RK${r} ${t.note}`, px + 11, ty - 6, alpha(th.text, t.a), 7, "left", 1, true, 600);
      const o = this.who[r] * 4;
      this.label(`+${(Math.max(0, this.e[o], this.e[o + 1], this.e[o + 2]) * 100).toFixed(1)}%`, px + 11, ty + 7, ink, 7, "left", 1, true, 600);
    }
    const [, t, r] = this.clear;
    this.label(`S${s * EVERY}`, this.w - r - 10, t + 10, alpha(th.text, 0.7), 7.5, "right");
    this.label("4,096 GPU · SYNTHETIC", this.w - r - 10, t + 21, alpha(th.text, 0.4), 6.5, "right");
  }

  state(): [string, string][] {
    const g = this.hit();
    return [...super.state().slice(0, 3), ...(g != null ? ([["GPU", String(g)], ["RACK", String(g >> 5)]] as [string, string][]) : [])];
  }
}
