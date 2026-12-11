import { el } from "./core";
import { decode } from "./motion";

/** A hover card: a header band with a tone chip and a figure, a title, an optional share bar, key/value rows and an optional roof meter. */
export interface Card {
  tone: string;
  chip: string;
  right: string;
  title: string;
  share?: number;
  rows: [string, string][];
  meter?: number;
}

let box: HTMLElement | null = null;
let leadIn: HTMLElement | null = null;
let owner: object | null = null;
let shown = "";
let timer = 0;

/**
 * Shows `c` next to the client point (`x`, `y`), flipped to stay inside the viewport. The card is a DOM overlay, so
 * a small canvas can show a card larger than itself. `who` is the view showing it, and only that view's
 * `hideCard()` takes it down.
 *
 * A card plays the hover chain: a leader extends from the point toward the card's nearest corner after 80 ms, then
 * the card appears and its values decode. While it shows, a call with the same card only moves it, and a new card
 * writes its values plainly, so a sweep does not flash scrambled digits. A view that places the card itself and draws
 * its own leader passes `lead` false.
 */
export function showCard(who: object, c: Card, x: number, y: number, lead = true) {
  if (!box) {
    box = el("div", "ax-card");
    box.setAttribute("role", "tooltip");
    leadIn = el("i", "ax-card__lead-in");
  }
  const host = document.querySelector("ax-screen") ?? document.body;
  if (box.parentElement !== host) host.append(box, leadIn!);
  owner = who;
  const key = JSON.stringify(c);
  const fresh = !box.classList.contains("is-on");
  if (key !== shown || fresh) {
    shown = key;
    fill(box, c);
    clearTimeout(timer);
    if (fresh) {
      const vals = [...box.querySelectorAll<HTMLElement>(".ax-card__v, .ax-card__right")].map((n) => [n, n.textContent ?? ""] as const);
      timer = window.setTimeout(() => {
        if (shown === key) for (const [n, t] of vals) (n.textContent = ""), decode(n, t, "0123456789");
      }, 150);
    }
  }
  box.classList.add("is-on");
  const hr = host.getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight;
  let bx = x + 14, by = y + 14;
  if (bx + w > innerWidth - 4) bx = x - w - 10;
  if (by + h > innerHeight - 4) by = y - h - 10;
  bx = Math.max(4, bx);
  by = Math.max(4, by);
  box.style.left = `${bx - hr.left}px`;
  box.style.top = `${by - hr.top}px`;
  const cx = bx > x ? bx : bx + w, cy = by > y ? by : by + h;
  const ln = leadIn!;
  if (!lead) return void ln.classList.remove("is-on");
  ln.style.left = `${x - hr.left}px`;
  ln.style.top = `${y - hr.top}px`;
  ln.style.width = `${Math.hypot(cx - x, cy - y)}px`;
  ln.style.rotate = `${Math.atan2(cy - y, cx - x)}rad`;
  ln.classList.add("is-on");
}

function fill(box: HTMLElement, c: Card) {
  box.style.setProperty("--tone", c.tone);
  const head = el("div", "ax-card__head");
  head.append(el("span", "ax-card__chip", c.chip), el("span", "ax-card__right", c.right));
  const parts: HTMLElement[] = [head, el("div", "ax-card__title", c.title)];
  if (c.share != null) {
    const bar = el("div", "ax-card__share");
    const fill = el("i");
    fill.style.width = `${Math.max(0, Math.min(1, c.share)) * 100}%`;
    bar.append(fill);
    parts.push(bar);
  }
  for (const [k, v] of c.rows) {
    const r = el("div", "ax-card__row");
    r.append(el("span", "ax-card__k", k), el("span", "ax-card__lead"), el("span", "ax-card__v", v));
    parts.push(r);
  }
  if (c.meter != null) {
    const m = Math.max(0, Math.min(1, c.meter));
    const r = el("div", "ax-card__row ax-card__meter");
    const cells = el("span", "ax-card__cells");
    const lit = Math.max(m > 0 ? 1 : 0, Math.round(m * 16));
    for (let i = 0; i < 16; i++) cells.append(el("i", i < lit ? (m < 0.1 ? "is-low" : "is-on") : ""));
    r.append(el("span", "ax-card__k", "ROOF"), el("span", "ax-card__lead"), cells, el("span", "ax-card__v", `${m < 0.1 ? (m * 100).toFixed(1) : Math.round(m * 100)}%`));
    parts.push(r);
  }
  box.replaceChildren(...parts);
}

/** Takes the card down whoever shows it, for when the views behind it are replaced. */
export function dropCard() {
  box?.classList.remove("is-on");
  leadIn?.classList.remove("is-on");
  owner = null;
}

export function hideCard(who: object) {
  if (owner !== who || !box) return;
  dropCard();
}
