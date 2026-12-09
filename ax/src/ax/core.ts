export interface Palette {
  label: string;
  void: string;
  panel: string;
  band: string;
  line: string;
  text: string;
  accent: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  ok: string;
  warn: string;
  alert: string;
}

export const PALETTES: Record<string, Palette> = {
  p1: { label: "P1", void: "#0b0c0f", panel: "#13151a", band: "#1f232b", line: "#2a2f39", text: "#e8eaee", accent: "#f2f4f7", s1: "#f2f4f7", s2: "#8f9bb0", s3: "#5fc4ff", s4: "#ff8a3d", ok: "#7be08f", warn: "#ffbf3d", alert: "#ff4d4d" },
  p2: { label: "P2", void: "#f0ebe5", panel: "#fcf6ee", band: "#e2dbd5", line: "#cfc7ba", text: "#3a3630", accent: "#575349", s1: "#575349", s2: "#4f7bd6", s3: "#c3901c", s4: "#dd7436", ok: "#10a76f", warn: "#cf8a10", alert: "#e5485e" },
  p3: { label: "P3", void: "#161411", panel: "#1e1c18", band: "#2c2924", line: "#3e3a33", text: "#ede7df", accent: "#ffe29b", s1: "#ffe29b", s2: "#9bbcff", s3: "#cdc6b8", s4: "#f2a065", ok: "#3cc48f", warn: "#ffc861", alert: "#f9576a" },
  p4: { label: "P4", void: "#060a12", panel: "#0b1322", band: "#13243d", line: "#1d3150", text: "#dbe6f3", accent: "#4fd6ec", s1: "#4fd6ec", s2: "#e3ec7a", s3: "#f2f6fb", s4: "#ff9a4a", ok: "#9be86a", warn: "#ffb547", alert: "#ff4d62" },
  p5: { label: "P5", void: "#050b0b", panel: "#0a1515", band: "#0f2a2a", line: "#173535", text: "#d6efea", accent: "#3fe0b8", s1: "#3fe0b8", s2: "#8ab6ff", s3: "#f0f4f2", s4: "#ffcf5a", ok: "#3fe0b8", warn: "#ffcf5a", alert: "#ff5a6e" },
};

/** Typeface choices for labels and headings (`font`) and for numbers and code (`mono`), as CSS font stacks. */
export const FONTS: Record<string, { label: string; stack: string }> = {
  chakra: { label: "Chakra", stack: '"Chakra Petch", "Arial Narrow", sans-serif' },
  plex: { label: "Plex", stack: '"IBM Plex Sans", system-ui, sans-serif' },
  barlow: { label: "Barlow", stack: '"Barlow Semi Condensed", "Arial Narrow", sans-serif' },
  inter: { label: "Inter", stack: '"Inter", system-ui, sans-serif' },
  system: { label: "System", stack: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
};
export const MONOS: Record<string, { label: string; stack: string }> = {
  jetbrains: { label: "JetBrains", stack: '"JetBrains Mono", ui-monospace, Menlo, monospace' },
  plex: { label: "Plex Mono", stack: '"IBM Plex Mono", ui-monospace, Menlo, monospace' },
  system: { label: "System", stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
};

export interface Settings {
  palette: string;
  font: string;
  mono: string;
  scale: number;
  density: string;
  glow: number;
  glass: number;
  rules: number;
  zebra: boolean;
  active: string;
  fill: string;
  hatch: string;
  depth: string;
  lift: number;
  filldim: number;
  speed: number;
  rate: string;
  live: boolean;
  boot: string;
  dialect: string;
  updates: string;
  heads: boolean;
  links: string;
  swap: string;
  blink: boolean;
  sceneLidar: boolean;
  sceneCuts: boolean;
  sceneRing: boolean;
  sceneGlass: boolean;
  sceneCore: boolean;
  sceneLabels: boolean;
  sceneDepth: boolean;
  sceneTrail: boolean;
}

export const DEFAULTS: Settings = {
  palette: "p1",
  font: "barlow",
  mono: "jetbrains",
  scale: 1.1,
  density: "dense",
  glow: 0.35,
  glass: 0.6,
  rules: 0.6,
  zebra: true,
  active: "edge",
  fill: "graded",
  hatch: "first",
  depth: "lifted",
  lift: 0.6,
  filldim: 0.7,
  speed: 1,
  rate: "60",
  live: true,
  boot: "ignite",
  dialect: "snap",
  updates: "tail",
  heads: true,
  links: "lock",
  swap: "collapse",
  blink: false,
  sceneTrail: true,
  sceneLidar: true,
  sceneCuts: true,
  sceneRing: true,
  sceneGlass: true,
  sceneCore: true,
  sceneLabels: true,
  sceneDepth: true,
};

const CHOICES = {
  active: ["solid", "edge", "none"],
  fill: ["full", "graded"],
  hatch: ["off", "first", "all"],
  depth: ["flat", "lifted"],
  boot: ["ignite", "wipe", "off"],
  dialect: ["snap", "stepped", "glide"],
  updates: ["tail", "roll", "off"],
  links: ["lock", "pulse"],
  swap: ["cut", "collapse"],
} satisfies Partial<Record<keyof Settings, string[]>>;

/** Duration multiplier and easing for each motion dialect. */
export const DIALECTS: Record<string, { dur: number; ease: string }> = {
  snap: { dur: 1, ease: "cubic-bezier(0.16, 1, 0.3, 1)" },
  stepped: { dur: 0.85, ease: "steps(5, end)" },
  glide: { dur: 1.7, ease: "cubic-bezier(0.22, 1, 0.36, 1)" },
};

const STORAGE_KEY = "ax.settings.v1";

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
    if (!FONTS[this.s.font]) this.s.font = DEFAULTS.font;
    if (!MONOS[this.s.mono]) this.s.mono = DEFAULTS.mono;
    for (const [k, ok] of Object.entries(CHOICES) as [keyof typeof CHOICES, string[]][]) if (!ok.includes(this.s[k])) this.s[k] = DEFAULTS[k];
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
    themeCache = null;
    this.apply();
    this.dispatchEvent(new Event("change"));
  }

  cssVars(): Record<string, string> {
    const s = this.s;
    const p = PALETTES[s.palette];
    const row = s.density === "compact" ? 18 : s.density === "cozy" ? 22 : 15;
    return {
      "--ax-void": p.void,
      "--ax-panel": p.panel,
      "--ax-band": p.band,
      "--ax-line": p.line,
      "--ax-text": p.text,
      "--ax-accent": p.accent,
      "--ax-s1": p.s1,
      "--ax-s2": p.s2,
      "--ax-s3": p.s3,
      "--ax-s4": p.s4,
      "--ax-ok": p.ok,
      "--ax-warn": p.warn,
      "--ax-alert": p.alert,
      "--ax-f": FONTS[s.font].stack,
      "--ax-m": MONOS[s.mono].stack,
      "--ax-scale": String(s.scale),
      "--ax-row": `${Math.round(row * s.scale)}px`,
      "--ax-pad-x": `${Math.round((s.density === "cozy" ? 14 : s.density === "compact" ? 12 : 10) * s.scale)}px`,
      "--ax-gap": `${Math.round(10 * s.scale)}px`,
      "--ax-pad-y": `${Math.round((s.density === "cozy" ? 10 : s.density === "compact" ? 8 : 6) * s.scale)}px`,
      "--ax-t3": `calc(${s.density === "dense" ? 9.5 : 10}px * var(--ax-scale))`,
      "--ax-glow": String(isLight(p.void) ? 0 : s.glow),
      "color-scheme": isLight(p.void) ? "light" : "dark",
      "--ax-vig": isLight(p.void) ? "rgb(70 60 45 / 0.07)" : "rgb(0 0 0 / 0.55)",
      "--ax-glass": String(s.glass),
      "--ax-rules": String(s.rules),
      "--ax-speed": String(Math.max(0.1, s.speed)),
      "--ax-lift": String(Math.max(0, Math.min(1, s.lift))),
      "--ax-filldim": String(Math.max(0.05, Math.min(1, s.filldim))),
      "--ax-mdur": String(DIALECTS[s.dialect].dur),
      "--ax-mease": DIALECTS[s.dialect].ease,
    };
  }

  apply(root: HTMLElement = document.documentElement) {
    for (const [k, v] of Object.entries(this.cssVars())) root.style.setProperty(k, v);
    root.classList.toggle("ax-zebra", this.s.zebra);
    root.classList.toggle("ax-still", !this.s.live);
    root.classList.toggle("ax-active-edge", this.s.active === "edge");
    root.classList.toggle("ax-active-none", this.s.active === "none");
    root.classList.toggle("ax-fill-graded", this.s.fill === "graded");
    root.classList.toggle("ax-depth-lifted", this.s.depth === "lifted");
    for (const k of ["boot", "dialect", "updates", "links"] as const)
      for (const v of CHOICES[k]) root.classList.toggle(`ax-${k}-${v}`, this.s[k] === v);
  }
}

export const store = new Store();

export interface Theme extends Palette {
  scale: number;
  glow: number;
  rules: number;
  hatch: string;
  fill: string;
  font: string;
  mono: string;
  /** True when the background is light, so additive glow and dark-assuming effects switch off. */
  light: boolean;
}

let themeCache: Theme | null = null;

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 128;
}

/** Resolved palette plus the settings that canvas drawing needs, cached until the next settings change. */
export function theme(): Theme {
  if (themeCache) return themeCache;
  const s = store.s;
  themeCache = {
    ...PALETTES[s.palette],
    scale: s.scale,
    glow: s.glow,
    rules: s.rules,
    hatch: s.hatch,
    fill: s.fill,
    font: FONTS[s.font].stack,
    mono: MONOS[s.mono].stack,
    light: isLight(PALETTES[s.palette].void),
  };
  return themeCache;
}

export type Tone = "accent" | "s1" | "s2" | "s3" | "s4" | "ok" | "warn" | "alert" | "text";

export function toneColor(tone: string | null | undefined, t = theme()): string {
  if (tone && tone in t && tone !== "label") return (t as unknown as Record<string, string>)[tone];
  return t.accent;
}

/** `color` at `alpha`, for canvas fills derived from palette hex values. */
export function alpha(color: string, a: number): string {
  const n = parseInt(color.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const SERIES: Tone[] = ["s1", "s2", "s3", "s4"];

type Tick = (dt: number, now: number) => void;

export function frameCap(s: Settings = store.s) {
  return s.rate === "max" ? 0 : Number(s.rate) || 60;
}

class Ticker {
  private fns = new Set<Tick>();
  private last = 0;
  private lastRun = 0;
  private running = false;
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
    const raw = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (raw > 0) this.fps += (1 / raw - this.fps) * 0.05;
    const dt = raw * Math.max(0.1, store.s.speed);
    for (const fn of this.fns) fn(dt, now);
  };
}

export const ticker = new Ticker();

export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const DATA_HZ = 10;
const dataFns = new Set<(dt: number) => void>();
let dataAcc = 0;
let dataOn = false;

/**
 * Runs `fn` on the shared data clock, at most 10 times a second. Every feed on a page updates on the same tick, so
 * the browser produces one frame per tick. Feeds on separate timers would each force their own frame, and on a 120 Hz
 * display that adds up to a full-screen composite on nearly every vsync.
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

/**
 * Calls `fn` every `period` seconds of scaled time while live data is on. Gallery data feeds use it to push new
 * samples at a few hertz, so charts redraw only when a sample arrives.
 */
export function every(period: number, fn: () => void, jitter = 0) {
  let acc = Math.random() * period;
  let next = period;
  return onData((dt) => {
    if (!store.s.live) return;
    acc += dt;
    if (acc < next) return;
    acc = 0;
    next = period * (1 + (Math.random() - 0.5) * 2 * jitter);
    fn();
  });
}

/** Runs a looping animation from the ticker, because Chrome composites a running CSS animation on every vsync. */
export function ambientLoop(period: number, fn: (phase: number) => void, hz = 30) {
  let phase = Math.random();
  let acc = Infinity;
  return ticker.add((dt) => {
    if (!store.s.live || reducedMotion.matches) return;
    phase = (phase + dt / period) % 1;
    acc += dt;
    if (acc < 1 / hz) return;
    acc = 0;
    fn(phase);
  });
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Pointer capture that tolerates a pointer which ended before the handler ran, as with pen lifts and synthetic events. */
export function capture(node: Element, id: number) {
  try {
    node.setPointerCapture(id);
  } catch {}
}

/** Sets text only when it differs, since every write invalidates paint even with the same string. */
export function setText(node: Element, s: string) {
  if (node.textContent !== s) node.textContent = s;
}

export function pad(n: number, digits: number, decimals = 0): string {
  const neg = n < 0;
  const s = Math.abs(n).toFixed(decimals);
  const [i, f] = s.split(".");
  const body = i.padStart(digits, "0") + (f ? "." + f : "");
  return neg ? "-" + body : body;
}

/** Formats a number with thin grouping and a fixed number of decimals. */
export function fmt(n: number, decimals = 0, group = true): string {
  const s = Math.abs(n).toFixed(decimals);
  const [i, f] = s.split(".");
  const g = group ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : i;
  return (n < 0 ? "−" : "") + g + (f ? "." + f : "");
}

export function signed(n: number, decimals = 1): string {
  return (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n).toFixed(decimals);
}

/** Deterministic PRNG, so gallery datasets look the same on every load. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth random walk of `n` points around `base`, for demo series. */
export function walk(n: number, seed: number, base = 0.5, amp = 0.25, rough = 0.15): number[] {
  const r = seeded(seed);
  const out: number[] = [];
  let v = base;
  let d = 0;
  const lo = Math.max(0.02, base - amp * 2), hi = Math.min(0.98, base + amp * 2);
  for (let i = 0; i < n; i++) {
    d = d * 0.82 + (r() - 0.5) * rough;
    v += d + (base - v) * 0.06;
    // reflect off the bounds so that a series bounces instead of running flat along them
    if (v > hi) (v = 2 * hi - v), (d = -Math.abs(d));
    if (v < lo) (v = 2 * lo - v), (d = Math.abs(d));
    out.push(v);
  }
  return out;
}

const GLYPHS = "0123456789ABCDEF#/:-+";

/** Reveals `text` through a short random-glyph decode, keeping the final width. */
export function scramble(node: HTMLElement, text: string, ms = 300, delay = 0) {
  const token = Symbol();
  (node as any).__axScramble = token;
  const start = performance.now() + delay;
  const chars = [...text];
  const step = () => {
    if ((node as any).__axScramble !== token) return;
    const k = (performance.now() - start) / ms;
    if (k < 0) {
      node.textContent = chars.map((c) => (c === " " ? " " : " ")).join("");
      requestAnimationFrame(step);
      return;
    }
    if (k >= 1) {
      node.textContent = text;
      return;
    }
    const lock = Math.floor(k * chars.length);
    node.textContent = chars.map((c, i) => (i < lock || c === " " ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export abstract class AxElement extends HTMLElement {
  private ready = false;

  connectedCallback() {
    if (!this.ready) {
      this.ready = true;
      this.init();
    }
    this.connected();
  }

  disconnectedCallback() {
    this.disconnected();
  }

  protected abstract init(): void;
  protected connected(): void {}
  protected disconnected(): void {}

  boot?(delay: number): void;

  protected str(name: string, fallback = ""): string {
    return this.getAttribute(name) ?? fallback;
  }

  protected num(name: string, fallback = 0): number {
    const v = this.getAttribute(name);
    if (v == null || v === "") return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
}

/**
 * Canvas base for plots. Plots redraw only when marked dirty (new data, hover, resize or a settings change), never
 * on a timer, so a page of static charts costs no GPU time between updates.
 */
export abstract class AxCanvas extends AxElement {
  protected cv!: HTMLCanvasElement;
  protected g!: CanvasRenderingContext2D;
  protected w = 0;
  protected h = 0;
  protected dpr = 1;
  protected hover: { x: number; y: number } | null = null;
  protected reveal = 1;
  private dirty = true;
  private visible = false;
  private stop: (() => void) | null = null;
  private revealT = 1;

  static all = new Set<AxCanvas>();

  protected init() {
    this.classList.add("ax-canvas");
    this.cv = el("canvas", "ax-canvas__cv");
    this.prepend(this.cv);
    this.g = this.cv.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(this);
    new IntersectionObserver((es) => {
      this.visible = es[es.length - 1].isIntersecting;
      if (this.visible) this.invalidate();
    }).observe(this);
    this.cv.addEventListener("pointermove", (e) => {
      const r = this.cv.getBoundingClientRect();
      this.hover = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.invalidate();
    });
    this.cv.addEventListener("pointerleave", () => {
      this.hover = null;
      this.invalidate();
    });
    AxCanvas.all.add(this);
    this.setup();
  }

  protected setup(): void {}

  protected connected() {
    this.stop = ticker.add(this.frame);
  }

  protected disconnected() {
    this.stop?.();
  }

  static invalidateAll() {
    for (const c of AxCanvas.all) c.invalidate();
  }

  invalidate() {
    this.dirty = true;
  }

  boot(delay: number) {
    this.revealT = -delay / 1000;
    this.reveal = 0;
    this.invalidate();
  }

  private resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.layout();
    this.invalidate();
  }

  protected layout(): void {}

  private frame = (dt: number) => {
    if (this.revealT < 1) {
      const dia = store.s.dialect;
      this.revealT = Math.min(1, this.revealT + dt / (0.7 * DIALECTS[dia].dur));
      const k = Math.max(0, this.revealT);
      this.reveal = dia === "stepped" ? Math.floor(k * 6) / 6 : 1 - (1 - k) ** 3;
      this.dirty = true;
    }
    if (!this.dirty || !this.visible || this.w < 2) return;
    this.dirty = false;
    const { g } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const th = theme();
    this.draw(th);
    if (this.sweep && this.reveal > 0 && this.reveal < 1 && store.s.boot === "ignite") this.frontier(th);
  };

  /**
   * Plot area for the boot frontier, as [left, top, width, height]. Plots that reveal left to right set it in
   * `draw`, and the ignite boot then draws a bright leading edge where the reveal has reached.
   */
  protected sweep: [number, number, number, number] | null = null;

  private frontier(th: Theme) {
    const g = this.g;
    const [x0, y0, w, h] = this.sweep!;
    const x = Math.round(x0 + w * this.reveal) + 0.5;
    const fade = 1 - this.reveal ** 4;
    const trail = Math.min(36, w * 0.12);
    const grad = g.createLinearGradient(x - trail, 0, x, 0);
    grad.addColorStop(0, alpha(th.text, 0));
    grad.addColorStop(1, alpha(th.text, 0.14 * fade));
    g.fillStyle = grad;
    g.fillRect(x - trail, y0, trail, h);
    g.fillStyle = alpha(th.text, 0.85 * fade);
    g.fillRect(x - 0.5, y0, 1, h);
    g.fillRect(x - 2, y0 - 2, 4, 2);
    g.fillRect(x - 2, y0 + h, 4, 2);
  }

  protected abstract draw(th: Theme): void;

  /** Font size in CSS px after the scale setting. */
  protected fs(px: number) {
    return Math.round(px * theme().scale * 2) / 2;
  }

  protected font(px: number, mono = true, weight = 500) {
    const th = theme();
    this.g.font = `${weight} ${this.fs(px)}px ${mono ? th.mono : th.font}`;
  }

  /** A data line with an optional soft additive halo from the glow setting. */
  protected line(path: Path2D, color: string, width = 1.25, a = 1) {
    const g = this.g;
    const th = theme();
    g.lineJoin = "round";
    g.lineCap = "round";
    g.strokeStyle = color;
    if (th.glow > 0.02 && !th.light) {
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = a * 0.22 * th.glow;
      g.lineWidth = width * 4;
      g.stroke(path);
      g.globalCompositeOperation = "source-over";
    }
    g.globalAlpha = a;
    g.lineWidth = width;
    g.stroke(path);
    g.globalAlpha = 1;
  }

  /** A crisp 1 device-pixel hairline, snapped so it does not blur across two pixel rows. */
  protected hair(x0: number, y0: number, x1: number, y1: number, color: string, a = 1, dash: number[] = []) {
    const g = this.g;
    const s = 0.5 / this.dpr;
    const sx = x0 === x1 ? Math.round(x0 * this.dpr) / this.dpr + s : 0;
    const sy = y0 === y1 ? Math.round(y0 * this.dpr) / this.dpr + s : 0;
    g.beginPath();
    g.moveTo(x0 === x1 ? sx : x0, y0 === y1 ? sy : y0);
    g.lineTo(x0 === x1 ? sx : x1, y0 === y1 ? sy : y1);
    g.setLineDash(dash);
    g.lineWidth = 1 / this.dpr;
    g.globalAlpha = a;
    g.strokeStyle = color;
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }

  protected label(s: string, x: number, y: number, color: string, px = 8, align: CanvasTextAlign = "left", a = 1, mono = true, weight = 500) {
    const g = this.g;
    this.font(px, mono, weight);
    g.textAlign = align;
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.globalAlpha = a;
    g.fillText(s, x, y);
    g.globalAlpha = 1;
  }
}

store.addEventListener("change", () => AxCanvas.invalidateAll());
document.fonts?.ready.then(() => AxCanvas.invalidateAll());

/**
 * Plays the mount sequence for everything under `root` that boots: panels, readouts and plots. Each node starts
 * after a delay of up to `cap` ms. Wipe staggers nodes in document order. Ignite orders them by position, so the
 * sequence runs as a diagonal front from the top left, and holds child nodes back until their panel has lit.
 */
export function bootTree(root: ParentNode, base = 0, stagger = 22, cap = 900) {
  const mode = store.s.boot;
  const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-boot], ax-panel, ax-kpi, ax-kv, ax-table, ax-tag, ax-stat, .ax-canvas")).filter((n) => !n.closest("[hidden]"));
  for (const n of nodes) n.classList.remove("is-boot");
  if (mode === "off") return;
  const dur = DIALECTS[store.s.dialect].dur;
  let delays: number[];
  if (mode === "ignite") {
    const box = (root as Element).getBoundingClientRect?.() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const span = box.width + box.height * 1.4 || 1;
    delays = nodes.map((n) => {
      const r = n.getBoundingClientRect();
      const k = Math.max(0, (r.left - box.left + (r.top - box.top) * 1.4) / span);
      return base + (k * cap + (n.tagName === "AX-PANEL" ? 0 : 200)) * dur;
    });
  } else delays = nodes.map((_, i) => Math.min(cap, base + i * stagger));
  nodes.forEach((n, i) => n.style.setProperty("--ax-d", `${Math.round(delays[i])}ms`));
  void (root as HTMLElement).offsetWidth;
  nodes.forEach((n, i) => {
    n.classList.add("is-boot");
    (n as unknown as AxElement).boot?.(delays[i]);
  });
}
