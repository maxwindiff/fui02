import { lin, lineProgram, type Batch, type Light, type LightCam, type Rgb, type Theme } from "../ax";

type V = [number, number, number];
export interface SiteMesh { p: V[]; f: number[][]; e: [number, number][] }
export const LAYERS = ["shell", "core", "glass", "hyd", "sensor", "load", "hot"] as const;
export type SiteLayer = (typeof LAYERS)[number];
/** Coordinate frames a part can move with. `world` is the identity, for geometry built per frame. */
export const FRAMES = ["base", "upper", "boom", "stick", "bucket", "truck", "world"] as const;
export type SiteFrame = (typeof FRAMES)[number];
export interface SitePart { frame: SiteFrame; mesh: SiteMesh; layer: SiteLayer; fine?: boolean }

export interface SiteScene {
  parts: SitePart[];
  /** World-space geometry rebuilt each frame, such as cylinders and loads. */
  live: SitePart[];
  /** Maps a point of a frame to world meters. */
  world: (frame: SiteFrame, p: V) => V;
  /** The world position of the excavator's base, which the camera follows. */
  base: number[];
  terrain: { x0: number; y0: number; cell: number; nx: number; ny: number; h: Float32Array; age: Float32Array };
  t: number;
  heading: number;
  /** Headings of the dig and the truck in this pass, and recent headings of the swing. */
  dig: number | null;
  dump: number | null;
  past: number[];
  truck: { x: number; y: number; yaw: number };
  rock: number[];
  rockLit: boolean;
  /** World polylines with a strength and a palette tone. */
  trails: { p: V[]; a: number; hot?: boolean }[];
  /** Loose material as x, y, z, size in px, heat from 0 to 1. */
  grains: number[];
  show: { lidar: boolean; cuts: boolean; ring: boolean; glass: boolean; core: boolean };
}

/** World meters to scene units, as `SimScene.P()` maps them. */
const SCENE = /* glsl */ `
uniform vec2 uBase;
vec3 sceneOf(vec3 w) { return vec3((w.x - uBase.x - 3.0) / 11.0, (w.z - 1.2) / 11.0, -(w.y - 3.0) / 11.0); }
`;

const GROUND = /* glsl */ `
uniform sampler2D uH; uniform vec4 uT;
vec2 cellAt(ivec2 i) { return texelFetch(uH, clamp(i, ivec2(0), textureSize(uH, 0) - 1), 0).rg; }
float outside(vec2 p) { vec2 g = (p - uT.xy) / uT.z, n = vec2(textureSize(uH, 0)); return max(max(max(-g.x, g.x - n.x), max(-g.y, g.y - n.y)), 0.0) * uT.z; }
/** The surveyed height, and past the survey rolling ground that rises into ridges. */
float ground(vec2 p) {
  vec2 f = (p - uT.xy) / uT.z - 0.5; ivec2 i = ivec2(floor(f)); vec2 u = f - floor(f); u = u * u * (3.0 - 2.0 * u);
  float h = mix(mix(cellAt(i).x, cellAt(i + ivec2(1, 0)).x, u.x), mix(cellAt(i + ivec2(0, 1)).x, cellAt(i + ivec2(1, 1)).x, u.x), u.y);
  float o = outside(p);
  h += min(1.0, o / 5.0) * (0.9 * sin(p.x * 0.19 + p.y * 0.11) + 0.6 * sin(p.x * 0.07 - p.y * 0.23 + 1.3));
  return h + smoothstep(6.0, 60.0, o) * (fbm(p * 0.045 + 3.1) * 22.0 - 5.0);
}
`;

const FRAME = /* glsl */ `uniform mat4 uFrame[7]; uniform vec3 uLay[7];`;

const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function normalOf(p: V[], f: number[]): V {
  let n: V = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = p[f[i]], b = p[f[(i + 1) % f.length]];
    n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
  }
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

const TRI = [3, 3, 3], EDGE = [3, 3, 4], DOT = [3, 3, 3];

/** Appends a part's triangles, edges and, with `dots`, points scattered over its faces by area. */
function emit(pt: SitePart, tri: number[], edge: number[], dots?: number[]) {
  const fr = FRAMES.indexOf(pt.frame), ly = LAYERS.indexOf(pt.layer), { p, f, e } = pt.mesh;
  for (const fc of f) {
    const n = normalOf(p, fc);
    for (let i = 1; i + 1 < fc.length; i++) {
      const [a, b, c] = [p[fc[0]], p[fc[i]], p[fc[i + 1]]];
      for (const v of [a, b, c]) tri.push(...v, ...n, fr, ly, 0);
      if (!dots || pt.layer === "load") continue;
      const area = Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])) / 2;
      let k = area * (pt.layer === "shell" || pt.layer === "glass" ? 260 : 140);
      k = Math.floor(k) + (Math.random() < k % 1 ? 1 : 0);
      for (let j = 0; j < k; j++) {
        let u = Math.random(), v = Math.random();
        if (u + v > 1) (u = 1 - u), (v = 1 - v);
        dots.push(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v, a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v, ...n, fr, ly, Math.random());
      }
    }
  }
  for (const [a, b] of e) edge.push(...p[a], ...p[b], fr, ly, pt.fine ? 0.16 : 1, pt.fine ? 0.3 : 0.9);
}

export class SiteLight {
  private tri: Batch;
  private edge: Batch;
  private dots: Batch;
  private tri2: Batch;
  private edge2: Batch;
  private lidar: Batch;
  private grain: Batch;
  private trail: Batch;
  private built: SitePart[] | null = null;
  private htex: WebGLTexture | null = null;
  private hbuf = new Float32Array(0);
  private hkey = "";
  private counts = { shellAt: 0 };

  constructor(private L: Light) {
    this.tri = L.batch(TRI);
    this.edge = L.batch(EDGE, true);
    this.dots = L.batch(DOT);
    this.tri2 = L.batch(TRI);
    this.edge2 = L.batch(EDGE, true);
    this.lidar = L.batch([2, 2]);
    this.grain = L.batch([3, 2]);
    this.trail = L.batch([3, 3, 4, 1], true);
    const pts: number[] = [];
    // the return density falls with the distance from the site, as a scanner's does
    for (let i = 0; i < 210000; i++) {
      const r = 1.5 + 78 * Math.random() ** 1.7, a = Math.random() * Math.PI * 2;
      pts.push(Math.cos(a) * r * 1.15, Math.sin(a) * r, Math.random(), Math.random());
    }
    L.fill(this.lidar, pts, true);
  }

  private build(parts: SitePart[]) {
    const tri: number[] = [], edge: number[] = [], dots: number[] = [];
    // solids first, so that the translucent shells drawn after them can show what they hold
    const solid = parts.filter((p) => p.layer !== "shell" && p.layer !== "glass"), skin = parts.filter((p) => p.layer === "shell" || p.layer === "glass");
    for (const p of solid) emit(p, tri, edge, p.fine ? undefined : dots);
    this.counts.shellAt = tri.length / 9;
    for (const p of skin) emit(p, tri, edge, p.fine ? undefined : dots);
    this.L.fill(this.tri, tri, true);
    this.L.fill(this.edge, edge, true);
    this.L.fill(this.dots, dots, true);
    this.built = parts;
  }

  render(g: CanvasRenderingContext2D, w: number, h: number, dpr: number, cam: LightCam, time: number, th: Theme, S: SiteScene) {
    const L = this.L;
    if (this.built !== S.parts) this.build(S.parts);
    const T = S.terrain, n = T.nx * T.ny;
    if (this.hbuf.length !== n * 2) this.hbuf = new Float32Array(n * 2);
    let sum = 0;
    for (let i = 0; i < n; i++) (this.hbuf[i * 2] = T.h[i]), (this.hbuf[i * 2 + 1] = T.age[i]), (sum += T.h[i] * (i + 1) + T.age[i] * 1e-3);
    if (!this.htex || this.hkey !== String(sum)) (this.htex = L.data(this.htex, T.nx, T.ny, 2, this.hbuf)), (this.hkey = String(sum));

    const live = { tri: [] as number[], edge: [] as number[] };
    for (const p of S.live) emit(p, live.tri, live.edge);
    L.fill(this.tri2, live.tri);
    L.fill(this.edge2, live.edge);
    L.fill(this.grain, S.grains);
    const s = (p: V): V => [(p[0] - S.base[0] - 3) / 11, (p[2] - 1.2) / 11, -(p[1] - 3) / 11];
    const tr: number[] = [], ice = lin(th.s3), hot = lin(th.accent);
    for (const t of S.trails)
      for (let i = 1; i < t.p.length; i++) {
        const head = i / t.p.length, c = t.hot ? hot : ice, k = t.a * (t.hot ? 0.25 + 1.1 * head * head : 0.6);
        tr.push(...s(t.p[i - 1]), ...s(t.p[i]), c[0], c[1], c[2], k, t.hot ? 1.6 : 1);
      }
    L.fill(this.trail, tr);

    const m = new Float32Array(7 * 16);
    FRAMES.forEach((fr, k) => {
      const f = (p: V): V => (fr === "world" ? p : S.world(fr, p));
      const o = f([0, 0, 0]);
      for (const [c, e] of [[0, f([1, 0, 0])], [1, f([0, 1, 0])], [2, f([0, 0, 1])]] as [number, V][]) for (let r = 0; r < 3; r++) m[k * 16 + c * 4 + r] = e[r] - o[r];
      for (let r = 0; r < 3; r++) m[k * 16 + 12 + r] = o[r];
      m[k * 16 + 15] = 1;
    });
    const tone: Record<SiteLayer, Rgb> = { shell: lin(th.text), core: lin(th.s4), glass: lin(th.s3), hyd: lin(th.s4), sensor: lin(th.s3), load: lin(th.warn), hot: lin(th.alert, 2.2) };
    const lay = new Float32Array(LAYERS.flatMap((l) => tone[l]));

    L.render(g, w, h, dpr, cam, time, () => this.draw(S, th, m, lay), { bloom: 0.4, knee: 0.75, exposure: 0.66, grain: 0.024, fringe: 2.0 });
  }

  private draw(S: SiteScene, th: Theme, m: Float32Array, lay: Float32Array) {
    const L = this.L, T = S.terrain;
    const ice = lin(th.s3), amber = lin(th.s4), warn = lin(th.warn), red = lin(th.alert), ink = lin(th.text), ok = lin(th.ok);

    /* ground */
    const N = 260;
    const gp = L.program("site.ground", SCENE + GROUND + /* glsl */ `
      out vec2 xy; out float fog;
      const int N = ${N};
      float spread(float s) { return s * 34.0 + sign(s) * pow(abs(s), 3.0) * 66.0; }
      void main() {
        int q = gl_VertexID / 6, k = gl_VertexID % 6; ivec2 c = ivec2(q % N, q / N) + ivec2(k == 1 || k == 2 || k == 4 ? 1 : 0, k == 2 || k == 4 || k == 5 ? 1 : 0);
        vec2 s = vec2(c) / float(N) * 2.0 - 1.0;
        xy = uBase + vec2(4.0, 2.0) + vec2(spread(s.x), spread(s.y));
        vec4 p = clipOf(viewOf(sceneOf(vec3(xy, ground(xy)))));
        fog = p.w; gl_Position = p;
      }`, SCENE + GROUND + /* glsl */ `
      in vec2 xy; in float fog; out vec4 o;
      uniform vec3 uIce, uAmber, uWarn, uRed, uInk, uOk; uniform vec4 uHead; uniform vec3 uTruck; uniform vec4 uRock; uniform float uNow, uRing, uCuts;
      const float PI = 3.14159265;
      float rough(vec2 p) { return fbm(p * 1.7) * 0.22 + fbm(p * 6.0) * 0.05; }
      float band(float d, float w) { float a = fwidth(d); return 1.0 - smoothstep(w - a, w + a, abs(d)); }
      float turnTo(float a, float b) { return abs(mod(a - b + PI, 2.0 * PI) - PI); }
      void main() {
        float e = 0.16, h = ground(xy), r0 = rough(xy);
        vec3 n = normalize(vec3(-(ground(xy + vec2(e, 0)) - ground(xy - vec2(e, 0))) / (2.0 * e) - (rough(xy + vec2(0.05, 0)) - r0) / 0.05 * 0.55,
                                -(ground(xy + vec2(0, e)) - ground(xy - vec2(0, e))) / (2.0 * e) - (rough(xy + vec2(0, 0.05)) - r0) / 0.05 * 0.55, 1.0));
        vec2 c = xy - uBase; float d = length(c), a = atan(c.y, c.x);
        float key = max(dot(n, normalize(vec3(-0.62, 0.55, 0.42))), 0.0), fill = max(dot(n, normalize(vec3(0.7, -0.5, 0.35))), 0.0);
        float hi = smoothstep(0.2, 4.6, h);
        vec3 rock = mix(mix(uInk, uIce, 0.62), mix(uInk, uAmber, 0.72), hi);
        vec3 col = rock * (0.006 + 0.06 * key * key + 0.012 * fill) * (0.6 + 0.8 * r0 * 4.0);
        // contour lines every half meter, every fifth one stronger
        float q = h / 0.5 + 0.27, fw = fwidth(q), l = 1.0 - smoothstep(0.0, 1.25, abs(fract(q - 0.5) - 0.5) / max(fw, 1e-4));
        float major = 1.0 - step(0.5, mod(floor(q + 0.5), 5.0));
        col += rock * l * (0.035 + 0.16 * major) * (1.0 - smoothstep(0.35, 0.9, fw)) * smoothstep(0.0, 0.004, fw);
        // freshly cut ground still glows
        ivec2 ci = ivec2(floor((xy - uT.xy) / uT.z)); float age = uNow - cellAt(ci).y;
        float cut = outside(xy) > 0.0 ? 0.0 : uCuts * (1.0 - smoothstep(0.0, 30.0, age)) * step(0.0, age);
        col += uWarn * cut * (0.03 + 0.10 * key + 0.10 * l);
        // hard ground: hatching inside a broken outline
        float rd = length(xy - uRock.xy) - uRock.z, rk = smoothstep(0.05, -0.05, rd);
        float ht = fract((xy.x + xy.y) * 1.1); col += uRed * rk * uRock.w * (0.05 + 0.3 * smoothstep(0.42, 0.5, abs(ht - 0.5)));
        col += uRed * uRock.w * band(rd, 0.05) * step(0.35, fract(atan(xy.y - uRock.y, xy.x - uRock.x) * 6.0)) * 1.4;
        // contact shade under the machines, and the light their internals throw on the ground
        vec2 tq = xy - uTruck.xy; float ct = cos(uTruck.z), st = sin(uTruck.z); tq = vec2(tq.x * ct + tq.y * st, -tq.x * st + tq.y * ct);
        float sh = max(smoothstep(1.6, -0.4, length(max(abs(c) - vec2(2.4, 1.3), 0.0))), smoothstep(1.6, -0.4, length(max(abs(tq + vec2(0.9, 0)) - vec2(5.2, 1.3), 0.0))));
        col *= 1.0 - 0.85 * sh;
        col += uAmber * (0.055 * exp(-d * d / 26.0) + 0.045 * exp(-dot(tq * vec2(0.6, 1.0), tq * vec2(0.6, 1.0)) / 14.0)) * (0.5 + key);
        // the work light: a pool ahead of the cab that turns with the swing
        float ah = a - uHead.x; ah = mod(ah + PI, 2.0 * PI) - PI;
        float lamp = smoothstep(0.42, 0.05, abs(ah)) * smoothstep(1.5, 4.5, d) / (1.0 + d * d / 60.0);
        col += mix(uInk, uWarn, 0.25) * lamp * (0.05 + 0.34 * max(dot(n, normalize(vec3(-c / max(d, 0.1), 0.45))), 0.0)) * (0.7 + 1.2 * r0 * 4.0);
        // the heading ring, laid on the ground
        if (uRing > 0.0) {
          float deg = a * 180.0 / PI, px = fwidth(d);
          float core = band(d - 10.65, 0.17), edges = band(d - 10.45, 0.02) + band(d - 10.86, 0.02);
          float swept = smoothstep(0.55, 0.0, turnTo(a, uHead.x));
          col += uAmber * uRing * (core * (0.05 + 0.9 * swept * swept) + edges * (0.55 + 2.0 * swept));
          float t10 = abs(mod(deg + 5.0, 10.0) - 5.0), t30 = abs(mod(deg + 15.0, 30.0) - 15.0), t2 = abs(mod(deg + 1.0, 2.0) - 1.0), pd = PI / 180.0 * d;
          float seg = band(d - 11.32, 0.13) * (1.0 - smoothstep(0.02, 0.05, t10 * pd)) + band(d - 11.42, 0.25) * (1.0 - smoothstep(0.03, 0.06, t30 * pd));
          seg += 0.4 * band(d - 11.2, 0.05) * (1.0 - smoothstep(0.015, 0.035, t2 * pd));
          col += uInk * uRing * seg * 0.75;
          col += uInk * uRing * 0.16 * (band(d - 6.4, 0.014) * step(0.4, fract(deg / 6.0)) + band(d - 13.4, 0.016) * step(0.62, fract(deg / 15.0 + uTime * 0.05)));
          col += uAmber * uRing * band(d - 13.7, 0.09) * step(turnTo(a, uTime * 0.12), 0.35) * 0.5;
          col += uInk * uRing * band(d - 10.65, 0.62) * (1.0 - smoothstep(0.05, 0.09, turnTo(a, uHead.x) * d)) * 3.0;
          if (uHead.w > 0.5) {
            col += uIce * uRing * band(d - 10.65, 0.45) * (1.0 - smoothstep(0.05, 0.1, turnTo(a, uHead.y) * d)) * 3.0;
            col += uOk * uRing * band(d - 10.65, 0.45) * (1.0 - smoothstep(0.05, 0.1, turnTo(a, uHead.z) * d)) * 3.0;
          }
        }
        float far = 1.0 - smoothstep(24.0, 82.0, d);
        o = vec4(col * far, far);
      }`);
    let gl = L.use(gp);
    const env = (p: typeof gp) => {
      gl = L.use(p);
      gl.uniform2f(p.u("uBase"), S.base[0], 0);
      L.bind(p, "uH", this.htex!, 0);
      gl.uniform4f(p.u("uT"), T.x0, T.y0, T.cell, 0);
    };
    env(gp);
    for (const [k, c] of [["uIce", ice], ["uAmber", amber], ["uWarn", warn], ["uRed", red], ["uInk", ink], ["uOk", ok]] as [string, Rgb][]) gl.uniform3f(gp.u(k), ...c);
    gl.uniform4f(gp.u("uHead"), S.heading, S.dig ?? 0, S.dump ?? 0, S.dig != null ? 1 : 0);
    gl.uniform3f(gp.u("uTruck"), S.truck.x, S.truck.y, S.truck.yaw);
    gl.uniform4f(gp.u("uRock"), S.rock[0], S.rock[1], S.rock[2], S.rockLit ? 1 : 0.4);
    gl.uniform1f(gp.u("uNow"), S.t);
    gl.uniform1f(gp.u("uRing"), S.show.ring ? 1 : 0);
    gl.uniform1f(gp.u("uCuts"), S.show.cuts ? 1 : 0);
    L.drawCount(N * N * 6);

    /* lidar returns, out of focus away from the machines */
    if (S.show.lidar) {
      const lp = L.program("site.lidar", `layout(location=0) in vec2 aP; layout(location=1) in vec2 aR;` + SCENE + GROUND + /* glsl */ `
        uniform vec3 uIce, uAmber, uWarn, uInk; uniform float uNow, uCuts; out vec4 col;
        void main() {
          vec2 xy = uBase + vec2(4.0, 2.0) + aP; float h = ground(xy);
          vec2 e = vec2(0.4, 0.0); float slope = length(vec2(ground(xy + e) - h, ground(xy + e.yx) - h)) / 0.4;
          vec3 v = viewOf(sceneOf(vec3(xy, h + 0.02 + aR.y * aR.y * 0.05))); vec4 p = clipOf(v);
          ivec2 ci = ivec2(floor((xy - uT.xy) / uT.z)); float age = uNow - cellAt(ci).y;
          float cut = outside(xy) > 0.0 ? 0.0 : uCuts * (1.0 - smoothstep(0.0, 30.0, age)) * step(0.0, age);
          float hi = smoothstep(0.0, 4.4, h);
          vec3 c = mix(mix(uInk, uIce, 0.75), mix(uInk, uAmber, 0.85), hi);
          c = mix(c, uWarn * 1.6, cut);
          float coc = abs(1.0 - uProj.y / p.w) * 7.5, s = 1.15 + aR.x * aR.x * 0.9 + coc;
          float d = length(aP);
          float a = (0.06 + 0.2 * smoothstep(0.1, 1.2, slope) + 0.35 * cut) * (0.35 + 0.65 * aR.y) / (1.0 + coc * coc * 0.85);
          a *= 1.0 + 5.0 * step(0.988, aR.x);
          a *= 1.0 - smoothstep(26.0, 78.0, d);
          p.z -= 0.004 * p.w; gl_Position = p; gl_PointSize = s * uView.z; col = vec4(c, a);
        }`, /* glsl */ `
        in vec4 col; out vec4 o;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; o = vec4(col.rgb * col.a * (1.0 - smoothstep(0.72, 1.0, r)), 0.0); }`);
      env(lp);
      for (const [k, c] of [["uIce", ice], ["uAmber", amber], ["uWarn", warn], ["uInk", ink]] as [string, Rgb][]) gl.uniform3f(lp.u(k), ...c);
      gl.uniform1f(lp.u("uNow"), S.t);
      gl.uniform1f(lp.u("uCuts"), S.show.cuts ? 1 : 0);
      L.blend("add");
      L.depth("less");
      L.drawPoints(this.lidar);
    }

    /* machines */
    const VS = SCENE + FRAME + /* glsl */ `
      layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aM;
      out vec3 N, V, W, P; flat out int layer;
      void main() {
        int f = int(aM.x); vec3 w = (uFrame[f] * vec4(aP, 1.0)).xyz; W = mat3(uFrame[f]) * aN;
        vec3 v = viewOf(sceneOf(w)); N = turn(vec3(W.x, W.z, -W.y)); V = v; P = aP; layer = int(aM.y); gl_Position = clipOf(v);
      }`;
    const mp = L.program("site.solid", VS, FRAME + /* glsl */ `
      in vec3 N, V, W, P; flat in int layer; out vec4 o; uniform vec3 uAmber, uInk; uniform float uSkin;
      void main() {
        vec3 e = eyeDir(V), n = normalize(N), w = normalize(W); if (dot(n, e) < 0.0) { n = -n; w = -w; }
        float fr = pow(clamp(1.0 - dot(n, e), 0.0, 1.0), 2.6), key = max(dot(w, normalize(vec3(-0.62, 0.55, 0.52))), 0.0);
        vec3 c = uLay[layer];
        bool skin = layer == 0 || layer == 2;
        float ln = 0.5 + 0.5 * smoothstep(0.35, 0.5, abs(fract(P.z * 9.0) - 0.5));
        vec3 col = c * (skin ? 0.006 + 0.05 * key * key + 0.16 * fr : 0.05 + 0.26 * key + 0.35 * fr) * ln;
        col += uAmber * 0.05 * max(-w.z, 0.0);
        if (layer == 2) col += c * pow(max(dot(reflect(-e, n), normalize(vec3(-0.3, 0.75, 0.55))), 0.0), 24.0) * 1.5;
        if (layer == 6) col = c * (0.7 + fr);
        if (layer == 5) col = c * (0.10 + 0.55 * key);
        float a = skin ? (layer == 2 ? 0.25 : 0.7) : 1.0;
        o = vec4(col, a);
      }`);
    const machine = (p: typeof mp) => {
      gl = L.use(p);
      gl.uniform2f(p.u("uBase"), S.base[0], 0);
      gl.uniformMatrix4fv(p.u("uFrame"), false, m);
      gl.uniform3fv(p.u("uLay"), lay);
      gl.uniform3f(p.u("uAmber"), ...amber);
    };
    machine(mp);
    const skins = this.tri.n - this.counts.shellAt;
    if (S.show.core) {
      L.blend("off");
      L.depth("less", true);
      gl.bindVertexArray(this.tri.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.counts.shellAt);
      L.drawTris(this.tri2);
    }
    // the shells lay down depth first, so only their nearest faces show over what is inside
    if (S.show.glass) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      gl.colorMask(false, false, false, false);
      L.depth("less", true);
      gl.bindVertexArray(this.tri.vao);
      gl.drawArrays(gl.TRIANGLES, this.counts.shellAt, skins);
      gl.colorMask(true, true, true, true);
      L.blend("over");
      L.depth("less");
      gl.drawArrays(gl.TRIANGLES, this.counts.shellAt, skins);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    const dp = L.program("site.dots", VS.replace("gl_Position = clipOf(v);", `gl_Position = clipOf(v); gl_Position.z -= 0.003 * gl_Position.w; S = aM.z; gl_PointSize = (0.9 + 1.1 * S * S) * uView.z;`).replace("out vec3 N,", "out float S; out vec3 N,"), FRAME + /* glsl */ `
      in float S; in vec3 N, V, W, P; flat in int layer; out vec4 o; uniform float uK;
      void main() {
        vec3 e = eyeDir(V), n = normalize(N), w = normalize(W); if (dot(n, e) < 0.0) { n = -n; w = -w; }
        float fr = pow(clamp(1.0 - dot(n, e), 0.0, 1.0), 2.0), key = max(dot(w, normalize(vec3(-0.62, 0.55, 0.52))), 0.0);
        float tw = 0.6 + 0.4 * sin(uTime * (1.0 + S * 3.0) + S * 80.0);
        o = vec4(uLay[layer] * uK * (0.06 + 0.5 * key + 0.7 * fr) * (0.25 + S * S * tw * 1.3), 0.0);
      }`);
    machine(dp);
    gl.uniform1f(dp.u("uK"), 0.075);
    L.blend("add");
    L.depth("less");
    L.drawPoints(this.dots);

    const ep = L.program("site.edge", SCENE + FRAME + /* glsl */ `
      layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec4 aM;
      out vec4 col; out float side; out float hw; uniform float uGain;
      void main() {
        int f = int(aM.x);
        vec4 a = clipOf(viewOf(sceneOf((uFrame[f] * vec4(aA, 1.0)).xyz))), b = clipOf(viewOf(sceneOf((uFrame[f] * vec4(aB, 1.0)).xyz)));
        if (a.w < 0.06 || b.w < 0.06) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec2 pa = a.xy / a.w * uView.xy, pb = b.xy / b.w * uView.xy, d = pb - pa; float l = length(d); d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
        float s = float(gl_VertexID & 1) * 2.0 - 1.0; bool end = gl_VertexID > 1;
        hw = aM.w * uView.z * 0.5 + 0.75; vec4 c = end ? b : a;
        c.xy += vec2(-d.y, d.x) * s * hw / uView.z * 2.0 / uView.xy * c.w; c.z -= 0.0035 * c.w;
        int ly = int(aM.y); float k = ly == 0 ? 0.26 : ly == 1 ? 0.5 : ly == 2 ? 0.8 : ly == 3 ? 0.4 : ly == 6 ? 3.0 : 0.8;
        side = s * hw; col = vec4(uLay[ly], k * aM.z * uGain); gl_Position = c;
      }`, /* glsl */ `
      in vec4 col; in float side; in float hw; out vec4 o;
      void main() { o = vec4(col.rgb * col.a * clamp(hw - abs(side), 0.0, 1.0), 0.0); }`);
    machine(ep);
    // edges in view burn; the ones behind a surface stay as a trace
    for (const [test, k] of [["less", 1], ["greater", 0.05]] as const) {
      L.depth(test);
      gl.uniform1f(ep.u("uGain"), k);
      L.drawQuads(this.edge);
      if (S.show.core) L.drawQuads(this.edge2);
    }

    /* light in the air: the work light's cone, the bucket's paths, loose material */
    const cp = L.program("site.cone", SCENE + FRAME + /* glsl */ `
      out float along, across;
      void main() {
        int k = gl_VertexID % 3, i = gl_VertexID / 3; float t = float(i + (k == 2 ? 1 : 0)) / 40.0;
        along = k == 0 ? 0.0 : 1.0; across = (float(i) + 0.5) / 40.0 * 2.0 - 1.0;
        float a = (t * 2.0 - 1.0) * 0.36, r = k == 0 ? 0.0 : 13.0;
        vec3 w = (uFrame[1] * vec4(1.8 + cos(a) * r, 1.05 + sin(a) * r, k == 0 ? 3.35 : 0.2, 1.0)).xyz;
        gl_Position = clipOf(viewOf(sceneOf(w)));
      }`, /* glsl */ `
      in float along, across; out vec4 o; uniform vec3 uTint;
      void main() { float k = pow(max(1.0 - along, 0.0), 2.2) * (1.0 - across * across); o = vec4(uTint * k * 0.10, 0.0); }`);
    machine(cp);
    gl.uniform3f(cp.u("uTint"), ...ink);
    L.depth("less");
    L.drawCount(120);

    const tl = lineProgram(L);
    gl = L.use(tl);
    gl.uniform1f(tl.u("uBias"), 0.002);
    for (const [test, k] of [["less", 1.4], ["greater", 0.35]] as const) {
      L.depth(test);
      gl.uniform1f(tl.u("uGain"), k);
      L.drawQuads(this.trail);
    }

    const pp = L.program("site.grain", SCENE + /* glsl */ `
      layout(location=0) in vec3 aP; layout(location=1) in vec2 aS; out float heat;
      void main() { vec4 p = clipOf(viewOf(sceneOf(aP))); p.z -= 0.004 * p.w; gl_Position = p; gl_PointSize = (aS.x + 1.5) * uView.z; heat = aS.y; }`, /* glsl */ `
      in float heat; out vec4 o; uniform vec3 uWarn, uInk;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; o = vec4(mix(uWarn * 0.7, uWarn * 2.4 + uInk, heat) * exp(-r * r * 3.5) * step(r, 1.0), 0.0); }`);
    gl = L.use(pp);
    gl.uniform2f(pp.u("uBase"), S.base[0], 0);
    gl.uniform3f(pp.u("uWarn"), ...warn);
    gl.uniform3f(pp.u("uInk"), ...ink);
    L.depth("less");
    L.drawPoints(this.grain);
  }
}
