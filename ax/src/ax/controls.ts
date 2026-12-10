import { AxElement, capture, el, fmt } from "./core";

function flash(host: HTMLElement) {
  host.classList.remove("is-hit");
  void host.offsetWidth;
  host.classList.add("is-hit");
  setTimeout(() => host.classList.remove("is-hit"), 180);
}

export class AxButton extends AxElement {
  protected init() {
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
    this.setAttribute("role", "button");
    if (this.hasAttribute("kbd")) this.append(el("kbd", "", this.str("kbd")));
    this.addEventListener("click", () => flash(this));
    this.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.click();
      }
    });
  }
}

export class AxToggle extends AxElement {
  protected init() {
    const box = el("span", "ax-toggle__box");
    box.append(el("span", "", this.str("off", "OFF")), el("span", "", this.str("on", "ON")));
    this.append(el("span", "ax-toggle__label", this.str("label")), box);
    this.tabIndex = 0;
    this.setAttribute("role", "switch");
    this.addEventListener("click", () => this.flip());
    this.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.flip();
      }
    });
    this.setAttribute("aria-checked", String(this.checked));
  }

  get checked() {
    return this.hasAttribute("checked");
  }

  set checked(v: boolean) {
    this.toggleAttribute("checked", v);
    this.setAttribute("aria-checked", String(v));
  }

  private flip() {
    this.checked = !this.checked;
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

export class AxSegment extends AxElement {
  static observedAttributes = ["value", "options"];
  private chips: HTMLElement[] = [];
  private opts: { v: string; label: string }[] = [];
  private built: string | null = null;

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
      this.select(this.opts[j].v);
      this.chips[j].focus();
    });
  }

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
    if (this.hasAttribute("label")) this.append(el("span", "ax-segment__label", this.str("label")));
    const row = el("span", "ax-segment__row");
    for (const o of this.opts) {
      const c = el("span", "ax-segment__chip", o.label);
      c.setAttribute("role", "radio");
      c.tabIndex = -1;
      c.addEventListener("click", () => this.select(o.v));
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

  private select(v: string) {
    if (v === this.value) return;
    this.value = v;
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

abstract class Track extends AxElement {
  protected track!: HTMLElement;
  protected fill!: HTMLElement;
  protected val!: HTMLElement;

  protected frame() {
    const top = el("div", "ax-slider__top");
    this.val = el("span", "ax-slider__val");
    top.append(el("span", "ax-slider__label", this.str("label")), this.val, el("span", "ax-slider__u", this.str("unit")));
    this.track = el("div", "ax-slider__track");
    this.fill = el("div", "ax-slider__fill");
    this.track.append(el("div", "ax-slider__rail"), this.fill);
    this.append(top, this.track);
    this.tabIndex = 0;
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

  protected clamp(x: number) {
    const s = this.step;
    const q = Math.round((x - this.min) / s) * s + this.min;
    return Math.min(this.max, Math.max(this.min, +q.toFixed(6)));
  }

  protected k(v: number) {
    return (v - this.min) / (this.max - this.min || 1);
  }

  protected show(v: number) {
    return fmt(v, this.num("decimals", 2), false);
  }

  /** Pointer drags on the track, with capture so the drag can leave the track without selecting page text. */
  protected drag(onDown: (x: number) => void, onMove: (x: number) => void, onEnd: () => void) {
    let on = false;
    const at = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      return this.clamp(this.min + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (this.max - this.min));
    };
    this.track.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.focus({ preventScroll: true });
      on = true;
      capture(this.track, e.pointerId);
      onDown(at(e));
    });
    this.track.addEventListener("pointermove", (e) => on && onMove(at(e)));
    const end = () => {
      if (!on) return;
      on = false;
      onEnd();
    };
    this.track.addEventListener("pointerup", end);
    this.track.addEventListener("pointercancel", end);
    this.track.addEventListener("lostpointercapture", end);
  }
}

export class AxSlider extends Track {
  private v = 0;
  private thumb!: HTMLElement;

  protected init() {
    this.frame();
    this.thumb = el("div", "ax-slider__thumb");
    this.track.append(this.thumb);
    this.setAttribute("role", "slider");
    this.v = this.clamp(this.num("value", this.min));
    this.paint();
    const set = (x: number) => this.setValue(x, "input");
    this.drag(set, set, () => this.dispatchEvent(new Event("change", { bubbles: true })));
    this.addEventListener("keydown", (e) => {
      const s = this.step * (e.shiftKey ? 10 : 1);
      if (e.key === "ArrowRight" || e.key === "ArrowUp") this.setValue(this.v + s, "change");
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") this.setValue(this.v - s, "change");
      else return;
      e.preventDefault();
    });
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
    this.dispatchEvent(new Event("input", { bubbles: true }));
    if (evt === "change") this.dispatchEvent(new Event("change", { bubbles: true }));
  }

  private paint() {
    const k = this.k(this.v) * 100;
    this.fill.style.left = "0";
    this.fill.style.width = `${k}%`;
    this.thumb.style.left = `${k}%`;
    this.val.textContent = this.show(this.v);
    this.setAttribute("aria-valuenow", String(this.v));
  }
}

/** Two-handle range. The handle nearest the pointer moves, and `value` reads as `[lo, hi]`. */
export class AxRange extends Track {
  private lo = 0;
  private hi = 1;
  private thumbs!: [HTMLElement, HTMLElement];
  private active: 0 | 1 = 1;

  protected init() {
    this.frame();
    this.thumbs = [el("div", "ax-slider__thumb"), el("div", "ax-slider__thumb")];
    this.track.append(...this.thumbs);
    this.setAttribute("role", "group");
    this.lo = this.clamp(this.num("lo", this.min));
    this.hi = this.clamp(this.num("hi", this.max));
    this.paint();
    const move = (x: number) => {
      if (this.active === 0) this.lo = Math.min(x, this.hi);
      else this.hi = Math.max(x, this.lo);
      this.paint();
      this.dispatchEvent(new Event("input", { bubbles: true }));
    };
    this.drag(
      (x) => {
        this.active = Math.abs(x - this.lo) < Math.abs(x - this.hi) ? 0 : 1;
        move(x);
      },
      move,
      () => this.dispatchEvent(new Event("change", { bubbles: true })),
    );
    this.addEventListener("keydown", (e) => {
      const s = this.step * (e.shiftKey ? 10 : 1) * (e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0);
      if (!s) return;
      e.preventDefault();
      move(this.clamp((this.active ? this.hi : this.lo) + s));
    });
  }

  get value(): [number, number] {
    return [this.lo, this.hi];
  }

  private paint() {
    const a = this.k(this.lo) * 100, b = this.k(this.hi) * 100;
    this.fill.style.left = `${a}%`;
    this.fill.style.width = `${b - a}%`;
    this.thumbs[0].style.left = `${a}%`;
    this.thumbs[1].style.left = `${b}%`;
    this.val.textContent = `${this.show(this.lo)} – ${this.show(this.hi)}`;
  }
}

/** A filter input. It fires `input` with `value`, and `count(n, total)` updates the match readout. */
export class AxSearch extends AxElement {
  private input!: HTMLInputElement;
  private n!: HTMLElement;

  protected init() {
    this.input = el("input", "ax-search__in");
    this.input.placeholder = this.str("placeholder", "Filter");
    this.input.spellcheck = false;
    this.n = el("span", "ax-search__n");
    this.append(el("span", "ax-search__glyph", "/"), this.input, this.n);
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.input.value = "";
        this.input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
  }

  get value() {
    return this.input.value;
  }

  focusInput() {
    this.input.focus();
  }

  count(n: number, total: number) {
    this.n.textContent = `${fmt(n)} / ${fmt(total)}`;
  }
}
