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

export interface LogEntry {
  /** Clock text such as 14:22:09, or seconds since midnight. */
  time: string | number;
  level: string;
  /** Palette tone for the level, such as `warn` or `alert`. */
  tone: string;
  code: string;
  text: string;
}

/**
 * An event stream: time, level, code and message per row, newest at the top. Set `entries`, or `push()` one entry
 * at a time; the stream keeps `lines` rows. `sample` fills it with generated events, and with `live` new events
 * arrive every `period` seconds.
 */
export class AxLog extends AxElement {
  private r = seeded(11);
  private t = 0;
  private stop: (() => void) | null = null;

  protected init() {
    if (!this.hasAttribute("sample")) return;
    const n = this.num("lines", 12);
    this.t = 14 * 3600 + 22 * 60;
    const rows: LogEntry[] = [];
    for (let i = 0; i < n; i++) rows.push(this.sampleEntry());
    this.entries = rows.reverse();
  }

  get entries(): LogEntry[] {
    return Array.from(this.children, (row) => {
      const [t, lv, code, msg] = Array.from(row.children, (c) => c.textContent ?? "");
      return { time: t, level: lv, tone: row.getAttribute("tone") ?? "s1", code, text: msg };
    });
  }

  /** Replaces the rows, newest first. */
  set entries(list: LogEntry[]) {
    this.replaceChildren(...list.map((e) => this.row(e, false)));
  }

  /** Adds `entry` at the top and drops rows past `lines`. */
  push(entry: LogEntry) {
    this.prepend(this.row(entry, true));
    while (this.children.length > this.num("lines", 12)) this.lastElementChild!.remove();
  }

  private sampleEntry(): LogEntry {
    const [level, tone] = LEVELS[(this.r() * LEVELS.length) | 0];
    this.t += 1 + this.r() * 9;
    return { time: this.t, level, tone, code: `E${pad(Math.floor(this.r() * 9999), 4)}`, text: MSGS[(this.r() * MSGS.length) | 0] };
  }

  private row(e: LogEntry, fresh: boolean) {
    const t = e.time;
    const row = el("div", `ax-log__row${fresh ? " is-new" : ""}`);
    row.setAttribute("tone", e.tone);
    row.append(
      el("span", "ax-log__t", typeof t === "string" ? t : `${pad(Math.floor(t / 3600) % 24, 2)}:${pad(Math.floor(t / 60) % 60, 2)}:${pad(Math.floor(t % 60), 2)}`),
      el("span", "ax-log__lv", e.level),
      el("span", "ax-log__code", e.code),
      el("span", "ax-log__msg", e.text),
    );
    return row;
  }

  protected connected() {
    if (!this.hasAttribute("live") || !this.hasAttribute("sample")) return;
    this.stop = every(this.num("period", 1.4), () => this.push(this.sampleEntry()), 0.7);
  }

  protected disconnected() {
    this.stop?.();
  }
}
