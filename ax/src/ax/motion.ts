import { ambientLoop, el, onData, setText, store } from "./core";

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

const BLINK = `.ax-matrix__cell[data-s="4"], .ax-seg__cell.is-alert, .ax-log__row[tone="alert"] .ax-log__lv, .is-glyph.is-alert, ax-pip[tone="alert"], ax-tag[tone="alert"]`;
let blinkStop: (() => void) | null = null;

/**
 * Alert blink: everything drawn in the alert state dips for a short beat once per cycle. The beat is short and
 * off-center (on for most of the cycle) as on a hardware status lamp, and it runs from the ticker at a low rate.
 */
export function syncBlink() {
  if (!store.s.blink) {
    blinkStop?.();
    blinkStop = null;
    for (const n of document.querySelectorAll(".is-blink")) n.classList.remove("is-blink");
    return;
  }
  if (blinkStop) return;
  let on: Element[] = [];
  blinkStop = ambientLoop(1.3, (k) => {
    const dark = k < 0.14;
    if (dark && !on.length) {
      on = Array.from(document.querySelectorAll(BLINK));
      for (const n of on) n.classList.add("is-blink");
    } else if (!dark && on.length) {
      for (const n of on) n.classList.remove("is-blink");
      on = [];
    }
  }, 20);
}
store.addEventListener("change", syncBlink);
syncBlink();
