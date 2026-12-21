import { AxElement, el, every, fmt, onData, pad, seeded, setText, signed, svg, walk } from "./core";
import { setNum } from "./motion";

/**
 * A hero value with a caps label, unit, delta and an optional sparkline. The `value` attribute or property sets the
 * number and `data` sets the sparkline. With `split`, a `text` value sets its digits after the first decimal smaller. `sample` with `spark` draws a sparkline from `seed`. With `sample` and
 * `live`, the value drifts within `amp` of its start and the delta tracks the change against the start.
 */
export class AxStat extends AxElement {
  static observedAttributes = ["value", "label", "unit", "delta", "foot", "text"];
  private lbl!: HTMLElement;
  private val!: HTMLElement;
  private unit!: HTMLElement;
  private delta!: HTMLElement;
  private foot!: HTMLElement;
  private spark: SVGSVGElement | null = null;
  private series: number[] = [];
  private v = 0;
  private base = 0;
  private stop: (() => void) | null = null;

  protected init() {
    this.lbl = el("span", "ax-stat__label");
    const row = el("div", "ax-stat__row");
    this.val = el("span", "ax-stat__val");
    this.unit = el("span", "ax-stat__unit");
    this.delta = el("span", "ax-stat__delta");
    row.append(this.val, this.unit, this.delta);
    this.foot = el("span", "ax-stat__foot");
    this.append(this.lbl, row);
    if (this.hasAttribute("spark")) {
      this.addSpark();
      if (this.hasAttribute("sample")) this.series = walk(40, this.num("seed", 7), 0.5, 0.22);
    }
    this.append(this.foot);
    this.base = this.v = this.num("value", 0);
    this.attributeChangedCallback();
  }

  attributeChangedCallback(name?: string) {
    if (!this.lbl) return;
    if (name === "value") this.base = this.v = this.num("value", 0);
    this.lbl.textContent = this.str("label");
    this.unit.textContent = this.str("unit");
    this.foot.textContent = this.str("foot");
    this.foot.hidden = !this.hasAttribute("foot");
    this.paint();
  }

  private addSpark() {
    this.spark = svg("svg", { class: "ax-stat__spark", preserveAspectRatio: "none", viewBox: "0 0 100 20" });
    this.spark.append(svg("path", { fill: "none", stroke: "currentColor", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }));
    this.spark.append(svg("path", { fill: "currentColor", opacity: 0.12, stroke: "none" }));
    this.spark.append(svg("rect", { width: 2.2, height: 3.2, fill: "var(--ax-text)" }));
    this.insertBefore(this.spark, this.foot.isConnected ? this.foot : null);
  }

  get value() {
    return this.v;
  }

  set value(v: number) {
    this.setAttribute("value", String(v));
  }

  get data(): number[] {
    return this.series;
  }

  /** Replaces the sparkline with `values`, adding a sparkline if the stat has none. */
  set data(values: number[]) {
    if (!this.spark) this.addSpark();
    this.series = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
    this.paint();
  }

  private get drifting() {
    return this.hasAttribute("live") && this.hasAttribute("sample");
  }

  protected connected() {
    if (!this.drifting) return;
    const amp = this.num("amp", Math.abs(this.base) * 0.02 || 1);
    let d = 0;
    this.stop = every(this.num("period", 0.8), () => {
      d = d * 0.7 + (Math.random() - 0.5) * amp * 0.5;
      this.v += d + (this.base - this.v) * 0.08;
      if (this.series.length) {
        this.series.push(0.5 + (this.v - this.base) / (amp * 4));
        this.series.shift();
      }
      this.paint();
    }, 0.3);
  }

  protected disconnected() {
    this.stop?.();
  }

  /** Sets the value with its digits after the first decimal in a smaller size. */
  private splitText(t: string) {
    if (this.val.dataset.t === t) return;
    this.val.dataset.t = t;
    const m = /^([^.]*\.\d)(\d+)(.*)$/.exec(t);
    if (!m) return void (this.val.textContent = t);
    this.val.replaceChildren(m[1], el("small", "ax-stat__frac", m[2] + m[3]));
  }

  private paint() {
    const dec = this.num("decimals", 0);
    if (this.hasAttribute("text") && this.hasAttribute("split")) this.splitText(this.str("text"));
    else if (this.hasAttribute("text")) setText(this.val, this.str("text"));
    else setNum(this.val, this.hasAttribute("digits") ? pad(this.v, this.num("digits"), dec) : fmt(this.v, dec));
    const dAttr = this.getAttribute("delta");
    let dv: number | null = dAttr != null ? Number(dAttr) : null;
    if (this.drifting && this.base) dv = ((this.v - this.base) / Math.abs(this.base)) * 100 + (Number(dAttr) || 0);
    if (dv == null || !Number.isFinite(dv)) this.delta.textContent = "";
    else {
      const flip = this.hasAttribute("invert") ? -1 : 1;
      setText(this.delta, `${dv >= 0 ? "▲" : "▼"} ${signed(dv, 1)}%`);
      this.delta.className = `ax-stat__delta ${dv * flip >= 0 ? "is-up" : "is-down"}`;
    }
    if (this.spark && this.series.length) {
      const n = this.series.length;
      const lo = Math.min(...this.series), hi = Math.max(...this.series);
      const y = (v: number) => 18 - ((v - lo) / (hi - lo || 1)) * 16;
      const d = this.series.map((v, i) => `${i ? "L" : "M"}${((i / (n - 1)) * 100).toFixed(1)} ${y(v).toFixed(1)}`).join("");
      const [line, area, cap] = Array.from(this.spark.children) as SVGElement[];
      line.setAttribute("d", d);
      area.setAttribute("d", `${d}L100 20L0 20Z`);
      cap.setAttribute("x", "97.8");
      cap.setAttribute("y", (y(this.series[n - 1]) - 1.6).toFixed(1));
    }
  }
}

/** A key / value row with a dotted leader. With `sample`, `jitter` makes the value wander by up to that amount. */
export class AxKv extends AxElement {
  static observedAttributes = ["k", "v", "u"];
  private ke!: HTMLElement;
  private ve!: HTMLElement;
  private ue!: HTMLElement;
  private stop: (() => void) | null = null;

  protected init() {
    this.ke = el("span", "ax-kv__k");
    this.ve = el("span", "ax-kv__v");
    this.ue = el("span", "ax-kv__u");
    this.append(this.ke, el("span", "ax-kv__lead"), this.ve, this.ue);
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.ke) return;
    this.ke.textContent = this.str("k");
    setText(this.ve, this.str("v"));
    this.ue.textContent = this.str("u");
  }

  protected connected() {
    const j = this.num("jitter", 0);
    if (!j || !this.hasAttribute("sample")) return;
    const raw = this.str("v");
    const base = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(base)) return;
    const dec = (raw.split(".")[1] || "").length;
    this.stop = every(0.5, () => setNum(this.ve, fmt(base + (Math.random() - 0.5) * 2 * j, dec)), 0.6);
  }

  protected disconnected() {
    this.stop?.();
  }
}

export class AxTag extends AxElement {
  protected init() {}
}

/** A square status pip. `pulse` flashes it at random intervals, like bus traffic. */
export class AxPip extends AxElement {
  private stop: (() => void) | null = null;

  protected init() {}

  protected connected() {
    if (!this.hasAttribute("pulse")) return;
    this.stop = every(this.num("pulse", 1.6), () => {
      this.classList.remove("is-flash");
      void this.offsetWidth;
      this.classList.add("is-flash");
    }, 0.8);
  }

  protected disconnected() {
    this.stop?.();
  }
}

export class AxCode extends AxElement {
  protected init() {
    this.append(el("span", "ax-code__k", this.str("k")), el("span", "ax-code__v", this.str("v")));
  }
}

/** UTC clock. With `span`, it adds a dim elapsed / total pair as in a playback readout. */
export class AxClock extends AxElement {
  private main!: HTMLElement;
  private sub: HTMLElement | null = null;
  private stop: (() => void) | null = null;

  protected init() {
    this.main = el("span", "ax-clock__main");
    this.append(this.main);
    if (this.hasAttribute("span")) {
      this.sub = el("span", "ax-clock__sub");
      this.append(this.sub);
    }
  }

  protected connected() {
    this.stop = onData(() => {
      const d = new Date();
      const hms = `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}`;
      setText(this.main, this.hasAttribute("ms") ? `${hms}.${pad(Math.floor(d.getUTCMilliseconds() / 100), 1)}` : hms);
      if (this.sub) setText(this.sub, ` / ${this.str("span")}`);
    });
  }

  protected disconnected() {
    this.stop?.();
  }
}

/** A seeded id such as `016378`, for demo rows. */
export function demoId(seed: number, digits = 6) {
  return pad(Math.floor(seeded(seed)() * 10 ** digits), digits);
}
