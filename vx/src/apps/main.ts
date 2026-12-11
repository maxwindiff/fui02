import { defineAll, store, bootTree, hub, alarms, pad, PALETTES, el, ticker, type VxSegment } from "../vx";
import "./apps.css";

store.apply();
defineAll();

export type Mount = (stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) => () => void;

const APPS: { id: string; code: string; name: string; load: () => Promise<Mount> }[] = [
  { id: "plant", code: "01", name: "Plant", load: async () => (await import("./plant")).mountPlant },
  { id: "ground", code: "02", name: "Ground", load: async () => (await import("./ground")).mountGround },
  { id: "seismic", code: "03", name: "Seismic", load: async () => (await import("./seismic")).mountSeismic },
];

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const stage = $("#stage"), ctx = $("#ctx"), foot = $("#foot"), tabs = $("#tabs");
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

async function show() {
  const id = APPS.some((a) => a.id === location.hash.slice(1)) ? location.hash.slice(1) : APPS[0].id;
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
  requestAnimationFrame(() => bootTree(document.querySelector("#app")!, 0, 24, 900));
}

addEventListener("hashchange", show);
show();

const pal = $("#pal") as VxSegment;
pal.setAttribute("options", Object.entries(PALETTES).map(([k, p]) => `${k}=${p.label}`).join(","));
pal.value = store.s.palette;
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
