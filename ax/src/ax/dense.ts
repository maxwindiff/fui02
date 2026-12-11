import { AxCanvas, AxElement, alpha, capture, el, every, pad, seeded, setText, svg, toneColor, type Theme, keys, meter } from "./core";
import { setNum } from "./motion";

export interface Tile {
  /** 0-100, drawn as the number and the fill bar. */
  value: number;
  code: string;
}

/**
 * A strip of boxed number tiles, each with a code line and a fill bar. Set `data`, or `items` as
 * "91:DCS 056,99:DCS 057". With `sample` and `live`, a random tile drifts every second or so.
 */
export class AxTiles extends AxElement {
  private tiles: { v: number; code: string; val: HTMLElement; bar: HTMLElement; root: HTMLElement }[] = [];
  private stop: (() => void) | null = null;

  protected init() {
    const items = this.str("items").split(",").filter(Boolean).map((item) => {
      const [v, code] = item.split(":");
      return { value: Number(v), code: code || "" };
    });
    this.build(items);
  }

  get data(): Tile[] {
    return this.tiles.map((t) => ({ value: t.v, code: t.code }));
  }

  set data(items: Tile[]) {
    if (items.length === this.tiles.length && items.every((it, i) => it.code === this.tiles[i].code))
      items.forEach((it, i) => {
        this.tiles[i].v = it.value;
        this.paint(this.tiles[i]);
      });
    else this.build(items);
  }

  private build(items: Tile[]) {
    for (const t of this.tiles) t.root.remove();
    this.tiles = [];
    for (const { value, code } of items) {
      const root = el("div", "ax-tile");
      const val = el("b", "ax-tile__v");
      const bar = el("i", "ax-tile__bar");
      root.append(val, el("span", "ax-tile__c", code), bar);
      this.append(root);
      const t = { v: value, code, val, bar, root };
      this.tiles.push(t);
      this.paint(t);
    }
  }

  private paint(t: (typeof this.tiles)[number]) {
    setNum(t.val, pad(Math.round(t.v), 2));
    t.bar.style.width = `${Math.min(100, t.v)}%`;
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample") || !this.tiles.length) return;
    this.stop = every(0.9, () => {
      const t = this.tiles[(Math.random() * this.tiles.length) | 0];
      t.v = Math.max(50, Math.min(99, t.v + Math.round((Math.random() - 0.5) * 6)));
      this.paint(t);
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }
}

export interface RingSpec {
  /** 0-1 of the full circle. */
  value: number;
  label: string;
  /** The reading beside the label, such as the ratio the ring shows. */
  text?: string;
  /** A tone name, such as `s4`, for a ring whose quantity already has a colour on the screen. */
  tone?: string;
}

/**
 * Concentric arcs around a centre readout, outermost first, with a key of labels and readings beside them. Each arc
 * starts at the top and runs clockwise, ends on a short tick, and sweeps to a new value with the `updates` setting.
 * Rings without a tone step down from the text ink, so the outermost reads first. Set `rings`, and `value` and `sub`
 * for the centre.
 */
export class AxRings extends AxElement {
  static observedAttributes = ["value", "sub"];
  private svgEl!: SVGSVGElement;
  private arcs: { arc: SVGCircleElement; end: SVGCircleElement; key: HTMLElement; txt: HTMLElement }[] = [];
  private v!: SVGTextElement;
  private sv!: SVGTextElement;
  private keyEl!: HTMLElement;
  private specs: RingSpec[] = [];

  protected init() {
    this.svgEl = svg("svg", { viewBox: "-30 -30 60 60", class: "ax-rings__svg" }) as SVGSVGElement;
    let ticks = "";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2, r0 = i % 5 ? 27.6 : 26.4;
      ticks += `M${(Math.cos(a) * r0).toFixed(2)} ${(Math.sin(a) * r0).toFixed(2)}L${(Math.cos(a) * 29).toFixed(2)} ${(Math.sin(a) * 29).toFixed(2)}`;
    }
    this.svgEl.append(svg("path", { d: ticks, class: "ax-rings__ticks" }));
    this.v = svg("text", { y: 1.5, "text-anchor": "middle", class: "ax-rings__v" }) as SVGTextElement;
    this.sv = svg("text", { y: 8.5, "text-anchor": "middle", class: "ax-rings__sub" }) as SVGTextElement;
    this.svgEl.append(this.v, this.sv);
    this.svgEl.setAttribute("aria-hidden", "true");
    this.keyEl = el("div", "ax-rings__key");
    this.append(this.svgEl, this.keyEl);
    this.attributeChangedCallback();
  }

  attributeChangedCallback() {
    if (!this.v) return;
    setText(this.v, this.str("value"));
    setText(this.sv, this.str("sub"));
  }

  get rings() {
    return this.specs;
  }

  set rings(rs: RingSpec[]) {
    this.specs = rs;
    if (rs.length !== this.arcs.length) this.build(rs.length);
    rs.forEach((r, i) => {
      const a = this.arcs[i], v = Math.max(0, Math.min(1, r.value));
      a.arc.style.strokeDasharray = `${(v * 100).toFixed(2)} 100`;
      // the end tick is a short dash on a wider stroke of the same circle, so it sweeps along with the arc
      a.end.style.strokeDasharray = `0 ${Math.max(0, v * 100 - 0.5).toFixed(2)} 0.8 100`;
      for (const n of [a.arc, a.end, a.key]) n.style.color = r.tone ? `var(--ax-${r.tone})` : `var(${["--ax-text", "--ax-t70", "--ax-t45", "--ax-t45"][Math.min(3, i)]})`;
      setText(a.key.firstElementChild as HTMLElement, r.label);
      setText(a.txt, r.text ?? `${Math.round(v * 100)}%`);
    });
    this.setAttribute("role", "img");
    this.setAttribute("aria-label", rs.map((r) => `${r.label} ${r.text ?? `${Math.round(r.value * 100)}%`}`).join(", "));
  }

  private build(n: number) {
    for (const a of this.arcs) (a.arc.previousElementSibling?.remove(), a.arc.remove(), a.end.remove());
    this.keyEl.replaceChildren();
    this.arcs = [];
    const step = Math.min(3.5, 12 / Math.max(1, n));
    for (let i = 0; i < n; i++) {
      const r = 23.5 - i * step;
      const track = svg("circle", { r, class: "ax-rings__track" });
      const arc = svg("circle", { r, class: "ax-rings__arc", pathLength: 100, transform: "rotate(-90)" }) as SVGCircleElement;
      const end = svg("circle", { r, class: "ax-rings__end", pathLength: 100, transform: "rotate(-90)" }) as SVGCircleElement;
      this.svgEl.insertBefore(track, this.v);
      this.svgEl.insertBefore(arc, this.v);
      this.svgEl.insertBefore(end, this.v);
      const key = el("div", "ax-rings__row");
      const txt = el("span", "ax-rings__t");
      key.append(el("span", "ax-rings__l"), txt);
      this.keyEl.append(key);
      this.arcs.push({ arc, end, key, txt });
    }
  }
}

/**
 * A small ring gauge: tick ring, progress arc, center value and a caption. The `value` attribute or property sets
 * it on a 0-100 scale. With `sample` and `live`, it drifts around its start.
 */
export class AxRing extends AxElement {
  static observedAttributes = ["value"];
  private arc!: SVGCircleElement;
  private txt!: SVGTextElement;
  private v = 0;
  private stop: (() => void) | null = null;

  protected init() {
    const s = svg("svg", { viewBox: "-25 -25 50 50", class: "ax-ring__svg" });
    let ticks = "";
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, r0 = i % 5 ? 22.5 : 21.5;
      ticks += `M${(Math.cos(a) * r0).toFixed(2)} ${(Math.sin(a) * r0).toFixed(2)}L${(Math.cos(a) * 24).toFixed(2)} ${(Math.sin(a) * 24).toFixed(2)}`;
    }
    s.append(svg("path", { d: ticks, class: "ax-ring__ticks" }));
    s.append(svg("circle", { r: 18, class: "ax-ring__track" }));
    this.arc = svg("circle", { r: 18, class: "ax-ring__arc", pathLength: 100, transform: "rotate(-90)" });
    s.append(this.arc);
    s.append(svg("circle", { r: 13.5, class: "ax-ring__inner" }));
    this.txt = svg("text", { y: 4.2, "text-anchor": "middle", class: "ax-ring__v" });
    s.append(this.txt);
    s.setAttribute("aria-hidden", "true");
    this.append(s);
    if (this.hasAttribute("label")) this.append(el("span", "ax-ring__l", this.str("label")));
    this.v = this.num("value", 50);
    this.paint();
  }

  attributeChangedCallback() {
    if (!this.arc) return;
    this.v = this.num("value", 50);
    this.paint();
  }

  get value() {
    return this.v;
  }

  set value(v: number) {
    this.v = v;
    this.paint();
  }

  private paint() {
    meter(this, this.v, 100, this.str("label"));
    this.arc.style.strokeDasharray = `${this.v.toFixed(1)} 100`;
    setText(this.txt, pad(Math.round(this.v), 2));
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const base = this.num("value", 50);
    this.stop = every(0.7, () => {
      this.v = Math.max(1, Math.min(99, this.v + (Math.random() - 0.5) * 6 + (base - this.v) * 0.2));
      this.paint();
    }, 0.6);
  }

  protected disconnected() {
    this.stop?.();
  }
}

/** A group of digits in `ax-dump`. Hot groups stay at full ink. */
export interface DumpGroup {
  text: string;
  hot?: boolean;
}

/**
 * A block of grouped numerals, the dense number texture of an analysis screen. Set `data` as lines of groups.
 * `sample` fills `lines` x `groups` from `seed`, with a `hot` share of groups at full ink, and with `live` one group
 * changes every quarter second.
 */
export class AxDump extends AxElement {
  private cells: HTMLElement[] = [];
  private stop: (() => void) | null = null;
  private r = seeded(5);

  protected init() {
    if (!this.hasAttribute("sample")) return;
    this.r = seeded(this.num("seed", 5));
    const lines = this.num("lines", 3), groups = this.num("groups", 6);
    const widths = [5, 5, 2, 3, 6, 5, 3, 5];
    const hot = this.num("hot", 0.25);
    const data: DumpGroup[][] = [];
    for (let l = 0; l < lines; l++) {
      const row: DumpGroup[] = [];
      for (let g = 0; g < groups; g++) {
        const isHot = this.r() < hot;
        row.push({ text: this.digits(widths[(g + l) % widths.length]), hot: isHot });
      }
      data.push(row);
    }
    this.data = data;
  }

  get data(): DumpGroup[][] {
    return Array.from(this.children, (row) => Array.from(row.children, (c) => ({ text: c.textContent ?? "", hot: c.classList.contains("is-hot") })));
  }

  set data(lines: DumpGroup[][]) {
    this.cells = [];
    this.replaceChildren(
      ...lines.map((groups) => {
        const row = el("div", "ax-dump__row");
        for (const gr of groups) {
          const c = el("span", gr.hot ? "is-hot" : "", gr.text);
          this.cells.push(c);
          row.append(c);
        }
        return row;
      }),
    );
  }

  private digits(n: number) {
    let s = "";
    for (let i = 0; i < n; i++) s += (this.r() * 10) | 0;
    return s;
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop = every(0.25, () => {
      const c = this.cells[(Math.random() * this.cells.length) | 0];
      c.textContent = this.digits(c.textContent?.length ?? 0);
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }
}

export interface TimelineTrack {
  name: string;
  tone: string;
  /** blocks: labelled spans; wave: mirrored bars of `data`; marks: dots where `data` is high; line: `data` as a line */
  kind: "blocks" | "wave" | "marks" | "line";
  /** Shown at the right of the header. OFF dims the track. */
  status: string;
  /** 0-1 samples spread across the lane. */
  data: number[];
  /** Spans as [start, end, label] on a 0-1 axis. */
  blocks: [number, number, string][];
  /** A second header line, left and right. */
  meta?: [string, string];
  /** A third header line. */
  code?: string;
}

/**
 * Multi-track timeline: a header column per track, an event lane per track, a timecode ruler, a selected range and
 * a playhead. Drag across the lanes to select a range; click the ruler to move the playhead. Set `tracks`, and
 * `range` for the seconds the lanes span. `sample` draws five tracks from `seed`, and `live` then advances the
 * playhead by `step` samples every `period` seconds.
 */
export class AxTimeline extends AxCanvas {
  private list: TimelineTrack[] = [];
  /** Seconds at the left and right ends of the lanes, for the timecodes. */
  range: [number, number] = [135, 225];
  private sel: [number, number] = [0.42, 0.56];
  private head = 0.47;
  private stop2: (() => void) | null = null;
  private n = 360;

  get tracks() {
    return this.list;
  }

  set tracks(t: TimelineTrack[]) {
    this.list = t;
    this.n = t[0]?.data.length || this.n;
    this.invalidate();
  }

  /** The playhead and the selected range, as 0-1 positions across the lanes. */
  get playhead() {
    return this.head;
  }

  set playhead(k: number) {
    this.head = k;
    this.invalidate();
  }

  get selection(): [number, number] {
    return this.sel;
  }

  protected describe() {
    const tc = (k: number) => `${Math.round(this.range[0] + k * (this.range[1] - this.range[0]))} s`;
    return `Timeline of ${this.list.length} tracks: ${this.list.map((t) => t.name).join(", ")}. Playhead at ${tc(this.head)}, selection ${tc(this.sel[0])} to ${tc(this.sel[1])}`;
  }

  set selection(s: [number, number]) {
    this.sel = s;
    this.invalidate();
  }

  protected setup() {
    if (this.hasAttribute("sample")) this.sample();
    // arrows move the playhead by one sample, shift-arrows grow or shrink the selection from its right end
    const nudge = (d: number) => (e: KeyboardEvent) => {
      const k = d / this.n;
      if (e.shiftKey) this.sel = [this.sel[0], Math.min(1, Math.max(this.sel[0] + 0.004, this.sel[1] + k * 4))];
      else this.head = Math.min(1, Math.max(0, this.head + k));
      this.invalidate();
    };
    keys(this, { ArrowLeft: nudge(-1), ArrowRight: nudge(1) });
    let drag: number | null = null;
    const at = (e: PointerEvent) => {
      const b = this.cv.getBoundingClientRect();
      const L = this.lanes();
      return { k: Math.min(1, Math.max(0, (e.clientX - b.left - L.x) / L.w)), y: e.clientY - b.top };
    };
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const { k, y } = at(e);
      if (y < 16) this.head = k;
      else {
        drag = k;
        this.sel = [k, k];
        capture(this.cv, e.pointerId);
      }
      this.invalidate();
    });
    this.cv.addEventListener("pointermove", (e) => {
      if (drag == null) {
        if (!e.buttons) this.cv.style.cursor = at(e).y < 16 ? "pointer" : "crosshair";
        return;
      }
      const { k } = at(e);
      this.sel = [Math.min(drag, k), Math.max(drag, k)];
      this.invalidate();
    });
    const end = () => {
      if (drag != null && this.sel[1] - this.sel[0] < 0.004) this.sel = [this.sel[0] - 0.05, this.sel[0] + 0.05];
      drag = null;
      this.invalidate();
    };
    this.cv.addEventListener("pointerup", end);
    this.cv.addEventListener("lostpointercapture", end);
  }

  private sample() {
    const r = seeded(this.num("seed", 9));
    this.n = this.num("points", 360);
    const spec: [string, string, TimelineTrack["kind"], string][] = [
      ["Visual", "s4", "blocks", "ACTIVE"],
      ["Auditory", "s2", "wave", "ACTIVE"],
      ["Olfactory", "s3", "blocks", "OFF"],
      ["Semantic", "s1", "marks", "ACTIVE"],
      ["Kinesthetic", "s4", "line", "WIDE"],
    ];
    const count = this.num("tracks", spec.length);
    this.list = spec.slice(0, count).map(([name, tone, kind, status], ti) => {
      const data = Array.from({ length: this.n }, (_, i) => Math.abs(Math.sin(i / 7 + r() * 0.6) * Math.cos(i / 23)) * (0.4 + r() * 0.6));
      const blocks: [number, number, string][] = [];
      let x = r() * 0.03;
      while (x < 1) {
        const w = 0.008 + r() * 0.045;
        if (r() > 0.28) blocks.push([x, Math.min(1, x + w), `SEQ ${pad(Math.floor(r() * 999), 3)}.${pad(Math.floor(r() * 999), 3)}`]);
        x += w + r() * 0.03;
      }
      const meta: [string, string] = [`RESP ${pad(300 + ti * 23, 3)}MS`, `LAG 0.${ti + 3}MS`];
      return { name, tone, kind, status, data, blocks, meta, code: `${["V1", "A1", "O2", "S3", "K4"][ti] ?? "X"} · B · M · S` };
    });
  }

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    const step = this.num("step", 1);
    this.stop2 = every(this.num("period", 0.12), () => {
      this.head = (this.head + step / this.n) % 1;
      this.invalidate();
    });
  }

  protected disconnected() {
    super.disconnected();
    this.stop2?.();
  }

  private lanes() {
    const hw = this.num("header", 112);
    return { x: hw + 6, y: 16, w: this.w - hw - 8, h: this.h - 18 };
  }

  protected draw(th: Theme) {
    const g = this.g;
    const L = this.lanes();
    const hw = L.x - 6;
    if (!this.list.length) return;
    const th_ = L.h / this.list.length;
    const X = (k: number) => L.x + k * L.w;
    const tc = (k: number) => {
      const s = this.range[0] + k * (this.range[1] - this.range[0]);
      return `00:${pad(Math.floor(s / 60), 2)}:${pad(Math.floor(s % 60), 2)}:${pad(Math.floor((s * 24) % 24), 2)}`;
    };

    // ruler
    for (let i = 0; i <= 40; i++) {
      const x = X(i / 40);
      const major = i % 5 === 0;
      this.hair(x, major ? 4 : 9, x, 14, th.text, major ? 0.5 : 0.25);
      if (major && i < 40 && Math.abs(x + 22 - X(this.head)) > 50) this.label(tc(i / 40), x + 3, 6, th.text, 7, "left", 0.55);
    }
    this.hair(L.x, 14.5, L.x + L.w, 14.5, th.text, 0.3);

    // selection
    const sx0 = X(this.sel[0]), sx1 = X(this.sel[1]);
    g.fillStyle = alpha(th.accent, 0.07);
    g.fillRect(sx0, L.y, sx1 - sx0, L.h);
    g.fillStyle = th.warn;
    g.fillRect(sx0 - 1, L.y, 2, L.h);
    g.fillRect(sx1 - 1, L.y, 2, L.h);

    this.list.forEach((t, ti) => {
      const top = L.y + ti * th_;
      const c = toneColor(t.tone, th);
      const off = t.status === "OFF";
      // header
      g.fillStyle = alpha(th.band, 0.85);
      g.fillRect(0, top + 1, hw, th_ - 2);
      g.fillStyle = c;
      g.fillRect(0, top + 1, 2, th_ - 2);
      this.label(`${t.name.toUpperCase()}`, 7, top + 7, th.text, 8, "left", 1, false, 600);
      this.label(t.status, hw - 4, top + 7, off ? th.text : c, 7, "right", off ? 0.5 : 1, false, 700);
      if (th_ > 26 && t.meta) {
        this.label(t.meta[0], 7, top + 17, th.text, 7, "left", 0.55);
        this.label(t.meta[1], hw - 4, top + 17, th.text, 7, "right", 0.55);
      }
      if (th_ > 36 && t.code) this.label(t.code, 7, top + 27, th.text, 7, "left", 0.4);
      // lane
      this.hair(L.x, top + th_, L.x + L.w, top + th_, th.line, 0.8);
      g.save();
      g.beginPath();
      g.rect(L.x, top, L.w, th_);
      g.clip();
      const mid = top + th_ / 2;
      if (t.kind === "blocks") {
        for (const [a, b, label] of t.blocks) {
          const x0 = X(a), x1 = X(b);
          const inSel = b > this.sel[0] && a < this.sel[1];
          g.fillStyle = alpha(c, off ? 0.18 : inSel ? 0.85 : 0.5);
          g.fillRect(x0, mid - 5, Math.max(1, x1 - x0 - 1), 10);
          g.fillStyle = alpha(th.text, 0.25);
          for (let x = x0 + 2; x < x1 - 2; x += 3) g.fillRect(x, mid + 6, 1, 2);
          if (x1 - x0 > 52) this.label(label, x0 + 3, mid, th.void, 7, "left", 0.9, true, 700);
        }
      } else if (t.kind === "wave") {
        g.fillStyle = c;
        const step = L.w / t.data.length;
        for (let i = 0; i < t.data.length; i++) {
          const h = t.data[i] * (th_ * 0.38);
          const x = X(i / t.data.length);
          g.globalAlpha = x > sx0 && x < sx1 ? 1 : 0.7;
          g.fillRect(x, mid - h, Math.max(1, step - 0.6), h * 2);
        }
        g.globalAlpha = 1;
      } else if (t.kind === "marks") {
        for (let i = 0; i < t.data.length; i += 3) {
          if (t.data[i] < 0.55) continue;
          const x = X(i / t.data.length);
          g.fillStyle = alpha(th.text, 0.75);
          g.fillRect(x - 1.5, mid - 6, 3, 3);
          if (t.data[i] > 0.82) {
            g.fillStyle = c;
            g.fillRect(x - 1.5, mid + 2, 3, 3);
          }
        }
        this.hair(L.x, mid + 8, L.x + L.w, mid + 8, c, 0.35, [1, 3]);
      } else {
        const p = new Path2D();
        t.data.forEach((v, i) => {
          const x = X(i / t.data.length), y = mid + th_ * 0.32 - v * th_ * 0.6;
          i ? p.lineTo(x, y) : p.moveTo(x, y);
        });
        this.line(p, c, 1);
      }
      g.restore();
    });

    // playhead
    const hx = X(this.head);
    this.hair(hx, 0, hx, L.y + L.h, th.text, 0.95);
    g.fillStyle = th.text;
    g.fillRect(hx - 26, 0, 52, 11);
    this.label(tc(this.head), hx, 5.5, th.void, 7, "center", 1, true, 700);
    this.label(`${pad(Math.round(this.sel[0] * this.n), 3)}–${pad(Math.round(this.sel[1] * this.n), 3)}`, sx1 + 4, L.y + 6, th.warn, 7, "left", 1, true, 700);
  }
}
