import { defineAll, store, bootTree, hub, alarms, pad, PALETTES, el, ticker, type Settings, type VxButton, type VxSegment, type VxSlider, type VxToggle } from "../vx";
import "./apps.css";

store.apply();
defineAll();

export type Mount = (stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) => () => void;

const demo = (name: string) => async () => {
  const m = await import("../demo/demo");
  return m.mountDemo(name);
};

const APPS: { id: string; code: string; name: string; load: () => Promise<Mount> }[] = [
  { id: "plant", code: "01", name: "Plant", load: async () => (await import("./plant")).mountPlant },
  { id: "ground", code: "02", name: "Ground", load: async () => (await import("./ground")).mountGround },
  {
    id: "seismic",
    code: "03",
    name: "Seismic",
    load: async () => {
      const m = await import("./seismic");
      await m.warmSeismic();
      return m.mountSeismic;
    },
  },
  { id: "components", code: "04", name: "Components", load: demo("components") },
  { id: "instruments", code: "05", name: "Instruments", load: demo("instruments") },
];

/** Sections of the former gallery page, so that old links open the demo tab holding the same elements. */
const OLD: Record<string, string> = { console: "components", frame: "components", type: "components", control: "components", meter: "components", signal: "instruments", instrument: "instruments" };

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T;
const app = $("#app"), stage = $("#stage"), ctx = $("#ctx"), foot = $("#foot"), tabs = $("#tabs");
let unmount: (() => void) | null = null;
let token = 0;

for (const a of APPS) {
  const t = el("button", "ap-tab");
  t.dataset.app = a.id;
  t.setAttribute("role", "tab");
  t.append(el("b", "", a.code), el("span", "", a.name));
  t.addEventListener("click", () => (location.hash = a.id));
  tabs.append(t);
}

async function show(): Promise<void> {
  const hash = location.hash.slice(1);
  if (OLD[hash]) {
    history.replaceState(null, "", `#${OLD[hash]}`);
    return show();
  }
  const id = APPS.some((a) => a.id === hash) ? hash : APPS[0].id;
  const my = ++token;
  for (const t of tabs.children) t.classList.toggle("is-on", (t as HTMLElement).dataset.app === id);
  const mount = await APPS.find((a) => a.id === id)!.load();
  if (my !== token) return;
  unmount?.();
  hub.endViews();
  alarms.reset();
  stage.innerHTML = ctx.innerHTML = foot.innerHTML = "";
  stage.dataset.app = id;
  unmount = mount(stage, ctx, foot);
  requestAnimationFrame(() => bootTree(app, 0, 24, 900));
}

addEventListener("hashchange", show);

const pal = $<VxSegment>("#pal");
pal.setAttribute("options", Object.entries(PALETTES).map(([k, p]) => `${k}=${p.label}`).join(","));
pal.addEventListener("change", () => store.set("palette", pal.value));

const clock = $(".clock");
let acc = 0;
ticker.add((dt) => {
  acc += dt;
  if (acc < 0.1) return;
  acc = 0;
  const d = new Date();
  clock.setAttribute("v", `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(Math.floor(d.getUTCMilliseconds() / 100), 1)}`);
});

/* dev panel ------------------------------------------------------------ */

const devBtn = $("#dev-btn");
function setDev(open: boolean) {
  app.classList.toggle("dev-open", open);
  devBtn.toggleAttribute("active", open);
  localStorage.setItem("vx.dev", open ? "1" : "0");
  if (open) bootTree($("#dev"), 0, 22, 600);
}
devBtn.addEventListener("click", () => setDev(!app.classList.contains("dev-open")));

addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).closest("vx-slider, vx-segment")) return;
  if (e.key === "`") setDev(!app.classList.contains("dev-open"));
  const n = Number(e.key);
  if (n >= 1 && n <= APPS.length && !e.metaKey && !e.ctrlKey) location.hash = APPS[n - 1].id;
});

const controls = [...document.querySelectorAll<HTMLElement>("#dev [data-key]")];
function syncControls() {
  pal.value = store.s.palette;
  for (const c of controls) {
    const v = store.get(c.dataset.key as keyof Settings);
    if (c.tagName === "VX-SLIDER") (c as VxSlider).value = v as number;
    else if (c.tagName === "VX-TOGGLE") (c as VxToggle).checked = v as boolean;
    else (c as VxSegment).value = v as string;
  }
  const p = PALETTES[store.s.palette];
  $("#dev-inks").innerHTML = (["void", "ink", "ink2", "ink3", "ink4", "alert"] as const)
    .map((k) => `<div class="dev__ink"><i style="background:${p[k]}"></i><span>${k.toUpperCase()}</span><b>${p[k].toUpperCase()}</b></div>`)
    .join("");
}
for (const c of controls) {
  const key = c.dataset.key as keyof Settings;
  c.addEventListener(c.tagName === "VX-SLIDER" ? "input" : "change", () => {
    if (c.tagName === "VX-SLIDER") store.set(key, (c as VxSlider).value as never);
    else if (c.tagName === "VX-TOGGLE") store.set(key, (c as VxToggle).checked as never);
    else store.set(key, (c as VxSegment).value as never);
  });
}
$("#act-boot").addEventListener("click", () => bootTree(app, 0, 24, 900));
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
store.addEventListener("change", syncControls);
syncControls();

const params = new URLSearchParams(location.search);
const palParam = params.get("palette");
if (palParam && PALETTES[palParam]) store.set("palette", palParam);
setDev((params.get("dev") ?? localStorage.getItem("vx.dev")) === "1");
show();
