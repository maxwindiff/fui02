import { VxElement, el, pad, scramble } from "./core";

function flash(host: HTMLElement) {
  host.classList.remove("is-hit");
  void host.offsetWidth;
  host.classList.add("is-hit");
  setTimeout(() => host.classList.remove("is-hit"), 220);
}

export class VxButton extends VxElement {
  private lbl!: HTMLElement;
  private label = "";

  protected init() {
    const body = el("span", "vx-btn__body");
    this.lbl = el("span", "vx-btn__label");
    this.lbl.append(...Array.from(this.childNodes));
    body.append(this.lbl);
    this.label = this.lbl.textContent || "";
    const sub = this.getAttribute("sub");
    if (sub) body.append(el("span", "vx-btn__sub", sub));
    this.append(body);
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
    this.setAttribute("role", "button");
    this.addEventListener("click", () => flash(this));
    this.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.click();
      }
    });
  }

  setLabel(s: string) {
    this.label = s;
    scramble(this.lbl, s, 200);
  }

  boot(delay: number) {
    if (this.label.length < 14 && this.lbl.childElementCount === 0) scramble(this.lbl, this.label, 260, delay + 100);
  }
}

export class VxToggle extends VxElement {
  static observedAttributes = ["checked", "label"];
  private lbl!: HTMLElement;

  protected init() {
    this.lbl = el("span", "vx-toggle__label");
    const sw = el("span", "vx-toggle__sw");
    sw.append(el("span", "vx-toggle__opt", this.str("off", "OFF")), el("span", "vx-toggle__opt", this.str("on", "ON")), el("span", "vx-toggle__knob"));
    this.append(this.lbl, sw);
    this.tabIndex = 0;
    this.setAttribute("role", "switch");
    this.addEventListener("click", () => this.flip());
    this.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.flip();
      }
    });
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.lbl) return;
    this.lbl.textContent = this.str("label");
    this.setAttribute("aria-checked", String(this.checked));
  }

  get checked() {
    return this.hasAttribute("checked");
  }

  set checked(v: boolean) {
    this.toggleAttribute("checked", v);
  }

  private flip() {
    this.checked = !this.checked;
    flash(this);
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

export class VxSlider extends VxElement {
  static observedAttributes = ["label", "unit"];
  private v = 0;
  private lbl!: HTMLElement;
  private val!: HTMLElement;
  private u!: HTMLElement;
  private track!: HTMLElement;

  protected init() {
    const top = el("div", "vx-slider__top");
    this.lbl = el("span", "vx-slider__label");
    this.val = el("span", "vx-slider__val");
    this.u = el("span", "vx-slider__u");
    top.append(this.lbl, this.val, this.u);
    this.track = el("div", "vx-slider__track");
    this.track.append(el("div", "vx-slider__ticks"), el("div", "vx-slider__fill"), el("div", "vx-slider__cursor"));
    this.append(top, this.track);
    this.tabIndex = 0;
    this.setAttribute("role", "slider");
    this.v = this.clamp(this.num("value", this.min));
    this.attributeChangedCallback();
    this.paint();

    let dragging = false;
    const fromEvent = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      const k = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      this.setValue(this.min + k * (this.max - this.min), "input");
    };
    this.track.addEventListener("pointerdown", (e) => {
      // without this, Safari and Chrome start a text selection once the drag leaves the track
      e.preventDefault();
      this.focus({ preventScroll: true });
      dragging = true;
      this.track.setPointerCapture(e.pointerId);
      this.classList.add("is-drag");
      fromEvent(e);
    });
    this.track.addEventListener("pointermove", (e) => dragging && fromEvent(e));
    const end = () => {
      if (!dragging) return;
      dragging = false;
      this.classList.remove("is-drag");
      this.dispatchEvent(new Event("change", { bubbles: true }));
    };
    this.track.addEventListener("pointerup", end);
    this.track.addEventListener("pointercancel", end);
    this.track.addEventListener("lostpointercapture", end);
    this.addEventListener("keydown", (e) => {
      const s = this.step * (e.shiftKey ? 10 : 1);
      if (e.key === "ArrowRight" || e.key === "ArrowUp") this.setValue(this.v + s, "change");
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") this.setValue(this.v - s, "change");
      else return;
      e.preventDefault();
    });
  }

  attributeChangedCallback() {
    if (!this.lbl) return;
    this.lbl.textContent = this.str("label");
    this.u.textContent = this.str("unit");
  }

  get min() {
    return this.num("min", 0);
  }
  get max() {
    return this.num("max", 1);
  }
  get step() {
    return this.num("step", 0.01);
  }

  private clamp(x: number) {
    const s = this.step;
    const q = Math.round((x - this.min) / s) * s + this.min;
    return Math.min(this.max, Math.max(this.min, +q.toFixed(6)));
  }

  get value() {
    return this.v;
  }

  set value(x: number) {
    this.v = this.clamp(x);
    this.paint();
  }

  private setValue(x: number, evt: "input" | "change") {
    const nv = this.clamp(x);
    if (nv === this.v) return;
    this.v = nv;
    this.paint();
    this.dispatchEvent(new Event(evt, { bubbles: true }));
    if (evt === "change") this.dispatchEvent(new Event("input", { bubbles: true }));
  }

  private paint() {
    const k = (this.v - this.min) / (this.max - this.min || 1);
    this.style.setProperty("--k", k.toFixed(4));
    const dec = this.num("decimals", 2);
    this.val.textContent = pad(this.v, 1, dec);
    this.setAttribute("aria-valuenow", String(this.v));
    this.setAttribute("aria-valuemin", String(this.min));
    this.setAttribute("aria-valuemax", String(this.max));
  }
}

export class VxSegment extends VxElement {
  static observedAttributes = ["value", "options"];
  private chips: HTMLElement[] = [];
  private opts: { v: string; label: string }[] = [];

  protected init() {
    this.setAttribute("role", "radiogroup");
    this.build();
    this.addEventListener("keydown", (e) => {
      const i = this.opts.findIndex((o) => o.v === this.value);
      let j = i;
      if (e.key === "ArrowRight") j = (i + 1) % this.opts.length;
      else if (e.key === "ArrowLeft") j = (i - 1 + this.opts.length) % this.opts.length;
      else return;
      e.preventDefault();
      this.select(this.opts[j].v, this.chips[j]);
      this.chips[j].focus();
    });
  }

  private built: string | null = null;

  private build() {
    const src = this.str("options");
    if (src === this.built) return;
    this.built = src;
    this.innerHTML = "";
    this.chips = [];
    this.opts = src
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf("=");
        return i > 0 ? { v: s.slice(0, i), label: s.slice(i + 1) } : { v: s, label: s };
      });
    const label = this.getAttribute("label");
    if (label) this.append(el("span", "vx-segment__label", label));
    const row = el("span", "vx-segment__row");
    for (const o of this.opts) {
      const c = el("span", "vx-segment__chip", o.label);
      c.setAttribute("role", "radio");
      c.tabIndex = -1;
      c.addEventListener("click", () => this.select(o.v, c));
      row.append(c);
      this.chips.push(c);
    }
    this.append(row);
    this.paint();
  }

  attributeChangedCallback(name: string) {
    if (this.built === null) return;
    if (name === "options") this.build();
    else this.paint();
  }

  get value() {
    return this.getAttribute("value") ?? this.opts[0]?.v ?? "";
  }

  set value(v: string) {
    this.setAttribute("value", v);
  }

  private select(v: string, chip: HTMLElement) {
    if (v === this.value) return;
    this.value = v;
    flash(chip);
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }

  private paint() {
    const v = this.value;
    this.opts.forEach((o, i) => {
      const on = o.v === v;
      this.chips[i].classList.toggle("is-on", on);
      this.chips[i].setAttribute("aria-checked", String(on));
      this.chips[i].tabIndex = on ? 0 : -1;
    });
  }
}
