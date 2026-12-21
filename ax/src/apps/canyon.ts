import { alpha, hideCard, hub, lin, showCard, type Batch, type Light, type Theme } from "../ax";
import { Backdrop } from "./backdrop";
import { classOf, fmtTime, perf, phaseTone } from "./perf";

const STEP_Y = 0.052, LANE = 0.5, NEAR = 1.15, LONG = 3.4;
const laneX = (r: number) => (r - (perf.ranks.length - 1) / 2) * LANE;

/**
 * The trace as a canyon. Each rank is a street that runs away from the viewer in time, and every slice is a glass
 * block on it as long as its duration and as high up as its call depth, so a forward pass reads as a skyline. A
 * curtain of light crosses all four streets where the last rank releases an all-reduce, and the red ground before
 * it is the time the others waited. The canyon shows the window that the trace shows, and follows its pans and zooms.
 */
export class Canyon extends Backdrop {
  protected seat = [0.5, 0.38];
  protected span = [2.7, 1.75];
  protected swayBy = 0.07;
  private gl: { L: Light; blocks: Batch; waits: Batch; walls: Batch; tone: string } | null = null;
  /** The window as drawn, easing toward the trace's. */
  private v: [number, number] | null = null;

  protected setupScene() {
    this.yaw = 0.42;
    this.pitch = 0.4;
    this.dist = 3.1;
    this.listen(hub, "change", () => this.invalidate());
    this.cv.addEventListener("pointermove", () => {
      const r = this.hit();
      hub.setHover(r == null ? null : `rank:${r}`);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
  }

  private z(ts: number) {
    const [a, b] = this.v ?? perf.view;
    return NEAR - ((ts - a) / (b - a)) * LONG;
  }

  private hit(): number | null {
    const m = this.hover;
    if (!m || !perf.t || this.dragging || !this.inWindow(m.x, m.y)) return null;
    this.cam();
    for (let r = 0; r < perf.ranks.length; r++) {
      const q = [[-1, NEAR], [1, NEAR], [1, NEAR - LONG], [-1, NEAR - LONG]].map(([s, z]) => {
        this.pr(laneX(r) + s * LANE * 0.42, -0.42, z);
        return [this.px, this.py];
      });
      let inside = true;
      for (let i = 0; i < 4; i++) {
        const [a, b] = [q[i], q[(i + 1) % 4]];
        if ((b[0] - a[0]) * (m.y - a[1]) - (b[1] - a[1]) * (m.x - a[0]) > 0) inside = false;
      }
      if (inside) return r;
    }
    return null;
  }

  private build(L: Light, th: Theme) {
    const G = { L, tone: th.label, blocks: L.batch([4, 4], true), waits: L.batch([4], true), walls: L.batch([4], true) };
    const v: number[] = [], t = perf.t!;
    t.ranks.forEach((rk, r) => rk.threads.forEach((tr, ti) => {
      if (ti > 1) return;
      for (const s of tr.slices) {
        if (s[1] < 12) continue;
        const cls = classOf(t.names[s[3]]), c = lin(th[phaseTone(r, ti, s[0], cls)] as string);
        v.push(s[0], s[1], ti ? 0 : s[2], laneX(r) + (ti ? LANE * 0.36 : -LANE * 0.05), ...c, ti ? 0.06 : 0.33 - Math.min(0.2, s[2] * 0.018));
      }
    }));
    L.fill(G.blocks, v, true);
    const w: number[] = [], x: number[] = [];
    for (const c of perf.colls) {
      const wait = c.release - Math.min(...c.arr);
      c.arr.forEach((a, r) => c.release - a > 200 && w.push(a, c.release, laneX(r), r));
      if (wait > 2000) x.push(c.release, wait, laneX(c.gate), c.gate);
    }
    L.fill(G.waits, w, true);
    L.fill(G.walls, x, true);
    return (this.gl = G);
  }

  protected draw(th: Theme) {
    if (!perf.t) return;
    const L = this.light();
    if (!L) return;
    // the blocks carry their phase's tone, so a new palette rebuilds them
    if (this.gl?.L !== L || this.gl.tone !== th.label) this.build(L, th);
    const to = perf.view;
    this.v = this.v ? [this.v[0] + (to[0] - this.v[0]) * 0.25, this.v[1] + (to[1] - this.v[1]) * 0.25] : [...to];
    this.swaying(() => {
      const [ox, oy] = this.origin();
      L.render(this.g, this.w, this.h, this.dpr, this.lightCam(ox, oy), this.t, () => this.scene(L, th), { bloom: 0.9, knee: 0.5, exposure: 1.2, grain: 0.022, fringe: 1.5 });
      this.type(th);
    });
    const r = this.hit();
    if (r == null) return hideCard(this);
    const k = perf.ranks[r], mean = (a: number[]) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length), rc = this.cv.getBoundingClientRect();
    showCard(this, { tone: k.gates ? th.alert : th.text, chip: `RANK ${r}`, right: fmtTime(mean(k.step)), title: k.gates ? "Gates the all-reduce" : "Waits in the all-reduce", rows: [["STEP", fmtTime(mean(k.step))], ["WAIT", fmtTime(mean(k.wait))], ["GATED", `${k.gates} of ${k.step.length}`]] }, rc.left + this.hover!.x, rc.top + this.hover!.y);
  }

  private scene(L: Light, th: Theme) {
    const G = this.gl!, ice = lin(th.s3), ink = lin(th.text), red = lin(th.alert), [a, b] = this.v!;
    let gl = L.gl;
    const use = (P: ReturnType<Light["program"]>) => {
      gl = L.use(P);
      gl.uniform2f(P.u("uWin"), a, b);
      gl.uniform3f(P.u("uIce"), ...ice);
      gl.uniform3f(P.u("uInk"), ...ink);
      gl.uniform3f(P.u("uRed"), ...red);
      gl.uniform4f(P.u("uLit"), ...([0, 1, 2, 3].map((r) => (hub.isLit(`rank:${r}`) ? 1 : 0)) as [number, number, number, number]));
    };
    const Z = /* glsl */ `
      uniform vec2 uWin; uniform vec3 uIce, uInk, uRed; uniform vec4 uLit;
      const float FLOOR = -0.42, NEAR = ${NEAR}, LONG = ${LONG}, LANE = ${LANE};
      float zOf(float ts) { return NEAR - (ts - uWin.x) / (uWin.y - uWin.x) * LONG; }
      /** Fades the canyon out ahead of the window's start and in the distance past its end. */
      float haze(float z) { return smoothstep(NEAR + 0.5, NEAR - 0.02, z) * exp(-max(NEAR - LONG * 0.55 - z, 0.0) * 0.75) * smoothstep(NEAR - LONG * 2.4, NEAR - LONG * 1.4, z); }
    `;
    this.motes(L, th, 0.3);
    use(L.program("canyon.floor", Z + /* glsl */ `
      out vec3 p; void main() { int k = gl_VertexID; vec2 q = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : 0.0);
        p = vec3(q.x * 5.0, FLOOR, NEAR + 0.6 - q.y * LONG * 2.6); gl_Position = clipOf(viewOf(p)); }`, Z + /* glsl */ `
      in vec3 p; out vec4 o;
      void main() {
        float lane = p.x / LANE + 1.5, i = floor(lane + 0.5), u = abs(fract(lane + 0.5) - 0.5), w = fwidth(lane), on = step(-0.5, i) * step(i, 3.5);
        float lit = i < 0.5 ? uLit.x : i < 1.5 ? uLit.y : i < 2.5 ? uLit.z : uLit.w;
        float rail = (1.0 - smoothstep(0.0, w * 1.4, abs(u - 0.44))) * on;
        float ms = (NEAR - p.z) / LONG * (uWin.y - uWin.x), unit = pow(10.0, floor(log(uWin.y - uWin.x) / 2.302585 - 0.6)), tk = (ms + uWin.x) / unit, tw = fwidth(tk);
        float tick = (1.0 - smoothstep(0.0, tw * 1.4, abs(fract(tk - 0.5) - 0.5))) * (1.0 - smoothstep(0.1, 0.5, tw));
        vec3 c = uIce * (0.004 + 0.012 * exp(-p.x * p.x)) + mix(uIce, uInk, 0.4) * (rail * (0.18 + lit * 1.2) + tick * 0.04 * smoothstep(2.6, 0.6, abs(p.x)));
        o = vec4(c * haze(p.z), 0.0);
      }`));
    L.depth("off");
    L.blend("add");
    L.drawCount(6);

    use(L.program("canyon.wait", Z + /* glsl */ `
      layout(location=0) in vec4 aW; out vec2 q; out float z; flat out float len;
      void main() { q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); z = zOf(mix(aW.x, aW.y, q.y)); len = (aW.y - aW.x) / (uWin.y - uWin.x) * LONG;
        gl_Position = clipOf(viewOf(vec3(aW.z + (q.x - 0.5) * LANE * 0.86, FLOOR + 0.004, z))); }`, Z + /* glsl */ `
      in vec2 q; in float z; flat in float len; out vec4 o;
      void main() { float h = fract((q.x * LANE + q.y * len) * 16.0), w = fwidth((q.x * LANE + q.y * len) * 16.0);
        o = vec4(uRed * haze(z) * (0.05 + 0.10 * q.y + 0.45 * q.y * (1.0 - smoothstep(0.10, 0.10 + w, abs(h - 0.5)))), 0.0); }`));
    L.drawQuads(G.waits);

    /* blocks: dark glass with a lit rim, solid enough to hide what stands behind */
    const bp = L.program("canyon.block", Z + /* glsl */ `
      layout(location=0) in vec4 aS; layout(location=1) in vec4 aC; out vec3 p, sz, V, N; flat out vec3 col; flat out float dep; out float z;
      const vec3 Q[36] = vec3[36](
        vec3(0,0,0),vec3(1,0,0),vec3(1,1,0),vec3(0,0,0),vec3(1,1,0),vec3(0,1,0), vec3(0,1,0),vec3(1,1,0),vec3(1,1,1),vec3(0,1,0),vec3(1,1,1),vec3(0,1,1),
        vec3(1,0,0),vec3(1,0,1),vec3(1,1,1),vec3(1,0,0),vec3(1,1,1),vec3(1,1,0), vec3(0,0,1),vec3(0,0,0),vec3(0,1,0),vec3(0,0,1),vec3(0,1,0),vec3(0,1,1),
        vec3(1,0,1),vec3(0,0,1),vec3(0,1,1),vec3(1,0,1),vec3(0,1,1),vec3(1,1,1), vec3(0,0,1),vec3(1,0,1),vec3(1,0,0),vec3(0,0,1),vec3(1,0,0),vec3(0,0,0));
      const vec3 F[6] = vec3[6](vec3(0,0,1),vec3(0,1,0),vec3(1,0,0),vec3(-1,0,0),vec3(0,0,-1),vec3(0,-1,0));
      void main() {
        vec3 q = Q[gl_VertexID]; float z0 = zOf(aS.x), z1 = zOf(aS.x + aS.y);
        if (z1 > NEAR + 0.6 || z0 < NEAR - LONG * 2.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        z1 = min(z1, z0 - 0.0012); sz = vec3(aC.w, ${(STEP_Y * 0.86).toFixed(4)}, z0 - z1);
        vec3 w = vec3(aS.w + (q.x - 0.5) * aC.w, FLOOR + 0.01 + (aS.z + q.y * 0.86) * ${STEP_Y}, mix(z0, z1, q.z));
        z = w.z; p = q * sz; V = viewOf(w); N = turn(F[gl_VertexID / 6]); col = aC.rgb; dep = aS.z; gl_Position = clipOf(V);
      }`, Z + /* glsl */ `
      in vec3 p, sz, V, N; flat in vec3 col; flat in float dep; in float z; out vec4 o;
      void main() {
        vec3 e = min(p, sz - p), w = fwidth(p) + 1e-5; vec3 l = 1.0 - smoothstep(vec3(0.0), w * 1.5, e);
        float edge = max(max(l.x * l.y, l.y * l.z), l.x * l.z), fr = pow(clamp(1.0 - dot(normalize(N), eyeDir(V)), 0.0, 1.0), 3.0);
        float thin = smoothstep(0.004, 0.05, sz.z), up = 0.6 + 0.4 * p.y / sz.y;
        vec3 tint = col / (0.55 + 1.1 * dot(col, vec3(0.45, 0.75, 0.1)));
        vec3 c = tint * (0.03 + 0.05 * step(dep, 0.5) + 0.10 * fr + edge * mix(0.035, 0.75, thin)) * up;
        // light runs down each street in time
        c += tint * pow(fract((NEAR - z) / LONG * 0.8 - uTime * 0.12), 22.0) * 0.55;
        o = vec4(c * haze(z), 1.0) ;
        o.a = clamp(haze(z) * 1.3, 0.0, 1.0);
      }`);
    use(bp);
    L.depth("less", true);
    L.blend("over");
    gl.bindVertexArray(G.blocks.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, G.blocks.n);

    use(L.program("canyon.wall", Z + /* glsl */ `
      layout(location=0) in vec4 aW; out vec2 q; out float z; flat out float gate, amt;
      void main() { q = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1)); z = zOf(aW.x); gate = aW.z; amt = min(1.0, aW.y / 40000.0);
        gl_Position = clipOf(viewOf(vec3(q.x * LANE * 2.0, FLOOR + q.y * 0.9, z))); }`, Z + /* glsl */ `
      in vec2 q; in float z; flat in float gate, amt; out vec4 o;
      void main() { float x = q.x * LANE * 2.0, near = exp(-pow((x - gate) / (LANE * 0.5), 2.0)), up = pow(max(1.0 - q.y, 0.0), 2.0), base = smoothstep(0.03, 0.0, q.y);
        o = vec4(mix(uIce * 0.35, uRed * 1.6, near) * (up * 0.16 + base * 1.2) * (0.35 + amt) * haze(z), 0.0); }`));
    L.depth("less");
    L.blend("add");
    L.drawQuads(G.walls);
  }

  private type(th: Theme) {
    const [, t, r] = this.clear;
    for (let k = 0; k < perf.ranks.length; k++) {
      this.pr(laneX(k), -0.42, NEAR + 0.1);
      const lit = hub.isLit(`rank:${k}`), bad = perf.ranks[k].gates > 0;
      if (this.inWindow(this.px, this.py)) this.label(`R${k}`, this.px, this.py + 5, bad ? th.alert : lit ? th.accent : th.text, 8, "center", lit || bad ? 1 : 0.7, true, 600);
    }
    const [a, b] = perf.view;
    this.label(`+${fmtTime(a - perf.span[0])}`, this.w - r - 8, t + 10, th.text, 7.5, "right", 0.85, true, 600);
    this.label(`${fmtTime(b - a)} WINDOW`, this.w - r - 8, t + 21, alpha(th.text, 0.5), 6.5, "right");
    // the release that held everyone longest inside the window
    const c = perf.colls.filter((q) => q.release > a && q.release < b).sort((p, q) => q.release - Math.min(...q.arr) - (p.release - Math.min(...p.arr)))[0];
    if (!c || c.release - Math.min(...c.arr) < 2000) return;
    this.pr(laneX(c.gate), 0.5, this.z(c.release));
    if (!this.inWindow(this.px, this.py - 14)) return;
    const g = this.g;
    g.strokeStyle = th.alert;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(this.px, this.py + 6);
    g.lineTo(this.px + 8, this.py - 6);
    g.lineTo(this.px + 70, this.py - 6);
    g.stroke();
    this.label(`R${c.gate} RELEASES`, this.px + 11, this.py - 12, th.text, 7, "left", 1, true, 600);
    this.label(`+${fmtTime(c.release - Math.min(...c.arr))}`, this.px + 11, this.py + 1, th.alert, 7, "left", 1, true, 600);
  }
}
