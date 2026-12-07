export interface Palette {
  label: string;
  void: string;
  void2: string;
  ink: string;
  ink2: string;
  alert: string;
}

export const PALETTES: Record<string, Palette> = {
  nerv: { label: "NERV", void: "#040604", void2: "#0d130b", ink: "#a6ff5e", ink2: "#ff8a1f", alert: "#ff2f46" },
  scantron: { label: "SCAN::TRON", void: "#1b1319", void2: "#2c1f29", ink: "#ff6a2b", ink2: "#3fe3c4", alert: "#ff2b62" },
  p1: { label: "P1", void: "#020603", void2: "#071209", ink: "#4dff8a", ink2: "#1fae55", alert: "#e4fff0" },
  p3: { label: "P3", void: "#080502", void2: "#140d05", ink: "#ffab2e", ink2: "#b8701a", alert: "#fff1cc" },
  synth: { label: "SYNTH", void: "#0b0819", void2: "#1a1233", ink: "#ff3f8e", ink2: "#46d8ff", alert: "#fff35a" },
};

export interface Settings {
  palette: string;
  glow: number;
  beam: number;
  persistence: number;
  scan: number;
  pitch: number;
  vignette: number;
  curve: number;
  grain: number;
  flicker: number;
  aberration: number;
  grid: number;
  roll: boolean;
  speed: number;
  ambient: boolean;
  kanji: boolean;
}

export const DEFAULTS: Settings = {
  palette: "scantron",
  glow: 1,
  beam: 1,
  persistence: 0.55,
  scan: 0.3,
  pitch: 0,
  vignette: 0.65,
  curve: 0.5,
  grain: 0.07,
  flicker: 0.25,
  aberration: 0.6,
  grid: 0.5,
  roll: true,
  speed: 1,
  ambient: true,
  kanji: true,
};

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
      "--vx-alert": p.alert,
      "--vx-glow": String(s.glow),
      "--vx-beam": String(s.beam),
      "--vx-scan": String(s.scan),
      "--vx-scan-pitch": `${s.pitch}px`,
      "--vx-vignette": String(s.vignette),
      "--vx-curve": String(s.curve),
      "--vx-grain": String(s.grain),
      "--vx-flicker": String(s.flicker),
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
    root.classList.toggle("vx-roll", this.s.roll);
    root.classList.toggle("vx-no-kanji", !this.s.kanji);
    root.classList.toggle("vx-still", !this.s.ambient);
    root.classList.toggle("vx-no-scan", this.s.pitch <= 0);
  }
}

export const store = new Store();

export interface Theme {
  void: string;
  void2: string;
  ink: string;
  ink2: string;
  alert: string;
  glow: number;
  beam: number;
  persistence: number;
  speed: number;
  ambient: boolean;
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
    alert: p.alert,
    glow: store.s.glow,
    beam: store.s.beam,
    persistence: store.s.persistence,
    speed: store.s.speed,
    ambient: store.s.ambient,
  };
  return themeCache;
}

export function toneColor(tone: string | null, t = theme()): string {
  if (tone === "ink2") return t.ink2;
  if (tone === "alert") return t.alert;
  return t.ink;
}

type Tick = (dt: number, now: number) => void;

class Ticker {
  private fns = new Set<Tick>();
  private last = 0;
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
    const raw = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (raw > 0) this.fps += (1 / raw - this.fps) * 0.05;
    const dt = raw * Math.max(0.1, store.s.speed);
    for (const fn of this.fns) fn(dt, now);
    requestAnimationFrame(this.loop);
  };
}

export const ticker = new Ticker();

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
    this.setup();
  }

  protected connected() {
    this.stopTick = ticker.add(this.frame);
  }

  protected disconnected() {
    this.stopTick?.();
  }

  protected setup(): void {}

  private resize() {
    const r = this.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    for (const c of [this.stat, this.beamCv]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.layout();
  }

  protected layout(): void {}

  boot(delay: number) {
    this.bootK = -delay / 1000 / this.bootDur;
    this.b.setTransform(1, 0, 0, 1, 0, 0);
    this.b.clearRect(0, 0, this.beamCv.width, this.beamCv.height);
  }

  private frame = (dt: number) => {
    if (!this.visible || this.w < 2) return;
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
    const p = th.persistence * this.persistScale();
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

  protected stroke(
    ctx: CanvasRenderingContext2D,
    path: Path2D,
    color: string,
    width = 1,
    alpha = 1,
  ) {
    const th = theme();
    const w = width * th.beam;
    ctx.strokeStyle = color;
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
    ctx.lineWidth = w;
    ctx.stroke(path);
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
      ctx.globalAlpha = alpha * 0.14 * th.glow;
      ctx.strokeText(s, x, y);
      ctx.globalCompositeOperation = "source-over";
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
