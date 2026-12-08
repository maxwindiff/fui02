import { AxElement, el, onData, scramble, setText, store } from "../ax";
import { hub, type Finding } from "./hub";

/**
 * A job is a generator over the app's data. It yields its progress between 0 and 1 after each chunk of work and
 * returns its findings. The runner advances the running job on the data clock for a few milliseconds per tick,
 * and holds each job on screen for at least `min` seconds, so the queue reads as work in progress.
 */
export interface Job {
  id: string;
  label: string;
  /** The inputs the job reads, shown as a lineage chain under the job. */
  reads: string;
  min?: number;
  run: () => Generator<number, Finding[], void>;
}

interface Slot {
  job: Job;
  state: "queued" | "running" | "done";
  p: number;
  t: number;
  n: number;
  it?: Generator<number, Finding[], void>;
  row?: HTMLElement;
}

export class AxAnalyst extends AxElement {
  private slots: Slot[] = [];
  private queueEl!: HTMLElement;
  private listEl!: HTMLElement;
  private cards = new Map<string, HTMLElement>();
  private stopClock?: () => void;

  protected init() {
    this.queueEl = el("div", "an-queue");
    this.listEl = el("div", "an-list");
    this.append(this.queueEl, this.listEl);
    hub.addEventListener("finding", (e) => this.card((e as CustomEvent<Finding>).detail));
    hub.addEventListener("findings-reset", () => {
      this.cards.clear();
      this.listEl.replaceChildren();
    });
    hub.addEventListener("change", () => {
      for (const [id, c] of this.cards) c.classList.toggle("is-open", hub.inspect?.id === id);
    });
  }

  protected connected() {
    this.stopClock = onData((dt) => this.tick(dt));
  }

  protected disconnected() {
    this.stopClock?.();
  }

  /** Queues jobs. A job already in the queue starts over, which is how an app rescans after new data arrives. */
  submit(jobs: Job[]) {
    for (const job of jobs) {
      const old = this.slots.find((s) => s.job.id === job.id);
      if (old) {
        old.job = job;
        old.state = "queued";
        old.p = 0;
        old.t = 0;
        old.it = undefined;
        this.slots.splice(this.slots.indexOf(old), 1);
        this.slots.push(old);
      } else this.slots.push({ job, state: "queued", p: 0, t: 0, n: 0 });
    }
    this.paint();
  }

  get busy() {
    return this.slots.some((s) => s.state !== "done");
  }

  private tick(dt: number) {
    const s = this.slots.find((x) => x.state !== "done");
    if (!s) return;
    if (s.state === "queued") {
      s.state = "running";
      s.it = s.job.run();
      s.t = 0;
    }
    s.t += dt / Math.max(0.1, store.s.speed);
    const t0 = performance.now();
    let done: Finding[] | null = null;
    while (performance.now() - t0 < 6) {
      const r = s.it!.next();
      if (r.done) {
        done = r.value;
        s.p = 1;
        break;
      }
      s.p = r.value;
    }
    const min = s.job.min ?? 0.8;
    const shown = Math.min(s.p, s.t / min);
    if (done && s.t >= min) {
      s.state = "done";
      s.n++;
      for (const f of done) hub.addFinding(f);
      (s as any).count = done.length;
    } else if (done) {
      s.it = (function* () {
        return done!;
      })();
    }
    this.paintRow(s, done && s.state === "done" ? 1 : shown);
  }

  private paint() {
    this.queueEl.replaceChildren();
    for (const s of this.slots) {
      s.row = el("div", "an-job");
      s.row.append(el("span", "an-job__pip"), el("span", "an-job__label", s.job.label), el("span", "an-job__state"), el("span", "an-job__bar"), el("span", "an-job__reads", s.job.reads));
      this.queueEl.append(s.row);
      this.paintRow(s, s.state === "done" ? 1 : s.p);
    }
  }

  private paintRow(s: Slot, p: number) {
    const row = s.row;
    if (!row) return;
    row.dataset.state = s.state;
    const state = row.querySelector(".an-job__state")!;
    const count = (s as any).count as number | undefined;
    setText(state, s.state === "done" ? (count ? `${count} FOUND` : "CLEAR") : s.state === "running" ? `${Math.round(p * 100)}%` : "QUEUED");
    (row.querySelector(".an-job__bar") as HTMLElement).style.setProperty("--p", String(p));
  }

  private card(f: Finding) {
    let c = this.cards.get(f.id);
    const fresh = !c;
    if (!c) {
      c = el("div", "an-card");
      c.tabIndex = 0;
      c.addEventListener("pointerenter", () => hub.open(f.id === hub.inspect?.id ? hub.inspect : this.find(f.id)));
      c.addEventListener("pointerleave", () => {
        if (!c!.classList.contains("is-pinned")) hub.open(null);
      });
      c.addEventListener("click", () => {
        const pin = !c!.classList.contains("is-pinned");
        for (const o of this.cards.values()) o.classList.remove("is-pinned");
        c!.classList.toggle("is-pinned", pin);
        hub.open(pin ? this.find(f.id) : null);
        if (pin) hub.select(this.find(f.id)?.evidence ?? []);
      });
      this.cards.set(f.id, c);
      this.listEl.prepend(c);
    }
    c.dataset.sev = f.severity;
    c.replaceChildren();
    const head = el("div", "an-card__head");
    const title = el("span", "an-card__title", f.title);
    head.append(el("span", "an-card__sev", f.severity === "alert" ? "ALERT" : f.severity === "warn" ? "WARN" : "NOTE"), title, el("span", "an-card__metric", f.metric ?? ""));
    const foot = el("div", "an-card__foot");
    const conf = el("span", "an-card__conf");
    conf.style.setProperty("--p", String(f.confidence));
    foot.append(el("span", "", `CONF ${Math.round(f.confidence * 100)}`), conf, el("span", "", `${f.evidence.length} REF`), el("span", "an-card__job", f.job.toUpperCase()));
    c.append(head, el("div", "an-card__detail", f.detail), foot);
    if (fresh) {
      c.classList.add("is-new");
      scramble(title, f.title, 320);
      setTimeout(() => c!.classList.remove("is-new"), 900);
    }
  }

  private find(id: string) {
    return hub.findings.find((f) => f.id === id) ?? null;
  }

  /** The point on a finding's card where link lines start. */
  cardPoint(id: string) {
    const c = this.cards.get(id);
    if (!c) return null;
    const r = c.getBoundingClientRect();
    if (!r.width) return null;
    return { x: r.left, y: r.top + Math.min(r.height / 2, 12) };
  }
}
