import { AxElement, el, scope, store, storeOf, type Store } from "./core";
import { morph } from "./layout";
import { heartbeat, watchAlerts } from "./motion";

/**
 * The root of an AX surface. Without its own store a screen follows the page-wide `store`, which styles the
 * document. Assigning `store` gives the screen its own palette and settings.
 */
export class AxScreen extends AxElement {
  get store(): Store {
    return storeOf(this);
  }

  set store(st: Store) {
    scope(this, st);
    watchAlerts(st);
  }

  protected init() {
    if (this.store === store) store.apply();
    const bg = el("div", "ax-screen__bg");
    bg.setAttribute("aria-hidden", "true");
    bg.append(el("div", "ax-screen__haze"));
    this.prepend(bg);
  }
}

/**
 * A framed zone. Children become the body. Children with `slot="head"` move into the header after the title, and
 * children with `slot="meta"` go to its right end.
 */
export class AxPanel extends AxElement {
  static observedAttributes = ["title", "sub", "code"];
  private titleEl!: HTMLElement;
  private nameEl = el("span", "ax-panel__name");
  private subEl = el("b");
  private codeEl!: HTMLElement;
  private metaEl!: HTMLElement;
  private text = "";

  protected init() {
    const head = el("div", "ax-panel__head");
    this.codeEl = el("span", "ax-panel__code");
    this.titleEl = el("span", "ax-panel__title");
    this.metaEl = el("span", "ax-panel__meta");
    head.append(this.codeEl, this.titleEl);
    const body = el("div", "ax-panel__body");
    for (const n of Array.from(this.childNodes)) {
      const slot = n instanceof Element ? n.getAttribute("slot") : null;
      if (slot === "head" || slot === "fold") head.append(n);
      else if (slot === "meta") this.metaEl.append(n);
      else body.append(n);
    }
    head.append(this.metaEl);
    if (this.hasAttribute("foldable")) {
      const t = el("span", "ax-panel__fold");
      t.setAttribute("role", "button");
      t.tabIndex = 0;
      const flip = () => morph(document.body, () => this.toggleAttribute("folded"));
      t.addEventListener("click", flip);
      t.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip()));
      head.append(t);
    }
    if (!this.hasAttribute("title") && !this.hasAttribute("code") && !head.querySelector("[slot]")) head.hidden = true;
    this.append(head, body);
    this.attributeChangedCallback();
    this.whileConnected(() => heartbeat(this, this.codeEl));
  }

  attributeChangedCallback() {
    if (!this.titleEl) return;
    const code = this.str("code");
    this.codeEl.textContent = code;
    this.codeEl.hidden = !code;
    // `title` doubles as the heading, but a live `title` attribute shows the browser's native tooltip.
    // Capture it, then strip it; the heading reads from the stored text from then on.
    const attrTitle = this.str("title");
    if (attrTitle) {
      this.text = attrTitle;
      this.removeAttribute("title");
    }
    this.nameEl.textContent = this.text;
    this.subEl.textContent = this.str("sub");
    if (this.hasAttribute("sub")) this.titleEl.replaceChildren(this.nameEl, " ", this.subEl);
    else this.titleEl.replaceChildren(this.nameEl);
  }

  /** The title's name and sub elements, each with the text it shows, so that an assembly can decode them. */
  get titleParts(): [HTMLElement, string][] {
    const parts: [HTMLElement, string][] = [[this.nameEl, this.text]];
    if (this.hasAttribute("sub")) parts.push([this.subEl, this.str("sub")]);
    return parts.filter(([, t]) => t);
  }

  get body() {
    return this.querySelector<HTMLElement>(":scope > .ax-panel__body")!;
  }
}

export class AxRule extends AxElement {
  protected init() {
    const label = el("span", "", this.textContent || "");
    this.textContent = "";
    if (this.hasAttribute("code")) this.append(el("span", "ax-rule__code", this.str("code")));
    this.append(label);
    if (this.hasAttribute("meta")) this.append(el("span", "ax-rule__meta", this.str("meta")));
  }
}

/** A tab strip built from `options="key=Label,..."`. Codes count from `start` (default 0). */
export class AxTabs extends AxElement {
  private tabs: HTMLElement[] = [];
  private keys: string[] = [];
  private bar = el("i", "ax-tabs__bar");

  protected init() {
    this.setAttribute("role", "tablist");
    const start = this.num("start", 0);
    this.str("options")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s, i) => {
        const [k, label] = s.includes("=") ? s.split("=") : [s, s];
        const t = el("span", "ax-tab");
        t.setAttribute("role", "tab");
        t.tabIndex = 0;
        t.append(el("b", "", String(start + i).padStart(2, "0")), el("span", "", label));
        t.addEventListener("click", () => this.select(k));
        t.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.select(k);
          }
        });
        this.tabs.push(t);
        this.keys.push(k);
        this.append(t);
      });
    this.append(this.bar);
    this.classList.add("has-bar");
    new ResizeObserver(() => this.place(false)).observe(this);
    this.paint();
  }

  /** Moves the indicator under the selected tab, gliding there when `glide` is set. */
  private place(glide: boolean) {
    const t = this.tabs[this.keys.indexOf(this.value)];
    if (!t || !t.offsetWidth) return;
    this.bar.classList.toggle("is-moving", glide);
    this.bar.style.transform = `translateX(${t.offsetLeft}px)`;
    this.bar.style.width = `${t.offsetWidth}px`;
  }

  get value() {
    return this.getAttribute("value") ?? this.keys[0] ?? "";
  }

  set value(k: string) {
    this.setAttribute("value", k);
    this.paint();
  }

  get options() {
    return [...this.keys];
  }

  select(k: string) {
    if (k === this.value) return;
    this.value = k;
    this.dispatchEvent(new Event("change", { bubbles: true }));
  }

  private paint() {
    this.tabs.forEach((t, i) => {
      const on = this.keys[i] === this.value;
      t.classList.toggle("is-on", on);
      t.setAttribute("aria-selected", String(on));
    });
    this.place(this.isConnected && this.bar.style.width !== "");
  }
}
