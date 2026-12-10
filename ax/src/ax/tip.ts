import { el } from "./core";
import { decode } from "./motion";

type Side = "left" | "right" | "top" | "bottom";

const DELAY = 320;
const GAP = 10;

let tip: HTMLElement | null = null;
let lead: HTMLElement | null = null;
let target: HTMLElement | null = null;
let timer = 0;

function ensure() {
  if (!tip) {
    tip = el("div", "ax-tip");
    tip.id = "ax-tip";
    tip.setAttribute("role", "tooltip");
    lead = el("i", "ax-tip__lead");
  }
  return tip;
}

function titleOf(t: HTMLElement) {
  return t.getAttribute("tip-title") ?? t.getAttribute("label") ?? (t.textContent || "").trim().split(/\s+/)[0] ?? "";
}

function place(t: HTMLElement) {
  const box = ensure();
  const host = (t.closest("ax-screen") as HTMLElement | null) ?? document.body;
  if (box.parentElement !== host) host.append(box, lead!);
  box.innerHTML = "";
  const head = el("div", "ax-tip__title");
  head.append(el("span", "", titleOf(t)));
  const code = t.getAttribute("tip-code");
  const codeEl = el("span", "ax-tip__code");
  if (code) head.append(codeEl);
  box.append(head, el("div", "ax-tip__body", t.getAttribute("tip") || ""));
  box.classList.remove("is-on");
  box.style.left = box.style.top = "0px";

  const r = t.getBoundingClientRect();
  const hr = host === document.body ? new DOMRect(0, 0, innerWidth, innerHeight) : host.getBoundingClientRect();
  const bw = box.offsetWidth, bh = box.offsetHeight;
  const pref = (t.closest("[tip-at]")?.getAttribute("tip-at") as Side) || "bottom";
  const fits: Record<Side, boolean> = {
    left: r.left - hr.left - GAP - bw > 4,
    right: hr.right - r.right - GAP - bw > 4,
    top: r.top - hr.top - GAP - bh > 4,
    bottom: hr.bottom - r.bottom - GAP - bh > 4,
  };
  const order: Side[] = [pref, ...(["bottom", "top", "left", "right"] as Side[]).filter((s) => s !== pref)];
  const side = order.find((s) => fits[s]) ?? pref;
  let x: number, y: number;
  if (side === "left" || side === "right") {
    x = side === "left" ? r.left - GAP - bw : r.right + GAP;
    y = r.top + r.height / 2 - bh / 2;
  } else {
    x = r.left + r.width / 2 - bw / 2;
    y = side === "top" ? r.top - GAP - bh : r.bottom + GAP;
  }
  x = Math.min(Math.max(x, hr.left + 4), hr.right - bw - 4) - hr.left;
  y = Math.min(Math.max(y, hr.top + 4), hr.bottom - bh - 4) - hr.top;
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  box.dataset.side = side;
  // the leader spans the gap between the target and the tooltip, on the target's side
  const ln = lead!;
  const v = side === "top" || side === "bottom";
  const cx = Math.min(Math.max(r.left + r.width / 2 - hr.left, x + 6), x + bw - 6);
  const cy = Math.min(Math.max(r.top + r.height / 2 - hr.top, y + 6), y + bh - 6);
  ln.className = `ax-tip__lead${v ? " is-v" : ""}`;
  ln.style.transformOrigin = side === "bottom" ? "50% 0" : side === "top" ? "50% 100%" : side === "right" ? "0 50%" : "100% 50%";
  ln.style.left = `${v ? cx : side === "right" ? x - GAP : x + bw}px`;
  ln.style.top = `${!v ? cy : side === "bottom" ? y - GAP : y + bh}px`;
  ln.style.width = v ? "1px" : `${GAP}px`;
  ln.style.height = v ? `${GAP}px` : "1px";
  void box.offsetWidth;
  box.classList.add("is-on");
  ln.classList.add("is-on");
  if (code) {
    codeEl.textContent = code;
    setTimeout(() => box.classList.contains("is-on") && (codeEl.textContent = "", decode(codeEl, code)), 140);
  }
  t.setAttribute("aria-describedby", box.id);
}

function hide() {
  clearTimeout(timer);
  target?.removeAttribute("aria-describedby");
  target = null;
  tip?.classList.remove("is-on");
  lead?.classList.remove("is-on");
}

function arm(t: HTMLElement, delay: number) {
  if (t === target) return;
  hide();
  target = t;
  timer = window.setTimeout(() => target === t && t.isConnected && place(t), delay);
}

let installed = false;

/** Shows a styled tooltip for any element with a `tip` attribute. `tip-at` on the element or an ancestor picks the preferred side. */
export function installTips() {
  if (installed) return;
  installed = true;
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    const t = (e.target as Element).closest?.<HTMLElement>("[tip]");
    if (t) arm(t, DELAY);
    else if (target) hide();
  });
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide());
  document.addEventListener("focusin", (e) => {
    const t = (e.target as Element).closest?.<HTMLElement>("[tip]");
    if (t && t.matches(":focus-visible")) arm(t, 0);
  });
  document.addEventListener("focusout", (e) => {
    if (e.target === target) hide();
  });
  window.addEventListener("blur", hide);
}
