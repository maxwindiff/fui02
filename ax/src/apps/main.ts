import { DIALECTS, Zoom, defineAll, el, morph, mountDevPanel, onData, reducedMotion, setText, store, ticker } from "../ax";
import "./apps.css";
import { hub } from "./hub";
import { Analyzer, AxIssues } from "./issues";
import { AxLinks } from "./links";
import { AxSplit } from "./split";

defineAll();
for (const [n, c] of [["ax-issues", AxIssues], ["ax-links", AxLinks], ["ax-split", AxSplit]] as [string, CustomElementConstructor][])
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
const OLD_HASH: Record<string, string> = {};
for (let i = 0; i < 9; i++) {
  APPS[`demo${i + 1}`] = async () => {
    const m = await import("../demo/demo");
    return m.mountDemo(m.DEMOS[i]);
  };
}
// links to gallery sections (#overview, #frame, ...) open the matching demo tab
["overview", "frame", "type", "table", "plot", "field", "spatial", "model", "control"].forEach((k, i) => (OLD_HASH[k] = `demo${i + 1}`));

const stage = document.getElementById("stage")!;
const ctx = document.getElementById("ctx")!;
const tabs = document.getElementById("apps") as HTMLElement & { value: string };
const links = document.getElementById("links") as AxLinks;
let unmount: (() => void) | void;
let analyzer: Analyzer | undefined;
let token = 0;
const zoom = new Zoom(stage);

async function open(name: string) {
  name = OLD_HASH[name] ?? name;
  if (!APPS[name]) name = "train";
  const my = ++token;
  const fold = store.s.swap === "collapse" && !!unmount && !reducedMotion.matches;
  const pending = APPS[name]();
  if (fold) {
    tabs.value = name;
    stage.classList.add("is-leaving");
    await new Promise((r) => setTimeout(r, 200 * DIALECTS[store.s.dialect].dur));
    if (my !== token) return;
  }
  stage.classList.remove("is-leaving");
  unmount?.();
  unmount = undefined;
  analyzer?.stop();
  analyzer = undefined;
  hub.resetFindings();
  hub.clear();
  stage.replaceChildren(el("div", "t5", "LOADING"));
  ctx.replaceChildren();
  const mount = await pending;
  if (my !== token) return;
  analyzer = new Analyzer();
  links.source = (id) => stage.querySelector<AxIssues>("ax-issues")?.rowPoint(id) ?? null;
  stage.replaceChildren();
  unmount = mount(stage, ctx, analyzer);
  const zoomable = !stage.querySelector(".sec-grid");
  zoom.attach(zoomable);
  requestAnimationFrame(() => my === token && zoom.attach(zoomable));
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
    <ax-toggle label="Lidar terrain" data-key="sceneLidar" tip="The site heightfield as lidar returns, colored by height."></ax-toggle>
    <ax-toggle label="Recent cuts" data-key="sceneCuts" tip="Ground cut in the last 30 seconds, highlighted."></ax-toggle>
    <ax-toggle label="Heading ring" data-key="sceneRing" tip="Band, degree ticks and dig and dump headings around the swing axis."></ax-toggle>
    <ax-toggle label="Translucent faces" data-key="sceneGlass" tip="Faces filled and stacked back to front, in addition to edges."></ax-toggle>
    <ax-toggle label="Internals" data-key="sceneCore" tip="Engine, pumps, drives and hydraulic cylinders inside the shells."></ax-toggle>
    <ax-toggle label="Component labels" data-key="sceneLabels" tip="Leader-line callouts with live values."></ax-toggle>
    <ax-toggle label="Depth fade" data-key="sceneDepth" tip="Geometry dims with distance from the camera."></ax-toggle>
    <ax-toggle label="Motion trails" data-key="sceneTrail" tip="Bucket tip path over the last 4 s, and fading echoes of the swing heading on the ring."></ax-toggle>`,
});
function setDev(on: boolean) {
  app.classList.toggle("dev-open", on);
  devBtn.toggleAttribute("active", on);
  localStorage.setItem("ax.dev", on ? "1" : "0");
}
devBtn.addEventListener("click", () => morph(document.body, () => setDev(!app.classList.contains("dev-open"))));
setDev(localStorage.getItem("ax.dev") === "1");
addEventListener("hashchange", () => open(location.hash.slice(1)));
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || (e.target as HTMLElement).closest?.("ax-slider, ax-segment")) return;
  if (e.key === "`") setDev(!app.classList.contains("dev-open"));
  if (e.key === "Escape") hub.clear();
  if (e.key === "/") {
    const s = stage.querySelector<HTMLElement & { focusInput(): void }>("ax-search");
    if (s) {
      e.preventDefault();
      s.focusInput();
    }
  }
  const n = Number(e.key);
  if (n >= 1 && n <= 9 && !e.metaKey && !e.ctrlKey) open(Object.keys(APPS)[n - 1]);
});

const sel = document.getElementById("status-sel")!;
const an = document.getElementById("status-an")!;
const right = document.getElementById("status-right")!;
const pretty = (id: string) => (id.startsWith("ins:") ? `ins:${Number(id.slice(4)).toString(16)}` : id);
onData(() => {
  if (tabs.value.startsWith("demo")) {
    for (const n of [sel, an, right]) setText(n, "");
    return;
  }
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
