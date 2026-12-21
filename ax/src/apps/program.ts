import { hideCard, hub, lin, reducedMotion, showCard, type Batch, type Light, type Theme } from "../ax";
import { Backdrop } from "./backdrop";
import { bin, openAt, type Block, type Fn } from "./binary";

interface Slab { f: Fn; b: Block; x: number; y: number; z: number; w: number; h: number; sq: number }
const ROWH = 0.017, W = 0.27, COL = 0.33, LAY = 0.035;
/** The tallest a tower stands. A function with more decks draws them closer together. */
const TALL = 1.2;

/** What an instruction does, as the ink of its bar: 0 arithmetic, 1 memory, 2 call, 3 branch. */
const kind = (m: string) => (m === "bl" || m === "blr" ? 2 : /^(b|b\..+|cbn?z|tbn?z|ret|br)$/.test(m) ? 3 : /^(ld|st|adr)/.test(m) ? 1 : 0);

/**
 * The whole program standing in space. Each function is a tower of its basic blocks, one deck per level of its
 * control flow, and a block's bars are its instructions, each in the ink of what it does. Light runs along the
 * branches inside a tower and arcs over to the function that a call enters. The open function stands lit, with the
 * selected instruction burning.
 */
export class Program extends Backdrop {
  protected seat = [0.5, 0.53];
  protected span = [4.3, 1.6];
  protected swayBy = 0.12;
  private slabs: Slab[] = [];
  private towers = new Map<string, { x: number; z: number; top: number }>();
  private gl: { L: Light; slabs: Batch; bars: Batch; arcs: Batch } | null = null;
  private lit = new Map<string, number>();

  protected setupScene() {
    this.yaw = -0.46;
    this.pitch = 0.26;
    this.dist = 3.4;
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const s = this.hit();
      hub.setHover(s ? `fn:${s.f.name}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    let down = [0, 0];
    this.cv.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    this.cv.addEventListener("click", (e) => {
      const s = this.hit();
      if (s && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) openAt(s.b.start);
    });
  }

  /** Places every function's blocks by their depth in the control flow, entry on top. */
  private place() {
    const fs = bin.d!.functions, at = fs.map((_, i) => (i - (fs.length - 1) / 2) * 0.58);
    fs.forEach((f, i) => {
      const depth = new Map<number, number>([[f.blocks[0].id, 0]]), byId = new Map(f.blocks.map((b) => [b.id, b])), q = [f.blocks[0].id];
      while (q.length) {
        const id = q.shift()!;
        for (const [to] of byId.get(id)!.succ) if (byId.has(to) && !depth.has(to)) depth.set(to, depth.get(id)! + 1), q.push(to);
      }
      const decks: Block[][] = [];
      for (const b of f.blocks) (decks[depth.get(b.id) ?? 0] ??= []).push(b);
      const x = at[i], z = i % 2 ? -0.16 : 0.16;
      const tall = decks.map((d) => Math.max(...(d ?? []).map((b) => Math.min(b.n, 14)), 1) * ROWH + 0.018), full = tall.reduce((a, v) => a + v + LAY, 0), sq = Math.min(1, TALL / full), total = full * sq;
      let y = -0.52 + total;
      this.towers.set(f.name, { x, z, top: y });
      decks.forEach((d, k) => {
        d.forEach((b, j) => {
          const h = (Math.min(b.n, 14) * ROWH + 0.018) * sq;
          this.slabs.push({ f, b, x: x + (j - (d.length - 1) / 2) * 0.03, y: y - h, z: z + (j - (d.length - 1) / 2) * COL, w: W, h, sq });
        });
        y -= (tall[k] + LAY) * sq;
      });
    });
  }

  private hit(): Slab | null {
    const m = this.hover;
    if (!m || this.dragging || !bin.d || !this.inWindow(m.x, m.y)) return null;
    this.cam();
    let best: Slab | null = null, bz = -Infinity;
    for (const s of this.slabs) {
      const q = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([u, v]) => (this.pr(s.x + (u * s.w) / 2, s.y + v * s.h, s.z), [this.px, this.py]));
      const z = this.pz;
      let a = 0;
      for (let i = 0; i < 4; i++) {
        const [p, n] = [q[i], q[(i + 1) % 4]];
        a += (n[0] - p[0]) * (m.y - p[1]) - (n[1] - p[1]) * (m.x - p[0]) < 0 ? 1 : 0;
      }
      if (a === 4 && z > bz) (best = s), (bz = z);
    }
    return best;
  }

  private build(L: Light) {
    if (!this.slabs.length) this.place();
    const G = { L, slabs: L.batch([3, 4], true), bars: L.batch([4, 4], true), arcs: L.batch([3, 3, 4], true) };
    const fi = new Map(bin.d!.functions.map((f, i) => [f.name, i])), sl: number[] = [], ba: number[] = [], ar: number[] = [];
    const at = new Map(this.slabs.map((s) => [`${s.f.name}:${s.b.id}`, s]));
    for (const s of this.slabs) {
      sl.push(s.x, s.y, s.z, s.w, s.h, fi.get(s.f.name)!, s.b.n);
      s.f.insns.filter((q) => q.a >= s.b.start && q.a < s.b.end).slice(0, 14).forEach((q, k) => {
        const y = s.y + s.h - (0.009 + (k + 0.5) * ROWH) * s.sq, w0 = 0.022 + q.m.length * 0.0075, w1 = Math.min(s.w - w0 - 0.034, 0.012 + q.o.length * 0.0068);
        ba.push(s.x - s.w / 2 + 0.012, y, s.z, w0, kind(q.m), fi.get(s.f.name)!, q.a - bin.d!.entry, 1);
        ba.push(s.x - s.w / 2 + 0.02 + w0, y, s.z, w1, kind(q.m), fi.get(s.f.name)!, q.a - bin.d!.entry, 0.45);
      });
      for (const [to, how] of s.b.succ) {
        const t = at.get(`${s.f.name}:${to}`);
        if (t) ar.push(s.x, s.y, s.z, t.x, t.y + t.h, t.z, how === "taken" ? 0 : how === "fall" ? 1 : how === "back" || t.y > s.y ? 2 : 3, fi.get(s.f.name)!, fi.get(s.f.name)!, Math.random());
      }
    }
    // a call leaves from the block that makes it and lands on top of the function it enters
    for (const f of bin.d!.functions)
      for (const q of f.insns) {
        const to = q.ref && this.towers.get(q.ref), s = to && this.slabs.find((x) => x.f === f && q.a >= x.b.start && q.a < x.b.end);
        if (to && s) ar.push(s.x + s.w / 2, s.y + s.h / 2, s.z, to.x, to.top, to.z, 4, fi.get(f.name)!, fi.get(q.ref!)!, Math.random());
      }
    L.fill(G.slabs, sl, true);
    L.fill(G.bars, ba, true);
    L.fill(G.arcs, ar, true);
    return (this.gl = G);
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const L = this.light();
    if (!L) return;
    if (this.gl?.L !== L) this.build(L);
    const fs = bin.d.functions;
    fs.forEach((f) => {
      const want = f.name === bin.fn ? 1 : hub.isLit(`fn:${f.name}`) ? 0.7 : 0, v = this.lit.get(f.name) ?? 0;
      this.lit.set(f.name, reducedMotion.matches ? want : v + (want - v) * 0.16);
    });
    this.swaying(() => {
      const [ox, oy] = this.origin();
      L.render(this.g, this.w, this.h, this.dpr, this.lightCam(ox, oy), this.t, () => this.scene(L, th), { bloom: 0.95, knee: 0.45, exposure: 1.25, grain: 0.022, fringe: 1.5 });
      for (const f of fs) {
        const t = this.towers.get(f.name)!, on = this.lit.get(f.name)!;
        this.pr(t.x, t.top, t.z);
        if (!this.inWindow(this.px, this.py - 14)) continue;
        this.hair(this.px, this.py - 3, this.px, this.py - 11, th.text, 0.3 + 0.6 * on);
        this.label(f.name, this.px, this.py - 17, on > 0.5 ? th.accent : th.text, 7.5, "center", 0.55 + 0.45 * on, true, 600);
      }
    });
    const [, t, r] = this.clear;
    this.label(`${this.slabs.length} BLOCKS`, this.w - r - 8, t + 10, th.text, 7.5, "right", 0.85, true, 600);
    this.label(`${fs.reduce((a, f) => a + f.insns.length, 0)} INSNS`, this.w - r - 8, t + 21, th.text, 6.5, "right", 0.5);
    const s = this.hit();
    if (!s) return hideCard(this);
    const rc = this.cv.getBoundingClientRect(), calls = s.f.insns.filter((q) => q.a >= s.b.start && q.a < s.b.end && kind(q.m) === 2).length;
    showCard(this, { tone: th.text, chip: s.f.name, right: s.b.start.toString(16).slice(-4), title: `Block ${s.b.id}`, rows: [["INSNS", String(s.b.n)], ["CALLS", String(calls)], ["EXITS", s.b.succ.map(([to, k]) => `${k.toUpperCase()} ${to}`).join(" · ") || "RET"]] }, rc.left + this.hover!.x, rc.top + this.hover!.y);
  }

  private scene(L: Light, th: Theme) {
    const G = this.gl!, ice = lin(th.s3), ink = lin(th.text), hot = lin(th.s4), ok = lin(th.ok), red = lin(th.alert), warn = lin(th.warn), slate = lin(th.s2);
    let gl = L.gl;
    const lit = new Float32Array(16), fs = bin.d!.functions;
    fs.forEach((f, i) => (lit[i] = this.lit.get(f.name) ?? 0));
    const use = (P: ReturnType<Light["program"]>) => {
      gl = L.use(P);
      for (const [k, c] of [["uIce", ice], ["uInk", ink], ["uHot", hot], ["uOk", ok], ["uRed", red], ["uWarn", warn], ["uSlate", slate]] as const) gl.uniform3f(P.u(k), ...c);
      gl.uniform1fv(P.u("uLit"), lit);
      gl.uniform1f(P.u("uSel"), bin.ins - bin.d!.entry);
    };
    const U = /* glsl */ `uniform vec3 uIce, uInk, uHot, uOk, uRed, uWarn, uSlate; uniform float uLit[16], uSel;
      float haze(float w) { return exp(-max(w - uProj.y + 0.5, 0.0) * 0.75); }`;
    this.motes(L, th, 0.3);

    /* the floor, with a pool of light under each tower */
    const ts = fs.map((f) => this.towers.get(f.name)!);
    use(L.program("program.floor", U + /* glsl */ `out vec2 p; out float w; void main() { int k = gl_VertexID; p = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0) * vec2(5.0, 3.0); vec4 c = clipOf(viewOf(vec3(p.x, -0.56, p.y))); w = c.w; gl_Position = c; }`,
      U + /* glsl */ `in vec2 p; in float w; out vec4 o; const vec2 T[${ts.length}] = vec2[${ts.length}](${ts.map((t) => `vec2(${t.x.toFixed(3)},${t.z.toFixed(3)})`).join(",")});
      void main() {
        vec3 c = uIce * 0.003; vec2 g = abs(fract(p * 10.0) - 0.5), fw = fwidth(p * 10.0); c += uIce * 0.05 * (1.0 - smoothstep(0.02, 0.05, length(0.5 - g))) * (1.0 - smoothstep(0.1, 0.4, fw.x + fw.y));
        for (int i = 0; i < ${ts.length}; i++) { vec2 d = abs(p - T[i]); float l = length(d), b = max(d.x - 0.19, d.y - 0.26), e = fwidth(b);
          c += mix(uIce, uInk, 0.3) * ((0.012 + 0.05 * uLit[i]) * exp(-l * l * 16.0) + (1.0 - smoothstep(0.0, e * 1.4, abs(b))) * (0.05 + 0.7 * uLit[i])); }
        o = vec4(c * haze(w), 0.0); }`));
    L.depth("off");
    L.blend("add");
    L.drawCount(6);

    /* slabs: smoked glass that hides what stands behind it */
    const sp = L.program("program.slab", U + /* glsl */ `
      layout(location=0) in vec3 aP; layout(location=1) in vec4 aS; out vec2 q, sz; out float w; flat out float lit;
      void main() { q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); sz = aS.xy; lit = uLit[int(aS.z + 0.5)]; vec4 c = clipOf(viewOf(vec3(aP.x + (q.x - 0.5) * aS.x, aP.y + q.y * aS.y, aP.z))); w = c.w; c.z += 0.0006 * c.w; gl_Position = c; }`, U + /* glsl */ `
      in vec2 q, sz; in float w; flat in float lit; out vec4 o;
      void main() {
        vec2 p = q * sz, e = min(p, sz - p), f = fwidth(p); float edge = max(1.0 - smoothstep(0.0, f.x * 1.4, e.x), 1.0 - smoothstep(0.0, f.y * 1.4, e.y));
        float corner = step(max(e.x, e.y), 0.016), bar = 1.0 - smoothstep(0.0, f.y * 2.4, sz.y - p.y);
        vec3 c = mix(uIce, uInk, 0.35) * (0.008 + 0.012 * q.y + edge * (0.05 + 0.18 * lit) + edge * corner * (0.35 + 0.9 * lit) + bar * (0.12 + 0.8 * lit));
        float h = haze(w); o = vec4(c * h, 0.8);
      }`);
    const bp = L.program("program.bar", U + /* glsl */ `
      layout(location=0) in vec4 aP; layout(location=1) in vec4 aK; out vec3 col; out vec2 q; out float w;
      void main() {
        q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); float lit = uLit[int(aK.y + 0.5)], sel = step(abs(aK.z - uSel), 0.5);
        vec3 tone = aK.x < 0.5 ? uSlate : aK.x < 1.5 ? uIce : aK.x < 2.5 ? uHot * 1.5 : mix(uInk, uOk, 0.35);
        col = tone * aK.w * (0.16 + 0.62 * lit) + uInk * sel * 2.2;
        vec4 c = clipOf(viewOf(vec3(aP.x + q.x * aP.w, aP.y + (q.y - 0.5) * ${(ROWH * 0.52).toFixed(5)} * (1.0 + sel * 0.5), aP.z))); w = c.w; c.z -= 0.0006 * c.w; gl_Position = c;
      }`, U + /* glsl */ `in vec3 col; in vec2 q; in float w; out vec4 o; void main() { o = vec4(col * haze(w), 0.0); }`);
    use(sp);
    L.depth("less", true);
    L.blend("over");
    // back to front, so that the glass stacks
    L.drawQuads(G.slabs);
    use(bp);
    L.depth("less");
    L.blend("add");
    L.drawQuads(G.bars);

    const N = 32;
    const ap = L.program("program.arc", U + /* glsl */ `
      layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec4 aK; out float u, side, w; flat out vec3 col; flat out float k, seed, lit;
      vec3 at(float t) {
        bool call = aK.x > 3.5; bool back = aK.x > 1.5 && aK.x < 2.5; float span = length(aA - aB);
        vec3 lift = call ? vec3(0.0, 0.22 + 0.32 * span, 0.0) : back ? vec3(-0.22, 0.0, 0.0) : vec3(0.0);
        vec3 p = mix(aA, aB, call || back ? t : smoothstep(0.0, 1.0, t)); if (!call && !back) p.y = mix(aA.y, aB.y, t);
        return p + lift * sin(3.14159265 * t);
      }
      void main() {
        u = float(gl_VertexID >> 1) / ${N}.0; side = float(gl_VertexID & 1) * 2.0 - 1.0;
        k = aK.x; seed = aK.w; lit = max(uLit[int(aK.y + 0.5)], k > 3.5 ? uLit[int(aK.z + 0.5)] * 0.6 : 0.0);
        col = k < 0.5 ? uOk : k < 1.5 ? uRed : k < 2.5 ? uWarn : k < 3.5 ? uInk : uHot;
        vec4 a = clipOf(viewOf(at(u))), b = clipOf(viewOf(at(u + 0.01))); vec2 d = normalize((b.xy / b.w - a.xy / a.w) * uView.xy + 1e-6);
        a.xy += vec2(-d.y, d.x) * side * 1.35 / uView.xy * 2.0 * a.w; w = a.w; gl_Position = a;
      }`, U + /* glsl */ `
      in float u, side, w; flat in vec3 col; flat in float k, seed, lit; out vec4 o;
      void main() {
        float l = smoothstep(1.0, 0.3, abs(side)), p = pow(fract(u - uTime * (k > 3.5 ? 0.3 : 0.45) + seed * 9.0), 12.0);
        o = vec4(col * l * haze(w) * ((k > 3.5 ? 0.10 : 0.07) + 0.45 * lit + p * (0.35 + 1.8 * lit)), 0.0);
      }`);
    use(ap);
    gl.bindVertexArray(G.arcs.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (N + 1) * 2, G.arcs.n);
  }
}
