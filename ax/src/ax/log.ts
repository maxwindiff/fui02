import { AxElement, el, every, pad, seeded } from "./core";

const LEVELS: [string, string][] = [
  ["INFO", "s1"],
  ["INFO", "s1"],
  ["INFO", "s1"],
  ["SYNC", "ok"],
  ["WARN", "warn"],
  ["CRIT", "alert"],
];
const MSGS = [
  "Ingest batch committed",
  "Schema drift on column ts_utc",
  "Replica lag above threshold",
  "Query plan cached",
  "Partition 0x2F compacted",
  "Anomaly score 0.91 on CH-07",
  "Window closed, 4,096 rows",
  "Retry 2/3 upstream feed",
  "Checksum verified",
  "Outlier clipped at p99.5",
  "Join skew on key region_id",
  "Snapshot exported",
];

/** An event stream: time, level, code and message per row. With `live`, new events arrive at the top. */
export class AxLog extends AxElement {
  private r = seeded(11);
  private t = 0;
  private stop: (() => void) | null = null;

  protected init() {
    const n = this.num("lines", 12);
    this.t = 14 * 3600 + 22 * 60;
    const rows: HTMLElement[] = [];
    for (let i = 0; i < n; i++) rows.push(this.row(false));
    this.append(...rows.reverse());
  }

  private row(fresh: boolean) {
    const [lv, tone] = LEVELS[(this.r() * LEVELS.length) | 0];
    this.t += 1 + this.r() * 9;
    const t = this.t;
    const row = el("div", `ax-log__row${fresh ? " is-new" : ""}`);
    row.setAttribute("tone", tone);
    row.append(
      el("span", "ax-log__t", `${pad(Math.floor(t / 3600) % 24, 2)}:${pad(Math.floor(t / 60) % 60, 2)}:${pad(Math.floor(t % 60), 2)}`),
      el("span", "ax-log__lv", lv),
      el("span", "ax-log__code", `E${pad(Math.floor(this.r() * 9999), 4)}`),
      el("span", "ax-log__msg", MSGS[(this.r() * MSGS.length) | 0]),
    );
    return row;
  }

  protected connected() {
    if (!this.hasAttribute("live")) return;
    this.stop = every(this.num("period", 1.4), () => {
      this.prepend(this.row(true));
      while (this.children.length > this.num("lines", 12)) this.lastElementChild!.remove();
    }, 0.7);
  }

  protected disconnected() {
    this.stop?.();
  }
}
