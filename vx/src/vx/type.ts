import { VxElement, el, pad, setText, scramble, ticker, seeded, store } from "./core";

export class VxStamp extends VxElement {
  static observedAttributes = ["word", "sub"];
  private w!: HTMLElement;
  private s!: HTMLElement;

  protected init() {
    const hz = el("span", "vx-stamp__hz");
    const body = el("span", "vx-stamp__body");
    this.w = el("span", "vx-stamp__w");
    this.s = el("span", "vx-stamp__s");
    body.append(this.w, this.s);
    this.append(hz, body);
    this.render();
  }

  attributeChangedCallback() {
    if (this.w) this.render();
  }

  private render() {
    // a decode still running from boot would otherwise finish on the old text
    (this.w as any).__vxScramble = (this.s as any).__vxScramble = null;
    this.w.textContent = this.str("word");
    this.s.textContent = this.str("sub");
    this.s.hidden = !this.s.textContent;
  }

  boot(delay: number) {
    scramble(this.w, this.str("word"), 300, delay + 60);
    scramble(this.s, this.str("sub"), 260, delay + 180);
  }
}

export class VxReadout extends VxElement {
  static observedAttributes = ["label", "unit"];
  private n!: HTMLElement;
  private lbl!: HTMLElement;
  private u!: HTMLElement;
  private v = 0;
  private base = 0;
  private acc = 0;
  private stop: (() => void) | null = null;

  protected init() {
    this.lbl = el("div", "vx-readout__label");
    const row = el("div", "vx-readout__val");
    this.n = el("span", "vx-readout__n");
    this.u = el("span", "vx-readout__u");
    row.append(this.n, this.u);
    this.append(this.lbl, row);
    this.v = this.base = this.num("value", 0);
    this.attributeChangedCallback();
    this.paint();
  }

  attributeChangedCallback() {
    if (!this.lbl) return;
    this.lbl.textContent = this.str("label");
    this.u.textContent = this.str("unit");
  }

  get value() {
    return this.v;
  }

  set value(x: number) {
    this.v = x;
    this.paint();
  }

  protected connected() {
    const mode = this.str("live", "none");
    if (mode === "none") return;
    const rate = this.num("rate", 1);
    this.stop = ticker.add((dt) => {
      if (!store.s.ambient && mode !== "clock") return;
      this.acc += dt;
      if (mode === "down") this.v = Math.max(0, this.v - rate * dt);
      else if (mode === "up") this.v += rate * dt;
      else if (mode === "jitter") {
        this.v += (Math.random() - 0.5) * rate * 0.3 + (this.base - this.v) * 0.04;
      }
      if (this.acc > 0.1) {
        this.acc = 0;
        this.paint();
      }
    });
  }

  protected disconnected() {
    this.stop?.();
  }

  private format() {
    if (this.str("live") === "clock") {
      const d = new Date();
      return `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(Math.floor(d.getUTCMilliseconds() / 10), 2)}`;
    }
    return pad(this.v, this.num("digits", 1), this.num("decimals", 0), this.hasAttribute("group"));
  }

  private paint() {
    if ((this.n as any).__vxScrambling) return;
    setText(this.n, this.format());
  }

  boot(delay: number) {
    (this.n as any).__vxScrambling = true;
    scramble(this.n, this.format(), 420, delay + 80);
    setTimeout(() => ((this.n as any).__vxScrambling = false), delay + 520);
  }
}

export class VxKv extends VxElement {
  static observedAttributes = ["k", "v", "u"];
  private ke!: HTMLElement;
  private ve!: HTMLElement;
  private ue!: HTMLElement;
  private text = "";
  private base = 0;
  private stop: (() => void) | null = null;

  protected init() {
    this.ke = el("span", "vx-kv__k");
    const lead = el("span", "vx-kv__lead");
    this.ve = el("span", "vx-kv__v");
    this.ue = el("span", "vx-kv__u");
    this.append(this.ke, lead, this.ve, this.ue);
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.ke) return;
    this.ke.textContent = this.str("k");
    this.text = this.str("v");
    this.ve.textContent = this.text;
    this.ue.textContent = this.str("u");
    this.base = parseFloat(this.str("v"));
  }

  set value(s: string) {
    this.text = s;
    if (!(this.ve as any).__vxBusy) setText(this.ve, s);
  }

  protected connected() {
    const j = this.num("jitter", 0);
    if (!j || !Number.isFinite(this.base)) return;
    const raw = this.str("v");
    const dec = (raw.split(".")[1] || "").length;
    const digits = raw.split(".")[0].replace("-", "").length;
    let acc = Math.random() * 0.4;
    const iv = 0.18 + Math.random() * 0.3;
    this.stop = ticker.add((dt) => {
      if (!store.s.ambient) return;
      acc += dt;
      if (acc < iv) return;
      acc = 0;
      const v = this.base + (Math.random() - 0.5) * 2 * j;
      this.value = pad(v, digits, dec);
    });
  }

  protected disconnected() {
    this.stop?.();
  }

  boot(delay: number) {
    (this.ve as any).__vxBusy = true;
    scramble(this.ve, this.text, 320, delay + 60);
    setTimeout(() => {
      (this.ve as any).__vxBusy = false;
      this.ve.textContent = this.text;
    }, delay + 420);
  }
}

export class VxBadge extends VxElement {
  protected init() {}
}

export class VxPip extends VxElement {
  protected init() {
    if (this.getAttribute("state") === "bus") {
      this.style.setProperty("--vx-bus-d", `${(Math.random() * 1.7).toFixed(2)}s`);
      this.style.setProperty("--vx-bus-t", `${(0.9 + Math.random() * 1.6).toFixed(2)}s`);
    }
  }
}

const LOG_VERBS = ["SYNC", "LOCK", "SCAN", "PROBE", "ACK", "RELAY", "TRACE", "PURGE", "CALIB", "HANDOFF"];
const LOG_NODES = ["B-07", "A-11", "MX-3", "Q-40", "R-02", "HX-9", "C-15", "T-88"];
const LOG_STATES = ["OK", "OK", "OK", "NOM", "DRFT", "RTRY", "OK", "HOLD"];

export class VxLog extends VxElement {
  private stop: (() => void) | null = null;
  private rnd = seeded(7);
  private seq = 0;

  protected init() {
    if (this.hasAttribute("empty")) return;
    for (let i = 0; i < 40; i++) this.push(false);
    new ResizeObserver(() => {
      while (this.children.length < Math.ceil(this.clientHeight / 15.6) + 1 && this.children.length < 60) this.push(false);
    }).observe(this);
  }

  private line() {
    const r = this.rnd;
    const d = new Date(Date.now() - (14 - this.seq) * 700);
    const ts = `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(Math.floor(d.getUTCMilliseconds() / 10), 2)}`;
    const verb = LOG_VERBS[(r() * LOG_VERBS.length) | 0];
    const node = LOG_NODES[(r() * LOG_NODES.length) | 0];
    const state = LOG_STATES[(r() * LOG_STATES.length) | 0];
    const val = pad(r() * 999, 3, 2);
    return { ts, text: `${verb.padEnd(7)} ${node.padEnd(5)} ${val}`, state };
  }

  /** Appends a line, decoding its text in. A state other than OK or NOM marks the line as a warning. */
  entry(ts: string, text: string, state = "OK") {
    this.add(ts, text, state, true);
  }

  private push(animate: boolean) {
    const { ts, text, state } = this.line();
    this.seq++;
    this.add(ts, text, state, animate);
  }

  private add(ts: string, text: string, state: string, animate: boolean) {
    const row = el("div", "vx-log__row");
    const a = el("span", "vx-log__ts", ts);
    const b = el("span", "vx-log__tx", text);
    const c = el("span", "vx-log__st", state);
    if (state !== "OK" && state !== "NOM") row.classList.add("is-warn");
    row.append(a, b, c);
    this.append(row);
    if (animate) scramble(b, text, 260);
    const max = this.hasAttribute("lines") ? this.num("lines", 14) : Math.max(4, Math.ceil(this.clientHeight / 15.6) + 1);
    while (this.children.length > max) this.firstElementChild!.remove();
  }

  protected connected() {
    if (!this.hasAttribute("live")) return;
    let acc = 0;
    let next = 0.5;
    this.stop = ticker.add((dt) => {
      if (!store.s.ambient) return;
      acc += dt;
      if (acc < next) return;
      acc = 0;
      next = 0.25 + Math.random() * 0.9;
      this.push(true);
    });
  }

  protected disconnected() {
    this.stop?.();
  }
}
