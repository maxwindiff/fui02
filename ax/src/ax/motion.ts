import { DIALECTS, ambientLoop, ease, el, onData, reducedMotion, setText, store, storeOf, ticker, type Store } from "./core";

/*
 * Update motion runs on the shared data clock where it can. A decay tail is a `data-age` attribute that counts
 * down once per data tick, and CSS maps each age to a dimmer step. The steps land on frames the data clock
 * already produces, so a page full of tails adds no frames of its own.
 */

const aging = new Set<HTMLElement>();
let clock = false;

/** Marks `node` as just changed. Its `data-age` steps from `ticks` down to nothing, one step per data tick. */
export function tail(node: HTMLElement, ticks = 4) {
  if (storeOf(node).s.updates === "off") return;
  node.dataset.age = String(ticks);
  aging.add(node);
  if (clock) return;
  clock = true;
  onData(() => {
    for (const n of aging) {
      const a = Number(n.dataset.age) - 1;
      if (a > 0 && n.isConnected) n.dataset.age = String(a);
      else {
        delete n.dataset.age;
        aging.delete(n);
      }
    }
  });
}

/**
 * Writes a numeric readout so that the digits that changed can be seen. Strings are compared from the right,
 * since numbers grow at the left, and each changed digit goes into its own `span.ax-d`. Tail mode gives those a decay
 * tail and roll mode slides them in; with updates off, the text is written plainly.
 */
export function setNum(node: HTMLElement, s: string) {
  const prev = node.textContent ?? "";
  if (prev === s) return;
  const mode = storeOf(node).s.updates;
  if (mode === "off" || !prev.trim()) return setText(node, s);
  const frag = document.createDocumentFragment();
  let run = "";
  const off = prev.length - s.length;
  const fresh: HTMLElement[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c >= "0" && c <= "9" && prev[i + off] !== c) {
      if (run) frag.append(run), (run = "");
      const d = el("span", "ax-d", c);
      frag.append(d);
      fresh.push(d);
    } else run += c;
  }
  if (run) frag.append(run);
  node.replaceChildren(frag);
  if (mode === "tail") for (const d of fresh) tail(d, 4);
}

/*
 * Text motion runs from one ticker subscription, which ends when the last job is done. Each job writes its node at
 * most every 40 ms and reports when it has written its final text.
 */
const jobs = new Map<HTMLElement, { step: (now: number) => boolean; end: () => void }>();
let stopJobs: (() => void) | null = null;
let lastRun = 0;

/** Ends the text motion running on `node`, writing its final text. */
export function settle(node: HTMLElement) {
  const j = jobs.get(node);
  if (!j) return;
  jobs.delete(node);
  j.end();
}

function run(node: HTMLElement, step: (now: number) => boolean, end: () => void) {
  jobs.set(node, { step, end });
  stopJobs ??= ticker.add((_dt, now) => {
    if (now - lastRun < 36) return;
    lastRun = now;
    for (const [n, j] of jobs) if (!n.isConnected || j.step(now)) (jobs.delete(n), j.end());
    if (!jobs.size) stopJobs = (stopJobs?.(), null);
  });
}

/** Whether text motion should run on `node` at all. Motion that is not data arriving runs with updates off. */
function moving(node: HTMLElement, data = true) {
  return !reducedMotion.matches && (!data || storeOf(node).s.updates !== "off") && node.isConnected;
}

const GLYPHS = ["0123456789", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"];

/**
 * Writes `text` into `node` by resolving it from the left through random glyphs, each drawn from the alphabet of the
 * character it replaces: digits through digits, capitals through capitals. Only characters in `scramble` change,
 * so a code can keep its letter and decode its number. The node holds the width of the final text, and the decode
 * takes six steps of 40 ms, scaled by the dialect.
 *
 * Options:
 *   - `delay`: the node shows nothing for that many ms, scaled by the dialect, before the decode starts.
 *   - `arrive`: the text is new to the screen rather than a changed value, so it decodes even when it has not changed
 *     and with updates off. It takes four steps over 180 ms.
 *   - `noise`: the glyphs that stand in for unresolved characters, in place of letters and digits, so that a label
 *     never reads as another word on the way. They draw at 45% through `span.ax-noise`.
 */
export function decode(node: HTMLElement, text: string, scramble = GLYPHS.join(""), opts: { delay?: number; arrive?: boolean; noise?: string } = {}) {
  settle(node);
  if (!moving(node, !opts.arrive) || (!opts.arrive && node.textContent === text)) return setText(node, text);
  node.textContent = text;
  const w = node.getBoundingClientRect().width;
  const st = node.style;
  const held = [st.display, st.width, st.whiteSpace];
  if (getComputedStyle(node).display === "inline") st.display = "inline-block";
  st.width = `${w}px`;
  st.whiteSpace = "nowrap";
  const s = storeOf(node).s;
  const ms = (opts.arrive ? 180 : 240) * DIALECTS[s.dialect].dur, n = opts.arrive ? 4 : 6;
  const t0 = performance.now() + (opts.delay ?? 0) * DIALECTS[s.dialect].dur;
  const pick = (c: string) => {
    const a = scramble.includes(c) && (opts.noise || GLYPHS.find((g) => g.includes(c)));
    return a ? a[(Math.random() * a.length) | 0] : c;
  };
  // noise glyphs draw dim, so that the resolved part reads as text emerging rather than text struck out
  const dim = opts.noise ? el("span", "ax-noise") : null;
  const write = (k: number) => {
    const lock = Math.round(text.length * k);
    const rest = Array.from(text.slice(lock), pick).join("");
    if (!dim) node.textContent = text.slice(0, lock) + rest;
    else {
      dim.textContent = rest;
      node.replaceChildren(text.slice(0, lock), dim);
    }
  };
  if (opts.delay) node.textContent = "";
  else write(0);
  run(
    node,
    (now) => {
      if (now < t0) return false;
      const k = Math.min(1, (now - t0) / ms);
      write(Math.floor(k * n) / n);
      return k >= 1;
    },
    () => {
      node.textContent = text;
      [st.display, st.width, st.whiteSpace] = held;
    },
  );
}

const counted = new WeakMap<HTMLElement, number>();

/**
 * Writes the number `value` into `node` through `format`. A jump of more than 5% counts up or down to the new value
 * over 400 ms, scaled by the dialect, since a digit tail cannot show how far it went. Smaller changes go through
 * `setNum()` and get the digit tail.
 */
export function countTo(node: HTMLElement, value: number, format: (v: number) => string = String) {
  const from = counted.get(node);
  counted.set(node, value);
  settle(node);
  const big = from != null && Math.abs(value - from) > Math.max(Math.abs(from), Math.abs(value)) * 0.05;
  if (!big || !moving(node)) return setNum(node, format(value));
  const s = storeOf(node).s;
  const ms = 400 * DIALECTS[s.dialect].dur;
  const t0 = performance.now();
  run(
    node,
    (now) => {
      const k = Math.min(1, (now - t0) / ms);
      if (k < 1) setText(node, format(from + (value - from) * ease(k, s)));
      return k >= 1;
    },
    () => setNum(node, format(value)),
  );
}

const ALERT = `.ax-matrix__cell[data-s="4"], .ax-seg__cell.is-alert, .ax-log__row[tone="alert"] .ax-log__lv, .ax-issues__glyph.is-alert, ax-pip[tone="alert"], ax-tag[tone="alert"]`;
const alertStores = new Set<Store>();
const alertStops = new Map<string, () => void>();
let lit: HTMLElement[] = [];

function release() {
  for (const n of lit) {
    n.classList.remove("is-blink");
    n.style.opacity = "";
  }
  lit = [];
}

/**
 * Alert motion for everything drawn in the alert state, run from the ticker at a low rate. The element list is
 * queried again at the start of each cycle, so cells that enter or leave the alert state between cycles join or
 * drop out then. Each element moves in the mode of the store that styles it.
 *   - blink: a short dip once every 1.3 s, on for most of the cycle as on a hardware status lamp
 *   - pulse: opacity breathes on a sine between full and 40% over 1.6 s
 */
export function syncAlert() {
  const want = new Set<string>();
  if (!reducedMotion.matches) for (const st of alertStores) if (st.s.live && st.s.alert !== "off") want.add(st.s.alert);
  for (const [mode, stop] of alertStops)
    if (!want.has(mode)) {
      stop();
      alertStops.delete(mode);
    }
  release();
  for (const mode of want) {
    if (alertStops.has(mode)) continue;
    let last = 1;
    let mine: HTMLElement[] = [];
    const cycle = (k: number) => {
      const fresh = k < last;
      last = k;
      if (!fresh) return;
      for (const n of mine) {
        n.classList.remove("is-blink");
        n.style.opacity = "";
      }
      mine = Array.from(document.querySelectorAll<HTMLElement>(ALERT)).filter((n) => {
        const st = storeOf(n);
        return st.s.alert === mode && st.s.live;
      });
      lit = lit.filter((n) => !mine.includes(n)).concat(mine);
    };
    alertStops.set(
      mode,
      mode === "blink"
        ? ambientLoop(1.3, (k) => {
            cycle(k);
            for (const n of mine) n.classList.toggle("is-blink", k < 0.14);
          }, 20)
        : ambientLoop(1.6, (k) => {
            cycle(k);
            const o = (0.7 + 0.3 * Math.cos(2 * Math.PI * k)).toFixed(3);
            for (const n of mine) n.style.opacity = o;
          }, 30),
    );
  }
}

/** Adds the alert motion of `st` to the page. The page-wide store is watched from the start. */
export function watchAlerts(st: Store) {
  if (alertStores.has(st)) return;
  alertStores.add(st);
  st.addEventListener("change", syncAlert);
  syncAlert();
}
reducedMotion.addEventListener?.("change", syncAlert);
watchAlerts(store);

/*
 * Heartbeat. While live data is on, a short dash runs along the line under the header band of each titled top-level
 * panel, stepping BEAT_STEP px on each tick of the data clock. It sets off from the code chip once every BEAT_CYCLE
 * ticks, each panel at a phase of its own, and the chip inverts for the first two ticks as the dash leaves it. The dash
 * goes out of sight before it would pass the panel's right edge, and rests there until its next crossing. While the panel holds content in the alert state, the dash is red. The cost
 * is one transform write per moving dash per tick.
 */
const BEAT_STEP = 32, BEAT_CYCLE = 80, BEAT_LEN = 24;
interface Beat { panel: HTMLElement; dash: HTMLElement; code: HTMLElement; phase: number; w: number; x0: number; at: number; hit: boolean }
const beats = new Set<Beat>();
const beatSize = new ResizeObserver((es) => {
  for (const e of es) for (const b of beats) if (b.panel === e.target) b.w = e.contentRect.width;
});
let beatTick = 0;
let beatClock = false;

function stepBeats() {
  beatTick++;
  for (const b of beats) {
    const s = storeOf(b.panel).s;
    const on = s.beat && s.live && !reducedMotion.matches;
    const step = (beatTick + b.phase) % BEAT_CYCLE;
    if (on && step === 0) b.x0 = b.code.offsetWidth;
    const x = b.x0 + step * BEAT_STEP;
    const at = on && x + BEAT_LEN <= b.w ? x : -1;
    const hit = at >= 0 && step < 2;
    if (hit !== b.hit) b.code.classList.toggle("is-beat", (b.hit = hit));
    if (at < 0) {
      if (b.at >= 0) b.dash.classList.remove("is-on");
    } else {
      b.dash.classList.toggle("is-alert", !!b.panel.querySelector(ALERT));
      b.dash.style.transform = `translateX(${at}px)`;
      if (b.at < 0) b.dash.classList.add("is-on");
    }
    b.at = at;
  }
}

/**
 * Gives `panel` a heartbeat dash under its header band, until the returned function runs. `code` is the panel's code
 * chip. Panels that are rail or bare when they connect, nested panels and panels without a head get none. A panel
 * that an orbit layout frames as a rail keeps its dash, which then runs along the rail.
 */
export function heartbeat(panel: HTMLElement, code: HTMLElement): () => void {
  const head = panel.querySelector<HTMLElement>(":scope > .ax-panel__head");
  if (panel.hasAttribute("variant") || panel.parentElement?.closest("ax-panel") || !head || head.hidden) return () => {};
  const dash = el("i", "ax-panel__beat");
  dash.setAttribute("aria-hidden", "true");
  head.append(dash);
  const b: Beat = { panel, dash, code, phase: Math.floor(Math.random() * BEAT_CYCLE), w: panel.clientWidth, x0: 0, at: -1, hit: false };
  beats.add(b);
  beatSize.observe(panel);
  if (!beatClock) (beatClock = true), onData(stepBeats);
  return () => {
    beats.delete(b);
    beatSize.unobserve(panel);
    code.classList.remove("is-beat");
    dash.remove();
  };
}
