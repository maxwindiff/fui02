import { AxView3D, Light, alpha, canGlow, hideCard, hub, lin, reducedMotion, sevTone, showCard, type Batch, type Rgb, type Spot, type Theme } from "../ax";
import { CAUSE_TONE, EVERY, Fade, N, RACKS, cur, getFleet, gpuCard, rackPool, shownEx } from "./fleet";
import { hoverStep, hubChanged, run } from "./train";

/* The hall's plan in rack widths: four pods across and two deep, each pod two rows of eight racks. */
const W = 0.74, D = 1.0, H = 2.2, PITCH = 0.86, GAP = 1.5, AISLE = 3.0, CROSS = 4.0;
const S = 300;
const HIST = 30;
/** How far the bar over a rack rises for each unit of excess, in rack widths. */
const RISE = 22;

/** The floor position of rack `r`'s middle. */
function place(r: number): [number, number] {
  const pod = r >> 4, k = r & 15, x = (pod & 3) * (8 * PITCH + GAP) + (k & 7) * PITCH, z = (pod >> 2) * (AISLE + CROSS) + (k >> 3) * AISLE;
  return [x - (4 * 8 * PITCH + 3 * GAP - PITCH) / 2, (AISLE + CROSS + AISLE) / 2 - z];
}
const AT = Array.from({ length: RACKS }, (_, r) => place(r));
const K = 1 / 12;

const FX = /* glsl */ `
uniform sampler2D uCell, uHist; uniform vec3 uTone[3]; uniform vec3 uInk, uIce; uniform float uMirror;
const float K = ${K.toFixed(8)};
vec3 toneOf(float c) { return c < 0.5 ? uTone[0] : c < 1.5 ? uTone[1] : uTone[2]; }
/** A brightness that falls off with depth, so far rows recede into the dark. */
float haze(float w) { return exp(-max(w - uProj.y + 0.6, 0.0) * 0.62); }
`;

/**
 * The fleet's 4096 GPUs as the machine hall they run in. Each rack is a dark glass tower with its four nodes stacked,
 * and each node's eight GPUs stand side by side as blades. A healthy blade glows faintly, brighter the later it runs.
 * A straggling blade burns in its cause's tone, and its texture tells the causes apart: solid for slow compute, bars
 * for a stalled data loader, slashes for a slow link. The light rising from a rack is its slowest GPU's excess, and
 * the strip on the floor before it is that excess over the last 30 samples, newest at the rack. The step is the one
 * under the pointer in the loss plot, or else the replay position.
 */
export class FleetHall extends AxView3D {
  private fade = new Fade(this);
  private cells = new Float32Array(N * 4);
  private hist = new Float32Array(RACKS * HIST * 2);
  private rise = new Float32Array(RACKS);
  private riseC = new Uint8Array(RACKS);
  private tagS = new Map<number, { a: number; ink: string; note: string; lit: boolean }>();
  private gl: { boxes: Batch; beams: Batch; trays: Batch; cell: WebGLTexture | null; hist: WebGLTexture | null; L: Light } | null = null;
  /** The clear part of the canvas that the camera centers on, as left, top, right and bottom insets in CSS px. */
  private clear = [0, 0, 0, 0];
  private aim = 0;

  protected setup3d() {
    this.yaw = -0.3;
    this.pitch = 0.37;
    this.dist = 3.6;
    this.zoom = 1;
    this.setAttribute("still", "");
    const changed = hubChanged(["rack:", "pod:"], true);
    this.listen(hub, "change", () => changed() && this.invalidate());
    hub.anchor((id) => {
      if (!run.d || !this.isConnected || (!id.startsWith("rack:") && !id.startsWith("pod:"))) return null;
      const v = Number(id.split(":")[1]), r = id.startsWith("rack:") ? v : v * 16 + 11;
      this.cam();
      const rc = this.cv.getBoundingClientRect(), b = this.boxOf(r);
      const p: Spot = { x: rc.left + (b[0] + b[2]) / 2, y: rc.top + (b[1] + b[3]) / 2, w: b[2] - b[0] + 4, h: b[3] - b[1] + 4, kind: "cell" };
      const [l, t, rr, bb] = this.clear;
      return p.x > rc.left + l && p.x < rc.right - rr && p.y > rc.top + t && p.y < rc.bottom - bb ? p : null;
    });
    this.cv.addEventListener("pointermove", () => {
      const g = this.hit();
      hub.setHover(g != null ? `rack:${g >> 5}` : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    let down: [number, number] | null = null;
    this.cv.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    this.cv.addEventListener("click", (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const g = this.hit();
      if (g != null) hub.select([`rack:${g >> 5}`]);
    });
  }

  setClear(l: number, t: number, r: number, b: number) {
    if ([l, t, r, b].every((v, i) => v === this.clear[i])) return;
    this.clear = [l, t, r, b];
    this.invalidate();
  }

  private origin(): [number, number] {
    const [l, t, r, b] = this.clear;
    return [(l + this.w - r) / 2, t + (this.h - t - b) * 0.62];
  }

  private cam() {
    const [l, , r] = this.clear;
    // the hall spans the clear width, whatever its height, and runs on behind the panels
    this.camera((0.61 * (this.w - l - r)) / Math.min(this.w, this.h * 1.25));
  }

  protected pr(x: number, y: number, z: number, cx = this.origin()[0], cyy = this.origin()[1]) {
    super.pr(x * K, y * K, z * K, cx, cyy);
  }

  private sample() {
    return Math.max(0, Math.min(cur(), Math.floor((hoverStep() ?? run.cursor) / EVERY)));
  }

  /** The screen box of rack `r`'s front face as left, top, right, bottom. */
  private boxOf(r: number) {
    const [x, z] = AT[r];
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const dx of [-W / 2, W / 2]) for (const y of [0, H]) {
      this.pr(x + dx, y, z + D / 2);
      b[0] = Math.min(b[0], this.px), b[1] = Math.min(b[1], this.py), b[2] = Math.max(b[2], this.px), b[3] = Math.max(b[3], this.py);
    }
    return b;
  }

  /** The GPU under the pointer, from the nearest rack front that holds it. */
  private hit(): number | null {
    const h = this.hover;
    if (!h || this.dragging || !run.d) return null;
    this.cam();
    for (const r of [...AT.keys()].sort((a, b) => AT[b][1] - AT[a][1])) {
      const [x, z] = AT[r];
      this.pr(x - W / 2, 0, z + D / 2);
      const ax = this.px, ay = this.py;
      this.pr(x + W / 2, 0, z + D / 2);
      const bx = this.px, by = this.py;
      this.pr(x - W / 2, H, z + D / 2);
      const cx = this.px - ax, cy = this.py - ay, ux = bx - ax, uy = by - ay, det = ux * cy - uy * cx;
      const u = ((h.x - ax) * cy - (h.y - ay) * cx) / det, v = (ux * (h.y - ay) - uy * (h.x - ax)) / det;
      if (u >= 0 && u < 1 && v >= 0 && v < 1) return r * 32 + (3 - Math.floor(v * 4)) * 8 + Math.floor(u * 8);
    }
    return null;
  }

  /** Eases every blade and rack toward the sample's values. */
  private advance(s: number) {
    const f = getFleet(), p = rackPool(), ex = shownEx(), c = this.cells;
    this.fade.begin();
    for (let g = 0; g < N; g++) {
      const i = s * N + g, e = f.ex[i], want = e > 0.025 ? Math.max(0.05, Math.min(1, (e - 0.025) / 0.1)) : 0, o = g * 4;
      if (want > 0) c[o + 1] = f.cause[i];
      c[o] = this.fade.to(c[o], want);
      c[o + 2] = this.fade.to(c[o + 2], want > 0 ? 0 : Math.max(0, Math.min(1, (f.exc[i * 3 + 1] + 0.015) / 0.04)));
    }
    for (let r = 0; r < RACKS; r++) {
      const e = ex[r * S + s];
      if (e > 0.03) this.riseC[r] = f.cause[s * N + p.who[r * S + s]];
      this.rise[r] = this.fade.to(this.rise[r], e > 0.03 ? e : 0);
      for (let t = 0; t < HIST; t++) {
        const q = s - t, o = (t * RACKS + r) * 2;
        this.hist[o] = q < 0 ? 0 : Math.max(0, Math.min(1, (p.ex[r * S + q] - 0.03) / 0.1));
        this.hist[o + 1] = q < 0 ? 0 : f.cause[q * N + p.who[r * S + q]];
      }
    }
  }

  private build(L: Light) {
    const boxes = L.batch([3, 3, 1]), v: number[] = [];
    const face = (x: number, z: number, r: number, n: number[], q: number[][]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) v.push(x + q[k][0] * W * 0.5, q[k][1] * H, z + q[k][2] * D * 0.5, ...n, r);
    };
    AT.forEach(([x, z], r) => {
      face(x, z, r, [0, 0, 1], [[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]]);
      face(x, z, r, [0, 0, -1], [[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]]);
      face(x, z, r, [1, 0, 0], [[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 1, 1]]);
      face(x, z, r, [-1, 0, 0], [[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1]]);
      face(x, z, r, [0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]);
    });
    L.fill(boxes, v, true);
    // cable trays over each row, joined at one end, that the all-reduce pulses run along
    const trays = L.batch([3, 3, 2], true), t: number[] = [];
    for (let q = 0; q < 8; q++) {
      const run = [...Array.from({ length: 8 }, (_, i) => AT[q * 16 + i]), ...Array.from({ length: 8 }, (_, i) => AT[q * 16 + 15 - i])], y = H + 0.42;
      let u = 0;
      const seg = (a: number[], b: number[]) => {
        const l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        t.push(...a, ...b, u, u + l);
        u += l;
      };
      run.forEach(([x, z], i) => {
        const [nx, nz] = run[(i + 1) % 16];
        seg([x, y, z], [nx, y, nz]);
      });
      // the spine that joins the pods
      const [x, z] = AT[q * 16 + 7], nx = q & 3 ^ 3 ? AT[q * 16 + 16][0] : x + 3;
      seg([x, y, z], [x + PITCH * 0.9, y + 0.5, z - AISLE / 2]);
      seg([x + PITCH * 0.9, y + 0.5, z - AISLE / 2], [nx, y + 0.5, z - AISLE / 2]);
    }
    L.fill(trays, t, true);
    return (this.gl = { L, boxes, beams: L.batch([3, 1, 1], true), trays, cell: null, hist: null });
  }

  protected step() {
    // a slow sway, a couple of degrees either side, keeps the rows sliding past each other
    if (reducedMotion.matches) return;
    this.aim = Math.sin(this.t * 0.11) * 0.05;
  }

  protected draw(th: Theme) {
    if (!run.d) return;
    const L = canGlow(th) ? Light.get() : null;
    if (!L) return;
    const s = this.sample(), G = this.gl?.L === L ? this.gl : this.build(L), sway = this.dragging ? 0 : this.aim;
    this.yaw += sway;
    this.cam();
    this.advance(s);
    G.cell = L.data(G.cell, 32, RACKS, 4, this.cells);
    G.hist = L.data(G.hist, RACKS, HIST, 2, this.hist);
    const beams: number[] = [];
    AT.forEach(([x, z], r) => this.rise[r] > 0.004 && beams.push(x, H, z, this.rise[r], this.riseC[r]));
    L.fill(G.beams, beams);
    const [ox, oy] = this.origin();
    L.render(this.g, this.w, this.h, this.dpr, this.lightCam(ox, oy), this.t, () => this.light(L, G, th), { bloom: 0.85, knee: 0.55, exposure: 1.15, grain: 0.025, fringe: 1.2 });
    this.type(th, s);
    this.yaw -= sway;
    this.fade.end();
    const gh = this.hit();
    if (gh == null) return hideCard(this);
    const rc = this.cv.getBoundingClientRect();
    showCard(this, gpuCard(th, gh, s), rc.left + this.hover!.x, rc.top + this.hover!.y);
  }

  private light(L: Light, G: NonNullable<FleetHall["gl"]>, th: Theme) {
    let gl = L.gl;
    const tones = new Float32Array(CAUSE_TONE.flatMap((k, i) => lin(th[k] as string, i === 1 ? 1.1 : 1.5))), ink = lin(th.text), ice = lin(th.s3);
    const lit = new Float32Array(RACKS);
    for (let r = 0; r < RACKS; r++) lit[r] = hub.isLit(`rack:${r}`) ? 1 : hub.isLit(`pod:${r >> 4}`) ? 0.45 : 0;
    const use = (P: ReturnType<Light["program"]>) => {
      gl = L.use(P);
      L.bind(P, "uCell", G.cell!, 0);
      L.bind(P, "uHist", G.hist!, 1);
      gl.uniform3fv(P.u("uTone"), tones);
      gl.uniform3f(P.u("uInk"), ...(ink as Rgb));
      gl.uniform3f(P.u("uIce"), ...(ice as Rgb));
      gl.uniform1fv(P.u("uLit"), lit);
      gl.uniform1f(P.u("uMirror"), 1);
      return P;
    };

    /* floor: dark polish, each rack's history strip, pod outlines */
    const plan = AT.map(([x, z]) => `vec2(${x.toFixed(4)},${z.toFixed(4)})`);
    use(L.program("hall.floor", FX + /* glsl */ `
      out vec2 xz; out float w;
      void main() {
        int k = gl_VertexID; vec2 q = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
        xz = q * vec2(46.0, 30.0); vec4 p = clipOf(viewOf(vec3(xz.x, 0.0, xz.y) * K)); w = p.w; gl_Position = p;
      }`, FX + /* glsl */ `
      in vec2 xz; in float w; out vec4 o;
      const vec2 AT[8] = vec2[8](${[0, 1, 2, 3, 4, 5, 6, 7].map((q) => plan[q * 16]).join(",")});
      float edge(float d, float t) { float a = fwidth(d); return 1.0 - smoothstep(t - a, t + a, abs(d)); }
      void main() {
        vec3 col = uIce * (0.003 + 0.020 * exp(-dot(xz * vec2(0.05, 0.11), xz * vec2(0.05, 0.11))));
        // studs at every rack pitch
        vec2 g = abs(fract(xz / ${(PITCH / 2).toFixed(3)}) - 0.5) * ${(PITCH / 2).toFixed(3)}; float gw = fwidth(xz.x) + fwidth(xz.y);
        col += uInk * 0.05 * (1.0 - smoothstep(0.012, 0.03, length(vec2(${(PITCH / 4).toFixed(3)}) - g))) * (1.0 - smoothstep(0.05, 0.16, gw));
        for (int q = 0; q < 8; q++) {
          vec2 p = xz - AT[q]; float along = p.x + ${(PITCH / 2).toFixed(3)};
          vec2 mid = p - vec2(${(3.5 * PITCH).toFixed(3)}, ${(-AISLE / 2).toFixed(3)}), ext = abs(mid) - vec2(${(4 * PITCH + 0.35).toFixed(3)}, ${(AISLE / 2 + D / 2 + 1.35).toFixed(3)});
          float bx = max(ext.x, ext.y);
          col += uInk * 0.10 * edge(bx, 0.012) * step(max(ext.x, ext.y) - min(ext.x, ext.y), 0.7);
          col += uIce * 0.004 * step(bx, 0.0);
          if (along < 0.0 || along >= ${(8 * PITCH).toFixed(3)}) continue;
          int i = int(along / ${PITCH.toFixed(3)}); float u = fract(along / ${PITCH.toFixed(3)});
          for (int row = 0; row < 2; row++) {
            float d = p.y + float(row) * ${AISLE.toFixed(3)} - ${(D / 2 + 0.08).toFixed(3)};
            if (d < 0.0 || d >= 1.25) continue;
            float t = d / 1.25 * ${HIST}.0; vec2 h = texelFetch(uHist, ivec2(q * 16 + row * 8 + i, int(t)), 0).rg;
            float in_ = smoothstep(0.10, 0.14, u) * smoothstep(0.90, 0.86, u), bar = smoothstep(0.08, 0.2, fract(t)) * smoothstep(0.98, 0.86, fract(t));
            float age = 1.0 - d / 1.25 * 0.75;
            col += in_ * bar * age * (uInk * 0.012 + toneOf(h.y) * h.x * 0.55);
          }
        }
        float h = haze(w); o = vec4(col * h, 0.0);
      }`));
    L.depth("off");
    L.blend("add");
    gl.bindVertexArray(null);
    L.drawCount(6);

    /* racks, first as their reflection in the floor, then standing */
    const rp = L.program("hall.rack", FX + /* glsl */ `
      layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aR; uniform float uLit[${RACKS}];
      out vec3 P, N, V; out float w; flat out int rack; flat out float lit; out vec2 uv;
      void main() {
        vec3 p = aP; p.y *= uMirror; V = viewOf(p * K); N = turn(aN * vec3(1.0, uMirror, 1.0)); vec4 c = clipOf(V); w = c.w; P = aP; rack = int(aR + 0.5); lit = uLit[rack]; gl_Position = c;
      }`, FX + /* glsl */ `
      in vec3 P, N, V; in float w; flat in int rack; flat in float lit; out vec4 o;
      uniform vec2 uAt[${RACKS}];
      void main() {
        vec2 l = P.xz - uAt[rack]; vec3 e = eyeDir(V), n = normalize(N); float fr = pow(clamp(1.0 - dot(n, e), 0.0, 1.0), 3.0);
        vec3 ax = abs(dFdx(P)) + abs(dFdy(P)); vec3 col = uIce * (0.004 + 0.05 * fr);
        bool front = l.y > ${(D / 2 - 0.002).toFixed(4)}, top = P.y > ${(H - 0.002).toFixed(4)};
        float y = P.y / ${H.toFixed(3)};
        if (front) {
          vec2 q = vec2(l.x / ${W.toFixed(3)} + 0.5, y); float ny = q.y * 4.0; int nd = 3 - int(min(ny, 3.999)); float v = fract(ny);
          float gx = (q.x - 0.06) / 0.88 * 8.0; int g = int(clamp(gx, 0.0, 7.999)); float u = fract(gx);
          float px = ax.x / ${W.toFixed(3)} * 9.0, py = ax.y / ${H.toFixed(3)} * 4.0;
          float blade = smoothstep(0.14 - px, 0.14 + px, u) * smoothstep(0.86 + px, 0.86 - px, u) * smoothstep(0.10 - py, 0.10 + py, v) * smoothstep(0.80 + py, 0.80 - py, v) * step(0.0, gx) * step(gx, 8.0);
          vec4 c = texelFetch(uCell, ivec2(nd * 8 + g, rack), 0);
          float sd = hash21(vec2(float(rack) + 0.5, float(nd * 8 + g) + 0.5));
          float grad = 0.35 + 0.65 * smoothstep(0.1, 0.8, v);
          vec3 idle = mix(uIce, uInk, 0.55) * (0.05 + 0.24 * c.z * c.z) * (0.55 + 0.9 * sd) * grad;
          float pat = c.y < 0.5 ? step(0.45, fract(v * 7.0)) : c.y < 1.5 ? 1.0 : step(0.5, fract(v * 3.0 + u * 0.8));
          vec3 burn = toneOf(c.y) * c.x * (0.45 + 1.7 * c.x) * mix(1.0, pat, smoothstep(0.5, 0.15, px));
          col += (idle * (1.0 - smoothstep(0.0, 0.2, c.x)) + burn) * blade;
          // a status light over each blade, and the node's bezel
          col += uInk * 0.25 * smoothstep(0.86, 0.88, v) * smoothstep(0.95, 0.93, v) * step(abs(u - 0.5), 0.16) * step(0.62, sd) * step(0.0, gx) * step(gx, 8.0);
          col += uIce * 0.05 * smoothstep(0.97, 0.99, v);
        } else if (top) {
          float r = step(0.5, fract(l.y * 6.0)); col += uIce * 0.02 * r * step(abs(l.x), 0.28) * step(abs(l.y), 0.4);
        } else col += uIce * 0.012 * step(0.5, fract(y * 24.0)) * step(0.06, y);
        // edges catch the light, more so on a rack lit from another view
        vec2 b = vec2(top ? l.x : (abs(l.x) > ${(W / 2 - 0.002).toFixed(4)} ? l.y / ${(D / W).toFixed(4)} : l.x), 0.0); float ex = ${(W / 2).toFixed(3)} - abs(b.x), ey = top ? ${(D / 2).toFixed(3)} - abs(l.y) : min(P.y, ${H.toFixed(3)} - P.y);
        float px = max(ax.x, max(ax.y, ax.z)) * 0.75 + 0.004, ed = max(1.0 - smoothstep(0.0, px * 1.6, ex), 1.0 - smoothstep(0.0, px * 1.6, ey));
        col += mix(uIce, uInk, 0.5) * ed * (0.10 + 0.12 * y + 2.2 * lit);
        col += uInk * lit * 0.02;
        float k = haze(w);
        if (uMirror < 0.0) k *= 0.55 * exp(-P.y * 1.1);
        o = vec4(col * k, uMirror < 0.0 ? 0.0 : 0.94);
      }`);
    use(rp);
    gl.uniform2fv(rp.u("uAt"), new Float32Array(AT.flat()));
    gl.uniform1f(rp.u("uMirror"), -1);
    L.depth("less", true);
    L.blend("add");
    L.drawTris(G.boxes);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(rp.u("uMirror"), 1);
    L.blend("over");
    L.drawTris(G.boxes);

    /* light over the racks that run late: as tall as the excess */
    use(L.program("hall.beam", FX + /* glsl */ `
      layout(location=0) in vec3 aP; layout(location=1) in float aE; layout(location=2) in float aC; out vec2 q; out float ex, cause, w;
      void main() {
        q = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1)); float hgt = aE * ${RISE.toFixed(1)};
        vec3 v = viewOf(vec3(aP.x, aP.y + q.y * hgt, aP.z) * K); v.x += q.x * ${(W * 0.9).toFixed(3)} * K; vec4 c = clipOf(v); w = c.w; ex = aE; cause = aC; gl_Position = c;
      }`, FX + /* glsl */ `
      in vec2 q; in float ex, cause, w; out vec4 o;
      void main() {
        float x = abs(q.x), core = smoothstep(0.14, 0.02, x), halo = exp(-x * x * 9.0), up = pow(max(1.0 - q.y, 0.0), 1.4);
        float rung = 0.55 + 0.45 * step(0.35, fract(q.y * ex * 100.0 * 0.5)), tip = smoothstep(0.03, 0.0, abs(q.y - 0.985)) * step(x, 0.5);
        o = vec4(toneOf(cause) * min(1.0, 0.22 + ex * 6.0) * (core * (0.25 + 1.5 * up) * rung + halo * up * 0.35 + tip * 1.6) * haze(w), 0.0);
      }`));
    L.depth("less");
    L.blend("add");
    L.drawQuads(G.beams);

    /* the network overhead, with a pulse for the all-reduce that closes every step */
    const tp = use(L.program("hall.tray", FX + /* glsl */ `
      layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec2 aU; out float u, side, w;
      void main() {
        vec4 a = clipOf(viewOf(aA * K)), b = clipOf(viewOf(aB * K)); vec2 d = normalize((b.xy / b.w - a.xy / a.w) * uView.xy + 1e-5);
        float s = float(gl_VertexID & 1) * 2.0 - 1.0; bool e = gl_VertexID > 1; vec4 c = e ? b : a;
        c.xy += vec2(-d.y, d.x) * s * 1.6 / uView.xy * 2.0 * c.w; side = s; u = e ? aU.y : aU.x; w = c.w; gl_Position = c;
      }`, FX + /* glsl */ `
      in float u, side, w; out vec4 o; uniform float uRun;
      void main() {
        float l = smoothstep(0.75, 0.2, abs(side)), p = fract(u / 9.0 - uRun), f = exp(-(1.0 - p) * 9.0);
        o = vec4((uIce * 0.10 + mix(uIce, uInk, 0.4) * f * 1.6) * l * haze(w), 0.0);
      }`));
    gl.uniform1f(tp.u("uRun"), run.at / 60);
    L.drawQuads(G.trays);
  }

  /** Pod names at the corner of their trays and the findings' tags over their racks. */
  private type(th: Theme, s: number) {
    const g = this.g, ex = shownEx();
    for (let q = 0; q < 8; q++) {
      const [x, z] = AT[q * 16], on = hub.isLit(`pod:${q}`);
      this.pr(x - PITCH * 0.6, H + 0.42, z);
      this.label(`P${q}`, this.px - 3, this.py, on ? th.accent : th.text, 7.5, "right", on ? 1 : q < 4 ? 0.75 : 0.5, true, 600);
    }
    const want = new Map<number, { ink: string; note: string; lit: boolean }>();
    for (const fd of hub.findings) {
      const open = hub.inspect?.id === fd.id;
      if (fd.severity === "info" && !open) continue;
      for (const id of fd.evidence)
        if (id.startsWith("rack:") && !want.has(Number(id.slice(5))) && want.size < 8) want.set(Number(id.slice(5)), { ink: sevTone(th, fd.severity), note: fd.notes?.[id] ?? "", lit: open || hub.isLit(id) });
    }
    for (const [r, t] of want) if (!this.tagS.has(r)) this.tagS.set(r, { a: 0, ...t });
    for (const [r, t] of this.tagS) {
      const on = want.get(r);
      if (on) Object.assign(t, on);
      t.a = this.fade.to(t.a, on ? 1 : 0);
      if (!on && t.a === 0) this.tagS.delete(r);
    }
    for (const [r, t] of this.tagS) {
      const [x, z] = AT[r];
      this.pr(x, H + Math.max(0.3, this.rise[r] * RISE), z);
      const px = this.px, py = this.py, ty = Math.max(this.clear[1] + 12, py - 16), name = `RK${r}`, v = `+${(ex[r * S + s] * 100).toFixed(1)}%`;
      const ink = alpha(t.ink, (t.lit ? 1 : 0.85) * t.a);
      g.strokeStyle = ink;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + 8, ty);
      g.lineTo(px + 62, ty);
      g.stroke();
      this.label(`${name} ${t.note}`, px + 11, ty - 6, alpha(th.text, t.a), 7, "left", 1, true, 600);
      this.label(v, px + 11, ty + 7, ink, 7, "left", 1, true, 600);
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
