import type { Theme } from "./core";

/*
 * A WebGL2 renderer for the views that need real light: solids with depth, point clouds in the hundreds of thousands
 * and an HDR bloom. All views share one context. A view opens a frame with its own size and camera, draws into a
 * multisampled 16-bit float target, and gets back a canvas that it copies onto its 2D canvas. Labels and other type
 * go on afterwards in 2D, so they stay sharp and outside the bloom.
 */

/** A camera in the terms of `AxView3D.pr()`, so a point drawn here lands on the pixel that `pr()` returns. */
export interface LightCam {
  yaw: number;
  pitch: number;
  dist: number;
  /** Pixels per unit at the origin, times `dist`. */
  f: number;
  /** The screen position of the origin in CSS px. */
  cx: number;
  cy: number;
}

export interface Post {
  /** Strength of the bloom added over the frame. */
  bloom?: number;
  /** The brightness above which light starts to bloom, in linear units. */
  knee?: number;
  exposure?: number;
  /** Strength of the film grain, which breaks up banding in dark gradients. */
  grain?: number;
  /** Red and blue fringe toward the corners, in CSS px. */
  fringe?: number;
}

export type Rgb = [number, number, number];

/** A palette hex color in linear light. */
export function lin(hex: string, k = 1): Rgb {
  const n = parseInt(hex.slice(1, 7), 16);
  const c = (v: number) => (v / 255) ** 2.2 * k;
  return [c(n >> 16), c((n >> 8) & 255), c(n & 255)];
}

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** `project()` for vertex shaders, and noise for both stages. */
const CAMERA = /* glsl */ `
uniform vec4 uCam;   // cos yaw, sin yaw, cos pitch, sin pitch
uniform vec4 uProj;  // px per unit times dist, dist, origin x, origin y
uniform vec3 uView;  // width, height, device pixel ratio
uniform float uTime;
vec3 viewOf(vec3 p) {
  float x1 = p.x * uCam.x + p.z * uCam.y, z1 = -p.x * uCam.y + p.z * uCam.x;
  return vec3(x1, p.y * uCam.z - z1 * uCam.w, p.y * uCam.w + z1 * uCam.z);
}
vec4 clipOf(vec3 v) {
  float w = uProj.y - v.z;
  const float n = 0.05, f = 40.0;
  return vec4((uProj.z / uView.x * 2.0 - 1.0) * w + v.x * uProj.x * 2.0 / uView.x,
              -((uProj.w / uView.y * 2.0 - 1.0) * w - v.y * uProj.x * 2.0 / uView.y),
              (f + n) / (f - n) * w - 2.0 * f * n / (f - n), w);
}
/** The direction from a scene point toward the camera. */
vec3 eyeDir(vec3 v) { return normalize(vec3(0.0, 0.0, uProj.y) - v); }
vec3 turn(vec3 n) {
  float x1 = n.x * uCam.x + n.z * uCam.y, z1 = -n.x * uCam.y + n.z * uCam.x;
  return vec3(x1, n.y * uCam.z - z1 * uCam.w, n.y * uCam.w + z1 * uCam.z);
}
`;

const NOISE = /* glsl */ `
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

const FULL = /* glsl */ `
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }
`;

export interface Program {
  p: WebGLProgram;
  u(name: string): WebGLUniformLocation | null;
}

/** A vertex buffer with its attribute layout, one entry of float count per attribute. */
export interface Batch {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
  stride: number;
  n: number;
  cap: number;
}

interface Target {
  w: number;
  h: number;
  ms: WebGLFramebuffer;
  msRb: WebGLRenderbuffer[];
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  mips: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }[];
  used: number;
}

export class Light {
  private static one: Light | null | undefined;
  /** Views that must drop their buffers and redraw when the context is lost and comes back. */
  private static heirs = new Set<() => void>();

  /** The shared renderer, or null when the browser has no float render targets. */
  static get(): Light | null {
    if (Light.one !== undefined) return Light.one;
    const cv = document.createElement("canvas");
    const gl = cv.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return (Light.one = null);
    gl.getExtension("OES_texture_float_linear");
    cv.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      Light.one = null;
    });
    cv.addEventListener("webglcontextrestored", () => {
      Light.one = undefined;
      for (const f of Light.heirs) f();
    });
    return (Light.one = new Light(cv, gl));
  }

  static onRestore(fn: () => void) {
    Light.heirs.add(fn);
    return () => void Light.heirs.delete(fn);
  }

  private programs = new Map<string, Program>();
  private targets = new Map<string, Target>();
  private empty: WebGLVertexArrayObject;
  private samples: number;
  private cam: LightCam = { yaw: 0, pitch: 0, dist: 4, f: 1, cx: 0, cy: 0 };
  private vw = 1;
  private vh = 1;
  private dpr = 1;
  private clock = 0;

  private constructor(readonly cv: HTMLCanvasElement, readonly gl: WebGL2RenderingContext) {
    this.empty = gl.createVertexArray()!;
    this.samples = Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array)[0] ?? 0);
  }

  /** Compiles `vs` and `fs` once under `name`. Both get the camera and noise functions in front of them. */
  program(name: string, vs: string, fs: string): Program {
    let P = this.programs.get(name);
    if (P) return P;
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, COMMON + CAMERA + NOISE + vs], [gl.FRAGMENT_SHADER, COMMON + CAMERA + NOISE + fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
    const locs = new Map<string, WebGLUniformLocation | null>();
    P = { p, u: (n) => (locs.has(n) ? locs.get(n)! : (locs.set(n, gl.getUniformLocation(p, n)), locs.get(n)!)) };
    this.programs.set(name, P);
    return P;
  }

  /** Makes `P` current and sets the camera uniforms. */
  use(P: Program) {
    const gl = this.gl, c = this.cam;
    gl.useProgram(P.p);
    gl.uniform4f(P.u("uCam"), Math.cos(c.yaw), Math.sin(c.yaw), Math.cos(c.pitch), Math.sin(c.pitch));
    gl.uniform4f(P.u("uProj"), c.f, c.dist, c.cx, c.cy);
    gl.uniform3f(P.u("uView"), this.vw, this.vh, this.dpr);
    gl.uniform1f(P.u("uTime"), this.clock);
    return gl;
  }

  /** A buffer of `layout.length` float attributes. With `instanced`, each entry is one instance. */
  batch(layout: number[], instanced = false): Batch {
    const gl = this.gl, vao = gl.createVertexArray()!, buf = gl.createBuffer()!, stride = layout.reduce((a, b) => a + b, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let o = 0;
    layout.forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, o * 4);
      if (instanced) gl.vertexAttribDivisor(i, 1);
      o += n;
    });
    gl.bindVertexArray(null);
    return { vao, buf, stride, n: 0, cap: 0 };
  }

  fill(b: Batch, data: Float32Array | number[], still = false) {
    const gl = this.gl, d = data instanceof Float32Array ? data : new Float32Array(data);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
    if (d.length > b.cap || still) {
      gl.bufferData(gl.ARRAY_BUFFER, d, still ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
      b.cap = d.length;
    } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
    b.n = d.length / b.stride;
  }

  /** A float texture of `ch` channels, sampled by texel. */
  data(tex: WebGLTexture | null, w: number, h: number, ch: 1 | 2 | 4, px: Float32Array) {
    const gl = this.gl, t = tex ?? gl.createTexture()!;
    const [int, fmt] = ch === 1 ? [gl.R32F, gl.RED] : ch === 2 ? [gl.RG32F, gl.RG] : [gl.RGBA32F, gl.RGBA];
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (!tex) {
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, gl.FLOAT, px);
    return t;
  }

  bind(P: Program, name: string, tex: WebGLTexture, unit = 0) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(P.u(name), unit);
  }

  drawTris(b: Batch) {
    if (!b.n) return;
    this.gl.bindVertexArray(b.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, b.n);
  }

  drawPoints(b: Batch) {
    if (!b.n) return;
    this.gl.bindVertexArray(b.vao);
    this.gl.drawArrays(this.gl.POINTS, 0, b.n);
  }

  /** Draws `n` vertices with no attributes, for shaders that build their geometry from `gl_VertexID`. */
  drawCount(n: number) {
    this.gl.bindVertexArray(this.empty);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, n);
  }

  /** Draws an instanced batch as a quad per instance; the vertex shader reads the corner from `gl_VertexID`. */
  drawQuads(b: Batch) {
    if (!b.n) return;
    this.gl.bindVertexArray(b.vao);
    this.gl.drawArraysInstanced(this.gl.TRIANGLE_STRIP, 0, 4, b.n);
  }

  /** Blending for what follows: `add` for light, `over` for premultiplied surfaces. */
  blend(mode: "add" | "over" | "off") {
    const gl = this.gl;
    if (mode === "off") return gl.disable(gl.BLEND);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, mode === "add" ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
  }

  depth(test: "less" | "greater" | "off", write = false) {
    const gl = this.gl;
    if (test === "off") gl.disable(gl.DEPTH_TEST);
    else {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(test === "less" ? gl.LEQUAL : gl.GREATER);
    }
    gl.depthMask(write);
  }

  private texture(w: number, h: number) {
    const gl = this.gl, t = gl.createTexture()!, fb = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { tex: t, fb, w, h };
  }

  private drop(t: Target) {
    const gl = this.gl;
    gl.deleteFramebuffer(t.ms);
    for (const r of t.msRb) gl.deleteRenderbuffer(r);
    for (const x of [t, ...t.mips]) (gl.deleteFramebuffer(x.fb), gl.deleteTexture(x.tex));
  }

  /** The render target of a view, kept by its size. The two least recently used go when more than six exist. */
  private target(w: number, h: number): Target {
    const key = `${w}x${h}`, gl = this.gl;
    let t = this.targets.get(key);
    if (!t) {
      const ms = gl.createFramebuffer()!, rb = [gl.createRenderbuffer()!, gl.createRenderbuffer()!];
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb[0]);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA16F, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb[0]);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb[1]);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb[1]);
      const mips = [];
      for (let k = 0, mw = w, mh = h; k < 6 && Math.min(mw, mh) > 8; k++) {
        mw = Math.max(1, mw >> 1);
        mh = Math.max(1, mh >> 1);
        mips.push(this.texture(mw, mh));
      }
      const c = this.texture(w, h);
      t = { w, h, ms, msRb: rb, tex: c.tex, fb: c.fb, mips, used: 0 };
      this.targets.set(key, t);
      if (this.targets.size > 6)
        for (const [k, old] of [...this.targets].filter(([k]) => k !== key).sort((a, b) => a[1].used - b[1].used).slice(0, 2)) {
          this.drop(old);
          this.targets.delete(k);
        }
    }
    t.used = performance.now();
    return t;
  }

  /**
   * Renders one frame of a view `w` by `h` CSS px at `dpr`. `draw` issues the draw calls, starting from depth writes
   * on and blending off. The result, toned and with bloom, is copied onto `g`, whose transform is left alone.
   */
  render(g: CanvasRenderingContext2D, w: number, h: number, dpr: number, cam: LightCam, time: number, draw: (L: Light) => void, post: Post = {}) {
    const gl = this.gl, W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    // the shared canvas only grows, since resizing it reallocates the drawing buffer
    if (this.cv.width < W) this.cv.width = W;
    if (this.cv.height < H) this.cv.height = H;
    const t = this.target(W, H);
    this.cam = cam;
    this.vw = w;
    this.vh = h;
    this.dpr = dpr;
    this.clock = time;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.ms);
    gl.viewport(0, 0, W, H);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.depth("less", true);
    this.blend("off");
    draw(this);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.depth("off");
    this.blend("off");
    gl.bindVertexArray(this.empty);

    const { bloom = 0.8, knee = 0.6, exposure = 1, grain = 0.02, fringe = 0 } = post;
    // each step down averages 13 taps, which keeps single bright pixels from flickering as they move
    const down = this.program("light.down", FULL, /* glsl */ `
      in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uKnee;
      vec3 at(float x, float y) { vec3 c = texture(uTex, uv + vec2(x, y) * uPx).rgb; return any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : c; }
      void main() {
        vec3 a = at(-2.,2.), b = at(0.,2.), c = at(2.,2.), d = at(-2.,0.), e = at(0.,0.), f = at(2.,0.), g = at(-2.,-2.), h = at(0.,-2.), i = at(2.,-2.);
        vec3 j = at(-1.,1.), k = at(1.,1.), l = at(-1.,-1.), m = at(1.,-1.);
        vec3 s = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
        if (uKnee > 0.0) { float q = max(s.r, max(s.g, s.b)); s = min(s, vec3(12.0)); s *= smoothstep(0.0, uKnee, q) * q / (q + uKnee * 0.25); }
        o = vec4(s, 1.0);
      }`);
    gl.useProgram(down.p);
    let src = { tex: t.tex, w: W, h: H };
    t.mips.forEach((m, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb);
      gl.viewport(0, 0, m.w, m.h);
      this.bind(down, "uTex", src.tex);
      gl.uniform2f(down.u("uPx"), 1 / src.w, 1 / src.h);
      gl.uniform1f(down.u("uKnee"), k ? 0 : knee);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = m;
    });
    const up = this.program("light.up", FULL, /* glsl */ `
      in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uK;
      vec3 at(float x, float y) { return texture(uTex, uv + vec2(x, y) * uPx).rgb; }
      void main() {
        o = vec4((at(0.,0.) * 4.0 + (at(-1.,0.) + at(1.,0.) + at(0.,-1.) + at(0.,1.)) * 2.0 + at(-1.,-1.) + at(1.,-1.) + at(-1.,1.) + at(1.,1.)) / 16.0 * uK, 0.0);
      }`);
    gl.useProgram(up.p);
    this.blend("add");
    for (let k = t.mips.length - 1; k > 0; k--) {
      const from = t.mips[k], to = t.mips[k - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      this.bind(up, "uTex", from.tex);
      gl.uniform2f(up.u("uPx"), 1 / from.w, 1 / from.h);
      gl.uniform1f(up.u("uK"), 0.85);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.blend("off");
    const out = this.program("light.out", FULL, /* glsl */ `
      in vec2 uv; out vec4 o; uniform sampler2D uTex, uGlow; uniform vec4 uPost; uniform float uFringe;
      vec3 tone(vec3 x) { x *= uPost.y; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      void main() {
        vec2 d = uv - 0.5; vec2 f = d * dot(d, d) * 4.0 * uFringe / uView.xy;
        vec4 s = texture(uTex, uv);
        vec3 c = uFringe > 0.0 ? vec3(texture(uTex, uv + f).r, s.g, texture(uTex, uv - f).b) : s.rgb;
        c += texture(uGlow, uv).rgb * uPost.x;
        c = pow(tone(c), vec3(1.0 / 2.2));
        c += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * uPost.z * smoothstep(0.0, 0.06, max(c.r, max(c.g, c.b)));
        c = max(c, 0.0);
        o = vec4(c, max(clamp(s.a, 0.0, 1.0), max(c.r, max(c.g, c.b))));
      }`);
    this.use(out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    this.bind(out, "uTex", t.tex, 0);
    this.bind(out, "uGlow", t.mips[0].tex, 1);
    gl.uniform4f(out.u("uPost"), (bloom / t.mips.length) * 1.6, exposure, grain, 0);
    gl.uniform1f(out.u("uFringe"), fringe);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);

    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.cv, 0, this.cv.height - H, W, H, 0, 0, W, H);
    g.restore();
  }
}

/** Whether `th` can carry emitted light. Light and print palettes keep the views' 2D drawing. */
export const canGlow = (th: Theme) => !th.light && !th.print;

/* shared marks ------------------------------------------------------------------------------------------------- */

/**
 * Lines of a constant width in CSS px. Each instance is two points in scene units, a color, a width and a strength.
 * Lines sit slightly toward the camera, so an edge wins over the faces that meet at it.
 */
export function lineProgram(L: Light) {
  return L.program("light.line", /* glsl */ `
    layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec4 aCol; layout(location=3) in float aW;
    out vec4 col; out float side; out float half_;
    uniform float uBias;
    void main() {
      vec4 a = clipOf(viewOf(aA)), b = clipOf(viewOf(aB));
      // a line that crosses behind the camera is cut at the near plane
      if (a.w < 0.06 && b.w < 0.06) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      if (a.w < 0.06) a = mix(a, b, (0.06 - a.w) / (b.w - a.w));
      if (b.w < 0.06) b = mix(b, a, (0.06 - b.w) / (a.w - b.w));
      vec2 pa = a.xy / a.w * uView.xy, pb = b.xy / b.w * uView.xy;
      vec2 d = pb - pa; float l = length(d); d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
      vec2 n = vec2(-d.y, d.x);
      float s = float(gl_VertexID & 1) * 2.0 - 1.0; bool end = gl_VertexID > 1;
      half_ = aW * uView.z * 0.5 + 0.75;
      vec4 c = end ? b : a;
      c.xy += (n * s * half_ / uView.z * 2.0 + d * (end ? 0.5 : -0.5)) / uView.xy * c.w;
      c.z -= uBias * c.w;
      side = s * half_; col = aCol; gl_Position = c;
    }`, /* glsl */ `
    in vec4 col; in float side; in float half_; out vec4 o; uniform float uGain;
    void main() { float a = clamp(half_ - abs(side), 0.0, 1.0) * col.a * uGain; o = vec4(col.rgb * a, 0.0); }`);
}

export const LINE = [3, 3, 4, 1];
