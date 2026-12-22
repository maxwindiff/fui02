import { AxCanvas, AxElement, DIALECTS, alpha, ease, el, onData, reducedMotion, revealEase, setText, storeOf, theme, type Listener, type ListenOpts, type Theme } from "./core";
import { unfold } from "./layout";
import { hub, SEV_RANK, TRACE, type Finding, type Severity } from "./hub";

export function sevTone(th: Theme, s: Severity) {
  return s === "alert" ? th.alert : s === "warn" ? th.warn : th.accent;
}

/** Marks a cell that a finding cites with a severity-colored corner. */
export function cornerMark(g: CanvasRenderingContext2D, th: Theme, x: number, y: number, w: number, sev: Severity, size = 5) {
  g.fillStyle = sevTone(th, sev);
  g.beginPath();
  g.moveTo(x + w - size, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + size);
  g.closePath();
  g.fill();
}

/** Shows a record's mark on a table row: a severity color and its notes after the first cell. */
export function markRow(tr: HTMLTableRowElement, id: string) {
  const mk = hub.mark(id);
  if (mk) tr.dataset.sev = mk.sev;
  else delete tr.dataset.sev;
  const td = tr.cells[0];
  if (!td) return;
  if (mk?.notes.length) td.dataset.note = mk.notes.join(" ");
  else delete td.dataset.note;
}

/** Draws a short note as a small severity-colored tag with a dark backing, so it stays legible over plots. */
export function noteTag(g: CanvasRenderingContext2D, th: Theme, text: string, x: number, y: number, sev: Severity, align: "left" | "right" = "left", strong = false) {
  g.save();
  const k = theme().scale;
  g.font = `600 ${7 * k}px ${theme().mono}`;
  const w = g.measureText(text).width + 6;
  const h = Math.round(10 * k);
  const x0 = align === "right" ? x - w : x;
  const tone = sevTone(th, sev);
  g.fillStyle = alpha(th.void, 0.85);
  g.fillRect(x0, y - h / 2, w, h);
  g.fillStyle = alpha(tone, strong ? 0.35 : 0.16);
  g.fillRect(x0, y - h / 2, w, h);
  g.fillStyle = tone;
  g.fillRect(x0, y - h / 2, 1.5, h);
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText(text, x0 + 3.5, y + 0.5);
  g.restore();
}

/**
 * A rule is a generator over the app's data. It yields its progress between 0 and 1 after each chunk of work and
 * returns its findings.
 */
export interface Job {
  id: string;
  label: string;
  run: () => Generator<number, Finding[], void>;
}

/**
 * Runs an app's rules in the background on the data clock, a few milliseconds per tick, and posts what they find
 * to the hub. Submitting a rule that is already queued starts it over, which is how an app rescans after new data
 * arrives.
 */
export class Analyzer {
  private queue: { job: Job; it?: Generator<number, Finding[], void> }[] = [];
  private stopClock = onData(() => this.tick());
  readonly rules = new Set<string>();

  submit(jobs: Job[]) {
    for (const job of jobs) {
      this.rules.add(job.id);
      this.queue = this.queue.filter((q) => q.job.id !== job.id);
      this.queue.push({ job });
    }
  }

  get busy() {
    return this.queue.length > 0;
  }

  stop() {
    this.stopClock();
    this.queue = [];
  }

  private tick() {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < 6) {
      const q = this.queue[0];
      q.it ??= q.job.run();
      const r = q.it.next();
      if (!r.done) continue;
      this.queue.shift();
      for (const f of r.value) hub.addFinding(f);
    }
  }
}

const GLYPH = { alert: "is-alert", warn: "is-warn", info: "is-info" } as const;

/** Fires `counts` with the number of findings at each severity after every repaint, and `pin` with the finding a
 * click or key pins, or null when it unpins. */
export interface AxIssues {
  addEventListener(type: "counts", fn: Listener<AxIssues, CustomEvent<Record<Severity, number>>>, o?: ListenOpts): void;
  addEventListener(type: "pin", fn: Listener<AxIssues, CustomEvent<Finding | null>>, o?: ListenOpts): void;
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: Listener<AxIssues, HTMLElementEventMap[K]>, o?: ListenOpts): void;
  addEventListener(type: string, fn: EventListenerOrEventListenerObject, o?: ListenOpts): void;
}

/**
 * A compact list of findings, one row each: a severity glyph, the title, the headline number and the location.
 * Hovering a row lights its evidence in every view. Clicking a row pins it, selects its evidence, brings the
 * focus record into view and expands the row to its facts. The arrow keys move the pin.
 */
export class AxIssues extends AxElement {
  private listEl!: HTMLElement;
  private rows = new Map<string, HTMLElement>();
  private pinned: string | null = null;
  private opened: string | null = null;
  private off: (() => void)[] = [];
  /** Diagram painters keyed by a finding's `art`. */
  painters: Record<string, ArtPainter> = {};
  private glyphs = new Map<string, AxIssueArt>();
  private hovered: string | null = null;

  protected init() {
    this.listEl = el("div", "ax-issues__list");
    this.append(this.listEl);
    this.tabIndex = 0;
    this.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const ids = this.order().map((f) => f.id);
      const i = this.pinned ? ids.indexOf(this.pinned) : -1;
      const next = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) this.pin(next);
    });
  }

  protected connected() {
    const on = (type: string, fn: () => void) => {
      hub.addEventListener(type, fn);
      this.off.push(() => hub.removeEventListener(type, fn));
    };
    on("finding", () => this.paint());
    on("findings-reset", () => {
      this.pinned = null;
      this.paint();
    });
    on("change", () => {
      if (this.pinned && hub.inspect?.id !== this.pinned && !hub.inspect) this.pinned = null;
      for (const [id, r] of this.rows) {
        r.classList.toggle("is-open", hub.inspect?.id === id);
        r.classList.toggle("is-pinned", this.pinned === id);
      }
    });
    this.paint();
  }

  protected disconnected() {
    for (const f of this.off) f();
    this.off = [];
  }

  /** The point on a finding's row where link lines start. */
  rowPoint(id: string) {
    const r = this.rows.get(id);
    if (!r) return null;
    const b = r.getBoundingClientRect();
    const list = this.listEl.getBoundingClientRect();
    if (!b.width || b.top < list.top - 2 || b.top > list.bottom) return null;
    const line = r.firstElementChild?.getBoundingClientRect();
    return { x: b.left + 4, y: line ? line.top + line.height / 2 : b.top + 9 };
  }

  private order() {
    return hub.findings.map((f, i) => [f, i] as const).sort((a, b) => SEV_RANK[b[0].severity] - SEV_RANK[a[0].severity] || a[1] - b[1]).map(([f]) => f);
  }

  private pin(id: string | null) {
    this.pinned = id;
    this.opened = id;
    const f = id ? hub.findings.find((x) => x.id === id) ?? null : null;
    hub.open(f);
    hub.select(f?.evidence ?? []);
    this.paint();
    const row = id ? this.rows.get(id) : null;
    // the row only has its full height once it has opened
    if (row) Promise.allSettled(row.getAnimations().map((a) => a.finished)).then(() => this.pinned === id && row.scrollIntoView({ block: "nearest", behavior: reducedMotion.matches ? "auto" : "smooth" }));
    this.dispatchEvent(new CustomEvent("pin", { detail: f }));
  }

  /** Redraws the open diagram, for painters that show the state of a view, such as a playhead. */
  redrawArt() {
    for (const a of this.glyphs.values()) if (a.open) a.invalidate();
  }

  private glyphFor(row: HTMLElement, f: Finding) {
    const p = f.art ? this.painters[f.art] : undefined;
    if (!p) return this.glyphs.delete(f.id), null;
    let a = this.glyphs.get(f.id);
    if (!a || !row.contains(a)) this.glyphs.set(f.id, (a = artEl("ax-issues__mark")));
    a.set(p, f);
    return a;
  }

  private paint() {
    const fs = this.order();
    const keep = new Set(fs.map((f) => f.id));
    for (const [id, r] of this.rows) if (!keep.has(id)) (r.remove(), this.rows.delete(id));
    let prev: HTMLElement | null = null;
    for (const f of fs) {
      let r = this.rows.get(f.id);
      const fresh = !r;
      if (!r) {
        r = el("div", "ax-issues__row");
        const id = f.id;
        r.addEventListener("pointerenter", () => {
          this.hovered = id;
          if (!this.pinned) hub.open(hub.findings.find((x) => x.id === id) ?? null, true);
          const a = this.glyphs.get(id);
          if (a?.open) a.loop(true);
          else a?.play(GLYPH_MS, 3);
        });
        r.addEventListener("pointerleave", () => {
          this.hovered = null;
          this.glyphs.get(id)?.loop(false);
          if (!this.pinned) hub.open(null);
        });
        r.addEventListener("click", () => this.pin(this.pinned === id ? null : id));
        this.rows.set(id, r);
      }
      r.dataset.sev = f.severity;
      r.classList.toggle("is-pinned", this.pinned === f.id);
      r.classList.toggle("is-open", hub.inspect?.id === f.id);
      const line = el("div", "ax-issues__line");
      // a glyph draws the location itself, in place of the text column
      const glyph = this.glyphFor(r, f);
      const open = this.pinned === f.id;
      // the row's height follows the glyph as it opens into the diagram or closes back
      const turn = !!glyph && glyph.open !== open && !fresh && !reducedMotion.matches;
      const h0 = turn ? r.offsetHeight : 0;
      const slot = el("span", "ax-issues__slot");
      let spot: HTMLElement | null = null;
      r.classList.toggle("has-art", !!glyph);
      line.classList.toggle("has-art", !!glyph);
      line.append(el("span", `ax-issues__glyph ${GLYPH[f.severity]}`), el("span", "ax-issues__title", f.title), el("span", "ax-issues__metric", f.metric ?? ""));
      if (!glyph || this.hasAttribute("wide")) line.append(el("span", "ax-issues__where", f.where ?? ""));
      if (glyph) line.append(slot);
      const parts: HTMLElement[] = [line];
      if (open) {
        const facts = el("div", "ax-issues__facts");
        for (const [k, v] of f.facts) {
          const kv = el("div", "ax-issues__kv");
          kv.append(el("span", "ax-issues__k", k), el("span", "ax-issues__v", v));
          facts.append(kv);
        }
        const kv = el("div", "ax-issues__kv ax-issues__rule");
        kv.append(el("span", "ax-issues__k", "RULE"), el("span", "ax-issues__v", `${f.job} · ${f.evidence.length} refs`));
        facts.append(kv);
        if (glyph) {
          const box = el("div", "ax-issues__open");
          box.append(facts, (spot = el("div", "ax-issues__art")));
          parts.push(box);
        } else parts.push(facts);
        if (this.opened === f.id) {
          // the facts type in as the first leader's lock lands, and keep their space meanwhile
          const wait = reducedMotion.matches ? 0 : TRACE * DIALECTS[storeOf(this).s.dialect].dur;
          if (wait > 0) facts.style.visibility = "hidden";
          setTimeout(() => {
            facts.style.visibility = "";
            unfold(facts);
          }, wait);
        }
      }
      // the glyph stays in place, so a morph or a hover loop carries on through a repaint
      for (const c of Array.from(r.children)) if (c !== glyph) c.remove();
      r.prepend(...parts);
      if (glyph) {
        if (glyph.parentElement !== r) r.append(glyph);
        glyph.slots = { glyph: slot, open: spot };
        glyph.setOpen(open);
        if (open && this.hovered === f.id) glyph.loop(true);
      }
      if (r.parentElement !== this.listEl || r.previousElementSibling !== prev) prev ? prev.after(r) : this.listEl.prepend(r);
      prev = r;
      if (turn) {
        const h1 = r.offsetHeight, s = storeOf(this).s;
        if (h1 !== h0) r.animate([{ height: `${h0}px` }, { height: `${h1}px` }], { duration: MORPH_MS * DIALECTS[s.dialect].dur, easing: s.dialect === "stepped" ? "steps(6, end)" : REVEAL_EASE });
      }
      if (fresh) {
        r.classList.add("is-new");
        setTimeout(() => r!.classList.remove("is-new"), 700);
      }
    }
    this.opened = null;
    const counts = { alert: 0, warn: 0, info: 0 };
    for (const f of fs) counts[f.severity]++;
    const badge = this.closest("ax-panel")?.querySelector<HTMLElement>("[data-count]");
    if (badge) setText(badge, String(fs.length));
    this.dispatchEvent(new CustomEvent("counts", { detail: counts }));
  }
}

/* finding diagrams ------------------------------------------------------------------------------------------------ */

/**
 * Draws a finding's diagram into `g`, which is `w` by `h` CSS px, cleared, scaled and translated to the diagram's box.
 * `k` runs from 0 to 1 while the diagram draws itself in, and stays at 1 after that. `o` runs from 0, the small glyph
 * on a closed row, to 1, the full diagram of an opened row, and the painter morphs its marks between the two forms
 * while the row opens or closes. A row with a glyph leaves out the `where` column unless the list is `wide`, so the
 * glyph draws the finding's location, such as the trucks it names.
 */
export type ArtPainter = (g: CanvasRenderingContext2D, w: number, h: number, k: number, f: Finding, o: number) => void;

const GLYPH_MS = 300, ART_MS = 650, LOOP_HOLD = 1200, MORPH_MS = 240;
/** `revealEase()` as a CSS easing, for the row's height while the glyph morphs. */
const REVEAL_EASE = "cubic-bezier(0.333, 0.667, 0.667, 1)";

interface Box { x: number; y: number; w: number; h: number }

/**
 * A finding's glyph, which grows into its diagram when the row opens. The canvas covers both the glyph's slot on the
 * row's line and the diagram's slot under it, and the row clips it while closed. A hover plays the painter from 0 to 1,
 * and any other redraw shows 1.
 */
class AxIssueArt extends AxCanvas {
  /** The glyph's slot on the row's line, and the diagram's slot while the row is open. */
  slots: { glyph: HTMLElement; open: HTMLElement | null } | null = null;
  private painter: ArtPainter | null = null;
  private finding: Finding | null = null;
  private t0 = 0;
  private ms = 0;
  private steps = 0;
  private looping = false;
  private again = 0;
  private opened = false;
  /** The open amount when the last morph started, its start time and its length. */
  private o0 = 0;
  private m0 = 0;
  private mms = 0;
  /** The diagram's slot as last measured, which a closing morph returns from after the slot has gone. */
  private spot: Box | null = null;

  protected setup() {
    // the class would make the issues panel count as a canvas panel for the lifted depth background
    this.classList.remove("ax-canvas");
  }

  set(p: ArtPainter, f: Finding) {
    if (p === this.painter && f === this.finding) return;
    this.painter = p;
    this.finding = f;
    this.invalidate();
  }

  get open() {
    return this.opened;
  }

  /** Morphs the glyph into the diagram, or back, over MORPH_MS from where it stands. A closing stops the loop. */
  setOpen(on: boolean) {
    if (on === this.opened) return;
    const now = performance.now();
    this.o0 = this.amount(now);
    this.opened = on;
    this.m0 = now;
    this.mms = reducedMotion.matches || !this.isConnected ? 0 : MORPH_MS * DIALECTS[this.store.s.dialect].dur;
    if (!on) this.loop(false);
    this.invalidate();
  }

  /** How far the glyph has opened into the diagram at `now`, from 0 to 1. */
  private amount(now: number) {
    const to = this.opened ? 1 : 0;
    const u = this.mms ? (now - this.m0) / this.mms : 1;
    return u >= 1 ? to : this.o0 + (to - this.o0) * revealEase(u, this.store.s);
  }

  /**
   * Plays the painter from 0 to 1 over `ms` at the snap dialect. With `steps`, the progress moves in that many jumps,
   * which a glyph too small for a smooth draw-in needs to read as motion.
   */
  play(ms: number, steps = 0) {
    this.steps = steps;
    this.t0 = performance.now();
    this.ms = reducedMotion.matches ? 0 : ms * DIALECTS[this.store.s.dialect].dur;
    this.invalidate();
  }

  /**
   * While `on`, plays the painter over and over, holding on the final frame for LOOP_HOLD ms between plays. The first
   * play waits for a running morph to end. Turning it off lands on the final frame at once.
   */
  loop(on: boolean) {
    if (on === this.looping) return;
    this.looping = on;
    clearTimeout(this.again);
    if (on) {
      const left = this.m0 + this.mms - performance.now();
      if (left > 0) this.again = window.setTimeout(() => this.looping && this.play(ART_MS), left);
      else this.play(ART_MS);
      return;
    }
    this.ms = 0;
    this.invalidate();
  }

  protected disconnected() {
    super.disconnected();
    this.looping = false;
    clearTimeout(this.again);
  }

  protected describe() {
    const f = this.finding;
    return f ? [f.title, f.where].filter(Boolean).join(", ") : "finding";
  }

  /** The box of `node` in the canvas's coordinates. */
  private box(node: HTMLElement): Box {
    const me = this.getBoundingClientRect(), b = node.getBoundingClientRect();
    return { x: b.left - me.left, y: b.top - me.top, w: b.width, h: b.height };
  }

  protected draw() {
    if (!this.painter || !this.finding || !this.slots) return;
    let u = this.ms ? Math.min(1, (this.now - this.t0) / this.ms) : 1;
    if (this.steps) u = Math.ceil(u * this.steps) / this.steps;
    const o = this.amount(this.now);
    const a = this.box(this.slots.glyph);
    if (this.slots.open?.isConnected) this.spot = this.box(this.slots.open);
    const b = this.spot ?? a;
    const m = (p: number, q: number) => p + (q - p) * o;
    const g = this.g;
    g.save();
    g.translate(m(a.x, b.x), m(a.y, b.y));
    this.painter(g, m(a.w, b.w), m(a.h, b.h), this.store.s.dialect === "stepped" ? ease(u, this.store.s) : u, this.finding, o);
    g.restore();
    if (u < 1 || o !== (this.opened ? 1 : 0)) this.invalidate();
    if (u >= 1 && this.ms) {
      this.ms = 0;
      if (this.looping) this.again = window.setTimeout(() => this.looping && this.play(ART_MS), LOOP_HOLD * DIALECTS[this.store.s.dialect].dur);
    }
  }
}

function artEl(cls: string) {
  if (!customElements.get("ax-issue-art")) customElements.define("ax-issue-art", AxIssueArt);
  const a = document.createElement("ax-issue-art") as AxIssueArt;
  a.className = cls;
  return a;
}

/**
 * Puts tabs in a panel's head and shows one body child per tab. Each tab's node joins the panel body, and only the
 * selected one is visible. A tab with `count` gets a badge, which an `ax-issues` inside the panel keeps current.
 */
export function panelTabs(panel: HTMLElement, tabs: { key: string; label: string; node: HTMLElement; count?: boolean }[], start = tabs[0].key) {
  const head = panel.querySelector(":scope > .ax-panel__head")!;
  const body = panel.querySelector<HTMLElement>(":scope > .ax-panel__body")!;
  const bar = el("div", "ax-ptabs");
  bar.dataset.dock = "";
  const btns = new Map<string, HTMLElement>();
  for (const t of tabs) {
    const b = el("span", "ax-ptab");
    b.append(el("span", "", t.label));
    if (t.count) {
      const n = el("b", "ax-ptab__n", "0");
      n.dataset.count = "";
      b.append(n);
    }
    b.addEventListener("click", () => api.select(t.key));
    btns.set(t.key, b);
    bar.append(b);
    body.append(t.node);
  }
  head.querySelector(".ax-panel__title")!.after(bar);
  const api = {
    value: start,
    select(k: string) {
      api.value = k;
      for (const t of tabs) {
        t.node.hidden = t.key !== k;
        btns.get(t.key)!.classList.toggle("is-on", t.key === k);
      }
    },
  };
  api.select(start);
  return api;
}
