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
  /** Renders as print on paper: translucent canvas fills become halftone dot screens in overprinting ink. */
  print?: boolean;
}

export const PALETTES: Record<string, Palette> = {
  p1: { label: "P1", void: "#0b0c0f", panel: "#13151a", band: "#1f232b", line: "#2a2f39", text: "#e8eaee", accent: "#f2f4f7", s1: "#f2f4f7", s2: "#8f9bb0", s3: "#5fc4ff", s4: "#ff8a3d", ok: "#7be08f", warn: "#ffbf3d", alert: "#ff4d4d" },
  p2: { label: "P2", print: true, void: "#ececea", panel: "#f3f3f1", band: "#e2e2ee", line: "#c4c4dc", text: "#1d1dd0", accent: "#1d1dd0", s1: "#1d1dd0", s2: "#ff3d8b", s3: "#00a59b", s4: "#ff8a00", ok: "#00a35a", warn: "#ff8a00", alert: "#ff2f5b" },
  p3: { label: "P3", void: "#161411", panel: "#1e1c18", band: "#2c2924", line: "#3e3a33", text: "#f3f2ef", accent: "#ffe29b", s1: "#ffe29b", s2: "#9bbcff", s3: "#cdc6b8", s4: "#f2a065", ok: "#3cc48f", warn: "#ffc861", alert: "#f9576a" },
  p4: { label: "P4", void: "#f0ebe5", panel: "#fcf6ee", band: "#e2dbd5", line: "#cfc7ba", text: "#23221f", accent: "#575349", s1: "#575349", s2: "#4f7bd6", s3: "#c3901c", s4: "#dd7436", ok: "#10a76f", warn: "#cf8a10", alert: "#e5485e" },
  p5: { label: "P5", void: "#060a12", panel: "#0b1322", band: "#13243d", line: "#1d3150", text: "#dbe6f3", accent: "#4fd6ec", s1: "#4fd6ec", s2: "#e3ec7a", s3: "#f2f6fb", s4: "#ff9a4a", ok: "#9be86a", warn: "#ffb547", alert: "#ff4d62" },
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
  /** Text size, a multiplier on the base scale `TEXT`. */
  size: number;
  density: string;
  glow: number;
  glass: number;
  rules: number;
  zebra: boolean;
  fill: string;
  hatch: string;
  depth: string;
  lift: number;
  filldim: number;
  speed: number;
  rate: string;
  live: boolean;
  dialect: string;
  updates: string;
  alert: string;
  tabs: string;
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
  size: 1,
  density: "dense",
  glow: 0.35,
  glass: 0.6,
  rules: 0.6,
  zebra: true,
  fill: "graded",
  hatch: "first",
  depth: "lifted",
  lift: 0.6,
  filldim: 0.7,
  speed: 1,
  rate: "60",
  live: true,
  dialect: "snap",
  updates: "roll",
  alert: "pulse",
  tabs: "entry",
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
  fill: ["full", "graded"],
  hatch: ["off", "first", "all"],
  depth: ["flat", "lifted"],
  dialect: ["snap", "stepped", "glide"],
  updates: ["tail", "roll", "off"],
  alert: ["off", "blink", "pulse"],
  tabs: ["crossfade", "entry", "none"],
} satisfies Partial<Record<keyof Settings, string[]>>;

/** Duration multiplier and easing for each motion dialect. */
export const DIALECTS: Record<string, { dur: number; ease: string }> = {
  snap: { dur: 1, ease: "cubic-bezier(0.16, 1, 0.3, 1)" },
  stepped: { dur: 0.85, ease: "steps(5, end)" },
  glide: { dur: 1.7, ease: "cubic-bezier(0.22, 1, 0.36, 1)" },
};

/** Cubic bezier easing through (x1, y1) and (x2, y2), solved for t by Newton steps, as in CSS `cubic-bezier()`. */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const f = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const df = (a: number, b: number, t: number) => 3 * (1 - 3 * b + 3 * a) * t * t + 2 * (3 * b - 6 * a) * t + 3 * a;
  return (x: number) => {
    let t = x;
    for (let i = 0; i < 6; i++) {
      const d = df(x1, x2, t);
      if (Math.abs(d) < 1e-6) break;
      t -= (f(x1, x2, t) - x) / d;
    }
    return f(y1, y2, Math.min(1, Math.max(0, t)));
  };
}

/** Script forms of the dialect easings, for motion drawn on canvas or written from script. */
const EASES: Record<string, (t: number) => number> = {
  snap: bezier(0.16, 1, 0.3, 1),
  stepped: (t) => Math.floor(t * 5) / 5,
  glide: bezier(0.22, 1, 0.36, 1),
};

/** Eases linear progress `t` from 0 to 1 in the dialect of `s`. */
export function ease(t: number, s: Settings = store.s) {
  return t >= 1 ? 1 : t <= 0 ? 0 : EASES[s.dialect](t);
}

/**
 * Eases the progress `t` of a reveal, such as a canvas drawing itself on during an assembly. It decelerates less than
 * the snap and glide easings, so the reveal keeps visible pace to its end. The stepped dialect quantizes it into six
 * steps.
 */
export function revealEase(t: number, s: Settings = store.s) {
  if (t >= 1) return 1;
  if (t <= 0) return 0;
  return s.dialect === "stepped" ? Math.floor(t * 6) / 6 : 1 - (1 - t) ** 2;
}

const STORAGE_KEY = "ax.settings.v1";
/** Saves hold only the settings that differ from the defaults, so a change of default reaches them. */
const SAVE_VERSION = 2;

/** The type scale at text size 1. Findings and assembly listings read larger, as the README lists under Type. */
export const TEXT = 1.1;

export interface StoreOptions {
  /** localStorage key to load from and save to. Without one the settings live in memory only. */
  key?: string | null;
  /** Settings that replace the defaults before anything saved is loaded. */
  initial?: Partial<Settings>;
}

/**
 * Settings for one AX surface. The page-wide `store` saves to localStorage and styles the document. Give an
 * `ax-screen` its own store to theme it apart from the rest of the page:
 *
 *     screen.store = new Store({ initial: { palette: "p2" } });
 *
 * On a page with scoped screens, leave the document unstyled by the page-wide store, since its root classes would
 * reach every screen.
 */
export class Store extends EventTarget {
  s: Settings;
  private key: string | null;
  private roots = new Set<HTMLElement>();
  private cache: Theme | null = null;

  constructor(opts: StoreOptions = {}) {
    super();
    this.key = opts.key ?? null;
    let saved: Partial<Settings> = {};
    if (this.key)
      try {
        saved = JSON.parse(localStorage.getItem(this.key) || "{}");
      } catch {}
    // Saves without a version held every key at its value, so a value equal to the default of the time may not
    // have been a choice. Those values are dropped, so the current defaults apply. The arrive and swap toggles
    // map onto the tabs setting.
    const old = saved as { v?: number; arrive?: boolean; swap?: boolean } & Partial<Settings>;
    if (old && typeof old === "object" && old.v !== SAVE_VERSION) {
      if ("arrive" in old || "swap" in old) old.tabs ??= old.swap === false ? "none" : old.arrive === false ? "crossfade" : "entry";
      if (old.updates === "tail") delete old.updates;
      if (old.alert === "off") delete old.alert;
    }
    this.s = { ...DEFAULTS, ...opts.initial, ...Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULTS)) };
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
    if (this.key)
      try {
        localStorage.setItem(this.key, JSON.stringify({ v: SAVE_VERSION, ...Object.fromEntries(Object.entries(this.s).filter(([k, v]) => v !== DEFAULTS[k as keyof Settings])) }));
      } catch {}
    this.cache = null;
    for (const r of this.roots) this.apply(r);
    this.dispatchEvent(new Event("change"));
  }

  /** Resolved palette plus the settings that canvas drawing needs, cached until the next settings change. */
  theme(): Theme {
    if (this.cache) return this.cache;
    const s = this.s;
    this.cache = {
      ...PALETTES[s.palette],
      scale: s.size * TEXT,
      glow: s.glow,
      rules: s.rules,
      hatch: s.hatch,
      fill: s.fill,
      font: FONTS[s.font].stack,
      mono: MONOS[s.mono].stack,
      light: isLight(PALETTES[s.palette].void),
      print: !!PALETTES[s.palette].print,
    };
    return this.cache;
  }

  cssVars(): Record<string, string> {
    const s = this.s;
    const p = PALETTES[s.palette];
    const row = s.density === "compact" ? 18 : s.density === "cozy" ? 22 : 15;
    const k = s.size * TEXT, t3 = s.density === "dense" ? 9.5 : 10;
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
      "--ax-size": String(s.size),
      "--ax-scale": String(k),
      "--ax-row-base": `${row}px`,
      "--ax-row": `${Math.round(row * k)}px`,
      "--ax-pad-x": `${Math.round((s.density === "cozy" ? 14 : s.density === "compact" ? 12 : 10) * k)}px`,
      "--ax-gap": `${Math.round(10 * k)}px`,
      "--ax-pad-y": `${Math.round((s.density === "cozy" ? 10 : s.density === "compact" ? 8 : 6) * k)}px`,
      "--ax-t3-base": `${t3}px`,
      "--ax-t3": `calc(${t3}px * var(--ax-scale))`,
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

  /** Writes the settings to `root` as custom properties and `ax-*` classes, and again after every change. */
  apply(root: HTMLElement = document.documentElement) {
    this.roots.add(root);
    for (const [k, v] of Object.entries(this.cssVars())) root.style.setProperty(k, v);
    root.classList.toggle("ax-zebra", this.s.zebra);
    root.classList.toggle("ax-still", !this.s.live);
    root.classList.toggle("ax-fill-graded", this.s.fill === "graded");
    root.classList.toggle("ax-depth-lifted", this.s.depth === "lifted");
    root.classList.toggle("ax-print", !!PALETTES[this.s.palette].print);
    root.classList.toggle("ax-light", isLight(PALETTES[this.s.palette].void));
    for (const k of ["dialect", "updates"] as const)
      for (const v of CHOICES[k]) root.classList.toggle(`ax-${k}-${v}`, this.s[k] === v);
  }
}

export const store = new Store({ key: STORAGE_KEY });
store.addEventListener("change", () => AxCanvas.invalidateAll());

const scoped = new WeakMap<Element, Store>();

/** Gives `screen` its own settings and styles it from them. */
export function scope(screen: HTMLElement, st: Store) {
  scoped.set(screen, st);
  st.apply(screen);
  AxCanvas.rescope();
  st.addEventListener("change", () => AxCanvas.invalidateAll());
}

/** Runs `draw` on `g` with overlaps adding up, as `AxCanvas.blend()` describes, for code that draws outside a view. */
export function additive(g: CanvasRenderingContext2D, th: Theme, draw: () => void) {
  g.save();
  g.globalCompositeOperation = th.light ? "multiply" : "lighter";
  try {
    draw();
  } finally {
    g.restore();
  }
}

/** The store that styles `node`: the one scoped to its nearest `ax-screen`, or the page-wide store. */
export function storeOf(node: Element | null | undefined): Store {
  for (let n = node?.closest("ax-screen"); n; n = n.parentElement?.closest("ax-screen") ?? null) {
    const st = scoped.get(n);
    if (st) return st;
  }
  return store;
}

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
  print: boolean;
}

/** The interval between redraws that only advance a transition, shared by every canvas so they fall on one frame. */
const TWEEN_MS = 1000 / 30;

/** The store a canvas is drawing from, so `theme()` inside a draw call reads that canvas's settings. */
let drawing: Store | null = null;

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 128;
}

/**
 * The theme for `node`, or without one, the theme of the canvas being drawn, falling back to the page-wide store.
 */
export function theme(node?: Element | null): Theme {
  return (node ? storeOf(node) : drawing ?? store).theme();
}

export type Tone = "accent" | "s1" | "s2" | "s3" | "s4" | "ok" | "warn" | "alert" | "text";

export function toneColor(tone: string | null | undefined, t = theme()): string {
  if (tone && tone in t && tone !== "label") return (t as unknown as Record<string, string>)[tone];
  return t.accent;
}

/** `color` at `alpha`, for canvas fills derived from palette hex values. */
const rgbaHead = new Map<string, string>();

export function alpha(color: string, a: number): string {
  let head = rgbaHead.get(color);
  if (!head) {
    const n = parseInt(color.slice(1), 16);
    rgbaHead.set(color, (head = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},`));
  }
  return `${head}${a})`;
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

/**
 * Makes `node` focusable and calls the handler for each key in `map` that is pressed while it has focus. Handled
 * keys skip the browser's default action, such as scrolling on the arrow keys.
 */
export function keys(node: HTMLElement, map: Record<string, (e: KeyboardEvent) => void>) {
  if (!node.hasAttribute("tabindex")) node.tabIndex = 0;
  node.addEventListener("keydown", (e) => {
    const fn = map[e.key];
    if (!fn || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    fn(e);
  });
}

/** Exposes `node` to screen readers as a meter named `label`, reading `value` on a 0 to `max` scale. */
export function meter(node: HTMLElement, value: number, max: number, label: string) {
  node.setAttribute("role", "meter");
  node.setAttribute("aria-valuemin", "0");
  node.setAttribute("aria-valuemax", String(max));
  node.setAttribute("aria-valuenow", String(+value.toFixed(3)));
  if (label) node.setAttribute("aria-label", label);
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
/** An angle in radians as whole degrees from -179 to 180, for the status bar. */
export function degrees(r: number): string {
  let d = Math.round((r * 180) / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return `${d}°`;
}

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

/**
 * A listener for one of an element's own events. Element classes with custom events merge an interface of the same
 * name that adds a typed overload per event:
 *
 *     export interface AxTrack {
 *       addEventListener(type: "brush", fn: Listener<AxTrack, CustomEvent<[number, number]>>, o?: ListenOpts): void;
 *       addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxTrack, HTMLElementEventMap[K]>, o?: ListenOpts): void;
 *       addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
 *     }
 */
export type Listener<T, E> = (this: T, ev: E) => unknown;
export type ListenOpts = boolean | AddEventListenerOptions;

export abstract class AxElement extends HTMLElement {
  private ready = false;
  private holds: (() => () => void)[] = [];
  private drops: (() => void)[] = [];
  private attached = false;

  connectedCallback() {
    if (!this.ready) {
      this.ready = true;
      this.init();
    }
    this.attached = true;
    this.drops = this.holds.map((h) => h());
    this.connected();
  }

  disconnectedCallback() {
    this.attached = false;
    for (const d of this.drops) d();
    this.drops = [];
    this.disconnected();
  }

  /**
   * Runs `hold` each time the element enters the document, and the function it returns each time the element
   * leaves. Subscriptions to long-lived objects go through it, so a removed element can be collected.
   */
  protected whileConnected(hold: () => () => void) {
    this.holds.push(hold);
    if (this.attached) this.drops.push(hold());
  }

  /** Listens for `type` on `target` while the element is in the document. */
  protected listen(target: EventTarget, type: string, fn: (e: Event) => void) {
    this.whileConnected(() => {
      target.addEventListener(type, fn);
      return () => target.removeEventListener(type, fn);
    });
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

const screens = new Map<string, CanvasPattern>();

/**
 * A halftone screen in one ink: dots on a 45 degree grid, sized so they cover `cov` of the area. Coverage snaps to
 * ten levels, so a page needs a few dozen cached patterns at most.
 */
function screen(g: CanvasRenderingContext2D, ink: string, cov: number, dpr: number) {
  const lv = Math.max(1, Math.min(10, Math.round(cov * 10)));
  const key = `${ink}:${lv}:${dpr}`;
  let p = screens.get(key);
  if (p) return p;
  const s = Math.round(4 * dpr);
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const x = c.getContext("2d")!;
  // two dots per tile, at the corners and the center, so the screen runs at 45 degrees
  const r = Math.min(s * 0.5, s * Math.sqrt(lv / 10 / (2 * Math.PI)));
  x.fillStyle = ink;
  for (const [cx, cy] of [[0, 0], [s, 0], [0, s], [s, s], [s / 2, s / 2]]) {
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.fill();
  }
  p = g.createPattern(c, "repeat")!;
  p.setTransform(new DOMMatrix().scale(1 / dpr));
  screens.set(key, p);
  return p;
}

/**
 * Under a print palette, translucent fills on `g` turn into ink on paper, overprinted with multiply so that crossing
 * inks darken:
 * - Rects, such as heat cells, slices and bars, print as flat tints, so labels on them stay sharp.
 * - Faint path fills, such as areas under lines and the faces of 3D models, print as a halftone screen of the ink.
 * - Strong path fills, from about 60% up, print as flat tints too, since small marks lose their outline as dots.
 * Strokes and text stay solid, as line art and type do in print. Text prints a weight heavier and with its muted
 * strengths raised to the power 0.6, since a pale tint of thin type on paper is hard to read.
 */
const flat = new WeakSet<CanvasRenderingContext2D>();

/** Runs `draw` with path fills on `g` printed as flat tints, for marks such as point clouds that are dots already. */
export function solid(g: CanvasRenderingContext2D, draw: () => void) {
  flat.add(g);
  try {
    draw();
  } finally {
    flat.delete(g);
  }
}

const printFills = new WeakMap<CanvasRenderingContext2D, Pick<CanvasRenderingContext2D, "fillRect" | "fill" | "fillText">>();

/**
 * Switches `g` between the print fills and the native ones. The wrappers cost a style read and a regex per fill, so
 * a context carries them only while a print palette draws on it.
 */
function printOn(g: CanvasRenderingContext2D, on: boolean) {
  const w = printFills.get(g);
  if (!w) return;
  const own = Object.prototype.hasOwnProperty.call(g, "fillRect");
  if (on && !own) Object.assign(g, w);
  else if (!on && own) {
    delete (g as Partial<CanvasRenderingContext2D>).fillRect;
    delete (g as Partial<CanvasRenderingContext2D>).fill;
    delete (g as Partial<CanvasRenderingContext2D>).fillText;
  }
}

function halftone(g: CanvasRenderingContext2D, dpr: () => number) {
  const wrap = <A extends unknown[]>(fn: (...a: A) => void, path: boolean) =>
    function (this: CanvasRenderingContext2D, ...a: A) {
      const st = g.fillStyle;
      if (!(drawing ?? store).theme().print || typeof st !== "string" || !st.startsWith("rgba")) return fn.apply(g, a);
      const m = st.match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/);
      if (!m) return fn.apply(g, a);
      const [r, gr, b] = [+m[1], +m[2], +m[3]];
      // fills in the paper tone are knockouts behind labels, not ink, so they keep their blend
      if (0.2126 * r + 0.7152 * gr + 0.0722 * b > 200) return fn.apply(g, a);
      const cov = Number(m[4]) * g.globalAlpha;
      if (cov < 0.004) return;
      g.save();
      // the canvas is transparent over the panel, so a flat tint keeps its alpha: multiply then darkens only where
      // it lands on earlier ink
      g.globalCompositeOperation = "multiply";
      if (path && cov < 0.6 && !flat.has(g)) {
        g.globalAlpha = 1;
        g.fillStyle = screen(g, `rgb(${r},${gr},${b})`, cov, dpr());
      }
      fn.apply(g, a);
      g.restore();
    };
  const text = g.fillText;
  printFills.set(g, {
    fillRect: wrap(g.fillRect, false),
    fill: wrap(g.fill as (...a: unknown[]) => void, true) as typeof g.fill,
    fillText(this: CanvasRenderingContext2D, ...a: Parameters<CanvasRenderingContext2D["fillText"]>) {
      if (!(drawing ?? store).theme().print) return text.apply(g, a);
      const st = g.fillStyle, font = g.font;
      const m = typeof st === "string" ? st.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/) : null;
      if (m) g.fillStyle = `rgba(${m[1]},${m[2]},${m[3]},${Number(m[4]) ** 0.6})`;
      g.font = font.startsWith("500 ") ? `600 ${font.slice(4)}` : /^[\d.]+px/.test(font) ? `500 ${font}` : font;
      text.apply(g, a);
      g.fillStyle = st;
      g.font = font;
    },
  });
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
  private dirty = true;
  private visible = false;
  private st: Store | null = null;
  private stop: (() => void) | null = null;
  private said = "";
  private layers = new Map<string, { cv: HTMLCanvasElement; g: CanvasRenderingContext2D; key: string; th: Theme | null }>();
  private tweens = new Map<string, { t0: number; ms: number }>();
  /** True while the canvas is dirty only because a transition runs, and the grid slot of its last draw. */
  private tweening = false;
  private lastSlot = -1;
  /** The time of the frame being drawn, in ms on the `performance.now()` clock. */
  protected now = 0;
  /**
   * When the canvas starts to appear in a tab-entry assembly, on the `performance.now()` clock, or null outside one.
   * `assemble()` in layout.ts sets it.
   */
  arriveAt: number | null = null;
  /**
   * How the canvas appears in an assembly. With "wipe", each frame clears what lies right of an edge that moves left
   * to right. With "fade", the frame comes up from transparent, for views such as 3D scenes that a wipe would slice.
   * With "own", `draw()` reads `arrival()` and reveals the view its own way.
   */
  protected arrive: "wipe" | "fade" | "own" = "wipe";
  /** Type scale relative to the rest of the screen, for views that read larger, such as an assembly listing. */
  protected textZoom = 1;
  private zoomed: [Theme, Theme] | null = null;

  static all = new Set<AxCanvas>();
  /** The canvas the status bar reports on: the one under the pointer, or the last one the pointer was over. */
  static focus: AxCanvas | null = null;

  protected init() {
    this.classList.add("ax-canvas");
    this.cv = el("canvas", "ax-canvas__cv");
    this.cv.setAttribute("role", "img");
    this.prepend(this.cv);
    this.g = this.cv.getContext("2d")!;
    halftone(this.g, () => this.dpr);
    const ro = new ResizeObserver(() => this.resize());
    const io = new IntersectionObserver((es) => {
      this.visible = es[es.length - 1].isIntersecting;
      if (this.visible) this.invalidate();
    });
    this.whileConnected(() => {
      AxCanvas.all.add(this);
      ro.observe(this);
      io.observe(this);
      return () => {
        AxCanvas.all.delete(this);
        if (AxCanvas.focus === this) AxCanvas.focus = null;
        this.hover = null;
        ro.disconnect();
        io.disconnect();
      };
    });
    this.cv.addEventListener("pointermove", (e) => {
      const r = this.cv.getBoundingClientRect();
      this.hover = { x: e.clientX - r.left, y: e.clientY - r.top };
      AxCanvas.focus = this;
      this.invalidate();
    });
    this.cv.addEventListener("wheel", () => (AxCanvas.focus = this), { passive: true });
    this.cv.addEventListener("pointerleave", () => {
      this.hover = null;
      this.invalidate();
    });
    this.setup();
  }

  protected setup(): void {}

  protected connected() {
    this.st = storeOf(this);
    this.stop = ticker.add(this.frame);
  }

  protected disconnected() {
    this.stop?.();
  }

  /** Finds every canvas's store again, after a screen gets its own. */
  static rescope() {
    for (const c of AxCanvas.all) {
      c.st = null;
      c.invalidate();
    }
  }

  static invalidateAll() {
    for (const c of AxCanvas.all) c.invalidate();
  }

  /** Resizes and redraws every rendered canvas now, for a caller that needs the next frame's pixels in place. */
  static flushAll() {
    for (const c of AxCanvas.all) {
      if (!c.isConnected || !c.getClientRects().length) continue;
      c.resize();
      c.visible = true;
      c.frame();
    }
  }

  invalidate() {
    this.dirty = true;
    this.tweening = false;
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

  private frame = (_dt?: number, now = performance.now()) => {
    if (!this.dirty || !this.visible || this.w < 2) return;
    // frames that only advance a transition run at most 30 times a second, on a time grid every canvas shares
    const slot = Math.floor(now / TWEEN_MS);
    if (this.tweening && slot === this.lastSlot) return;
    this.lastSlot = slot;
    this.tweening = false;
    this.dirty = false;
    this.now = performance.now();
    const { g } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawing = this.store;
    const th = this.theme();
    printOn(g, th.print);
    try {
      this.draw(th);
      if (this.arrive !== "own" && this.arriveAt != null) this.wipe(th);
    } finally {
      drawing = null;
    }
    for (const [k, t] of this.tweens) {
      if (this.now - t.t0 >= t.ms) this.tweens.delete(k);
      else if (!this.dirty) this.dirty = this.tweening = true;
    }
    const said = this.getAttribute("aria-label") ?? this.describe();
    if (said !== this.said) this.cv.setAttribute("aria-label", (this.said = said));
  };

  /** The view's name in the status bar: the title of the enclosing panel, or the element's name. */
  stateName(): string {
    return this.closest("ax-panel")?.querySelector(".ax-panel__title")?.textContent?.trim() || this.localName.replace(/^ax-/, "");
  }

  /**
   * The view's state for the status bar, as pairs of a short key and a value: its camera, window or scroll, and what
   * lies under the pointer in the data's own terms. The default gives the pointer's position in CSS pixels.
   */
  state(): [string, string][] {
    return this.hover ? [["PTR", `${Math.round(this.hover.x)},${Math.round(this.hover.y)}`]] : [];
  }

  /**
   * A short summary of what the canvas shows, read by screen readers as the canvas's label. Subclasses describe
   * their data; the default is the title of the enclosing panel. An `aria-label` on the element replaces it.
   */
  protected describe(): string {
    return this.closest("ax-panel")?.querySelector(".ax-panel__title")?.textContent?.trim() || this.localName.replace(/^ax-/, "");
  }

  /**
   * Copies an offscreen layer named `name` onto the canvas, repainting it with `paint` first when `key`, the size or
   * the theme has changed since the last paint. A view keeps its static parts in a layer and draws only what moves on
   * top of it. During `paint`, `this.g` and every drawing helper target the layer.
   */
  protected layer(name: string, key: string, paint: () => void) {
    let L = this.layers.get(name);
    if (!L) {
      // the layer sits inside the element, out of view, so text in it resolves against the same styles, such as
      // tabular figures, as text on the visible canvas
      const cv = el("canvas");
      cv.setAttribute("aria-hidden", "true");
      cv.style.cssText = "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none";
      this.append(cv);
      const g = cv.getContext("2d")!;
      halftone(g, () => this.dpr);
      this.layers.set(name, (L = { cv, g, key: "", th: null }));
    }
    const th = this.store.theme();
    const { width, height } = this.cv;
    if (L.key !== key || L.th !== th || L.cv.width !== width || L.cv.height !== height) {
      if (L.cv.width !== width || L.cv.height !== height) (L.cv.width = width), (L.cv.height = height);
      else L.g.clearRect(0, 0, width, height);
      L.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      printOn(L.g, th.print);
      const main = this.g;
      this.g = L.g;
      try {
        paint();
      } finally {
        this.g = main;
      }
      L.key = key;
      L.th = th;
    }
    this.g.save();
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.drawImage(L.cv, 0, 0);
    this.g.restore();
  }

  /**
   * Starts the transition `key`, `ms` long at the snap dialect and scaled by the dialect's duration, and redraws the
   * canvas on every frame until it ends. A restart begins a new clock, so the caller keeps the state it drew last as
   * the new starting point. Reduced motion, updates off and an offscreen canvas skip the transition, so `progress()`
   * reads 1 at once.
   */
  protected tween(key: string, ms: number) {
    const s = this.store.s;
    this.invalidate();
    if (reducedMotion.matches || s.updates === "off" || !this.visible) this.tweens.delete(key);
    else this.tweens.set(key, { t0: performance.now(), ms: ms * DIALECTS[s.dialect].dur });
  }

  /** Linear progress of the transition `key` from 0 to 1, or 1 when it is not running. */
  protected progress(key: string): number {
    const t = this.tweens.get(key);
    return t ? Math.min(1, Math.max(0, (this.now - t.t0) / t.ms)) : 1;
  }

  /** Progress of the transition `key` through the dialect's easing. */
  protected eased(key: string): number {
    return ease(this.progress(key), this.store.s);
  }

  /**
   * Linear progress from 0 to 1 of a one-shot mark `ms` long, scaled by the dialect, that starts at time `at`, such
   * as `hub.reached(this)`. It reads 0 until `at` and null once the mark is over or when `at` is null. The canvas
   * redraws until the mark ends. Unlike `tween()`, it runs with updates off, since it answers a gesture.
   */
  protected since(at: number | null, ms: number, key = "since"): number | null {
    if (at == null || reducedMotion.matches) return null;
    const d = ms * DIALECTS[this.store.s.dialect].dur;
    const k = (this.now - at) / d;
    if (k >= 1) return null;
    this.tweens.set(key, { t0: at, ms: d });
    return Math.max(0, k);
  }

  /**
   * Progress from 0 to 1 of the canvas's part in a tab-entry assembly, `ms` long at the snap dialect, or null outside
   * one. It reads 0 until `arriveAt`, and the canvas redraws until the part ends.
   */
  protected arrival(ms = 380): number | null {
    const k = this.since(this.arriveAt, ms, "arrive");
    if (k == null) this.arriveAt = null;
    return k;
  }

  /** Ends the canvas's part in an assembly at once, so the next frame draws the final state. */
  arrived() {
    this.arriveAt = null;
    this.tweens.delete("arrive");
    this.invalidate();
  }

  /**
   * Hides what the assembly has not revealed yet. A wipe clears the canvas right of its moving edge and marks the edge
   * with short ticks at its top and bottom, which fade as it goes. A fade scales the frame's alpha.
   */
  private wipe(th: Theme) {
    const k = this.arrival();
    if (k == null) return;
    const e = revealEase(k, this.store.s);
    const g = this.g;
    if (this.arrive === "fade") {
      g.save();
      g.globalCompositeOperation = "destination-in";
      // under a print palette a translucent fill style would print as black ink over the scene, so the mask's alpha
      // goes through globalAlpha with an opaque style
      g.globalAlpha = e;
      g.fillStyle = "#000";
      g.fillRect(0, 0, this.w, this.h);
      g.restore();
      return;
    }
    const x = Math.round(this.w * e);
    g.clearRect(x, 0, this.w - x + 1, this.h);
    if (k <= 0 || e >= 1) return;
    g.fillStyle = alpha(th.text, 1 - e);
    g.fillRect(x - 1, 0, 1, 5);
    g.fillRect(x - 1, this.h - 5, 1, 5);
  }

  /** The settings this canvas draws from, found on connect. */
  protected get store(): Store {
    return (this.st ??= storeOf(this));
  }

  protected abstract draw(th: Theme): void;

  /** Font size in CSS px after the scale setting. */
  protected fs(px: number) {
    return Math.round(px * this.theme().scale * 2) / 2;
  }

  /** The store's theme, with the scale of this view's `textZoom`. */
  protected theme(): Theme {
    const th = this.store.theme();
    if (this.textZoom === 1) return th;
    if (this.zoomed?.[0] !== th) this.zoomed = [th, { ...th, scale: th.scale * this.textZoom }];
    return this.zoomed[1];
  }

  protected font(px: number, mono = true, weight = 500) {
    const th = this.theme();
    this.g.font = `${weight} ${this.fs(px)}px ${mono ? th.mono : th.font}`;
  }

  /**
   * Runs `draw` so that its strokes and fills add up where they overlap: toward white on a dark palette, and darker
   * on a light one, as overprinted ink does. Marks drawn at partial strength then show how many of them meet.
   */
  protected blend(draw: () => void) {
    additive(this.g, this.theme(), draw);
  }

  private halo: { cv: HTMLCanvasElement; g: CanvasRenderingContext2D }[] = [];

  /**
   * Runs `draw` and lets what it drew bloom: the marks land on the canvas as usual, and soft copies of them at two
   * radii add up around them. `draw` gets the context to draw on, which is an offscreen layer, and `this.g` points at
   * it too. Type stays out of `draw`, so it keeps its edges. On a light palette nothing blooms.
   */
  protected glow(draw: (g: CanvasRenderingContext2D) => void, k = 1) {
    const th = this.store.theme(), main = this.g;
    if (th.light || th.print) return draw(main);
    const { width: W, height: H } = this.cv;
    // the full layer, then copies at a quarter and a sixteenth of the size, which blur as they are drawn back large
    [1, 4, 16].forEach((q, i) => {
      const w = Math.max(1, Math.ceil(W / q)), h = Math.max(1, Math.ceil(H / q));
      let L = this.halo[i];
      if (!L) {
        const cv = document.createElement("canvas");
        this.halo[i] = L = { cv, g: cv.getContext("2d")! };
      }
      if (L.cv.width !== w || L.cv.height !== h) (L.cv.width = w), (L.cv.height = h);
      else L.g.setTransform(1, 0, 0, 1, 0, 0), L.g.clearRect(0, 0, w, h);
    });
    const [full, near, far] = this.halo;
    full.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.g = full.g;
    try {
      draw(full.g);
    } finally {
      this.g = main;
    }
    for (const [to, from] of [[near, full], [far, near]]) {
      to.g.drawImage(from.cv, 0, 0, to.cv.width, to.cv.height);
    }
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(full.cv, 0, 0);
    main.globalCompositeOperation = "lighter";
    main.globalAlpha = 0.45 * k;
    main.drawImage(near.cv, 0, 0, W, H);
    main.globalAlpha = Math.min(1, 0.7 * k);
    main.drawImage(far.cv, 0, 0, W, H);
    main.restore();
  }

  /** A data line with an optional soft additive halo from the glow setting. */
  protected line(path: Path2D, color: string, width = 1.25, a = 1) {
    const g = this.g;
    const th = this.store.theme();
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

document.fonts?.ready.then(() => AxCanvas.invalidateAll());
