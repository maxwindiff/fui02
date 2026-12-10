import { AxElement, el, every, fmt, signed, type Listener, type ListenOpts, keys } from "./core";

export type ColType = "id" | "text" | "num" | "delta" | "seg" | "spark" | "status";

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
  /** For sample tables: how far a num column may move per update, as a share of its value. */
  jitter?: number;
}

export type Row = Record<string, unknown>;

const STATUS: Record<string, string> = { ok: "ok", warn: "warn", alert: "alert", idle: "text", info: "s1" };

/** Fires `select` with the clicked row, or null when the selection clears. */
export interface AxTable {
  addEventListener(type: "select", fn: Listener<AxTable, CustomEvent<Row | null>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxTable, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * A dense data grid. Set `columns` and `rows`; click a header to sort and a row to select it. With `sample` and
 * `live`, a random visible row changes its `jitter` columns every few hundred milliseconds and the changed cells
 * flash once.
 */
export class AxTable extends AxElement {
  private cols: Column[] = [];
  private data: Row[] = [];
  private view: Row[] = [];
  private sortKey = "";
  private asc = false;
  private sel: Row | null = null;
  private pred: ((r: Row) => boolean) | null = null;
  private tbody!: HTMLTableSectionElement;
  private thead!: HTMLTableSectionElement;
  private trs = new Map<Row, HTMLTableRowElement>();
  private stop: (() => void) | null = null;
  /** Called for each rendered row, so an app can add classes or attributes that survive sorting and filtering. */
  decorate: ((row: Row, tr: HTMLTableRowElement) => void) | null = null;

  protected init() {
    const t = el("table", "ax-tbl");
    this.thead = t.createTHead();
    this.tbody = t.createTBody();
    this.append(t);
    this.tbody.addEventListener("click", (e) => {
      const tr = (e.target as Element).closest("tr");
      const row = tr && this.view[tr.sectionRowIndex];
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

  redecorate() {
    if (this.decorate) for (const [r, tr] of this.trs) this.decorate(r, tr);
  }

  get visible() {
    return this.view.length;
  }

  filter(pred: ((r: Row) => boolean) | null) {
    this.pred = pred;
    this.renderBody();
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
    this.renderBody();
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
      v.sort((a, b) => cmp(a[k], b[k]) * dir);
    }
    this.view = v;
    this.tbody.innerHTML = "";
    this.trs.clear();
    const frag = document.createDocumentFragment();
    for (const r of v) {
      const tr = document.createElement("tr");
      for (const c of this.cols) tr.append(this.cell(c, r[c.key]));
      if (r === this.sel) tr.classList.add("is-sel");
      this.decorate?.(r, tr);
      this.trs.set(r, tr);
      frag.append(tr);
    }
    this.tbody.append(frag);
  }

  private cell(c: Column, v: unknown): HTMLTableCellElement {
    const td = document.createElement("td");
    fill(td, c, v);
    return td;
  }

  /** Sets one value and flashes the cell green or red by the direction of change. */
  update(row: Row, key: string, value: unknown) {
    const prev = row[key];
    row[key] = value;
    const tr = this.trs.get(row);
    const ci = this.cols.findIndex((c) => c.key === key);
    if (!tr || ci < 0) return;
    const td = tr.cells[ci];
    fill(td, this.cols[ci], value);
    if (typeof value === "number" && typeof prev === "number" && value !== prev && this.cols[ci].type !== "delta") {
      td.classList.remove("is-tick-up", "is-tick-down");
      void td.offsetWidth;
      td.classList.add(value > prev ? "is-tick-up" : "is-tick-down");
    }
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop = every(this.num("period", 0.35), () => {
      if (!this.view.length) return;
      const row = this.view[(Math.random() * Math.min(this.view.length, 40)) | 0];
      for (const c of this.cols) {
        if (!c.jitter) continue;
        const v = row[c.key];
        if (typeof v === "number") {
          const nv = c.type === "seg" ? Math.min(1, Math.max(0, v + (Math.random() - 0.5) * c.jitter)) : v * (1 + (Math.random() - 0.5) * 2 * c.jitter);
          this.update(row, c.key, nv);
          const dk = this.cols.find((d) => d.type === "delta")?.key;
          if (dk && c.type === "num") this.update(row, dk, ((nv - v) / (v || 1)) * 100 + ((row[dk] as number) || 0) * 0.6);
        } else if (Array.isArray(v) && c.type === "spark") {
          const s = [...(v as number[]).slice(1), Math.max(0, Math.min(1, (v as number[])[v.length - 1] + (Math.random() - 0.5) * 0.25))];
          this.update(row, c.key, s);
        }
      }
    }, 0.5);
  }

  protected disconnected() {
    this.stop?.();
  }
}

function isNum(c: Column) {
  return c.type === "num" || c.type === "delta" || c.type === "seg" || c.type === "spark";
}

function cmp(a: unknown, b: unknown) {
  if (Array.isArray(a) && Array.isArray(b)) return (a[a.length - 1] as number) - (b[b.length - 1] as number);
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function fill(td: HTMLTableCellElement, c: Column, v: unknown) {
  const t = c.type || "text";
  td.className = `is-${t}${isNum(c) ? " is-num" : ""}`;
  if (t === "num") {
    td.textContent = fmt(v as number, c.decimals ?? 0);
    if (c.unit) td.append(el("span", "u", c.unit));
  } else if (t === "delta") {
    const n = v as number;
    td.textContent = `${Math.abs(n) < 0.05 ? "–" : n > 0 ? "▲" : "▼"} ${signed(n, c.decimals ?? 1)}`;
    td.classList.add(Math.abs(n) < 0.05 ? "is-flat" : n > 0 ? "is-up" : "is-down");
  } else if (t === "seg") {
    const n = 10;
    const lit = Math.round((v as number) * n);
    const box = el("span", "ax-cell-seg");
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      box.append(el("i", i < lit ? (k >= (c.alert ?? 2) ? "alert" : k >= (c.warn ?? 2) ? "warn" : "on") : ""));
    }
    td.replaceChildren(box);
  } else if (t === "spark") {
    td.replaceChildren(sparkSvg(v as number[]));
  } else if (t === "status") {
    const [s, code] = String(v).split(":");
    const wrap = el("span", "ax-cell-status");
    wrap.setAttribute("tone", STATUS[s] || "text");
    const pip = document.createElement("ax-pip");
    if (s === "idle") pip.setAttribute("state", "off");
    wrap.append(pip, el("span", "", (code || s).toUpperCase()));
    wrap.style.color = "var(--ax-tone)";
    td.replaceChildren(wrap);
  } else {
    td.textContent = String(v ?? "");
  }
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
  const dot = document.createElementNS(ns, "circle");
  dot.setAttribute("cx", "62");
  dot.setAttribute("cy", y(s[n - 1]).toFixed(1));
  dot.setAttribute("r", "1.3");
  sv.append(p, dot);
  return sv;
}
