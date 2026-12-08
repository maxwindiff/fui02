import { AxCanvas, AxElement, alpha, capture, el, every, pad, seeded, setText, svg, toneColor, type Theme } from "./core";

/**
 * A strip of boxed number tiles, each with a code line, a fill bar and a corner flag. `items` reads
 * "91:DCS 056,99:DCS 057"; a value under `warn` flags the tile.
 */
export class AxTiles extends AxElement {
  private tiles: { v: number; val: HTMLElement; bar: HTMLElement; root: HTMLElement }[] = [];
  private stop: (() => void) | null = null;

  protected init() {
    const warn = this.num("warn", 80);
    for (const item of this.str("items").split(",").filter(Boolean)) {
      const [v, code] = item.split(":");
      const root = el("div", "ax-tile");
      const val = el("b", "ax-tile__v");
      const bar = el("i", "ax-tile__bar");
      root.append(val, el("span", "ax-tile__c", code || ""), bar);
      this.append(root);
      const t = { v: Number(v), val, bar, root };
      this.tiles.push(t);
      this.paint(t, warn);
    }
  }

  private paint(t: (typeof this.tiles)[number], warn: number) {
    setText(t.val, pad(Math.round(t.v), 2));
    t.bar.style.width = `${Math.min(100, t.v)}%`;
    t.root.classList.toggle("is-warn", t.v < warn);
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.tiles.length) return;
    const warn = this.num("warn", 80);
    this.stop = every(0.9, () => {
      const t = this.tiles[(Math.random() * this.tiles.length) | 0];
      t.v = Math.max(50, Math.min(99, t.v + Math.round((Math.random() - 0.5) * 6)));
      this.paint(t, warn);
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }
}

/** A small ring gauge: tick ring, progress arc, center value and a caption. */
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

  private paint() {
    this.arc.setAttribute("stroke-dasharray", `${this.v.toFixed(1)} 100`);
    setText(this.txt, pad(Math.round(this.v), 2));
  }

  protected connected() {
    if (!this.hasAttribute("live")) return;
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

/**
 * A block of grouped numerals, the dense number texture of an analysis screen. `lines` x `groups`; with `live`,
 * one group changes every quarter second. Groups with `hot` share stay at full ink.
 */
export class AxDump extends AxElement {
  private cells: HTMLElement[] = [];
  private stop: (() => void) | null = null;
  private r = seeded(5);

  protected init() {
    this.r = seeded(this.num("seed", 5));
    const lines = this.num("lines", 3), groups = this.num("groups", 6);
    const widths = [5, 5, 2, 3, 6, 5, 3, 5];
    const hot = this.num("hot", 0.25);
    for (let l = 0; l < lines; l++) {
      const row = el("div", "ax-dump__row");
      for (let g = 0; g < groups; g++) {
        const c = el("span", this.r() < hot ? "is-hot" : "");
        c.dataset.w = String(widths[(g + l) % widths.length]);
        c.textContent = this.digits(Number(c.dataset.w));
        this.cells.push(c);
        row.append(c);
      }
      this.append(row);
    }
  }

  private digits(n: number) {
    let s = "";
    for (let i = 0; i < n; i++) s += (this.r() * 10) | 0;
    return s;
  }

  protected connected() {
    if (!this.hasAttribute("live")) return;
    this.stop = every(0.25, () => {
      const c = this.cells[(Math.random() * this.cells.length) | 0];
      c.textContent = this.digits(Number(c.dataset.w));
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }
}

interface Track {
  name: string;
  tone: string;
  kind: "blocks" | "wave" | "marks" | "line";
  status: string;
  data: number[];
  blocks: [number, number, string][];
}

/**
 * Multi-track timeline: a header column per track, an event lane per track, a timecode ruler, a selected range and
 * a playhead. Drag across the lanes to select a range; click the ruler to move the playhead.
 */
export class AxTimeline extends AxCanvas {
  tracks: Track[] = [];
  private sel: [number, number] = [0.42, 0.56];
  private head = 0.47;
  private stop2: (() => void) | null = null;
  private n = 360;

  protected setup() {
    const r = seeded(this.num("seed", 9));
    this.n = this.num("points", 360);
    const spec: [string, string, Track["kind"], string][] = [
      ["Visual", "s4", "blocks", "ACTIVE"],
      ["Auditory", "s2", "wave", "ACTIVE"],
      ["Olfactory", "s3", "blocks", "OFF"],
      ["Semantic", "s1", "marks", "ACTIVE"],
      ["Kinesthetic", "s4", "line", "WIDE"],
    ];
    const count = this.num("tracks", spec.length);
    this.tracks = spec.slice(0, count).map(([name, tone, kind, status]) => {
      const data = Array.from({ length: this.n }, (_, i) => Math.abs(Math.sin(i / 7 + r() * 0.6) * Math.cos(i / 23)) * (0.4 + r() * 0.6));
      const blocks: [number, number, string][] = [];
      let x = r() * 0.03;
      while (x < 1) {
        const w = 0.008 + r() * 0.045;
        if (r() > 0.28) blocks.push([x, Math.min(1, x + w), `SEQ ${pad(Math.floor(r() * 999), 3)}.${pad(Math.floor(r() * 999), 3)}`]);
        x += w + r() * 0.03;
      }
      return { name, tone, kind, status, data, blocks };
    });
    let drag: number | null = null;
    const at = (e: PointerEvent) => {
      const b = this.cv.getBoundingClientRect();
      const L = this.lanes();
      return { k: Math.min(1, Math.max(0, (e.clientX - b.left - L.x) / L.w)), y: e.clientY - b.top };
    };
    this.cv.addEventListener("pointerdown", (e) => {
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
      if (drag == null) return;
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

  protected connected() {
    super.connected();
    if (!this.hasAttribute("live")) return;
    this.stop2 = every(this.num("period", 0.12), () => {
      this.head = (this.head + 1 / this.n) % 1;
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
    const th_ = L.h / this.tracks.length;
    const X = (k: number) => L.x + k * L.w;
    const tc = (k: number) => {
      const s = 135 + k * 90;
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

    const shown = this.reveal;
    this.tracks.forEach((t, ti) => {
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
      if (th_ > 26) {
        this.label(`RESP ${pad(300 + ti * 23, 3)}MS`, 7, top + 17, th.text, 7, "left", 0.55);
        this.label(`LAG 0.${ti + 3}MS`, hw - 4, top + 17, th.text, 7, "right", 0.55);
      }
      if (th_ > 36) {
        const ch = ["V1", "A1", "O2", "S3", "K4"][ti] ?? "X";
        this.label(`${ch} · B · M · S`, 7, top + 27, th.text, 7, "left", 0.4);
      }
      // lane
      this.hair(L.x, top + th_, L.x + L.w, top + th_, th.line, 0.8);
      g.save();
      g.beginPath();
      g.rect(L.x, top, L.w * shown, th_);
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
