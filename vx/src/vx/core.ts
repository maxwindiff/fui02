export interface Palette {
  label: string;
  void: string;
  void2: string;
  ink: string;
  ink2: string;
  ink3: string;
  ink4: string;
  alert: string;
}

export const PALETTES: Record<string, Palette> = {
  p1: { label: "P1", void: "#171416", void2: "#221d21", ink: "#ff6a2b", ink2: "#3fe3c4", ink3: "#ffd23f", ink4: "#b48cff", alert: "#ff2b62" },
  p2: { label: "P2", void: "#050605", void2: "#0f110e", ink: "#a6ff5e", ink2: "#ff8a1f", ink3: "#a77bff", ink4: "#4fd8ff", alert: "#ff2f46" },
  p3: { label: "P3", void: "#0d0c13", void2: "#1c1926", ink: "#ff3f8e", ink2: "#46d8ff", ink3: "#b06bff", ink4: "#f4f0ff", alert: "#fff35a" },
  p4: { label: "P4", void: "#040605", void2: "#0c110e", ink: "#4dff8a", ink2: "#3fd0ff", ink3: "#e8ff5a", ink4: "#ff8f6b", alert: "#ff4f6e" },
  p5: { label: "P5", void: "#090806", void2: "#15110c", ink: "#ffab2e", ink2: "#5ec8ff", ink3: "#ff6fae", ink4: "#c5f04a", alert: "#ff3b3b" },
};

export interface Settings {
  palette: string;
  glow: number;
  beam: number;
  persistence: number;
  vignette: number;
  curve: number;
  grain: number;
  aberration: number;
  grid: number;
  lineTex: string;
  lineAmt: number;
  fill: string;
  hidden: boolean;
  speed: number;
  rate: string;
  ambient: boolean;
}

export const DEFAULTS: Settings = {
  palette: "p1",
  glow: 1,
  beam: 1,
  persistence: 0.55,
  vignette: 0.65,
  curve: 0.5,
  grain: 0.07,
  aberration: 0.6,
  grid: 0.5,
  lineTex: "noise",
  lineAmt: 0.5,
  fill: "grad",
  hidden: false,
  speed: 1,
  rate: "60",
  ambient: true,
};

/** Frame cap from the rate setting, or 0 for the display rate. */
export function frameCap(s: Settings = store.s) {
  return s.rate === "max" ? 0 : Number(s.rate) || 60;
}


const STORAGE_KEY = "vx.settings.v1";

class Store extends EventTarget {
  s: Settings;

  constructor() {
    super();
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {}
    this.s = { ...DEFAULTS, ...saved };
    if (!PALETTES[this.s.palette]) this.s.palette = DEFAULTS.palette;
    this.s.beam = Math.min(2, this.s.beam);
    delete (this.s as Partial<Settings> & { roll?: unknown }).roll;
  }

  get<K extends keyof Settings>(k: K): Settings[K] {
    return this.s[k];
  }

  set<K extends keyof Settings>(k: K, v: Settings[K]) {
    if (this.s[k] === v) return;
    this.s[k] = v;
    this.commit();
  }

  reset() {
    this.s = { ...DEFAULTS };
    this.commit();
  }

  private commit() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.s));
    } catch {}
    this.apply();
    themeCache = null;
    this.dispatchEvent(new Event("change"));
  }

  cssVars(): Record<string, string> {
    const s = this.s;
    const p = PALETTES[s.palette];
    const ab = s.aberration;
    return {
      "--vx-void": p.void,
      "--vx-void-2": p.void2,
      "--vx-ink": p.ink,
      "--vx-ink-2": p.ink2,
      "--vx-ink-3": p.ink3,
      "--vx-ink-4": p.ink4,
      "--vx-alert": p.alert,
      "--vx-glow": String(s.glow),
      "--vx-beam": String(s.beam),
      "--vx-vignette": String(s.vignette),
      "--vx-curve": String(s.curve),
      "--vx-grain": String(s.grain),
      "--vx-ab": `${ab}px`,
      "--vx-grid": String(s.grid),
      "--vx-speed": String(Math.max(0.1, s.speed)),
      "--vx-vec-filter":
        ab > 0.05
          ? `drop-shadow(${-ab}px 0 0 rgb(255 30 80 / .45)) drop-shadow(${ab}px 0 0 rgb(30 200 255 / .45))`
          : "drop-shadow(0 0 0 transparent)",
    };
  }

  apply(root: HTMLElement = document.documentElement) {
    for (const [k, v] of Object.entries(this.cssVars())) root.style.setProperty(k, v);
    root.classList.toggle("vx-still", !this.s.ambient);
  }
}

export const store = new Store();

export interface Theme {
  void: string;
  void2: string;
  ink: string;
  ink2: string;
  ink3: string;
  ink4: string;
  alert: string;
  glow: number;
  beam: number;
  persistence: number;
  speed: number;
  ambient: boolean;
  ab: number;
  lineTex: string;
  lineAmt: number;
  fill: string;
  hidden: boolean;
}

let themeCache: Theme | null = null;

export function theme(): Theme {
  if (themeCache) return themeCache;
  const p = PALETTES[store.s.palette];
  themeCache = {
    void: p.void,
    void2: p.void2,
    ink: p.ink,
    ink2: p.ink2,
    ink3: p.ink3,
    ink4: p.ink4,
    alert: p.alert,
    glow: store.s.glow,
    beam: store.s.beam,
    persistence: store.s.persistence,
    speed: store.s.speed,
    ambient: store.s.ambient,
    ab: store.s.aberration,
    lineTex: store.s.lineTex,
    lineAmt: store.s.lineAmt,
    fill: store.s.fill,
    hidden: store.s.hidden,
  };
  return themeCache;
}

export function toneColor(tone: string | null, t = theme()): string {
  if (tone === "ink2") return t.ink2;
  if (tone === "ink3") return t.ink3;
  if (tone === "ink4") return t.ink4;
  if (tone === "alert") return t.alert;
  return t.ink;
}

type Tick = (dt: number, now: number) => void;

/**
 * Canvas resolution cap. The ticker lowers it to 1 when frames stay slow, which happens in Safari when the GPU
 * process runs out of accelerated canvas memory (often right after a reload, before the old page is collected).
 */
export const quality = { dprCap: 2 };

class Ticker {
  private fns = new Set<Tick>();
  private last = 0;
  private lastRun = 0;
  private running = false;
  private winStart = 0;
  private winFrames = 0;
  private slowWins = 0;
  fps = 60;

  add(fn: Tick) {
    this.fns.add(fn);
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.loop);
    }
    return () => this.fns.delete(fn);
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const cap = frameCap();
    // the slack lets a 120 Hz display hit 60 fps on every other vsync despite timestamp jitter
    if (cap && now - this.lastRun < 1000 / cap - 4) return;
    this.lastRun = now;
    const gap = now - this.last;
    const raw = Math.min(0.1, gap / 1000);
    this.last = now;
    this.watch(now, gap, cap);
    if (raw > 0) this.fps += (1 / raw - this.fps) * 0.05;
    const dt = raw * Math.max(0.1, store.s.speed);
    for (const fn of this.fns) fn(dt, now);
  };

  private watch(now: number, gap: number, cap: number) {
    if (quality.dprCap <= 1 || document.visibilityState !== "visible" || gap > 1000 || now < 4000) {
      this.winStart = now;
      this.winFrames = 0;
      return;
    }
    this.winFrames++;
    if (now - this.winStart < 1000) return;
    const fps = (this.winFrames * 1000) / (now - this.winStart);
    this.slowWins = fps < Math.min(24, (cap || 60) * 0.7) ? this.slowWins + 1 : 0;
    this.winStart = now;
    this.winFrames = 0;
    if (this.slowWins >= 2) {
      quality.dprCap = 1;
      console.warn(`[vx] ${fps.toFixed(0)} fps; canvas resolution lowered to 1x`);
      window.dispatchEvent(new Event("vx-quality"));
    }
  }
}

export const ticker = new Ticker();

export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Runs a looping ambient animation from the ticker instead of CSS. Chrome processes a running CSS animation on
 * every vsync, even a stepped one, which keeps the GPU compositing at 120 Hz. `fn` receives the loop phase in
 * [0, 1) at most `hz` times a second, and stops receiving it while ambient motion is off.
 */
export function ambientLoop(period: number, fn: (phase: number) => void, hz = 60) {
  let phase = Math.random();
  let acc = Infinity;
  return ticker.add((dt) => {
    if (!store.s.ambient || reducedMotion.matches) return;
    phase = (phase + dt / period) % 1;
    acc += dt;
    if (acc < 1 / hz) return;
    acc = 0;
    fn(phase);
  });
}

const DATA_HZ = 10;
const dataFns = new Set<(dt: number) => void>();
let dataAcc = 0;
let dataOn = false;

/**
 * Runs `fn` on a shared 10 Hz data clock. Every feed on a page updates on the same tick, so the browser produces one
 * frame per tick, where separate timers would each force their own.
 */
export function onData(fn: (dt: number) => void) {
  dataFns.add(fn);
  if (!dataOn) {
    dataOn = true;
    ticker.add((dt) => {
      dataAcc += dt;
      if (dataAcc < 1 / DATA_HZ) return;
      const d = dataAcc;
      dataAcc = 0;
      for (const f of dataFns) f(d);
    });
  }
  return () => dataFns.delete(fn);
}

/** Snap-dialect easing for script-driven transitions. */
export function ease(t: number) {
  const k = Math.min(1, Math.max(0, t));
  return 1 - (1 - k) ** 3;
}

const GLYPHS = "0123456789ABCDEFX#/:-+=<>";

export function scramble(el: HTMLElement, text: string, ms = 360, delay = 0): void {
  const token = Symbol();
  (el as any).__vxScramble = token;
  const start = performance.now() + delay;
  const chars = [...text];
  const step = () => {
    if ((el as any).__vxScramble !== token) return;
    const k = (performance.now() - start) / ms;
    if (k < 0) {
      el.textContent = chars.map((c) => (c === " " ? " " : "")).join("");
      requestAnimationFrame(step);
      return;
    }
    if (k >= 1) {
      el.textContent = text;
      return;
    }
    const settled = Math.floor(k * chars.length);
    el.textContent = chars
      .map((c, i) => {
        if (i < settled || c === " " || c === "." || c === ",") return c;
        return GLYPHS[(Math.random() * GLYPHS.length) | 0];
      })
      .join("");
    setTimeout(() => requestAnimationFrame(step), 40);
  };
  requestAnimationFrame(step);
}

/** Sets text only when it differs, since every write invalidates paint even with the same string. */
export function setText(node: Element, s: string) {
  if (node.textContent !== s) node.textContent = s;
}

export function pad(n: number, digits: number, decimals = 0, group = false): string {
  const neg = n < 0;
  let s = Math.abs(n).toFixed(decimals);
  let [i, f] = s.split(".");
  i = i.padStart(digits, "0");
  if (group) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + i + (f ? "." + f : "");
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Creates any element, custom ones included, with optional attributes and text. */
export function make(tag: string, attrs: Record<string, string | number | boolean> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false) continue;
    e.setAttribute(k, v === true ? "" : String(v));
  }
  if (text != null) e.textContent = text;
  return e;
}

export const SVG_NS = "http://www.w3.org/2000/svg";

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export abstract class VxElement extends HTMLElement {
  private _ready = false;
  private _cleanups: (() => void)[] = [];

  connectedCallback() {
    if (!this._ready) {
      this._ready = true;
      this.init();
    }
    this.onTheme = this.onTheme.bind(this);
    store.addEventListener("change", this.onTheme);
    this._cleanups.push(() => store.removeEventListener("change", this.onTheme));
    this.connected();
  }

  disconnectedCallback() {
    for (const c of this._cleanups) c();
    this._cleanups = [];
    this.disconnected();
  }

  protected cleanup(fn: () => void) {
    this._cleanups.push(fn);
  }

  protected abstract init(): void;
  protected connected(): void {}
  protected disconnected(): void {}
  protected onTheme(): void {}

  boot(_delay: number): void {}

  num(name: string, fallback: number): number {
    const v = this.getAttribute(name);
    if (v == null || v === "") return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  str(name: string, fallback = ""): string {
    return this.getAttribute(name) ?? fallback;
  }
}

const DROP_RUNS = [9, 23, 5, 14, 31, 7, 18, 11, 26, 4, 16, 37, 8, 21, 12, 29];
const dropCache = new Map<string, number[]>();

/** A long irregular dash: solid runs broken by short gaps, which grow with `amt`. */
function dropout(amt: number, beam: number): number[] {
  const key = `${amt.toFixed(2)}:${beam.toFixed(2)}`;
  let d = dropCache.get(key);
  if (!d) {
    d = [];
    DROP_RUNS.forEach((run, i) => d!.push(run * (1.3 - amt) * beam, (0.6 + ((i * 7) % 5) * 0.5) * (0.4 + amt * 1.6) * beam));
    dropCache.set(key, d);
  }
  return d;
}

const CHROMA_R = "rgb(255 30 80)";
const CHROMA_B = "rgb(30 200 255)";

export abstract class VxCanvas extends VxElement {
  protected stat!: HTMLCanvasElement;
  protected beamCv!: HTMLCanvasElement;
  protected g!: CanvasRenderingContext2D;
  protected b!: CanvasRenderingContext2D;
  protected w = 0;
  protected h = 0;
  protected dpr = 1;
  protected t = 0;
  protected bootK = 1;
  protected bootDur = 1.1;
  private visible = false;
  private fade = -1;
  private stopTick: (() => void) | null = null;
  /**
   * With `still` set, the canvas redraws only after `invalidate()`, while it boots, while a tween runs and for a
   * short while after, so the beam trails can fade out. Without it the canvas redraws on every frame.
   */
  protected still = false;
  private dirty = true;
  private trail = 0;
  private tweens = new Map<string, { t0: number; ms: number }>();
  private layers = new Map<string, { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; key: string; pal: string }>();
  /** The pointer in CSS px over the canvas, or null. */
  protected hover: { x: number; y: number } | null = null;
  /** The time of the frame being drawn, on the `performance.now()` clock. */
  protected now = 0;

  protected init() {
    this.classList.add("vx-canvas");
    this.stat = el("canvas", "vx-canvas__stat");
    this.beamCv = el("canvas", "vx-canvas__beam");
    this.prepend(this.beamCv);
    this.prepend(this.stat);
    this.g = this.stat.getContext("2d")!;
    this.b = this.beamCv.getContext("2d")!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this);
    const io = new IntersectionObserver((es) => {
      this.visible = es[es.length - 1].isIntersecting;
    });
    io.observe(this);
    VxCanvas.all.add(this);
    window.addEventListener("vx-quality", () => this.resize());
    this.addEventListener("pointermove", (e) => {
      const r = this.getBoundingClientRect();
      this.hover = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.invalidate();
    });
    this.addEventListener("pointerleave", () => {
      this.hover = null;
      this.invalidate();
    });
    this.setup();
  }

  invalidate() {
    this.dirty = true;
  }

  protected onTheme() {
    this.invalidate();
  }

  /** Starts the transition `key`, `ms` long, and redraws until it ends. A restart begins a new clock. */
  protected tween(key: string, ms: number) {
    this.invalidate();
    if (reducedMotion.matches || !this.visible) this.tweens.delete(key);
    else this.tweens.set(key, { t0: performance.now(), ms });
  }

  /** Linear progress of the transition `key` from 0 to 1, or 1 when it is not running. */
  protected progress(key: string): number {
    const t = this.tweens.get(key);
    return t ? Math.min(1, Math.max(0, (this.now - t.t0) / t.ms)) : 1;
  }

  protected eased(key: string): number {
    return ease(this.progress(key));
  }

  /**
   * Copies an offscreen layer named `name` onto `ctx`, repainting it with `paint(lg)` first when `key`, the size or the
   * palette has changed. A view keeps its static parts in a layer and draws only what moves on top.
   */
  protected layer(ctx: CanvasRenderingContext2D, name: string, key: string, paint: (lg: CanvasRenderingContext2D) => void) {
    let L = this.layers.get(name);
    if (!L) {
      const cv = el("canvas");
      this.layers.set(name, (L = { cv, g: cv.getContext("2d")!, key: "", pal: "" }));
    }
    const { width, height } = this.stat;
    const pal = JSON.stringify(theme());
    if (L.key !== key || L.pal !== pal || L.cv.width !== width || L.cv.height !== height) {
      if (L.cv.width !== width || L.cv.height !== height) (L.cv.width = width), (L.cv.height = height);
      else L.g.clearRect(0, 0, width, height);
      L.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      paint(L.g);
      L.key = key;
      L.pal = pal;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(L.cv, 0, 0);
    ctx.restore();
  }

  static all = new Set<VxCanvas>();

  /** Frees every canvas backing store so that a reload does not overlap two pages' worth of GPU memory. */
  static release() {
    for (const c of VxCanvas.all) {
      for (const cv of [c.stat, c.beamCv]) cv.width = cv.height = 0;
      c.w = c.h = 0;
    }
  }

  protected connected() {
    this.stopTick = ticker.add(this.frame);
  }

  protected disconnected() {
    this.stopTick?.();
  }

  protected setup(): void {}

  static {
    addEventListener("pagehide", (e) => {
      if (!(e as PageTransitionEvent).persisted) VxCanvas.release();
    });
  }

  private resize() {
    const r = this.getBoundingClientRect();
    const dpr = Math.min(quality.dprCap, window.devicePixelRatio || 1);
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    if (w === this.w && h === this.h && dpr === this.dpr && this.stat.width > 0) return;
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    this.patterns.clear();
    for (const c of [this.stat, this.beamCv]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.dirty = true;
    this.layout();
  }

  private patterns = new Map<string, CanvasPattern>();

  /** A tiled fill pattern in `color`, drawn at device resolution so it stays crisp. */
  protected hatch(color: string, kind: "diag" | "vert" | "dots" = "diag", step = 4): CanvasPattern | string {
    const key = `${kind}:${color}:${step}`;
    const hit = this.patterns.get(key);
    if (hit) return hit;
    const s = Math.max(2, Math.round(step * this.dpr));
    const c = document.createElement("canvas");
    c.width = c.height = s;
    const x = c.getContext("2d")!;
    x.strokeStyle = x.fillStyle = color;
    x.lineWidth = Math.max(1, this.dpr * 0.8);
    x.beginPath();
    if (kind === "dots") {
      const r = Math.max(0.8, this.dpr * 0.7);
      x.arc(s / 2, s / 2, r, 0, Math.PI * 2);
      x.fill();
    } else if (kind === "vert") {
      x.moveTo(0.5, 0);
      x.lineTo(0.5, s);
      x.stroke();
    } else {
      x.moveTo(-1, s + 1);
      x.lineTo(s + 1, -1);
      x.moveTo(-1, 1);
      x.lineTo(1, -1);
      x.moveTo(s - 1, s + 1);
      x.lineTo(s + 1, s - 1);
      x.stroke();
    }
    return this.cachePattern(key, c);
  }

  /** Per-pixel alpha noise in `color`, for the noise line texture. */
  private noise(color: string, amt: number): CanvasPattern | string {
    const q = Math.round(amt * 10);
    const key = `noise:${color}:${q}`;
    const hit = this.patterns.get(key);
    if (hit) return hit;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!;
    const img = x.createImageData(64, 64);
    const [r, g, b] = hexToRgb(color);
    const depth = q / 10;
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255 * (1 - depth * Math.random() ** 0.6);
    }
    x.putImageData(img, 0, 0);
    return this.cachePattern(key, c);
  }

  private cachePattern(key: string, c: HTMLCanvasElement): CanvasPattern | string {
    const made = this.g.createPattern(c, "repeat");
    if (!made) return "#fff";
    made.setTransform(new DOMMatrix().scale(1 / this.dpr));
    this.patterns.set(key, made);
    return made;
  }

  /**
   * Fills `area` with the fill style from the settings. The gradient runs from full strength at `y0` to clear at
   * `y1`; with `mirror` it is clear at the midpoint and strong at both edges.
   */
  protected fillArea(ctx: CanvasRenderingContext2D, area: Path2D, color: string, y0: number, y1: number, mirror = false) {
    const th = theme();
    if (th.fill === "none") return;
    if (th.fill === "grad") {
      const grad = ctx.createLinearGradient(0, y0, 0, y1);
      grad.addColorStop(0, color);
      if (mirror) grad.addColorStop(0.5, "rgba(0,0,0,0)");
      grad.addColorStop(1, mirror ? color : "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = grad;
    } else {
      ctx.globalAlpha = th.fill === "dots" ? 0.6 : 0.45;
      ctx.fillStyle = this.hatch(color, th.fill as "diag" | "vert" | "dots", th.fill === "vert" ? 3 : 4);
    }
    ctx.fill(area);
    ctx.globalAlpha = 1;
  }


  protected layout(): void {}

  boot(delay: number) {
    this.dirty = true;
    this.bootK = -delay / 1000 / this.bootDur;
    this.b.setTransform(1, 0, 0, 1, 0, 0);
    this.b.clearRect(0, 0, this.beamCv.width, this.beamCv.height);
  }

  private frame = (dt: number) => {
    if (!this.visible || this.w < 2) return;
    this.now = performance.now();
    if (this.still) {
      if (this.dirty || this.bootK < 1 || this.tweens.size) this.trail = 0.4;
      else if ((this.trail -= dt) <= 0) return;
      this.dirty = false;
    }
    for (const [key, t] of this.tweens) if (this.now - t.t0 >= t.ms) this.tweens.delete(key);
    const th = theme();
    const live = th.ambient ? dt : 0;
    this.t += live;
    this.bootK = Math.min(1, this.bootK + dt / this.bootDur);
    const k = Math.max(0, this.bootK);
    const { g, b } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.stat.width, this.stat.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    b.setTransform(1, 0, 0, 1, 0, 0);
    // persistence is the share of the trail kept per 120 Hz frame, so trails last as long at a lower frame cap
    const p = (th.persistence * this.persistScale()) ** ((dt / Math.max(0.1, th.speed)) * 120);
    if (p < 0.02) {
      b.clearRect(0, 0, this.beamCv.width, this.beamCv.height);
    } else {
      b.globalCompositeOperation = "destination-out";
      b.globalAlpha = 1 - p;
      b.fillRect(0, 0, this.beamCv.width, this.beamCv.height);
      b.globalCompositeOperation = "source-over";
      b.globalAlpha = 1;
    }
    b.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const fade = Math.min(1, k * 2.5);
    if (fade !== this.fade) {
      this.fade = fade;
      this.stat.style.opacity = String(fade);
    }
    this.draw(k, live, th);
  };

  protected persistScale() {
    return 1;
  }

  protected abstract draw(k: number, dt: number, th: Theme): void;

  /**
   * Strokes `path` with additive glow passes. `tex` picks the surface texture:
   * - "" draws a plain stroke, for chrome such as frames, flags and ticks
   * - "trace" applies the line texture from the settings, for plotted data and wireframes
   * - "back" marks the far side of a wireframe, which is dashed when hidden lines are on
   */
  protected stroke(
    ctx: CanvasRenderingContext2D,
    path: Path2D,
    color: string,
    width = 1,
    alpha = 1,
    tex: "" | "trace" | "back" = "",
  ) {
    const th = theme();
    const w = width * th.beam;
    const amt = th.lineAmt;
    let kind = tex ? th.lineTex : "none";
    if (tex === "back" && th.hidden) kind = "dash";
    const dash = kind === "dash" ? [(2 + 5 * (1 - amt)) * th.beam, (1.5 + 3 * amt) * th.beam] : kind === "drop" ? dropout(amt, th.beam) : null;
    if (dash) ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    if (th.ab > 0.05) {
      // misconvergence is drawn here because a CSS filter on a canvas that redraws every frame stalls Safari
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = w;
      ctx.globalAlpha = alpha * 0.4;
      ctx.strokeStyle = CHROMA_R;
      ctx.translate(-th.ab, 0);
      ctx.stroke(path);
      ctx.strokeStyle = CHROMA_B;
      ctx.translate(2 * th.ab, 0);
      ctx.stroke(path);
      ctx.translate(-th.ab, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = color;
    }
    if (kind === "noise") {
      // the grain covers the glow passes too, otherwise the solid halo hides it
      const pat = this.noise(color, amt);
      if (typeof pat !== "string") pat.setTransform(new DOMMatrix([1, 0, 0, 1, Math.random() * 64, Math.random() * 64]));
      ctx.strokeStyle = pat;
    }
    if (th.glow > 0.02) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha * 0.16 * th.glow;
      ctx.lineWidth = w * 4.5;
      ctx.stroke(path);
      ctx.globalAlpha = alpha * 0.22 * th.glow;
      ctx.lineWidth = w * 2.2;
      ctx.stroke(path);
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = kind === "noise" ? w * (1 + amt * 0.6) : w;
    ctx.stroke(path);
    if (dash) ctx.setLineDash([]);
    if (kind === "beads") {
      ctx.strokeStyle = color;
      ctx.setLineDash([0, (3 + 5 * (1 - amt)) * th.beam]);
      ctx.lineCap = "round";
      ctx.lineWidth = w * (1.6 + 1.6 * amt);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha * (0.25 + 0.6 * amt);
      ctx.stroke(path);
      ctx.globalCompositeOperation = "source-over";
      ctx.setLineDash([]);
      ctx.lineCap = "butt";
    } else if (kind === "echo") {
      const off = (1.5 + 3 * amt) * th.beam;
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.globalAlpha = alpha * (0.2 + 0.4 * amt);
      ctx.translate(off * 0.6, off);
      ctx.stroke(path);
      ctx.globalAlpha = alpha * (0.08 + 0.2 * amt);
      ctx.translate(off * 0.6, off);
      ctx.stroke(path);
      ctx.translate(-off * 1.2, -off * 2);
    }
    ctx.globalAlpha = 1;
  }

  protected text(
    ctx: CanvasRenderingContext2D,
    s: string,
    x: number,
    y: number,
    color: string,
    size = 9,
    align: CanvasTextAlign = "left",
    alpha = 1,
    font = "IBM Plex Mono",
    weight = 500,
  ) {
    ctx.font = `${weight} ${size}px "${font}", ui-monospace, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    const th = theme();
    if (th.glow > 0.02) {
      // shadowBlur is very slow in Safari and Firefox canvases, so the halo is a wide additive stroke
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = color;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3;
      ctx.globalAlpha = alpha * 0.06 * th.glow;
      ctx.strokeText(s, x, y);
      ctx.globalCompositeOperation = "source-over";
    }
    if (th.ab > 0.05 && size >= 16) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha * 0.4;
      ctx.fillStyle = CHROMA_R;
      ctx.fillText(s, x - th.ab, y);
      ctx.fillStyle = CHROMA_B;
      ctx.fillText(s, x + th.ab, y);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = color;
    }
    ctx.globalAlpha = alpha;
    ctx.fillText(s, x, y);
    ctx.globalAlpha = 1;
  }
}

export function bootTree(root: ParentNode, base = 0, stagger = 32, cap = 1100) {
  const all = root.querySelectorAll<HTMLElement>("[data-boot], .vx-boot-item, vx-plate, vx-bracket, vx-stamp, vx-readout, vx-kv, vx-badge, vx-tag, vx-hazard, vx-button, vx-toggle, vx-slider, vx-segment, vx-bar, vx-arc, vx-pips, vx-scope, vx-spectrum, vx-ribbon, vx-radar, vx-wire, vx-hexnet, vx-log, vx-ruler, vx-callout, vx-pip");
  const nodes = Array.from(all).filter((n) => !n.closest("[hidden]"));
  let i = 0;
  for (const n of nodes) {
    const d = Math.min(cap, base + i * stagger);
    n.style.setProperty("--vx-d", `${d}ms`);
    n.classList.remove("is-boot");
    i++;
  }
  void (root as HTMLElement).offsetWidth;
  i = 0;
  for (const n of nodes) {
    const d = Math.min(cap, base + i * stagger);
    n.classList.add("is-boot");
    (n as unknown as VxElement).boot?.(d);
    i++;
  }
}
