import { ambientLoop, el, onData, reducedMotion, setText, store } from "./core";

/*
 * Update motion runs on the shared data clock where it can. A decay tail is a `data-age` attribute that counts
 * down once per data tick, and CSS maps each age to a dimmer step. The steps land on frames the data clock
 * already produces, so a page full of tails adds no frames of its own.
 */

const aging = new Set<HTMLElement>();
let clock = false;

/** Marks `node` as just changed. Its `data-age` steps from `ticks` down to nothing, one step per data tick. */
export function tail(node: HTMLElement, ticks = 4) {
  if (store.s.updates === "off") return;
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
  if (store.s.updates === "off" || !prev.trim()) return setText(node, s);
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
  if (store.s.updates === "tail") for (const d of fresh) tail(d, 4);
}

const ALERT = `.ax-matrix__cell[data-s="4"], .ax-seg__cell.is-alert, .ax-log__row[tone="alert"] .ax-log__lv, .ax-issues__glyph.is-alert, ax-pip[tone="alert"], ax-tag[tone="alert"]`;
let alertMode = "off";
let alertStop: (() => void) | null = null;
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
 * drop out then.
 *   - blink: a short dip once every 1.3 s, on for most of the cycle as on a hardware status lamp
 *   - pulse: opacity breathes on a sine between full and 40% over 1.6 s
 */
export function syncAlert() {
  const mode = store.s.live && !reducedMotion.matches ? store.s.alert : "off";
  if (mode === alertMode) return;
  alertStop?.();
  alertStop = null;
  release();
  alertMode = mode;
  if (mode === "off") return;
  let last = 1;
  const cycle = (k: number) => {
    const fresh = k < last;
    last = k;
    if (!fresh) return;
    release();
    lit = Array.from(document.querySelectorAll<HTMLElement>(ALERT));
  };
  if (mode === "blink")
    alertStop = ambientLoop(1.3, (k) => {
      cycle(k);
      for (const n of lit) n.classList.toggle("is-blink", k < 0.14);
    }, 20);
  else
    alertStop = ambientLoop(1.6, (k) => {
      cycle(k);
      const o = (0.7 + 0.3 * Math.cos(2 * Math.PI * k)).toFixed(3);
      for (const n of lit) n.style.opacity = o;
    }, 30);
}
store.addEventListener("change", syncAlert);
reducedMotion.addEventListener?.("change", syncAlert);
syncAlert();
