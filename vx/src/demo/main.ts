import { defineAll, store, bootTree, ticker, pad, PALETTES, type Settings, type VxSlider, type VxToggle, type VxSegment, type VxButton, type VxReadout } from "../vx";
import "./demo.css";

store.apply();
for (const e of document.querySelectorAll<HTMLElement>(".spec > figcaption, .con-head, .con-head__big, .dev__group, .index li, .brand, .rail-bottom > span, .tier, .spectrum-head, .con-eq-lbl, .pips span")) e.dataset.boot = "";
defineAll();

const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector(s) as T;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => Array.from(root.querySelectorAll(s)) as T[];

const app = $("#app");
const sections = $$("section.sec");
const tabs = $$<HTMLLIElement>("#index li");
const order = tabs.map((t) => t.dataset.sec!);

function show(name: string, boot = true) {
  if (!order.includes(name)) name = order[0];
  const tab = tabs.find((t) => t.dataset.sec === name)!;
  for (const t of tabs) {
    const on = t === tab;
    t.classList.toggle("is-on", on);
    t.setAttribute("aria-selected", String(on));
  }
  let target: HTMLElement | null = null;
  for (const s of sections) {
    const on = s.dataset.sec === name;
    s.hidden = !on;
    if (on) target = s;
  }
  $("#sec-code").textContent = tab.querySelector("b")!.textContent;
  $("#sec-name").textContent = tab.querySelector("span")!.textContent;
  $("#sec-jp").textContent = tab.querySelector("i")!.textContent;
  if (history.replaceState) history.replaceState(null, "", `#${name}`);
  if (boot && target) requestAnimationFrame(() => bootTree(target!, 60, 28, 1000));
  bootTree($(".rail-top__title"), 0, 40);
}

tabs.forEach((t) => {
  t.tabIndex = 0;
  t.addEventListener("click", () => show(t.dataset.sec!));
  t.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      show(t.dataset.sec!);
    }
  });
});

const devBtn = $("#dev-btn");
function setDev(open: boolean) {
  app.classList.toggle("dev-open", open);
  devBtn.toggleAttribute("active", open);
  localStorage.setItem("vx.dev", open ? "1" : "0");
  if (open) bootTree($("#dev"), 0, 22, 600);
}
devBtn.addEventListener("click", () => setDev(!app.classList.contains("dev-open")));

window.addEventListener("keydown", (e) => {
  const tgt = e.target as HTMLElement;
  if (tgt.closest("vx-slider, vx-segment")) return;
  if (e.key === "`") setDev(!app.classList.contains("dev-open"));
  const n = Number(e.key);
  if (Number.isInteger(n) && n >= 0 && n < order.length && !e.metaKey && !e.ctrlKey) show(order[n]);
});

const pal = $<VxSegment>(".dev__pal");
pal.setAttribute("options", Object.entries(PALETTES).map(([k, p]) => `${k}=${p.label}`).join(","));

function syncControls() {
  for (const c of $$<HTMLElement>("#dev [data-key]")) {
    const key = c.dataset.key as keyof Settings;
    const v = store.get(key);
    if (c.tagName === "VX-SLIDER") (c as VxSlider).value = v as number;
    else if (c.tagName === "VX-TOGGLE") (c as VxToggle).checked = v as boolean;
    else if (c.tagName === "VX-SEGMENT") (c as VxSegment).value = v as string;
  }
  $("#pal-kv").setAttribute("v", PALETTES[store.s.palette].label);
  $("#beam-kv").setAttribute("v", store.s.beam.toFixed(2));
  const p = PALETTES[store.s.palette];
  const inks = $("#dev-inks");
  inks.innerHTML = "";
  for (const [k, c] of [["void", p.void], ["ink", p.ink], ["ink2", p.ink2], ["ink3", p.ink3], ["ink4", p.ink4], ["alert", p.alert]]) {
    const row = document.createElement("div");
    row.className = "dev__ink";
    row.innerHTML = `<i style="background:${c}"></i><span>${k.toUpperCase()}</span><b>${c.toUpperCase()}</b>`;
    inks.append(row);
  }
}

for (const c of $$<HTMLElement>("#dev [data-key]")) {
  const key = c.dataset.key as keyof Settings;
  const evt = c.tagName === "VX-SLIDER" ? "input" : "change";
  c.addEventListener(evt, () => {
    if (c.tagName === "VX-SLIDER") store.set(key, (c as VxSlider).value as never);
    else if (c.tagName === "VX-TOGGLE") store.set(key, (c as VxToggle).checked as never);
    else store.set(key, (c as VxSegment).value as never);
    $("#pal-kv").setAttribute("v", PALETTES[store.s.palette].label);
    $("#beam-kv").setAttribute("v", store.s.beam.toFixed(2));
  });
}

$("#act-boot").addEventListener("click", () => {
  const active = sections.find((s) => !s.hidden);
  bootTree($(".rail-top"), 0, 30);
  bootTree($(".rail-index"), 80, 30);
  if (active) bootTree(active, 160, 28, 1100);
});
$("#act-reset").addEventListener("click", () => {
  store.reset();
  syncControls();
});
$("#act-copy").addEventListener("click", async () => {
  const css = `:root {\n${Object.entries(store.cssVars()).map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}\n`;
  const btn = $<VxButton>("#act-copy");
  try {
    await navigator.clipboard.writeText(css);
    btn.setLabel("Copied");
  } catch {
    btn.setLabel("Blocked");
  }
  setTimeout(() => btn.setLabel("Copy CSS"), 1200);
});

const clock = $("vx-kv.clock");
const fps = $("vx-kv.fps");
let acc = 0;
ticker.add((_dt, now) => {
  if (now - acc < 100) return;
  acc = now;
  const d = new Date();
  (clock as any).value = `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(Math.floor(d.getUTCMilliseconds() / 100), 1)}`;
  (fps as any).value = pad(Math.round(ticker.fps), 2);
});

const coord = $("#coord");
let pending: MouseEvent | null = null;
window.addEventListener("mousemove", (e) => {
  if (!pending) requestAnimationFrame(() => {
    if (!pending) return;
    coord.textContent = `X:${pad(pending.clientX, 4)} Y:${pad(pending.clientY, 4)}`;
    pending = null;
  });
  pending = e;
});

const deckScope = $("#deck-scope");
const deckArc = $("#deck-arc");
const deckBar = $("#deck-bar");
const deckFire = $("#deck-fire");
const deckArm = $<VxToggle>("#deck-arm");
const deckCount = $<VxReadout>("#deck-count");
const deckGain = $<VxSlider>("#deck-gain");
$("#deck-mode").addEventListener("change", (e) => deckScope.setAttribute("mode", (e.target as VxSegment).value));
deckGain.addEventListener("input", () => {
  deckScope.setAttribute("gain", String(deckGain.value));
  deckArc.setAttribute("value", String(deckGain.value));
});
$<VxSlider>("#deck-rate").addEventListener("input", (e) => deckScope.setAttribute("rate", String((e.target as VxSlider).value)));
deckScope.setAttribute("gain", String(deckGain.value));
let charge = 0;
deckArm.addEventListener("change", () => {
  if (!deckArm.checked) charge = 0;
  deckBar.setAttribute("value", String(charge));
  deckFire.toggleAttribute("disabled", true);
});
deckFire.addEventListener("click", () => {
  charge = 0;
  deckFire.toggleAttribute("disabled", true);
  deckCount.value = deckCount.value + 1;
  deckScope.setAttribute("tone", "alert");
  setTimeout(() => deckScope.removeAttribute("tone"), 500);
});
ticker.add((dt) => {
  if (!deckArm.checked || charge >= 1) return;
  charge = Math.min(1, charge + dt * 0.45 * (0.3 + deckGain.value));
  deckBar.setAttribute("value", charge.toFixed(3));
  if (charge >= 1) deckFire.toggleAttribute("disabled", false);
});

store.addEventListener("change", syncControls);
syncControls();
const params = new URLSearchParams(location.search);
const palParam = params.get("palette");
if (palParam && PALETTES[palParam]) store.set("palette", palParam);
const devPref = params.get("dev") ?? localStorage.getItem("vx.dev");
setDev(devPref == null ? window.innerWidth > 1180 : devPref === "1");
show(location.hash.slice(1) || "console", false);

document.fonts.ready.then(() => {
  requestAnimationFrame(() => bootTree(app, 0, 18, 1300));
});
