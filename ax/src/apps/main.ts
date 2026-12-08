import { defineAll, el, onData, setText } from "../ax";
import "./apps.css";
import { AxAnalyst } from "./analyst";
import { hub } from "./hub";
import { AxLinks } from "./links";
import { AxLineage, AxSplit } from "./split";

defineAll();
for (const [n, c] of [["ax-analyst", AxAnalyst], ["ax-links", AxLinks], ["ax-split", AxSplit], ["ax-lineage", AxLineage]] as [string, CustomElementConstructor][])
  if (!customElements.get(n)) customElements.define(n, c);

type Mount = (stage: HTMLElement, ctx: HTMLElement, analyst: AxAnalyst) => (() => void) | void;

const APPS: Record<string, () => Promise<Mount>> = {
  train: async () => {
    const m = await import("./train");
    m.defineTrain();
    await m.loadTrain();
    return m.mountTrain;
  },
  perf: async () => {
    const m = await import("./perf");
    m.definePerf();
    await m.loadPerf();
    return m.mountPerf;
  },
  interp: async () => {
    const m = await import("./interp");
    m.defineInterp();
    await m.loadInterp();
    return m.mountInterp;
  },
  re: async () => {
    const m = await import("./binary");
    m.defineBinary();
    await m.loadBinary();
    return m.mountBinary;
  },
  sim: async () => {
    const m = await import("./sim");
    m.defineSim();
    await m.loadSim();
    return m.mountSim;
  },
};

const stage = document.getElementById("stage")!;
const ctx = document.getElementById("ctx")!;
const tabs = document.getElementById("apps") as HTMLElement & { value: string };
const links = document.getElementById("links") as AxLinks;
let unmount: (() => void) | void;
let analyst: AxAnalyst;
let token = 0;

async function open(name: string) {
  if (!APPS[name]) name = "train";
  const my = ++token;
  unmount?.();
  hub.resetFindings();
  hub.clear();
  stage.replaceChildren(el("div", "t5", "LOADING"));
  ctx.replaceChildren();
  const mount = await APPS[name]();
  if (my !== token) return;
  analyst = new AxAnalyst();
  links.source = (id) => analyst.cardPoint(id);
  stage.replaceChildren();
  unmount = mount(stage, ctx, analyst);
  tabs.value = name;
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
}

tabs.addEventListener("change", () => open(tabs.value));
addEventListener("hashchange", () => open(location.hash.slice(1)));
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === "Escape") hub.clear();
  const n = Number(e.key);
  if (n >= 1 && n <= 5 && !e.metaKey && !e.ctrlKey) open(Object.keys(APPS)[n - 1]);
});

const sel = document.getElementById("status-sel")!;
const an = document.getElementById("status-an")!;
const right = document.getElementById("status-right")!;
const pretty = (id: string) => (id.startsWith("ins:") ? `ins:${Number(id.slice(4)).toString(16)}` : id);
onData(() => {
  setText(sel, hub.selection.size ? `SEL ${[...hub.selection].slice(0, 4).map(pretty).join("  ")}${hub.selection.size > 4 ? ` +${hub.selection.size - 4}` : ""}` : hub.hover ? `HOVER ${pretty(hub.hover)}` : "SEL —");
  const busy = analyst?.busy;
  an.classList.toggle("is-busy", !!busy);
  setText(an, `ANALYST ${busy ? "RUNNING" : "IDLE"} · ${hub.findings.length} FINDINGS`);
  setText(right, hub.inspect ? `OPEN ${hub.inspect.id.toUpperCase()} · ${hub.inspect.evidence.length} REFS` : "");
});

open(location.hash.slice(1) || "train");
