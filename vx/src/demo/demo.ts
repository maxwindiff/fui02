import { ticker, pad, type VxSegment, type VxSlider, type VxToggle } from "../vx";
import "./demo.css";
import SECTIONS from "./sections.html?raw";

/*
 * Demo tabs, each a section of `sections.html`:
 *   - components: every DOM element once, from plates and readouts to controls and meters
 *   - instruments: every canvas instrument, with the scope driven by a bank of controls
 */

export const DEMOS = ["components", "instruments"];

const tpl = document.createElement("template");
tpl.innerHTML = SECTIONS;

/** Returns a mount function that puts the demo section `name` on the stage, with element and frame counts on top. */
export function mountDemo(name: string) {
  return (stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) => {
    const sec = document.importNode(tpl.content.querySelector(`[data-sec="${name}"]`)!, true) as HTMLElement;
    for (const e of sec.querySelectorAll<HTMLElement>(".spec > figcaption, .pips span, .spectrum-head")) e.dataset.boot = "";
    stage.append(sec);
    const tags = new Set([...sec.querySelectorAll("*")].map((e) => e.tagName).filter((t) => t.startsWith("VX-")));
    ctx.innerHTML = `
      <div class="ap-kpi"><b>${pad(tags.size, 2)}</b><span>Elements</span></div>
      <div class="ap-kpi"><b data-k="fps">--</b><i>HZ</i><span>Frame rate</span></div>`;
    foot.innerHTML = `
      <span class="ap-foot__k">POINTER</span><span class="ap-foot__v" data-f="xy">X:0000 Y:0000</span>
      <span class="ap-foot__k">BUS</span><span class="ap-foot__v"><vx-pip state="bus" tone="ink2"></vx-pip> 04</span>
      <span class="ap-foot__k">SYS</span><span class="ap-foot__v"><vx-pip state="on"></vx-pip> NOMINAL</span>`;
    const fps = ctx.querySelector<HTMLElement>('[data-k="fps"]')!;
    const xy = foot.querySelector<HTMLElement>('[data-f="xy"]')!;
    let acc = 0;
    const stopFps = ticker.add((dt) => {
      if ((acc += dt) < 0.5) return;
      acc = 0;
      fps.textContent = pad(Math.round(ticker.fps), 2);
    });
    const onMove = (e: PointerEvent) => (xy.textContent = `X:${pad(e.clientX, 4)} Y:${pad(e.clientY, 4)}`);
    addEventListener("pointermove", onMove);
    const stopWire = name === "instruments" ? wire(sec) : null;
    return () => {
      stopFps();
      stopWire?.();
      removeEventListener("pointermove", onMove);
    };
  };
}

function wire(sec: HTMLElement) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => sec.querySelector(s) as T;
  const mode = $<VxSegment>('[data-for="wire"]');
  mode.addEventListener("change", () => $("#wire").setAttribute("mode", mode.value));
  const scope = $("#deck-scope"), bar = $("#deck-bar"), fire = $("#deck-fire");
  const arm = $<VxToggle>("#deck-arm"), gain = $<VxSlider>("#deck-gain");
  $("#deck-mode").addEventListener("change", (e) => scope.setAttribute("mode", (e.target as VxSegment).value));
  gain.addEventListener("input", () => scope.setAttribute("gain", String(gain.value)));
  $<VxSlider>("#deck-rate").addEventListener("input", (e) => scope.setAttribute("rate", String((e.target as VxSlider).value)));
  scope.setAttribute("gain", String(gain.value));
  let charge = 0;
  arm.addEventListener("change", () => {
    if (!arm.checked) charge = 0;
    bar.setAttribute("value", String(charge));
    fire.toggleAttribute("disabled", true);
  });
  fire.addEventListener("click", () => {
    charge = 0;
    bar.setAttribute("value", "0");
    fire.toggleAttribute("disabled", true);
    scope.setAttribute("tone", "alert");
    setTimeout(() => scope.removeAttribute("tone"), 500);
  });
  return ticker.add((dt) => {
    if (!arm.checked || charge >= 1) return;
    charge = Math.min(1, charge + dt * 0.45 * (0.3 + gain.value));
    bar.setAttribute("value", charge.toFixed(3));
    if (charge >= 1) fire.toggleAttribute("disabled", false);
  });
}
