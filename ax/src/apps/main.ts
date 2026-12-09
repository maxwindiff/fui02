import { bootTree, defineAll, el, mountDevPanel, onData, setText, ticker } from "../ax";
import "./apps.css";
import { hub } from "./hub";
import { Analyzer, AxIssues } from "./issues";
import { AxLinks } from "./links";
import { AxLineage, AxSplit } from "./split";

defineAll();
for (const [n, c] of [["ax-issues", AxIssues], ["ax-links", AxLinks], ["ax-split", AxSplit], ["ax-lineage", AxLineage]] as [string, CustomElementConstructor][])
  if (!customElements.get(n)) customElements.define(n, c);

type Mount = (stage: HTMLElement, ctx: HTMLElement, analyzer: Analyzer) => (() => void) | void;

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
let analyzer: Analyzer | undefined;
let token = 0;

async function open(name: string) {
  if (!APPS[name]) name = "train";
  const my = ++token;
  unmount?.();
  analyzer?.stop();
  analyzer = undefined;
  hub.resetFindings();
  hub.clear();
  stage.replaceChildren(el("div", "t5", "LOADING"));
  ctx.replaceChildren();
  const mount = await APPS[name]();
  if (my !== token) return;
  analyzer = new Analyzer();
  links.source = (id) => stage.querySelector<AxIssues>("ax-issues")?.rowPoint(id) ?? null;
  stage.replaceChildren();
  unmount = mount(stage, ctx, analyzer);
  tabs.value = name;
  if (location.hash.slice(1) !== name) history.replaceState(null, "", `#${name}`);
}

tabs.addEventListener("change", () => open(tabs.value));

const app = document.getElementById("app")!;
const devBtn = document.getElementById("dev-btn")!;
const dev = document.getElementById("dev")!;
mountDevPanel(dev, {
  extra: `
    <ax-rule>Sim · 3D scene</ax-rule>
    <ax-toggle label="Floor rings" data-key="sceneFloor" tip="Dot field on the floor, range rings around the base and the reach limit as a hatched band."></ax-toggle>
    <ax-toggle label="Glass fixtures" data-key="sceneGlass" tip="Table and bin as translucent faces with a bright top edge and a hatched table top."></ax-toggle>
    <ax-toggle label="Arm shell" data-key="sceneShell" tip="Arm links as translucent shells over the joint chain."></ax-toggle>
    <ax-toggle label="Box state" data-key="sceneState" tip="Boxes tinted by state: pending, held, placed, slipped or unreachable."></ax-toggle>
    <ax-toggle label="Depth fade" data-key="sceneDepth" tip="Geometry dims with distance from the camera."></ax-toggle>
    <ax-toggle label="Footprints" data-key="sceneShadow" tip="Box footprints on the surface below, and a drop line with the height under the tool point."></ax-toggle>
    <ax-toggle label="Hidden lines" data-key="sceneHidden" tip="Edges on the far side of boxes drawn dashed and dim."></ax-toggle>
    <ax-toggle label="Friction cones" data-key="sceneCones" tip="Cones at the finger contacts with the force each finger needs to hold the box."></ax-toggle>`,
});
function setDev(on: boolean) {
  app.classList.toggle("dev-open", on);
  devBtn.toggleAttribute("active", on);
  localStorage.setItem("ax.dev", on ? "1" : "0");
  if (on) bootTree(dev, 0, 16, 400);
}
devBtn.addEventListener("click", () => setDev(!app.classList.contains("dev-open")));
setDev(localStorage.getItem("ax.dev") === "1");
addEventListener("hashchange", () => open(location.hash.slice(1)));
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || (e.target as HTMLElement).closest?.("ax-slider, ax-segment")) return;
  if (e.key === "`") setDev(!app.classList.contains("dev-open"));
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
  const busy = analyzer?.busy;
  an.classList.toggle("is-busy", !!busy);
  const n = (s: string) => hub.findings.filter((f) => f.severity === s).length;
  setText(an, `${analyzer?.rules.size ?? 0} RULES${busy ? " · SCANNING" : ""} · ${n("alert")} ALERT · ${n("warn")} WARN · ${n("info")} NOTE`);
  setText(right, hub.inspect ? `OPEN ${hub.inspect.id.toUpperCase()} · ${hub.inspect.evidence.length} REFS` : "");
});

const fps = document.querySelector(".fps .ax-code__v")!;
let fpsAcc = 0;
onData((dt) => {
  fpsAcc += dt;
  if (fpsAcc < 0.5) return;
  fpsAcc = 0;
  setText(fps, String(Math.round(ticker.fps)).padStart(2, "0"));
});

open(location.hash.slice(1) || "train");
