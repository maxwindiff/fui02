import { AxCanvas, DIALECTS, alpha, el, fmt, reducedMotion, store, type Theme, hub, within, type Finding, noteTag, panelTabs, sevTone, type Analyzer, type Job } from "../ax";

interface Ins { a: number; b: string; m: string; o: string; c: string; l: number | null; ref?: string; t?: number }
interface Block { id: number; start: number; end: number; n: number; succ: [number, string][] }
interface Fn { name: string; insns: Ins[]; start: number; end: number; blocks: Block[] }
interface BinData {
  file: string; format: string; size: number; compiler: string; flags: string; entry: number;
  functions: Fn[]; symbols: { addr: number; name: string }[]; imports: string[];
  xrefs: { from: number; fn: string; to: string; kind: string }[];
  sections: { name: string; size: number; addr: number; type: string; segment: string }[];
  hex: Record<string, string>; strings: { addr: number; s: string; refs: number[] }[]; source: string;
}

export const bin = { d: null as BinData | null, fn: "_main", ins: -1, lines: [] as { fn: Fn | null; ins: Ins | null; head?: string }[] };
const hx = (a: number, w = 9) => a.toString(16).padStart(w, "0");
const fnOf = (a: number) => bin.d!.functions.find((f) => a >= f.start && a < f.end) ?? null;
const insAt = (a: number) => fnOf(a)?.insns.find((i) => i.a === a) ?? null;

/** Selects the instruction at `addr` and scrolls every view to it except `from`, the view the click came from. */
function select(addr: number, from: Element | null = null) {
  bin.ins = addr;
  const f = fnOf(addr);
  if (f) bin.fn = f.name;
  hub.select([`ins:${addr}`]);
  for (const n of document.querySelectorAll("re-list, re-cfg, re-hex")) {
    (n as AxCanvas).invalidate();
    if (n !== from) n.dispatchEvent(new Event("reveal"));
  }
  document.dispatchEvent(new Event("re-sel"));
}

/* linear listing ---------------------------------------------------------------------------------------------- */

const ROW = 12;

export class Listing extends AxCanvas {
  private top = 0;

  protected setup() {
    this.tabIndex = 0;
    hub.addEventListener("change", () => this.invalidate());
    this.addEventListener("reveal", () => this.scrollToSel());
    hub.addEventListener("focus", (e) => {
      const id = (e as CustomEvent<string>).detail;
      if (id.startsWith("ins:")) select(Number(id.slice(4)));
      if (id.startsWith("fn:")) {
        const f = bin.d!.functions.find((x) => x.name === id.slice(3));
        if (f) select(f.start);
      }
    });
    hub.anchor((id) => this.anchorOf(id));
    this.cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.top = Math.max(0, Math.min(bin.lines.length - 4, this.top + Math.round(e.deltaY / ROW)));
      this.invalidate();
    }, { passive: false });
    this.cv.addEventListener("pointermove", () => {
      const ln = bin.lines[this.top + Math.floor((this.hover!.y - 4) / ROW)];
      const r = ln?.ins?.ref;
      hub.setHover(ln?.ins ? (r && this.hover!.x > 330 ? `ref:${r}` : ln.ins.l ? `line:${ln.ins.l}` : `ins:${ln.ins.a}`) : null);
    });
    this.cv.addEventListener("pointerleave", () => hub.setHover(null));
    this.cv.addEventListener("click", () => {
      const ln = bin.lines[this.top + Math.floor((this.hover!.y - 4) / ROW)];
      if (!ln?.ins) return;
      if (ln.ins.t != null && this.hover!.x > 200) select(ln.ins.t);
      else if (ln.ins.ref?.startsWith("_") && this.hover!.x > 200) {
        const f = bin.d!.functions.find((x) => x.name === ln.ins!.ref);
        f ? select(f.start) : select(ln.ins.a, this);
      } else select(ln.ins.a, this);
    });
    this.addEventListener("keydown", (e) => {
      const i = bin.lines.findIndex((l) => l.ins?.a === bin.ins);
      let j = i;
      if (e.key === "ArrowDown" || e.key === "j") j = i + 1;
      else if (e.key === "ArrowUp" || e.key === "k") j = i - 1;
      else if (e.key === "Enter" && bin.ins >= 0) {
        const ins = insAt(bin.ins);
        if (ins?.t != null) return select(ins.t);
        const f = bin.d!.functions.find((x) => x.name === ins?.ref);
        if (f) return select(f.start);
        return;
      } else return;
      e.preventDefault();
      while (bin.lines[j] && !bin.lines[j].ins) j += j > i ? 1 : -1;
      if (bin.lines[j]?.ins) select(bin.lines[j].ins!.a);
    });
  }

  private scrollToSel() {
    const i = bin.lines.findIndex((l) => l.ins?.a === bin.ins);
    const rows = Math.floor((this.h - 8) / ROW);
    if (i >= 0 && (i < this.top || i >= this.top + rows)) this.top = Math.max(0, i - Math.floor(rows / 3));
    this.invalidate();
  }

  private anchorOf(id: string) {
    if (!bin.d || !this.isConnected) return null;
    let i = -1;
    if (id.startsWith("ins:")) i = bin.lines.findIndex((l) => l.ins?.a === Number(id.slice(4)));
    else if (id.startsWith("fn:")) i = bin.lines.findIndex((l) => l.head === id.slice(3));
    else if (id.startsWith("line:")) i = bin.lines.findIndex((l) => l.ins?.l === Number(id.slice(5)));
    if (i < 0) return null;
    const rc = this.cv.getBoundingClientRect();
    const p = { x: rc.left + 48, y: rc.top + 4 + (i - this.top) * ROW + ROW / 2 };
    return within(this, p) ? p : null;
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const g = this.g;
    const rows = Math.ceil((this.h - 4) / ROW);
    const hoverLine = hub.hover?.startsWith("line:") ? Number(hub.hover.slice(5)) : null;
    const hoverRef = hub.hover?.startsWith("ref:") ? hub.hover.slice(4) : null;
    const pos = new Map<number, number>();
    for (let r = 0; r < rows; r++) {
      const ln = bin.lines[this.top + r];
      if (!ln) break;
      const y = 4 + r * ROW + ROW / 2;
      if (ln.head) {
        g.fillStyle = alpha(th.band, 0.6);
        g.fillRect(0, y - ROW / 2, this.w, ROW);
        const f = ln.fn!;
        this.label(`${ln.head}`, 48, y, hub.isLit(`fn:${ln.head}`) ? th.accent : th.s2, 8.5, "left", 1, true, 700);
        this.label(`${hx(f.start)} · ${f.insns.length} INS · ${f.blocks.length} BLK · ${f.end - f.start} B`, 170, y, alpha(th.text, 0.45), 7.5);
        const fm = hub.mark(`fn:${ln.head}`);
        if (fm?.notes.length) noteTag(g, th, fm.notes.join(" "), this.w - 34, y, fm.sev, "right");
        continue;
      }
      const ins = ln.ins!;
      pos.set(ins.a, y);
      const sel = ins.a === bin.ins;
      const lit = hub.isLit(`ins:${ins.a}`) || (hoverLine != null && ins.l === hoverLine) || (hoverRef != null && ins.ref === hoverRef);
      if (sel || lit) {
        g.fillStyle = alpha(sel ? th.accent : th.text, sel ? 0.16 : 0.07);
        g.fillRect(36, y - ROW / 2, this.w, ROW);
      }
      const mk = hub.mark(`ins:${ins.a}`);
      if (mk) {
        g.fillStyle = alpha(sevTone(th, mk.sev), hub.inspect?.evidence.includes(`ins:${ins.a}`) ? 1 : 0.55);
        g.fillRect(36, y - ROW / 2 + 1, 2, ROW - 2);
      }
      this.label(hx(ins.a), 44, y, alpha(th.text, 0.4), 8);
      this.label(ins.b, 112, y, alpha(th.text, 0.25), 7.5);
      const cls = /^(b|bl|br|ret|cb|tb)/.test(ins.m) ? th.s4 : /^(ldr|str|ldp|stp|ldrb|strb|adrp)/.test(ins.m) ? th.s1 : /^(cmp|tst|ccmp)/.test(ins.m) ? th.s2 : th.text;
      this.label(ins.m, 180, y, cls, 8.5);
      this.label(ins.o, 222, y, alpha(th.text, 0.85), 8.5);
      if (ins.c || ins.ref) {
        const txt = ins.ref && !ins.ref.startsWith("_") ? `"${ins.ref}"` : ins.ref ?? ins.c;
        this.label(`; ${txt}`, 390, y, ins.ref?.startsWith("_") ? th.s2 : alpha(th.s3, 0.65), 8);
      }
      if (ins.l) this.label(`:${ins.l}`, this.w - 6, y, alpha(th.text, hoverLine === ins.l ? 0.9 : 0.3), 7.5, "right");
      if (mk?.notes.length) noteTag(g, th, mk.notes.join(" "), this.w - 34, y, mk.sev, "right", lit);
    }
    const f = bin.d.functions.find((x) => x.name === bin.fn);
    let lane = 0;
    const lanes = 6;
    for (const ins of f?.insns ?? []) {
      if (ins.t == null) continue;
      const y0 = pos.get(ins.a), y1 = pos.get(ins.t);
      if (y0 == null && y1 == null) continue;
      const a = y0 ?? (ins.t > ins.a ? this.h : 0), b = y1 ?? (ins.t > ins.a ? this.h : 0);
      const x = 32 - (lane++ % lanes) * 5;
      const back = ins.t <= ins.a;
      g.strokeStyle = alpha(back ? th.warn : ins.m === "b" ? th.text : th.s1, ins.a === bin.ins ? 1 : 0.45);
      g.lineWidth = ins.a === bin.ins ? 1.5 : 1;
      g.beginPath();
      g.moveTo(40, a);
      g.lineTo(x, a);
      g.lineTo(x, b);
      g.lineTo(40, b);
      g.stroke();
      if (y1 != null) {
        g.fillStyle = g.strokeStyle;
        g.beginPath();
        g.moveTo(41, b);
        g.lineTo(37, b - 2.5);
        g.lineTo(37, b + 2.5);
        g.fill();
      }
    }
    const k = this.top / Math.max(1, bin.lines.length);
    g.fillStyle = alpha(th.text, 0.18);
    g.fillRect(this.w - 2, k * this.h, 2, Math.max(10, (rows / bin.lines.length) * this.h));
  }
}

/* control-flow graph ---------------------------------------------------------------------------------------- */

interface Node { b: Block; x: number; y: number; w: number; h: number; layer: number }

export class CfgView extends AxCanvas {
  private nodes: Node[] = [];
  private laid = "";
  private pan = { x: 0, y: 0, k: 1 };
  private drag: { x: number; y: number; px: number; py: number } | null = null;
  private glide = 0;

  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    this.addEventListener("reveal", () => this.laid === bin.fn && this.centerOn(false, true));
    hub.anchor((id) => {
      if (!this.isConnected || !id.startsWith("ins:")) return null;
      const a = Number(id.slice(4));
      const n = this.nodes.find((x) => a >= x.b.start && a < x.b.end);
      if (!n || fnOf(a)?.name !== this.laid) return null;
      const rc = this.cv.getBoundingClientRect();
      const p = { x: rc.left + this.tx(n.x), y: rc.top + this.ty(n.y + 6) };
      return within(this, p) ? p : null;
    });
    this.cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.glide++;
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.003 : 0.002));
      const nk = Math.max(0.3, Math.min(2.5, this.pan.k * k));
      this.pan.x = e.offsetX - ((e.offsetX - this.pan.x) * nk) / this.pan.k;
      this.pan.y = e.offsetY - ((e.offsetY - this.pan.y) * nk) / this.pan.k;
      this.pan.k = nk;
      this.invalidate();
    }, { passive: false });
    this.cv.style.touchAction = "none";
    this.cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.glide++;
      this.drag = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y };
      this.cv.setPointerCapture(e.pointerId);
    });
    this.cv.addEventListener("pointercancel", () => (this.drag = null));
    this.cv.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      this.pan.x = this.drag.px + e.clientX - this.drag.x;
      this.pan.y = this.drag.py + e.clientY - this.drag.y;
      this.invalidate();
    });
    this.cv.addEventListener("pointerup", (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) {
        const x = (e.offsetX - this.pan.x) / this.pan.k, y = (e.offsetY - this.pan.y) / this.pan.k;
        const n = this.nodes.find((q) => x >= q.x - q.w / 2 && x <= q.x + q.w / 2 && y >= q.y && y <= q.y + q.h);
        if (n) {
          const f = bin.d!.functions.find((q) => q.name === this.laid)!;
          const row = Math.floor((y - n.y - 12) / 9.5);
          const ins = f.insns.filter((i) => i.a >= n.b.start && i.a < n.b.end);
          select(ins[Math.max(0, Math.min(ins.length - 1, row))]?.a ?? n.b.start, this);
        }
      }
    });
  }

  private tx(x: number) {
    return this.pan.x + x * this.pan.k;
  }

  private ty(y: number) {
    return this.pan.y + y * this.pan.k;
  }

  private layoutFn(f: Fn) {
    const B = f.blocks;
    const back = new Set<string>();
    const state = new Map<number, number>();
    const dfs = (i: number) => {
      state.set(i, 1);
      for (const [j] of B[i].succ) {
        if (state.get(j) === 1) back.add(`${i}:${j}`);
        else if (!state.has(j)) dfs(j);
      }
      state.set(i, 2);
    };
    dfs(0);
    const layer = new Array(B.length).fill(0);
    for (let it = 0; it < B.length; it++)
      for (const b of B) for (const [j] of b.succ) if (!back.has(`${b.id}:${j}`)) layer[j] = Math.max(layer[j], layer[b.id] + 1);
    const byLayer: number[][] = [];
    B.forEach((b) => (byLayer[layer[b.id]] ??= []).push(b.id));
    const order = new Map<number, number>();
    byLayer.forEach((ids) => ids.forEach((id, k) => order.set(id, k)));
    for (let pass = 0; pass < 4; pass++)
      for (let L = 1; L < byLayer.length; L++) {
        const bc = (id: number) => {
          const preds = B.filter((b) => b.succ.some(([j]) => j === id) && layer[b.id] < L);
          return preds.length ? preds.reduce((a, b) => a + order.get(b.id)!, 0) / preds.length : order.get(id)!;
        };
        byLayer[L]?.sort((a, b) => bc(a) - bc(b)).forEach((id, k) => order.set(id, k));
      }
    const W = 170, GX = 24, GY = 30;
    this.nodes = [];
    let y = 0;
    byLayer.forEach((ids) => {
      const hMax = Math.max(...ids.map((id) => 14 + Math.min(B[id].n, 8) * 9.5 + (B[id].n > 8 ? 9 : 0)));
      const tot = ids.length * W + (ids.length - 1) * GX;
      ids.forEach((id, k) => this.nodes.push({ b: B[id], x: -tot / 2 + k * (W + GX) + W / 2, y, w: W, h: 14 + Math.min(B[id].n, 8) * 9.5 + (B[id].n > 8 ? 9 : 0), layer: layer[id] }));
      y += hMax + GY;
    });
    (this as any).back = back;
    this.laid = f.name;
    this.centerOn(true);
  }

  /** Pans to the block holding the selected instruction. With `animate`, the pan eases there over a few frames. */
  private centerOn(reset = false, animate = false) {
    const n = this.nodes.find((q) => bin.ins >= q.b.start && bin.ins < q.b.end) ?? this.nodes[0];
    if (!n) return;
    if (reset) this.pan.k = 0.9;
    const tx = this.w / 2 - n.x * this.pan.k;
    const ty = Math.min(16, this.h / 3 - n.y * this.pan.k);
    const my = ++this.glide;
    if (!animate || reducedMotion.matches) {
      this.pan.x = tx;
      this.pan.y = ty;
      this.invalidate();
      return;
    }
    const x0 = this.pan.x, y0 = this.pan.y, t0 = performance.now();
    const dur = 420 * DIALECTS[store.s.dialect].dur;
    const step = (now: number) => {
      if (my !== this.glide) return;
      const u = Math.min(1, (now - t0) / dur), e = 1 - (1 - u) ** 4;
      this.pan.x = x0 + (tx - x0) * e;
      this.pan.y = y0 + (ty - y0) * e;
      this.invalidate();
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const f = bin.d.functions.find((x) => x.name === bin.fn);
    if (!f) return;
    if (this.laid !== f.name) this.layoutFn(f);
    const g = this.g;
    const back: Set<string> = (this as any).back ?? new Set();
    g.save();
    g.translate(this.pan.x, this.pan.y);
    g.scale(this.pan.k, this.pan.k);
    const byId = new Map(this.nodes.map((n) => [n.b.id, n]));
    for (const n of this.nodes)
      for (const [j, kind] of n.b.succ) {
        const m = byId.get(j)!;
        const isBack = back.has(`${n.b.id}:${j}`);
        g.strokeStyle = alpha(kind === "taken" ? th.ok : kind === "fall" ? th.alert : th.s1, 0.7);
        g.lineWidth = 1 / this.pan.k + 0.3;
        g.beginPath();
        const sx = n.x + (kind === "taken" ? 18 : kind === "fall" ? -18 : 0), sy = n.y + n.h;
        if (isBack) {
          const lx = Math.min(n.x, m.x) - n.w / 2 - 16 - n.layer * 2;
          g.moveTo(sx, sy);
          g.lineTo(sx, sy + 8);
          g.lineTo(lx, sy + 8);
          g.lineTo(lx, m.y - 8);
          g.lineTo(m.x - 20, m.y - 8);
          g.lineTo(m.x - 20, m.y);
          g.strokeStyle = alpha(th.warn, 0.8);
        } else {
          const my = sy + 10;
          g.moveTo(sx, sy);
          g.lineTo(sx, my);
          g.lineTo(m.x, m.y - 10);
          g.lineTo(m.x, m.y);
        }
        g.stroke();
        g.fillStyle = g.strokeStyle;
        const ax = isBack ? m.x - 20 : m.x;
        g.beginPath();
        g.moveTo(ax, m.y);
        g.lineTo(ax - 3, m.y - 5);
        g.lineTo(ax + 3, m.y - 5);
        g.fill();
      }
    for (const n of this.nodes) {
      const ins = f.insns.filter((i) => i.a >= n.b.start && i.a < n.b.end);
      const sel = bin.ins >= n.b.start && bin.ins < n.b.end;
      const ev = ins.some((i) => hub.inspect?.evidence.includes(`ins:${i.a}`));
      const marks = ins.map((i) => hub.mark(`ins:${i.a}`)).filter((m) => m != null);
      const top = marks.sort((a, b) => (b.sev === "alert" ? 2 : b.sev === "warn" ? 1 : 0) - (a.sev === "alert" ? 2 : a.sev === "warn" ? 1 : 0))[0];
      g.fillStyle = alpha(th.panel, 0.95);
      g.fillRect(n.x - n.w / 2, n.y, n.w, n.h);
      g.strokeStyle = sel ? th.accent : ev && top ? sevTone(th, top.sev) : top ? alpha(sevTone(th, top.sev), 0.5) : alpha(th.line, 1);
      g.lineWidth = sel || ev ? 1.5 : 1;
      g.strokeRect(n.x - n.w / 2 + 0.5, n.y + 0.5, n.w - 1, n.h - 1);
      g.fillStyle = alpha(sel ? th.accent : th.band, sel ? 0.25 : 0.8);
      g.fillRect(n.x - n.w / 2 + 1, n.y + 1, n.w - 2, 10);
      this.label(`BLK ${n.b.id}  ${hx(n.b.start, 4).slice(-4)}`, n.x - n.w / 2 + 4, n.y + 6, alpha(th.text, 0.7), 7);
      this.label(`${n.b.n}`, n.x + n.w / 2 - 4, n.y + 6, alpha(th.text, 0.45), 7, "right");
      ins.slice(0, 8).forEach((i, k) => {
        const y = n.y + 17 + k * 9.5;
        if (i.a === bin.ins) {
          g.fillStyle = alpha(th.accent, 0.2);
          g.fillRect(n.x - n.w / 2 + 1, y - 4.5, n.w - 2, 9.5);
        }
        this.label(i.m, n.x - n.w / 2 + 4, y, /^(b|cb|tb|ret)/.test(i.m) ? th.s4 : th.s1, 7.5);
        g.save();
        g.beginPath();
        g.rect(n.x - n.w / 2, y - 5, n.w - 3, 10);
        g.clip();
        this.label(i.ref && !i.ref.startsWith("_") ? `"${i.ref.slice(0, 18)}"` : i.ref ?? i.o, n.x - n.w / 2 + 32, y, i.ref ? th.s2 : alpha(th.text, 0.75), 7.5);
        g.restore();
      });
      if (n.b.n > 8) this.label(`+${n.b.n - 8}`, n.x - n.w / 2 + 4, n.y + n.h - 5, alpha(th.text, 0.4), 7);
      const tags = [...new Set(marks.flatMap((m) => m.notes))];
      if (top && tags.length) noteTag(g, th, tags.slice(0, 2).join(" ") + (tags.length > 2 ? ` +${tags.length - 2}` : ""), n.x + n.w / 2, n.y - 6, top.sev, "right", ev);
    }
    g.restore();
    this.label(`${f.name}  ${f.blocks.length} BLOCKS · ${f.blocks.reduce((a, b) => a + b.succ.length, 0)} EDGES · ${back.size} BACK`, 4, 6, alpha(th.text, 0.5), 7.5);
    const legend: [string, string][] = [["TAKEN", th.ok], ["FALL", th.alert], ["JUMP", th.s1], ["LOOP", th.warn]];
    let lx = this.w - 4;
    for (const [t, c] of legend.reverse()) {
      this.font(7);
      lx -= this.g.measureText(t).width;
      this.label(t, lx, 6, c, 7);
      lx -= 14;
    }
  }
}

/* hex ------------------------------------------------------------------------------------------------------- */

export class HexView extends AxCanvas {
  protected setup() {
    hub.addEventListener("change", () => this.invalidate());
    hub.anchor((id) => {
      if (!this.isConnected || !id.startsWith("str:")) return null;
      const a = Number(id.slice(4));
      const sec = this.section();
      if (!sec || a < sec.addr || a >= sec.addr + sec.bytes.length / 2) return null;
      const off = a - sec.base;
      const rc = this.cv.getBoundingClientRect();
      const cw = Math.max(13, Math.min(19, (this.w - 70 - 16 * 6 - 12) / 16));
      const p = { x: rc.left + 76 + (off % 16) * cw, y: rc.top + 14 + Math.floor(off / 16) * ROW + ROW / 2 - this.scrollRows() * ROW };
      return within(this, p) ? p : null;
    });
  }

  private section() {
    const d = bin.d!;
    const a = hub.hover?.startsWith("str:") ? Number(hub.hover.slice(4)) : bin.ins >= 0 ? bin.ins : d.entry;
    for (const [k, v] of Object.entries(d.hex)) {
      const addr = parseInt(k.split("@")[1], 16);
      if (a >= addr && a < addr + v.length / 2) return { key: k, addr, base: addr - (addr % 16), bytes: (addr % 16 ? "  ".repeat(addr % 16) : "") + v, focus: a };
    }
    return null;
  }

  private scrollRows() {
    const s = this.section();
    if (!s) return 0;
    const row = Math.floor((s.focus - s.base) / 16);
    const rows = Math.floor((this.h - 16) / ROW);
    return Math.max(0, row - Math.floor(rows / 2));
  }

  protected draw(th: Theme) {
    if (!bin.d) return;
    const s = this.section();
    if (!s) return;
    const g = this.g;
    this.label(s.key.split("@")[0], 0, 5, th.s2, 7.5);
    this.label(`${fmt(s.bytes.trim().length / 2)} B`, this.w - 2, 5, alpha(th.text, 0.45), 7.5, "right");
    const rows = Math.floor((this.h - 16) / ROW);
    const top = this.scrollRows();
    const cw = Math.max(13, Math.min(19, (this.w - 70 - 16 * 6 - 12) / 16));
    const ax0 = 70 + 16 * cw + 10;
    const ins = insAt(bin.ins);
    const strHover = hub.hover?.startsWith("str:") ? bin.d.strings.find((x) => x.addr === Number(hub.hover!.slice(4))) : null;
    for (let r = 0; r < rows; r++) {
      const off = (top + r) * 16;
      if (off * 2 >= s.bytes.length) break;
      const y = 14 + r * ROW + ROW / 2;
      this.label(hx(s.base + off), 0, y, alpha(th.text, 0.35), 7.5);
      for (let c = 0; c < 16; c++) {
        const byte = s.bytes.slice((off + c) * 2, (off + c) * 2 + 2);
        if (!byte.trim()) continue;
        const a = s.base + off + c;
        const v = parseInt(byte, 16);
        const inIns = ins && a >= ins.a && a < ins.a + 4;
        const inStr = strHover && a >= strHover.addr && a <= strHover.addr + strHover.s.length;
        if (inIns || inStr) {
          g.fillStyle = alpha(inIns ? th.accent : th.s2, 0.3);
          g.fillRect(68 + c * cw, y - ROW / 2 + 1, cw - 1, ROW - 2);
          g.fillRect(ax0 - 1 + c * 6, y - ROW / 2 + 1, 6, ROW - 2);
        }
        this.label(byte, 70 + c * cw, y, v === 0 ? alpha(th.text, 0.22) : v >= 0x20 && v < 0x7f ? th.s3 : th.s1, 8);
        const ch = v >= 0x20 && v < 0x7f ? String.fromCharCode(v) : "·";
        this.label(ch, ax0 + c * 6, y, v >= 0x20 && v < 0x7f ? alpha(th.text, 0.8) : alpha(th.text, 0.25), 8);
      }
    }
  }
}

/* analyst --------------------------------------------------------------------------------------------------- */

const MAGIC: Record<number, [string, string]> = {
  0x811c9dc5: ["FNV-1a 32-bit offset basis", "FNV OFFSET"], 0x01000193: ["FNV-1a 32-bit prime", "FNV PRIME"],
  0x7f4a7c15: ["low half of golden-ratio 0x9e3779b97f4a7c15", "GOLDEN LO"], 0x01010101: ["byte-broadcast multiplier", "BYTE BCAST"],
  0x9e3779b9: ["golden-ratio constant (TEA, hash mixing)", "GOLDEN"],
};

function imm32(f: Fn) {
  const out: { a: number; v: number; reg: string }[] = [];
  f.insns.forEach((i, k) => {
    const m = /^(w\d+|x\d+), #(0x[0-9a-f]+|\d+)$/.exec(i.o);
    if (i.m === "mov" && m) {
      let v = Number(m[2]);
      const nx = f.insns[k + 1];
      const mk = nx && nx.m === "movk" ? /^(w\d+|x\d+), #(0x[0-9a-f]+), lsl #16$/.exec(nx.o) : null;
      if (mk && mk[1] === m[1]) v = (v | (Number(mk[2]) << 16)) >>> 0;
      out.push({ a: i.a, v: v >>> 0, reg: m[1] });
    }
  });
  return out;
}

function binJobs(): Job[] {
  const d = bin.d!;
  const jobs: Job[] = [];
  const F = (n: string) => d.functions.find((f) => f.name === n);
  const off = (f: Fn, a: number) => `${f.name}+0x${(a - f.start).toString(16)}`;

  jobs.push({
    id: "magic", label: "constant recognition",
    run: function* () {
      const out: Finding[] = [];
      for (const [k, f] of d.functions.entries()) {
        for (const c of imm32(f)) {
          const m = MAGIC[c.v];
          if (!m) continue;
          const fnv = m[0].startsWith("FNV");
          out.push({
            id: `magic:${c.a}`, job: "constant recognition", severity: "info", title: `${m[0].split(" ").slice(0, 2).join(" ")} constant`, metric: `0x${c.v.toString(16)}`, where: off(f, c.a),
            facts: [["Value", `0x${c.v.toString(16).padStart(8, "0")} → ${c.reg}`], ["Known as", m[0]], ["Address", hx(c.a)]],
            evidence: [`ins:${c.a}`, `fn:${f.name}`], focus: `ins:${c.a}`,
            notes: { [`ins:${c.a}`]: m[1], ...(fnv ? { [`fn:${f.name}`]: "FNV-1A" } : {}) },
          });
        }
        yield (k + 1) / d.functions.length;
      }
      return out;
    },
  });

  jobs.push({
    id: "vm", label: "dispatch loop detection",
    run: function* () {
      const out: Finding[] = [];
      for (const [k, f] of d.functions.entries()) {
        const cmps = f.insns.filter((i) => i.m === "cmp" && /^w\d+, #0x[0-9a-f]+$/.test(i.o));
        const regs = new Map<string, number[]>();
        cmps.forEach((i) => {
          const r = i.o.split(",")[0];
          regs.set(r, [...(regs.get(r) ?? []), Number(i.o.split("#")[1])]);
        });
        const [reg, vals] = [...regs.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
        const backs = f.insns.filter((i) => i.t != null && i.t <= i.a);
        const data = f.insns.filter((i) => i.ref && /^_[A-Z]/.test(i.ref));
        if (new Set(vals).size >= 4 && backs.length && data.length) {
          const loads = f.insns.filter((i) => i.m === "ldrb");
          const ops = [...new Set(vals)].sort((a, b) => a - b);
          const opCmps = cmps.filter((i) => i.o.startsWith(reg + ","));
          out.push({
            id: `vm:${f.name}`, job: "dispatch loop detection", severity: "warn", title: "Bytecode interpreter", metric: `${ops.length + 1} OPS`, where: f.name,
            facts: [
              ["Fetch", `ldrb from ${data[0].ref}`],
              ["Opcode reg", `${reg} vs ${ops.join(", ")}`],
              ["Back edges", `${backs.length} into the dispatch block`],
              ["Program", data[0].ref!],
            ],
            evidence: [`fn:${f.name}`, ...data.map((i) => `ins:${i.a}`), ...loads.slice(0, 2).map((i) => `ins:${i.a}`), ...backs.map((i) => `ins:${i.a}`)], focus: `ins:${loads[0]?.a ?? f.start}`,
            notes: {
              [`fn:${f.name}`]: "VM",
              ...Object.fromEntries(data.map((i) => [`ins:${i.a}`, "BYTECODE"])),
              ...Object.fromEntries(loads.slice(0, 2).map((i) => [`ins:${i.a}`, "FETCH"])),
              ...Object.fromEntries(opCmps.map((i) => [`ins:${i.a}`, `OP ${Number(i.o.split("#")[1])}`])),
              ...Object.fromEntries(backs.map((i) => [`ins:${i.a}`, "DISPATCH"])),
            },
          });
        }
        yield (k + 1) / d.functions.length;
      }
      return out;
    },
  });

  jobs.push({
    id: "format", label: "input format inference",
    run: function* () {
      const out: Finding[] = [];
      const ck = F("_check_key");
      yield 0.4;
      if (ck) {
        const len = ck.insns.find((i) => i.m === "cmp" && /#0x13$/.test(i.o));
        const dash = ck.insns.find((i) => i.m === "cmp" && /#0x2d$/.test(i.o));
        if (len && dash)
          out.push({
            id: "format:key", job: "input format inference", severity: "info", title: "Key format XXXX-XXXX-XXXX-XXXX", metric: "19 CH", where: "_check_key",
            facts: [
              ["Length", `strlen == 19 at ${hx(len.a)}`],
              ["Separator", `'-' (0x2d) at ${hx(dash.a)}`],
              ["Groups", "4 calls to _parse_group"],
            ],
            evidence: [`ins:${len.a}`, `ins:${dash.a}`, "fn:_parse_group"], focus: `ins:${len.a}`,
            notes: { [`ins:${len.a}`]: "LEN 19", [`ins:${dash.a}`]: "'-'", "fn:_check_key": "KEY CHECK" },
          });
      }
      const pg = F("_parse_group");
      if (pg) {
        const has = (v: number) => pg.insns.find((i) => new RegExp(`#0x${v.toString(16)}\\b`).test(i.o));
        const b36 = has(0x24), z = has(0x30) ?? has(0x2f), A = has(0x41) ?? has(0x37) ?? has(0x40);
        if (b36)
          out.push({
            id: "format:b36", job: "input format inference", severity: "info", title: "Groups parse as base 36", metric: "×36", where: "_parse_group",
            facts: [
              ["Radix", "acc × 36 (0x24)"],
              ["Digits", z ? "c − '0'" : "not found"],
              ["Letters", A ? "c − 'A' + 10" : "not found"],
              ["Range", "0 to 1,679,615 per group"],
            ],
            evidence: [b36, z, A].filter(Boolean).map((i) => `ins:${i!.a}`), focus: `ins:${b36.a}`,
            notes: { [`ins:${b36.a}`]: "×36", ...(z ? { [`ins:${z.a}`]: "'0'" } : {}), ...(A ? { [`ins:${A.a}`]: "'A'" } : {}), "fn:_parse_group": "BASE36" },
          });
      }
      return out;
    },
  });

  jobs.push({
    id: "paths", label: "exit path mapping",
    run: function* () {
      const m = F("_main")!;
      const pairs: { s: string; code: number; a: number; s0: number }[] = [];
      m.insns.forEach((i, k) => {
        if (!i.ref || i.ref.startsWith("_")) return;
        const win = m.insns.slice(k, k + 5);
        const j = win.findIndex((x) => x.m === "mov" && /^w0, #0x/.test(x.o));
        const mv = j >= 0 ? win[j] : null;
        const after = mv ? m.insns[k + j + 1] : null;
        if (mv && after && after.m !== "bl") pairs.push({ s: i.ref, code: Number(mv.o.split("#")[1]), a: mv.a, s0: i.a });
      });
      yield 0.6;
      if (!pairs.length) return [];
      return [{
        id: "paths", job: "exit path mapping", severity: "info", title: `${pairs.length} error exits`, metric: pairs.map((p) => p.code).join("/"), where: "_main",
        facts: pairs.map((p) => [`exit ${p.code}`, `"${p.s}"`] as [string, string]),
        evidence: pairs.flatMap((p) => [`ins:${p.s0}`, `ins:${p.a}`]), focus: `ins:${pairs[0].s0}`,
        notes: Object.fromEntries(pairs.map((p) => [`ins:${p.a}`, `EXIT ${p.code}`])),
      }];
    },
  });

  jobs.push({
    id: "harden", label: "hardening audit",
    run: function* () {
      const callers = d.xrefs.filter((x) => x.to === "___stack_chk_fail");
      yield 0.5;
      return [{
        id: "harden", job: "hardening audit", severity: "info", title: `Stack canary in ${callers.length} function${callers.length === 1 ? "" : "s"}`, metric: `${callers.length}/${d.functions.length}`, where: callers.map((c) => c.fn).join(" "),
        facts: [
          ["Functions", callers.map((c) => c.fn).join(", ")],
          ["Check", "___stack_chk_guard on entry, ___stack_chk_fail on mismatch"],
          ["Policy", "-fstack-protector, functions with stack arrays"],
        ],
        evidence: callers.map((c) => `ins:${c.from}`).concat(callers.map((c) => `fn:${c.fn}`)),
        notes: Object.fromEntries(callers.map((c) => [`ins:${c.from}`, "CANARY"])),
      }];
    },
  });

  jobs.push({
    id: "unroll", label: "compiler transforms",
    run: function* () {
      const flat = d.functions.filter((f) => f.blocks.length === 1 && f.insns.length > 20);
      yield 0.5;
      if (!flat.length) return [];
      return [{
        id: "unroll", job: "compiler transforms", severity: "info", title: "Loops unrolled by -O2", metric: `${flat.length} FN`, where: flat.map((f) => f.name).join(" "),
        facts: flat.map((f) => [f.name, `${f.insns.length} ins in 1 block, loop in source`] as [string, string]),
        evidence: flat.map((f) => `fn:${f.name}`), notes: Object.fromEntries(flat.map((f) => [`fn:${f.name}`, "UNROLLED"])),
      }];
    },
  });

  return jobs;
}

/* page ------------------------------------------------------------------------------------------------------- */

export async function loadBinary() {
  if (bin.d) return;
  bin.d = await (await fetch("./data/re.json")).json();
  const lines: typeof bin.lines = [];
  for (const f of bin.d!.functions) {
    lines.push({ fn: f, ins: null, head: f.name });
    for (const i of f.insns) lines.push({ fn: f, ins: i });
  }
  bin.lines = lines;
  bin.ins = bin.d!.entry;
}

export function defineBinary() {
  for (const [n, c] of [["re-list", Listing], ["re-cfg", CfgView], ["re-hex", HexView]] as [string, CustomElementConstructor][])
    if (!customElements.get(n)) customElements.define(n, c);
}

export function mountBinary(stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) {
  const d = bin.d!;
  stage.innerHTML = `
  <ax-split id="re-root" dir="row" sizes="17,83">
    <ax-split id="re-side" dir="col" sizes="45,35,20">
      <ax-panel code="B1" title="Functions" foldable><div class="re-list" id="re-fns"></div></ax-panel>
      <ax-panel code="B2" title="Strings" foldable><div class="re-list" id="re-strs"></div></ax-panel>
      <ax-panel code="B3" title="Imports" foldable><div class="re-list" id="re-imps"></div></ax-panel>
    </ax-split>
    <ax-split id="re-center" dir="col" sizes="62,38">
      <ax-split id="re-top" dir="row" sizes="56,44">
        <ax-panel code="B4" title="Disassembly" sub="Linear">
          <re-list class="fill"></re-list>
        </ax-panel>
        <ax-panel code="B5" title="Graph" sub="CFG" stacked>
          <re-cfg class="fill"></re-cfg>
        </ax-panel>
      </ax-split>
      <ax-split id="re-bot" dir="row" sizes="50,50">
        <ax-panel code="B6" id="re-tabs"></ax-panel>
        <ax-panel code="B7" title="Source" sub="Debug info" foldable>
          <div class="re-src" id="re-src"></div>
        </ax-panel>
      </ax-split>
    </ax-split>
  </ax-split>`;
  const hex = document.createElement("re-hex");
  hex.className = "fill";
  panelTabs(stage.querySelector<HTMLElement>("#re-tabs")!, [
    { key: "bookmarks", label: "Bookmarks", node: document.createElement("ax-issues"), count: true },
    { key: "hex", label: "Hex", node: hex },
  ]);
  ctx.innerHTML = "";
  for (const [k, v] of [["FILE", d.file], ["FORMAT", d.format], ["SIZE", `${fmt(d.size)} B`], ["BUILD", d.flags]]) {
    const w = el("span");
    w.append(el("span", "ctx-k", k + " "), el("span", "ctx-v", v));
    ctx.append(w);
  }

  const fns = stage.querySelector("#re-fns")!;
  for (const f of d.functions) {
    const r = el("div", "re-row");
    r.dataset.id = `fn:${f.name}`;
    const callers = d.xrefs.filter((x) => x.to === f.name).length;
    r.append(el("span", "re-row__n", f.name), el("span", "re-row__m", `${f.end - f.start}B · ${f.blocks.length}b · ←${callers}`));
    r.addEventListener("click", () => select(f.start));
    r.addEventListener("pointerenter", () => hub.setHover(`fn:${f.name}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    fns.append(r);
  }
  const strs = stage.querySelector("#re-strs")!;
  for (const s of d.strings) {
    const r = el("div", "re-row");
    r.dataset.id = `str:${s.addr}`;
    r.append(el("span", "re-row__n is-str", s.s), el("span", "re-row__m", `${hx(s.addr).slice(-4)} · ${s.refs.length}x`));
    r.addEventListener("click", () => s.refs[0] && select(s.refs[0]));
    r.addEventListener("pointerenter", () => hub.setHover(`str:${s.addr}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    strs.append(r);
  }
  const imps = stage.querySelector("#re-imps")!;
  for (const n of d.imports) {
    const r = el("div", "re-row");
    r.dataset.id = `ref:${n}`;
    r.append(el("span", "re-row__n", n), el("span", "re-row__m", `${d.xrefs.filter((x) => x.to === n).length}x`));
    r.addEventListener("pointerenter", () => hub.setHover(`ref:${n}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    r.addEventListener("click", () => {
      const x = d.xrefs.find((q) => q.to === n);
      if (x) select(x.from);
    });
    imps.append(r);
  }
  const src = stage.querySelector("#re-src")!;
  d.source.split("\n").forEach((line, i) => {
    const r = el("div", "re-src__l");
    r.dataset.l = String(i + 1);
    r.append(el("span", "re-src__n", String(i + 1)), el("span", "re-src__t", line || " "));
    r.addEventListener("pointerenter", () => hub.setHover(`line:${i + 1}`));
    r.addEventListener("pointerleave", () => hub.setHover(null));
    r.addEventListener("click", () => {
      const ins = d.functions.flatMap((f) => f.insns).find((x) => x.l === i + 1);
      if (ins) select(ins.a);
    });
    src.append(r);
  });
  const sync = () => {
    const ins = insAt(bin.ins);
    for (const r of src.querySelectorAll<HTMLElement>(".re-src__l")) {
      const l = Number(r.dataset.l);
      r.classList.toggle("is-sel", ins?.l === l);
      r.classList.toggle("is-lit", hub.isLit(`line:${l}`) || hub.hover === `line:${l}`);
    }
    for (const r of stage.querySelectorAll<HTMLElement>(".re-row")) {
      r.classList.toggle("is-lit", hub.isLit(r.dataset.id!) || r.dataset.id === `fn:${bin.fn}`);
      const mk = hub.mark(r.dataset.id!);
      if (mk) r.dataset.sev = mk.sev;
      else delete r.dataset.sev;
      const n = r.querySelector<HTMLElement>(".re-row__n")!;
      if (mk?.notes.length) n.dataset.note = mk.notes.join(" ");
      else delete n.dataset.note;
    }
  };
  document.addEventListener("re-sel", () => {
    sync();
    const ins = insAt(bin.ins);
    const r = ins?.l ? src.querySelector<HTMLElement>(`[data-l="${ins.l}"]`) : null;
    if (r) {
      const c = src.getBoundingClientRect(), b = r.getBoundingClientRect();
      if (b.top < c.top || b.bottom > c.bottom) src.scrollTop += b.top - c.top - c.height / 3;
    }
  });
  hub.addEventListener("change", sync);
  hub.anchor((id) => {
    if (id.startsWith("fn:") || id.startsWith("str:") || id.startsWith("ref:")) {
      const r = stage.querySelector<HTMLElement>(`.re-row[data-id="${id}"]`);
      if (!r) return null;
      const b = r.getBoundingClientRect();
      const p = { x: b.right - 2, y: b.top + b.height / 2 };
      return within(r.parentElement!, p) ? p : null;
    }
    if (id.startsWith("ins:")) {
      const ins = insAt(Number(id.slice(4)));
      const r = ins?.l ? src.querySelector<HTMLElement>(`[data-l="${ins.l}"]`) : null;
      if (!r) return null;
      const b = r.getBoundingClientRect();
      const p = { x: b.left + 30, y: b.top + b.height / 2 };
      return within(src, p) ? p : null;
    }
    return null;
  });
  select(d.entry);
  analyzer.submit(binJobs());
}
