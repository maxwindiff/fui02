import { VxElement, el, svg, ambientLoop } from "./core";

type Pt = [number, number];

function chamfer(w: number, h: number, c: number, corners: Set<string>, i = 0): Pt[] {
  const x0 = i, y0 = i, x1 = w - i, y1 = h - i;
  const k = Math.max(0, Math.min(c - i * 0.4, (Math.min(w, h) - 2 * i) / 2));
  const p: Pt[] = [];
  if (corners.has("tl")) p.push([x0, y0 + k], [x0 + k, y0]);
  else p.push([x0, y0]);
  if (corners.has("tr")) p.push([x1 - k, y0], [x1, y0 + k]);
  else p.push([x1, y0]);
  if (corners.has("br")) p.push([x1, y1 - k], [x1 - k, y1]);
  else p.push([x1, y1]);
  if (corners.has("bl")) p.push([x0 + k, y1], [x0, y1 - k]);
  else p.push([x0, y1]);
  return p;
}

const toD = (pts: Pt[]) => "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L") + "Z";

export class VxPlate extends VxElement {
  static observedAttributes = ["cut", "corners", "variant", "label", "code", "meta"];
  private sv!: SVGSVGElement;
  private paths: SVGPathElement[] = [];
  private accent!: SVGPathElement;
  private halos: SVGPathElement[] = [];
  private head: HTMLElement | null = null;

  protected init() {
    this.sv = svg("svg", { class: "vx-plate__svg vx-vec", "aria-hidden": "true" });
    this.prepend(this.sv);
    new ResizeObserver(() => this.layout()).observe(this);
    this.renderHead();
  }

  attributeChangedCallback(name: string) {
    if (!this.sv) return;
    if (name === "label" || name === "code" || name === "meta") this.renderHead();
    this.layout();
  }

  private renderHead() {
    const label = this.getAttribute("label");
    if (!label) {
      this.head?.remove();
      this.head = null;
      return;
    }
    if (!this.head) {
      this.head = el("div", "vx-plate__head");
      this.sv.after(this.head);
    }
    this.head.innerHTML = "";
    const code = this.getAttribute("code");
    if (code) this.head.append(el("b", "vx-plate__code", code));
    this.head.append(el("span", "vx-plate__label", label));
    const meta = this.getAttribute("meta");
    if (meta) this.head.append(el("i", "vx-plate__meta", meta));
  }

  private layout() {
    const w = this.offsetWidth, h = this.offsetHeight;
    if (!w || !h) return;
    const c = this.num("cut", 7);
    const corners = new Set(this.str("corners", "tl br").split(/\s+/));
    const variant = this.str("variant", "line");
    this.sv.setAttribute("viewBox", `0 0 ${w} ${h}`);
    this.sv.setAttribute("width", String(w));
    this.sv.setAttribute("height", String(h));
    const outlines = variant === "double" ? [0.5, 4.5] : [0.5];
    while (this.paths.length < outlines.length) {
      const p = svg("path", { class: "vx-plate__edge", pathLength: 1 });
      this.sv.append(p);
      this.paths.push(p);
    }
    while (this.paths.length > outlines.length) this.paths.pop()!.remove();
    outlines.forEach((inset, i) => this.paths[i].setAttribute("d", toD(chamfer(w, h, c, corners, inset))));
    // the glow is drawn as wide faint strokes, since a blurred drop-shadow filter on the outline is re-rendered on
    // every frame of a boot and stalls the compositor
    if (!this.halos.length) {
      this.halos = ["w", "n"].map((k) => svg("path", { class: `vx-plate__halo vx-plate__halo--${k}`, pathLength: 1 }));
      this.sv.prepend(...this.halos);
    }
    for (const p of this.halos) p.setAttribute("d", this.paths[0].getAttribute("d")!);
    if (!this.accent) {
      this.accent = svg("path", { class: "vx-plate__accent" });
      this.sv.append(this.accent);
    }
    const ax = corners.has("tl") ? c + 4 : 6;
    this.accent.setAttribute("d", `M${ax} 1.5H${ax + Math.min(32, w * 0.2)}`);
    const clip = chamfer(w, h, c, corners, 0).map(([x, y]) => `${x}px ${y}px`).join(",");
    this.style.setProperty("--vx-clip", `polygon(${clip})`);
  }
}

export class VxBracket extends VxElement {
  protected init() {}
}

export class VxHazard extends VxElement {
  private stop: (() => void) | null = null;

  protected init() {}

  protected connected() {
    if (this.hasAttribute("crawl")) this.stop = ambientLoop(1.4, (k) => this.style.setProperty("--crawl", k.toFixed(3)));
  }

  protected disconnected() {
    this.stop?.();
  }
}

export class VxTag extends VxElement {
  protected init() {
    const inner = el("span", "vx-tag__in");
    inner.append(...Array.from(this.childNodes));
    this.append(inner);
  }
}

export class VxRuler extends VxElement {
  static observedAttributes = ["from", "to", "step", "major"];
  private sv!: SVGSVGElement;

  protected init() {
    this.sv = svg("svg", { class: "vx-ruler__svg vx-vec", "aria-hidden": "true" });
    this.append(this.sv);
    new ResizeObserver(() => this.layout()).observe(this);
  }

  attributeChangedCallback() {
    if (this.sv) this.layout();
  }

  private layout() {
    const vert = this.str("orient", "h") === "v";
    const w = this.offsetWidth, h = this.offsetHeight;
    if (!w || !h) return;
    const from = this.num("from", 0), to = this.num("to", 100);
    const step = this.num("step", 5), major = this.num("major", 4);
    const flip = this.hasAttribute("flip");
    const labels = !this.hasAttribute("nolabels");
    const len = vert ? h : w;
    const depth = vert ? w : h;
    const n = Math.round((to - from) / step);
    this.sv.setAttribute("viewBox", `0 0 ${w} ${h}`);
    this.sv.innerHTML = "";
    let d = "";
    const texts: SVGTextElement[] = [];
    const labelPx = ((len - 1) / n) * major;
    const labelEvery = Math.max(1, Math.ceil((vert ? 16 : 30) / labelPx));
    for (let i = 0; i <= n; i++) {
      const pos = 0.5 + (i / n) * (len - 1);
      const isMajor = i % major === 0;
      const tl = isMajor ? Math.min(depth * 0.55, 9) : Math.min(depth * 0.3, 4);
      const a = flip ? depth : 0, b = flip ? depth - tl : tl;
      d += vert ? `M${a} ${pos}H${b}` : `M${pos} ${a}V${b}`;
      if (isMajor && labels && (i / major) % labelEvery === 0) {
        const v = from + i * step;
        const t = svg("text", { class: "vx-ruler__lbl" });
        t.textContent = String(v).padStart(2, "0");
        if (vert) {
          t.setAttribute("x", String(flip ? depth - tl - 3 : tl + 3));
          t.setAttribute("y", String(pos + 3));
          t.setAttribute("text-anchor", flip ? "end" : "start");
        } else {
          t.setAttribute("x", String(Math.min(Math.max(pos, 6), len - 6)));
          t.setAttribute("y", String(flip ? depth - tl - 3 : tl + 9));
          t.setAttribute("text-anchor", "middle");
        }
        texts.push(t);
      }
    }
    const base = vert ? `M${flip ? depth - 0.5 : 0.5} 0V${h}` : `M0 ${flip ? depth - 0.5 : 0.5}H${w}`;
    this.sv.append(svg("path", { d: base + d, class: "vx-ruler__ticks" }), ...texts);
  }
}

export class VxCallout extends VxElement {
  static observedAttributes = ["label", "value", "dx", "dy"];
  private sv!: SVGSVGElement;
  private box!: HTMLElement;
  private line!: SVGPathElement;
  private ring!: SVGCircleElement;
  private stop: (() => void) | null = null;

  protected init() {
    this.sv = svg("svg", { class: "vx-callout__svg vx-vec", "aria-hidden": "true", width: 1, height: 1 });
    this.line = svg("path", { class: "vx-callout__line", pathLength: 1 });
    this.ring = svg("circle", { class: "vx-callout__ring", cx: 0, cy: 0, r: 4.5 });
    this.sv.append(
      this.ring,
      svg("circle", { class: "vx-callout__dot", cx: 0, cy: 0, r: 1.6 }),
      this.line,
    );
    this.box = el("div", "vx-callout__box");
    this.append(this.sv, this.box);
    this.render();
  }

  protected connected() {
    // 24 updates a second look smooth on a ring this small, and each one repaints the callout
    this.stop = ambientLoop(
      2.6,
      (k) => {
        const f = (1 - Math.cos(k * Math.PI * 2)) / 2;
        this.ring.setAttribute("r", (4.5 * (1 + 0.5 * f)).toFixed(2));
        this.ring.style.opacity = (1 - 0.65 * f).toFixed(2);
      },
      24,
    );
  }

  protected disconnected() {
    this.stop?.();
  }

  attributeChangedCallback() {
    if (this.sv) this.render();
  }

  private render() {
    const dx = this.num("dx", 80), dy = this.num("dy", -40);
    const jog = Math.sign(dx) * Math.min(Math.abs(dy), Math.abs(dx) * 0.5);
    this.line.setAttribute("d", `M${Math.sign(dx) * 4} ${Math.sign(dy) * 3}L${jog} ${dy}H${dx}`);
    this.box.style.left = `${dx > 0 ? jog + 2 : dx}px`;
    this.box.style.width = `${Math.abs(dx - jog) - 2}px`;
    this.box.style.top = `${dy}px`;
    this.box.classList.toggle("is-left", dx < 0);
    this.box.innerHTML = "";
    this.box.append(el("span", "vx-callout__label", this.str("label")));
    const v = this.getAttribute("value");
    if (v) this.box.append(el("span", "vx-callout__value", v));
  }
}
