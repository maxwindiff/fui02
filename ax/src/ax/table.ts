import { AxElement, DIALECTS, el, every, fmt, onData, reducedMotion, setText, signed, storeOf, type Listener, type ListenOpts, keys } from "./core";
import { countTo, decode, tail } from "./motion";

export type ColType = "id" | "text" | "num" | "delta" | "seg" | "spark" | "comb" | "dots" | "status";

export interface Column {
  key: string;
  label: string;
  type?: ColType;
  decimals?: number;
  unit?: string;
  width?: string;
  /** For seg columns: the share of the range where cells turn warn and alert. */
  warn?: number;
  alert?: number;
  /** For num columns: a faint bar behind each value, as long as the value's share of the column's range. */
  bar?: boolean;
  /** For sample tables: how far a num column may move per update, as a share of its value. */
  jitter?: number;
}

export type Row = Record<string, unknown>;

/** Groups rows under subheads by the value of `key`. Each subhead shows the group's name and row count, and `stat`. */
export interface Grouping {
  key: string;
  /** What the rows are called in the count, such as "series". */
  noun?: string;
  /** One summary of a num column per group: its label, the column key, and how to combine the values. */
  stat?: { label: string; key: string; of: "median" | "mean" | "sum" | "max" };
}

const STATUS: Record<string, string> = { ok: "ok", warn: "warn", alert: "alert", idle: "text", info: "s1" };
/** Sort rank of each status, from the most severe down. */
const SEVERITY: Record<string, number> = { alert: 4, warn: 3, info: 2, ok: 1, idle: 0 };

/** The sparkline highlight's length and the time it takes to sweep, in seconds before the dialect's scaling. */
const PULSE_LEN = 24, PULSE_SWEEP = 1.6;

/** Fires `select` with the clicked row, or null when the selection clears. */
export interface AxTable {
  addEventListener(type: "select", fn: Listener<AxTable, CustomEvent<Row | null>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxTable, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * A dense data grid. Set `columns` and `rows`; click a header to sort and a row to select it. Sorting and filtering
 * move the visible rows to their new places. With `sample` and `live`, a random visible row changes its `jitter`
 * columns every few hundred milliseconds, and now and then a row changes status.
 */
export class AxTable extends AxElement {
  private cols: Column[] = [];
  private data: Row[] = [];
  private view: Row[] = [];
  private sortKey = "";
  private asc = false;
  private sel: Row | null = null;
  private pred: ((r: Row) => boolean) | null = null;
  private grouping: Grouping | null = null;
  private tbody!: HTMLTableSectionElement;
  private thead!: HTMLTableSectionElement;
  private trs = new Map<Row, HTMLTableRowElement>();
  private rowOf = new WeakMap<HTMLTableRowElement, Row>();
  private groups = new Map<string, { tr: HTMLTableRowElement; stat: HTMLElement | null; rows: Row[] }>();
  /** The low and high value of each bar column over all rows, found when the body renders. */
  private ranges = new Map<string, [number, number]>();
  /** When each row last changed status, so a row that flaps gets only the pip blink. */
  private flaps = new WeakMap<Row, number>();
  private stop: (() => void) | null = null;
  /** Rows inside the scroll box, so that the sparkline highlight only runs on rows someone can see. */
  private seen: HTMLTableRowElement[] = [];
  /** Set when a scroll, resize or new body may have changed which rows are inside the scroll box. */
  private seenStale = true;
  private sized: ResizeObserver | null = null;
  private stopPulse: (() => void) | null = null;
  private pulseT = 0;
  private pulseLit = false;
  /** Each row's highlight phase and period in seconds, kept across sorts. */
  private pulses = new WeakMap<Row, [number, number]>();
  private pulseAt = new WeakMap<Element, string>();
  /** Called for each rendered row, so an app can add classes or attributes that survive sorting and filtering. */
  decorate: ((row: Row, tr: HTMLTableRowElement) => void) | null = null;

  protected init() {
    const t = el("table", "ax-tbl");
    this.thead = t.createTHead();
    this.tbody = t.createTBody();
    this.append(t);
    this.addEventListener("scroll", () => (this.seenStale = true), { passive: true });
    this.tbody.addEventListener("click", (e) => {
      const tr = (e.target as Element).closest("tr");
      const row = tr && this.rowOf.get(tr);
      if (row) this.select(row);
    });
    // up and down move the selection through the visible rows
    const step = (d: number) => () => {
      if (!this.view.length) return;
      const i = this.sel ? this.view.indexOf(this.sel) : -1;
      const row = this.view[Math.max(0, Math.min(this.view.length - 1, i < 0 ? 0 : i + d))];
      this.select(row);
      this.trs.get(row)?.scrollIntoView({ block: "nearest" });
    };
    keys(this, { ArrowUp: step(-1), ArrowDown: step(1) });
  }

  set columns(c: Column[]) {
    this.cols = c;
    this.renderHead();
    this.renderBody();
  }

  get columns() {
    return this.cols;
  }

  set rows(r: Row[]) {
    this.data = r;
    this.renderBody();
  }

  get rows() {
    return this.data;
  }

  /** Groups the rows under subheads, or lists them flat with null. */
  set groupBy(g: Grouping | null) {
    this.grouping = g;
    this.renderBody();
  }

  get groupBy() {
    return this.grouping;
  }

  /** The row a node inside the body belongs to, or null for subheads and nodes outside rows. */
  rowAt(node: Element | null) {
    const tr = node?.closest("tr");
    return (tr && this.rowOf.get(tr)) ?? null;
  }

  /** The rendered element of `row`, or null when the filter hides it. */
  rowEl(row: Row) {
    return this.trs.get(row) ?? null;
  }

  redecorate() {
    if (this.decorate) for (const [r, tr] of this.trs) this.decorate(r, tr);
  }

  get visible() {
    return this.view.length;
  }

  filter(pred: ((r: Row) => boolean) | null) {
    this.pred = pred;
    this.flip(() => this.renderBody());
  }

  select(row: Row | null) {
    if (this.sel) this.trs.get(this.sel)?.classList.remove("is-sel");
    this.sel = row;
    if (row) this.trs.get(row)?.classList.add("is-sel");
    this.dispatchEvent(new CustomEvent("select", { detail: row, bubbles: true }));
  }

  sortBy(key: string, asc?: boolean) {
    if (asc == null) asc = this.sortKey === key ? !this.asc : this.cols.find((c) => c.key === key)?.type === "text";
    this.sortKey = key;
    this.asc = asc;
    this.renderHead();
    this.flip(() => this.renderBody());
  }

  private renderHead() {
    this.thead.innerHTML = "";
    const tr = this.thead.insertRow();
    for (const c of this.cols) {
      const th = el("th", "", c.label);
      if (isNum(c)) th.classList.add("is-num");
      if (c.width) th.style.width = c.width;
      if (c.key === this.sortKey) th.classList.add("is-sort", ...(this.asc ? ["is-asc"] : []));
      th.addEventListener("click", () => this.sortBy(c.key));
      tr.append(th);
    }
  }

  private renderBody() {
    if (!this.tbody) return;
    let v = this.pred ? this.data.filter(this.pred) : [...this.data];
    if (this.sortKey) {
      const k = this.sortKey;
      const dir = this.asc ? 1 : -1;
      const by = this.cmpFor(k);
      v.sort((a, b) => by(a[k], b[k]) * dir);
    }
    this.ranges.clear();
    for (const c of this.cols) {
      if (!c.bar) continue;
      let lo = Infinity, hi = -Infinity;
      for (const r of this.data) if (typeof r[c.key] === "number") (lo = Math.min(lo, r[c.key] as number)), (hi = Math.max(hi, r[c.key] as number));
      this.ranges.set(c.key, [lo, hi]);
    }
    const G = this.grouping;
    const blocks: [string | null, Row[]][] = [];
    if (G) {
      const by = new Map<string, Row[]>();
      for (const r of v) {
        const k = String(r[G.key] ?? "");
        if (!by.has(k)) by.set(k, []);
        by.get(k)!.push(r);
      }
      // sorted by another column, the groups follow their first rows, so the top row is the top of the whole sort
      const sk = this.sortKey && this.sortKey !== G.key ? this.sortKey : "";
      const dir = sk ? (this.asc ? 1 : -1) : this.sortKey === G.key && !this.asc ? -1 : 1;
      const c = this.cmpFor(sk);
      const order = (a: string, b: string) => (sk ? c(by.get(a)![0][sk], by.get(b)![0][sk]) || a.localeCompare(b) : a.localeCompare(b)) * dir;
      for (const k of [...by.keys()].sort(order)) blocks.push([k, by.get(k)!]);
      v = blocks.flatMap((b) => b[1]);
    } else blocks.push([null, v]);
    this.view = v;
    this.tbody.innerHTML = "";
    this.trs.clear();
    this.groups.clear();
    const frag = document.createDocumentFragment();
    for (const [name, rows] of blocks) {
      if (name != null) frag.append(this.subhead(name, rows));
      for (const r of rows) {
        const tr = document.createElement("tr");
        for (const c of this.cols) tr.append(this.cell(c, r[c.key]));
        if (r === this.sel) tr.classList.add("is-sel");
        this.decorate?.(r, tr);
        this.trs.set(r, tr);
        this.rowOf.set(tr, r);
        frag.append(tr);
      }
    }
    this.tbody.append(frag);
    this.seenStale = true;
  }

  private cmpFor(key: string) {
    return this.cols.find((c) => c.key === key)?.type === "status" ? cmpStatus : cmp;
  }

  private subhead(name: string, rows: Row[]) {
    const G = this.grouping!;
    const tr = el("tr", "ax-tbl__group");
    const td = el("td");
    td.colSpan = this.cols.length;
    const box = el("span", "ax-tbl__gh");
    box.append(el("b", "", name), el("span", "", `${rows.length} ${(G.noun ?? "rows").toUpperCase()}`));
    let stat: HTMLElement | null = null;
    if (G.stat) {
      const k = el("span", "ax-tbl__gs", `${G.stat.label} `);
      stat = el("em");
      const col = this.cols.find((c) => c.key === G.stat!.key);
      countTo(stat, this.summary(rows), (x) => fmt(x, col?.decimals ?? 0));
      k.append(stat);
      if (col?.unit) k.append(el("span", "u", col.unit));
      box.append(k);
    }
    td.append(box);
    tr.append(td);
    this.groups.set(name, { tr, stat, rows });
    return tr;
  }

  private summary(rows: Row[]) {
    const st = this.grouping?.stat;
    if (!st) return 0;
    const xs = rows.map((r) => r[st.key]).filter((x): x is number => typeof x === "number");
    if (!xs.length) return 0;
    if (st.of === "sum" || st.of === "mean") return xs.reduce((a, b) => a + b, 0) / (st.of === "mean" ? xs.length : 1);
    if (st.of === "max") return Math.max(...xs);
    xs.sort((a, b) => a - b);
    return xs.length % 2 ? xs[xs.length >> 1] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
  }

  /**
   * Runs `change`, a rebuild of the body, and moves each row that stays in view from its old place to its new one.
   * Rows that come into view fade in. Only rows inside the scroll box are measured, before and after.
   */
  private flip(change: () => void) {
    if (reducedMotion.matches || !this.isConnected || !this.trs.size) return change();
    const box = this.getBoundingClientRect();
    const seen = (r: DOMRect) => r.bottom > box.top && r.top < box.bottom;
    const before = new Map<unknown, number>();
    const keyed = () => [...this.trs, ...[...this.groups].map(([k, g]) => [`group:${k}`, g.tr] as const)];
    for (const [k, tr] of keyed()) {
      const r = tr.getBoundingClientRect();
      if (seen(r)) before.set(k, r.top);
    }
    change();
    const d = DIALECTS[storeOf(this).s.dialect];
    const ms = 240 * d.dur;
    let fresh = 0;
    for (const [k, tr] of keyed()) {
      const r = tr.getBoundingClientRect();
      if (!seen(r)) continue;
      const old = before.get(k);
      if (old == null) tr.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: ms * 0.6, delay: Math.min(fresh++, 12) * 12, easing: d.ease, fill: "backwards" });
      else if (Math.abs(old - r.top) > 0.5) {
        // a row that travels past others dims to a ghost on leaving and comes back up on arriving, so crossing rows
        // overlap only as faint ghosts and the table stays full
        const dy = old - r.top;
        const far = Math.abs(dy) > r.height * 0.9;
        const frames: Keyframe[] = far
          ? [{ transform: `translateY(${dy}px)`, opacity: 1 }, { opacity: 0.22, offset: 0.2 }, { opacity: 0.22, offset: 0.55 }, { transform: "none", opacity: 1 }]
          : [{ transform: `translateY(${dy}px)` }, { transform: "none" }];
        tr.animate(frames, { duration: ms, easing: d.ease });
      }
    }
  }

  private cell(c: Column, v: unknown): HTMLTableCellElement {
    const td = document.createElement("td");
    fill(td, c, v, this.ranges.get(c.key));
    return td;
  }

  /**
   * Sets one value. A number counts or ticks its changed digits. A delta shows its arrow and its direction's color
   * for nine data ticks. A meter lights its new cells from the old level. A status change blinks the pip, grows a
   * rail down the row's left edge in the new status color and decodes the code's digits.
   */
  update(row: Row, key: string, value: unknown) {
    const prev = row[key];
    row[key] = value;
    const tr = this.trs.get(row);
    const ci = this.cols.findIndex((c) => c.key === key);
    const G = this.grouping;
    if (G?.stat?.key === key) {
      const g = this.groups.get(String(row[G.key] ?? ""));
      const col = this.cols[ci];
      if (g?.stat) countTo(g.stat, this.summary(g.rows), (x) => fmt(x, col?.decimals ?? 0));
    }
    if (!tr || ci < 0) return;
    const c = this.cols[ci];
    const td = tr.cells[ci];
    if (c.type === "status" && prev !== value) this.status(row, tr, td, String(value));
    else fill(td, c, value, this.ranges.get(c.key));
    if (c.type === "delta" && value !== prev) tail(td, 9);
  }

  private status(row: Row, tr: HTMLTableRowElement, td: HTMLTableCellElement, v: string) {
    const wrap = td.querySelector<HTMLElement>(".ax-cell-status");
    const pip = wrap?.querySelector("ax-pip");
    const code = wrap?.lastElementChild as HTMLElement | null;
    if (!wrap || !pip || !code) return fill(td, { key: "", label: "", type: "status" }, v);
    const [s, text] = v.split(":");
    const tone = STATUS[s] || "text";
    wrap.setAttribute("tone", tone);
    if (s === "idle") pip.setAttribute("state", "off");
    else pip.removeAttribute("state");
    const now = performance.now();
    const flap = now - (this.flaps.get(row) ?? -Infinity) < 1000;
    this.flaps.set(row, now);
    pip.classList.remove("is-flash");
    void (pip as HTMLElement).offsetWidth;
    pip.classList.add("is-flash");
    if (flap) return setText(code, (text || s).toUpperCase());
    tr.style.setProperty("--rail", `var(--ax-${tone === "text" ? "t45" : tone})`);
    tr.classList.remove("is-rail");
    void tr.offsetWidth;
    tr.classList.add("is-rail");
    tail(tr, 20);
    decode(code, (text || s).toUpperCase(), "0123456789");
  }

  /**
   * Sweeps a highlight along each sparkline on screen from left to right once per period, on the data clock. Each row
   * gets a phase and a period between 8 and 12 seconds of its own, so the rows pulse out of step. The highlight runs
   * only while live data is on and motion is not reduced.
   */
  private pulse() {
    this.sized = new ResizeObserver(() => (this.seenStale = true));
    this.sized.observe(this);
    this.stopPulse = onData((dt) => {
      const ci = this.cols.findIndex((c) => c.type === "spark");
      const s = storeOf(this).s;
      const on = s.live && !reducedMotion.matches;
      if (ci < 0 || (!on && !this.pulseLit)) return;
      this.pulseLit = on;
      if (on) this.pulseT += dt;
      if (on && this.seenStale) this.findSeen(ci);
      const sweep = PULSE_SWEEP * DIALECTS[s.dialect].dur;
      // turning off clears every row, since a row can scroll out of view with its highlight lit
      for (const tr of on ? this.seen : this.trs.values()) {
        const hl = tr.cells[ci]?.firstElementChild?.children[1];
        const row = this.rowOf.get(tr);
        if (!hl || !row) continue;
        let p = this.pulses.get(row);
        if (!p) this.pulses.set(row, (p = [Math.random(), 8 + Math.random() * 4]));
        const t = ((this.pulseT / p[1] + p[0]) % 1) * p[1];
        let k = on && t < sweep ? t / sweep : -1;
        if (k > 0 && s.dialect === "stepped") k = Math.floor(k * 6) / 6;
        const off = k < 0 ? "" : (PULSE_LEN - k * (100 + PULSE_LEN)).toFixed(1);
        if ((this.pulseAt.get(hl) ?? "") === off) continue;
        this.pulseAt.set(hl, off);
        (hl as SVGElement).style.strokeDashoffset = off;
      }
    });
  }

  /**
   * Collects the rows inside the scroll box, and puts out the highlights of the rows it had before, which the next
   * tick lights again where they are still in view. This reads layout, so it runs only after a scroll, resize or new
   * body.
   */
  private findSeen(ci: number) {
    this.seenStale = false;
    for (const tr of this.seen) {
      const hl = tr.cells[ci]?.firstElementChild?.children[1] as SVGElement | undefined;
      if (hl && this.pulseAt.get(hl)) (this.pulseAt.delete(hl), (hl.style.strokeDashoffset = ""));
    }
    const top = this.scrollTop, bot = top + this.clientHeight;
    const t0 = this.tbody.parentElement!.offsetTop;
    this.seen = [];
    if (!this.clientHeight) return;
    for (const tr of this.trs.values()) {
      const y = t0 + tr.offsetTop;
      if (y + tr.offsetHeight > top && y < bot) this.seen.push(tr);
      else if (y >= bot) break;
    }
  }

  protected connected() {
    this.pulse();
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop = every(this.num("period", 0.35), () => {
      if (!this.view.length) return;
      const row = this.view[(Math.random() * Math.min(this.view.length, 40)) | 0];
      const sc = this.cols.find((d) => d.type === "status")?.key;
      for (const c of this.cols) {
        if (!c.jitter) continue;
        const v = row[c.key];
        if (typeof v === "number") {
          const nv = c.type === "seg" ? Math.min(1, Math.max(0, v + (Math.random() - 0.5) * c.jitter)) : v * (1 + (Math.random() - 0.5) * 2 * c.jitter);
          this.update(row, c.key, nv);
          const dk = this.cols.find((d) => d.type === "delta")?.key;
          if (dk && c.type === "num") this.update(row, dk, ((nv - v) / (v || 1)) * 100 + ((row[dk] as number) || 0) * 0.6);
          // a meter crossing its alert share raises the row's status, and falling back clears it
          if (sc && c.type === "seg" && c.alert != null) {
            const st = String(row[sc]);
            const code = () => String(10 + ((Math.random() * 89) | 0));
            if (nv >= c.alert && !st.startsWith("alert")) this.update(row, sc, `alert:H${code()}`);
            else if (nv < c.alert - 0.04 && st.startsWith("alert")) this.update(row, sc, "ok:OK");
            else if (Math.random() < 0.04 && !st.startsWith("alert")) this.update(row, sc, st.startsWith("warn") ? "ok:OK" : `warn:W${code()}`);
          }
        } else if (Array.isArray(v) && c.type === "spark") {
          const s = [...(v as number[]).slice(1), Math.max(0, Math.min(1, (v as number[])[v.length - 1] + (Math.random() - 0.5) * 0.25))];
          this.update(row, c.key, s);
        }
      }
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
    this.stopPulse?.();
    this.sized?.disconnect();
    this.sized = null;
    this.seen = [];
    this.seenStale = true;
  }
}

function isNum(c: Column) {
  return c.type === "num" || c.type === "delta" || c.type === "seg" || c.type === "spark" || c.type === "comb" || c.type === "dots";
}

function cmp(a: unknown, b: unknown) {
  if (Array.isArray(a) && Array.isArray(b)) return (a[a.length - 1] as number) - (b[b.length - 1] as number);
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

/** Orders status values by severity, then by the number in their code. */
function cmpStatus(a: unknown, b: unknown) {
  const [sa, ca = ""] = String(a).split(":"), [sb, cb = ""] = String(b).split(":");
  const num = (c: string) => Number(c.replace(/\D/g, "")) || 0;
  return (SEVERITY[sa] ?? -1) - (SEVERITY[sb] ?? -1) || num(ca) - num(cb);
}

/** Writes `v` into `td`. A cell that already shows a value of the same type changes in place, so it can animate. */
function fill(td: HTMLTableCellElement, c: Column, v: unknown, range?: [number, number]) {
  const t = c.type || "text";
  const cls = `is-${t}${isNum(c) ? " is-num" : ""}`;
  const same = td.dataset.type === t;
  td.dataset.type = t;
  if (t === "num") {
    const n = v as number;
    let val = td.firstElementChild as HTMLElement | null;
    if (!same || !val) {
      td.className = cls;
      td.replaceChildren((val = el("span", "v")));
      if (c.unit) td.append(el("span", "u", c.unit));
    }
    countTo(val, n, (x) => fmt(x, c.decimals ?? 0));
    if (c.bar && range) {
      td.classList.add("has-bar");
      td.style.setProperty("--bar", String(Math.max(0.02, Math.min(1, (n - range[0]) / (range[1] - range[0] || 1))).toFixed(3)));
    }
  } else if (t === "delta") {
    const n = v as number;
    td.className = `${cls} ${Math.abs(n) < 0.05 ? "is-flat" : n > 0 ? "is-up" : "is-down"}`;
    const ar = Math.abs(n) < 0.05 ? "–" : n > 0 ? "▲" : "▼";
    if (!same || td.childElementCount !== 1) td.replaceChildren(el("span", "ar"), "");
    setText(td.firstElementChild!, ar);
    td.lastChild!.textContent = ` ${signed(n, c.decimals ?? 1)}`;
  } else if (t === "seg") {
    td.className = cls;
    seg(td, c, v as number, same);
  } else if (t === "spark") {
    td.className = cls;
    td.replaceChildren(sparkSvg(v as number[]));
  } else if (t === "comb") {
    td.className = cls;
    td.replaceChildren(combSvg(v as number[]));
  } else if (t === "dots") {
    td.className = cls;
    const box = el("span", "ax-cell-dots");
    for (const k of v as number[]) {
      const d = el("i");
      d.style.opacity = String(0.15 + 0.85 * Math.max(0, Math.min(1, k)));
      box.append(d);
    }
    td.replaceChildren(box);
  } else if (t === "status") {
    td.className = cls;
    const [s, code] = String(v).split(":");
    const wrap = el("span", "ax-cell-status");
    wrap.setAttribute("tone", STATUS[s] || "text");
    const pip = document.createElement("ax-pip");
    if (s === "idle") pip.setAttribute("state", "off");
    wrap.append(pip, el("span", "", (code || s).toUpperCase()));
    wrap.style.color = "var(--ax-tone)";
    td.replaceChildren(wrap);
  } else {
    td.className = cls;
    td.textContent = String(v ?? "");
  }
}

/** A ten-cell meter. On a change, the newly lit cells light one after another from the old level, as `ax-seg` does. */
function seg(td: HTMLTableCellElement, c: Column, v: number, same: boolean) {
  const n = 10;
  const lit = Math.round(v * n);
  let box = td.firstElementChild as HTMLElement | null;
  if (!same || !box) {
    box = el("span", "ax-cell-seg");
    for (let i = 0; i < n; i++) box.append(el("i"));
    td.replaceChildren(box);
  }
  const prev = box.dataset.lit == null ? lit : Number(box.dataset.lit);
  if (box.dataset.lit === String(lit)) return;
  box.dataset.lit = String(lit);
  Array.from(box.children as HTMLCollectionOf<HTMLElement>).forEach((cell, i) => {
    const k = (i + 0.5) / n;
    let cl = i < lit ? (k >= (c.alert ?? 2) ? "alert" : k >= (c.warn ?? 2) ? "warn" : "on") : "";
    if (i < lit && i >= prev) {
      cl += " in";
      cell.style.animationDelay = `${(i - prev) * 28}ms`;
    }
    if (i === lit - 1) cl += " cap";
    cell.className = cl;
  });
}

/**
 * A comb of thin bars, one per bin, at the square root of each bin's share of the tallest, so a narrow spread reads
 * as one spike and a wide one as a ragged run. The tallest bin carries a bright cap.
 */
function combSvg(bins: number[]) {
  const ns = "http://www.w3.org/2000/svg";
  const sv = document.createElementNS(ns, "svg");
  sv.setAttribute("class", "ax-cell-comb");
  sv.setAttribute("viewBox", `0 0 ${bins.length * 3} 12`);
  sv.setAttribute("preserveAspectRatio", "none");
  const hi = Math.max(1e-9, ...bins), top = bins.indexOf(hi);
  bins.forEach((v, i) => {
    if (v <= 0) return;
    const h = Math.max(1, Math.sqrt(v / hi) * 11);
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("x", String(i * 3));
    r.setAttribute("y", String(12 - h));
    r.setAttribute("width", "2");
    r.setAttribute("height", String(h));
    if (i === top) r.setAttribute("class", "top");
    sv.append(r);
  });
  return sv;
}

function sparkSvg(s: number[]) {
  const ns = "http://www.w3.org/2000/svg";
  const sv = document.createElementNS(ns, "svg");
  sv.setAttribute("class", "ax-cell-spark");
  sv.setAttribute("viewBox", "0 0 64 12");
  sv.setAttribute("preserveAspectRatio", "none");
  const n = s.length;
  const lo = Math.min(...s), hi = Math.max(...s);
  const y = (v: number) => 11 - ((v - lo) / (hi - lo || 1)) * 10;
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", s.map((v, i) => `${i ? "L" : "M"}${((i / (n - 1)) * 62).toFixed(1)} ${y(v).toFixed(1)}`).join(""));
  const hl = p.cloneNode() as SVGPathElement;
  hl.setAttribute("class", "hl");
  hl.setAttribute("pathLength", "100");
  const dot = document.createElementNS(ns, "circle");
  dot.setAttribute("cx", "62");
  dot.setAttribute("cy", y(s[n - 1]).toFixed(1));
  dot.setAttribute("r", "1.3");
  sv.append(p, hl, dot);
  return sv;
}
