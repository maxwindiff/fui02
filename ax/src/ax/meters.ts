import { AxElement, alpha, el, every, meter, seeded, setText, storeOf, theme, toneColor, type Theme } from "./core";
import { setNum, tail } from "./motion";

function drift(base: number, amp: number) {
  let v = base, d = 0;
  return () => {
    d = d * 0.6 + (Math.random() - 0.5) * amp;
    v = Math.min(1, Math.max(0, v + d + (base - v) * 0.12));
    return v;
  };
}

/**
 * A segmented 0-1 bar, set through the `value` attribute or property. Cells past `warn` and `alert` take those
 * colors, which suits load and error budgets. With `sample` and `live`, the value drifts by up to `amp`.
 */
export class AxSeg extends AxElement {
  static observedAttributes = ["value", "k"];
  private cells: HTMLElement[] = [];
  private ke!: HTMLElement;
  private ve!: HTMLElement;
  private num0!: HTMLElement;
  private v = 0;
  private lit = -1;
  private stop: (() => void) | null = null;

  protected init() {
    const n = this.num("cells", 20);
    this.ke = el("span", "ax-seg__k");
    const track = el("span", "ax-seg__track");
    for (let i = 0; i < n; i++) this.cells.push(track.appendChild(el("i", "ax-seg__cell")));
    this.ve = el("span", "ax-seg__v");
    this.num0 = this.ve.appendChild(el("span"));
    if (this.hasAttribute("unit")) this.ve.append(el("i", "", this.str("unit")));
    if (!this.hasAttribute("bare")) this.append(this.ke);
    this.append(track);
    if (!this.hasAttribute("bare")) this.append(this.ve);
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.ke) return;
    this.ke.textContent = this.str("k");
    this.set(this.num("value", 0));
  }

  get value() {
    return this.v;
  }

  set value(v: number) {
    this.set(v);
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const next = drift(this.num("value", 0.5), this.num("amp", 0.06));
    this.stop = every(0.45, () => this.set(next()), 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }

  private set(v: number) {
    this.v = Math.min(1, Math.max(0, v));
    meter(this, this.v, 1, this.str("k"));
    const n = this.cells.length;
    const lit = Math.round(this.v * n);
    if (lit !== this.lit) {
      // cells lit by this change light one after another from the old level, and cells going dark keep a short
      // decay, as on an LED bar
      const prev = this.lit < 0 || storeOf(this).s.updates === "off" ? lit : this.lit;
      this.lit = lit;
      const warn = this.num("warn", 2), bad = this.num("alert", 2);
      this.cells.forEach((c, i) => {
        const on = i < lit;
        const k = (i + 0.5) / n;
        let cls = `ax-seg__cell${on ? (k >= bad ? " is-alert" : k >= warn ? " is-warn" : " is-on") : ""}`;
        if (on && i >= prev) {
          cls += " is-in";
          c.style.animationDelay = `${(i - prev) * 28}ms`;
        } else if (!on && i < prev) cls += " is-out";
        c.className = cls;
      });
    }
    const scale = this.num("scale", 100);
    const dec = this.num("decimals", scale === 100 ? 0 : 1);
    setNum(this.num0, (this.v * scale).toFixed(dec));
  }
}

/**
 * A bullet chart: a 0-1 value bar over qualitative `bands`, with a `target` mark. Set the value through the `value`
 * attribute or property. With `sample` and `live`, the value drifts.
 */
export class AxBullet extends AxElement {
  static observedAttributes = ["value"];
  private bar!: HTMLElement;
  private v = 0;
  private ve!: HTMLElement;
  private stop: (() => void) | null = null;

  protected init() {
    const ke = el("span", "ax-seg__k", this.str("k"));
    const track = el("span", "ax-bullet__track");
    const bands = this.str("bands", "0.5,0.8,1").split(",").map(Number);
    let prev = 0;
    bands.forEach((b, i) => {
      const band = el("span", "ax-bullet__band");
      band.style.left = `${prev * 100}%`;
      band.style.width = `${(b - prev) * 100}%`;
      band.style.background = `color-mix(in srgb, var(--ax-text) ${14 - i * 4}%, transparent)`;
      track.append(band);
      prev = b;
    });
    this.bar = el("span", "ax-bullet__bar");
    const target = el("span", "ax-bullet__target");
    target.style.left = `calc(${this.num("target", 0.75) * 100}% - 1px)`;
    track.append(this.bar, target);
    this.ve = el("span", "ax-seg__v");
    this.append(ke, track, this.ve);
    this.set(this.num("value", 0.5));
  }

  attributeChangedCallback() {
    if (this.bar) this.set(this.num("value", 0.5));
  }

  get value() {
    return this.v;
  }

  set value(v: number) {
    this.set(v);
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const next = drift(this.num("value", 0.5), 0.04);
    this.stop = every(0.6, () => this.set(next()), 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }

  private set(v: number) {
    this.v = v;
    meter(this, v, 1, this.str("k"));
    this.bar.style.width = `${v * 100}%`;
    const miss = v < this.num("target", 0.75);
    this.bar.style.background = miss && this.hasAttribute("strict") ? "var(--ax-warn)" : "";
    setText(this.ve, (v * this.num("scale", 100)).toFixed(this.num("decimals", 0)));
  }
}

/** Cell states for `ax-matrix`. */
export type MatrixState = 0 | 1 | 2 | 3 | 4;

/**
 * A `cols` x `rows` grid of square status cells. States: 0 idle, 1 low, 2 active, 3 warn, 4 alert. Set them all
 * through `data`, or one at a time with `setCell()`, which marks the change. `sample` fills the grid from `seed`,
 * and `live` then changes a random cell every few tenths of a second.
 */
export class AxMatrix extends AxElement {
  private cells: HTMLElement[] = [];
  private stop: (() => void) | null = null;

  protected init() {
    const cols = this.num("cols", 16), rows = this.num("rows", 4);
    this.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    const r = this.hasAttribute("sample") ? seeded(this.num("seed", 3)) : () => 0;
    for (let i = 0; i < cols * rows; i++) {
      const c = el("span", "ax-matrix__cell");
      c.dataset.s = String(this.state(r()));
      this.cells.push(c);
      this.append(c);
    }
  }

  get data(): MatrixState[] {
    return this.cells.map((c) => Number(c.dataset.s) as MatrixState);
  }

  set data(states: MatrixState[]) {
    this.cells.forEach((c, i) => (c.dataset.s = String(states[i] ?? 0)));
  }

  /** Sets cell `i` to `state`, with a decay tail when the state changes. */
  setCell(i: number, state: MatrixState) {
    const c = this.cells[i];
    if (!c || c.dataset.s === String(state)) return;
    c.dataset.s = String(state);
    tail(c, 5);
  }

  private state(x: number): MatrixState {
    return x < 0.3 ? 0 : x < 0.62 ? 1 : x < 0.93 ? 2 : x < 0.98 ? 3 : 4;
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop = every(0.3, () => this.setCell((Math.random() * this.cells.length) | 0, this.state(Math.random())), 0.6);
  }

  protected disconnected() {
    this.stop?.();
  }
}

/** Fill style for a 0-1 heat value: tone at rising alpha, then warn and alert at the top of the range. */
export function heatColor(v: number, tone = "s1", th: Theme = theme()) {
  if (v > 0.92) return th.alert;
  if (v > 0.8) return alpha(th.warn, 0.55 + (v - 0.8) * 3);
  return alpha(toneColor(tone, th), 0.05 + v ** 1.6 * 0.9);
}
